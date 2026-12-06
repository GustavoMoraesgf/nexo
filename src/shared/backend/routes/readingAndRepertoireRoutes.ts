import { z } from 'zod';
import { logActivity } from '../schema.ts';
import { getSettingValue } from '../backup.ts';
import { detectMagicMime } from '../sha256.ts';
import type { AppRouterLike, BackendPlatform, DbLike } from '../types.ts';
import {
  addDaysISO,
  classifyEssayAxisDeterministic,
  computeStudyDay,
  getMonthBounds,
  getWeekBounds,
} from '../../rules.ts';
import {
  buildReadingHeatmap,
  computePagesPerHour,
  computeReadingStreak,
  computeRequiredReadingPace,
  computeVelocityByDimension,
  generateReadingCoachInsights,
  nextRepertoireInterval,
  suggestRepertoiresForEssay,
} from '../../readingAnalytics.ts';
import { computeSm2Next, DEFAULT_EASE_FACTOR, mapQualityToSrsRating } from '../../srs.ts';
import type {
  Axis,
  AxisTopic,
  Book,
  BookHighlight,
  BookProgressEvent,
  ReadingMedium,
  ReadingSessionDetail,
  Repertoire,
} from '../../types.ts';

function parseJsonArray<T>(raw: unknown, fallback: T[] = []): T[] {
  if (Array.isArray(raw)) return raw as T[];
  if (typeof raw !== 'string' || !raw.trim()) return fallback;
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : fallback;
  } catch {
    return fallback;
  }
}

export function hydrateBookRow(db: DbLike, row: Record<string, unknown>): Book {
  const id = Number(row.id);
  const purposes = parseJsonArray<string>(row.purposes_json, row.purpose ? [String(row.purpose)] : []);
  const axes = parseJsonArray<number>(row.axes_json, []).map(Number).filter(Boolean);
  const stats = db
    .prepare(
      `SELECT
         COALESCE((SELECT SUM(duration_sec) FROM study_sessions ss WHERE ss.book_id = ? AND ss.deleted_at IS NULL), 0) as total_sec,
         COALESCE((SELECT COUNT(*) FROM study_sessions ss WHERE ss.book_id = ? AND ss.deleted_at IS NULL), 0) as sess_count,
         (SELECT MAX(ended_at) FROM study_sessions ss WHERE ss.book_id = ? AND ss.deleted_at IS NULL) as last_read_at,
         COALESCE((SELECT COUNT(*) FROM book_highlights bh WHERE bh.book_id = ? AND bh.deleted_at IS NULL), 0) as highlights_count`
    )
    .get(id, id, id, id) as {
    total_sec: number;
    sess_count: number;
    last_read_at: number | null;
    highlights_count: number;
  };

  return {
    id,
    title: String(row.title ?? ''),
    subtitle: row.subtitle ? String(row.subtitle) : null,
    author: row.author ? String(row.author) : null,
    publisher: row.publisher ? String(row.publisher) : null,
    pub_year: row.pub_year !== null && row.pub_year !== undefined ? Number(row.pub_year) : null,
    isbn: row.isbn ? String(row.isbn) : null,
    genre: row.genre ? String(row.genre) : null,
    language: row.language ? String(row.language) : 'Português',
    cover_path: row.cover_path ? String(row.cover_path) : null,
    subject_id: Number(row.subject_id),
    subject_name: row.subject_name ? String(row.subject_name) : undefined,
    subject_color: row.subject_color ? String(row.subject_color) : undefined,
    total_pages: Math.max(1, Number(row.total_pages ?? 100)),
    current_page: Math.max(0, Number(row.current_page ?? 0)),
    progress_unit: (String(row.progress_unit || 'pages') as Book['progress_unit']),
    status: (String(row.status || 'reading') as Book['status']),
    purpose: row.purpose ? String(row.purpose) : purposes[0] ?? null,
    purposes,
    medium: (String(row.medium || 'fisico') as ReadingMedium),
    axes,
    deadline: row.deadline ? String(row.deadline) : null,
    daily_goal_pages: row.daily_goal_pages !== null && row.daily_goal_pages !== undefined ? Number(row.daily_goal_pages) : null,
    is_required: Boolean(Number(row.is_required ?? 0)),
    loan_from: row.loan_from ? String(row.loan_from) : null,
    loan_due: row.loan_due ? String(row.loan_due) : null,
    rating: row.rating !== null && row.rating !== undefined ? Number(row.rating) : null,
    review: row.review ? String(row.review) : null,
    abandon_reason: row.abandon_reason ? String(row.abandon_reason) : null,
    color: row.color ? String(row.color) : null,
    notes: row.notes ? String(row.notes) : null,
    archived: Number(row.archived ?? 0),
    deleted_at: row.deleted_at !== null && row.deleted_at !== undefined ? Number(row.deleted_at) : null,
    total_sec: Number(stats.total_sec ?? 0),
    total_highlights: Number(stats.highlights_count ?? 0),
    last_read_at: stats.last_read_at !== null && stats.last_read_at !== undefined ? Number(stats.last_read_at) : null,
    reading_sessions_count: Number(stats.sess_count ?? 0),
    created_at: Number(row.created_at),
    updated_at: Number(row.updated_at),
  };
}

export function hydrateHighlightRow(db: DbLike, row: Record<string, unknown>): BookHighlight {
  const axesArr = parseJsonArray<number>(row.axes_json, []).map(Number).filter(Boolean);
  const axisId = row.axis_id !== undefined && row.axis_id !== null ? Number(row.axis_id) : (axesArr[0] ?? null);
  let axisName: string | null = row.axis_name ? String(row.axis_name) : null;
  if (!axisName && axisId) {
    const ax = db.prepare('SELECT name FROM axes WHERE id = ?').get(axisId) as { name: string } | undefined;
    axisName = ax?.name ?? null;
  }
  return {
    id: Number(row.id),
    book_id: Number(row.book_id),
    book_title: row.book_title ? String(row.book_title) : undefined,
    book_author: row.book_author ? String(row.book_author) : null,
    page: row.page !== null && row.page !== undefined ? Number(row.page) : null,
    chapter: row.chapter ? String(row.chapter) : null,
    quote: String(row.quote ?? ''),
    note: row.comment !== undefined ? (row.comment ? String(row.comment) : null) : (row.note ? String(row.note) : null),
    tags: parseJsonArray<string>(row.tags_json, []),
    axis_id: axisId,
    axis_name: axisName,
    repertoire_id: row.repertoire_id !== null && row.repertoire_id !== undefined ? Number(row.repertoire_id) : null,
    created_at: Number(row.created_at),
    updated_at: Number(row.updated_at),
  };
}

export function hydrateProgressEventRow(row: Record<string, unknown>): BookProgressEvent {
  return {
    id: Number(row.id),
    book_id: Number(row.book_id),
    date: String(row.date ?? row.event_date ?? ''),
    from_page: Number(row.from_page ?? 0),
    to_page: Number(row.to_page ?? 0),
    delta_pages: Number(row.delta_pages ?? 0),
    duration_sec: Number(row.duration_sec ?? 0),
    medium: (String(row.medium || 'fisico') as ReadingMedium),
    source: (row.source === 'timer' ? 'timer' : row.source === 'quick' ? 'quick' : 'manual'),
    note: row.note ? String(row.note) : null,
    created_at: Number(row.created_at),
  };
}

export function hydrateReadingSessionRow(row: Record<string, unknown>): ReadingSessionDetail {
  return {
    id: Number(row.session_id ?? row.id),
    session_id: row.session_id !== null && row.session_id !== undefined ? Number(row.session_id) : null,
    book_id: Number(row.book_id),
    study_day: String(row.study_day ?? ''),
    duration_sec: Number(row.duration_sec ?? 0),
    start_page: row.start_page !== null && row.start_page !== undefined ? Number(row.start_page) : null,
    end_page: row.end_page !== null && row.end_page !== undefined ? Number(row.end_page) : null,
    pages_read: Number(row.pages_read ?? 0),
    medium: (String(row.medium || 'fisico') as ReadingMedium),
    place: row.place ? String(row.place) : null,
    focus_rating: row.focus_rating !== null && row.focus_rating !== undefined ? Number(row.focus_rating) : null,
    note: row.note ? String(row.note) : null,
    counts_for_study_goal: Number(row.counts_for_study_goal ?? 1),
    created_at: Number(row.created_at),
  };
}

export function hydrateRepertoireRow(row: Record<string, unknown>): Repertoire {
  return {
    id: Number(row.id),
    axis_id: Number(row.axis_id ?? 0),
    axis_name: row.axis_name ? String(row.axis_name) : undefined,
    axis_color: row.axis_color ? String(row.axis_color) : undefined,
    title: String(row.title ?? ''),
    author_source: row.author_or_source ? String(row.author_or_source) : (row.author_source ? String(row.author_source) : null),
    category: (String(row.category || 'livro') as Repertoire['category']),
    summary: String(row.quote_or_summary ?? row.summary ?? ''),
    ready_quote: row.ready_quote ? String(row.ready_quote) : null,
    how_to_apply: row.usage_hint ? String(row.usage_hint) : (row.how_to_apply ? String(row.how_to_apply) : null),
    tags: parseJsonArray<string>(row.tags_json, []),
    book_id: row.book_id !== null && row.book_id !== undefined ? Number(row.book_id) : null,
    book_title: row.book_title ? String(row.book_title) : null,
    highlight_id: row.highlight_id !== null && row.highlight_id !== undefined ? Number(row.highlight_id) : null,
    next_review_date: row.next_review_date ? String(row.next_review_date) : null,
    review_interval_days: Number(row.review_interval_days ?? 1),
    review_count: Number(row.review_count ?? 0),
    usage_count: row.usage_count !== undefined ? Number(row.usage_count) : 0,
    deleted_at: row.deleted_at !== null && row.deleted_at !== undefined ? Number(row.deleted_at) : null,
    created_at: Number(row.created_at),
    updated_at: Number(row.updated_at),
  };
}

function getAllActiveAxes(db: DbLike): Axis[] {
  const rows = db
    .prepare(
      `SELECT a.*,
        (SELECT COUNT(*) FROM repertoires r WHERE r.axis_id = a.id AND r.deleted_at IS NULL) as repertoire_count,
        (SELECT COUNT(*) FROM essays e WHERE e.axis_id = a.id AND e.deleted_at IS NULL) as essay_count
       FROM axes a
       WHERE a.deleted_at IS NULL AND a.archived = 0
       ORDER BY a.is_system DESC, a.position ASC, a.id ASC`
    )
    .all() as Array<Record<string, unknown>>;
  const topicRows = db
    .prepare('SELECT id, axis_id, title, board_hint, created_at FROM axis_topics WHERE deleted_at IS NULL ORDER BY id ASC')
    .all() as AxisTopic[];
  const topicsByAxis = new Map<number, AxisTopic[]>();
  for (const t of topicRows) {
    const list = topicsByAxis.get(t.axis_id) ?? [];
    list.push(t);
    topicsByAxis.set(t.axis_id, list);
  }
  return rows.map((r) => ({
    id: Number(r.id),
    name: String(r.name),
    slug: String(r.slug),
    color: String(r.color || '#FF7A1F'),
    icon: null,
    description: r.description ? String(r.description) : null,
    keywords: parseJsonArray<string>(r.keywords_json, []),
    is_system: Number(r.is_system ?? 0),
    position: Number(r.position ?? 0),
    deleted_at: r.deleted_at ? Number(r.deleted_at) : null,
    created_at: Number(r.created_at),
    updated_at: Number(r.updated_at),
    repertoire_count: Number(r.repertoire_count ?? 0),
    essay_count: Number(r.essay_count ?? 0),
    topics: topicsByAxis.get(Number(r.id)) ?? [],
  }));
}

export function buildReadingStatsData(db: DbLike, todayIso: string, daysBack = 90) {
  const booksRaw = db
    .prepare(
      `SELECT b.*, s.name as subject_name, s.color as subject_color
       FROM books b
       LEFT JOIN subjects s ON s.id = b.subject_id
       WHERE b.deleted_at IS NULL AND b.archived = 0
       ORDER BY b.updated_at DESC`
    )
    .all() as Array<Record<string, unknown>>;
  const books = booksRaw.map((r) => hydrateBookRow(db, r));

  const progressRows = db
    .prepare(
      `SELECT bpe.id, bpe.book_id, bpe.event_date as date, bpe.from_page, bpe.to_page, bpe.delta_pages,
              bpe.medium, bpe.session_id, bpe.note, bpe.created_at,
              COALESCE(ss.duration_sec, 0) as duration_sec,
              CASE WHEN bpe.session_id IS NOT NULL THEN 'timer' ELSE 'manual' END as source
       FROM book_progress_events bpe
       JOIN books b ON b.id = bpe.book_id
       LEFT JOIN study_sessions ss ON ss.id = bpe.session_id AND ss.deleted_at IS NULL
       WHERE b.deleted_at IS NULL
       ORDER BY bpe.event_date DESC, bpe.id DESC`
    )
    .all() as Array<Record<string, unknown>>;
  const progressEvents = progressRows.map(hydrateProgressEventRow);

  const sessionDetailRows = db
    .prepare(
      `SELECT rsd.*, ss.study_day, ss.duration_sec, ss.note
       FROM reading_session_details rsd
       JOIN study_sessions ss ON ss.id = rsd.session_id
       JOIN books b ON b.id = rsd.book_id
       WHERE ss.deleted_at IS NULL AND b.deleted_at IS NULL
       ORDER BY ss.started_at DESC`
    )
    .all() as Array<Record<string, unknown>>;

  // Fallback for book-linked study_sessions that do not yet have reading_session_details
  const detailSessionIds = new Set(sessionDetailRows.map((r) => Number(r.session_id)));
  const bookStudySessions = db
    .prepare(
      `SELECT ss.id as session_id, ss.book_id, ss.study_day, ss.duration_sec, ss.note, ss.created_at, b.medium
       FROM study_sessions ss
       JOIN books b ON b.id = ss.book_id
       WHERE ss.deleted_at IS NULL AND b.deleted_at IS NULL AND ss.book_id IS NOT NULL
       ORDER BY ss.started_at DESC`
    )
    .all() as Array<{ session_id: number; book_id: number; study_day: string; duration_sec: number; note: string | null; created_at: number; medium: string | null }>;

  const mergedSessions: ReadingSessionDetail[] = sessionDetailRows.map(hydrateReadingSessionRow);
  for (const bs of bookStudySessions) {
    if (detailSessionIds.has(bs.session_id)) continue;
    mergedSessions.push({
      id: bs.session_id,
      session_id: bs.session_id,
      book_id: bs.book_id,
      study_day: bs.study_day,
      duration_sec: Number(bs.duration_sec ?? 0),
      start_page: null,
      end_page: null,
      pages_read: 0,
      medium: (bs.medium as ReadingMedium) || 'fisico',
      place: null,
      focus_rating: null,
      note: bs.note,
      counts_for_study_goal: 1,
      created_at: Number(bs.created_at),
    });
  }

  const highlightRows = db
    .prepare(
      `SELECT bh.*, b.title as book_title, b.author as book_author
       FROM book_highlights bh
       JOIN books b ON b.id = bh.book_id
       WHERE bh.deleted_at IS NULL AND b.deleted_at IS NULL
       ORDER BY bh.created_at DESC`
    )
    .all() as Array<Record<string, unknown>>;
  const highlights = highlightRows.map((r) => hydrateHighlightRow(db, r));

  const streak = computeReadingStreak(progressEvents, mergedSessions, todayIso);
  const velocity = computeVelocityByDimension(books, mergedSessions);
  const heatmap = buildReadingHeatmap(progressEvents, mergedSessions, daysBack, todayIso);
  const coachInsights = generateReadingCoachInsights({
    books,
    events: progressEvents,
    sessions: mergedSessions,
    highlights,
    todayIso,
  });

  const week = getWeekBounds(todayIso);
  const dt = new Date(todayIso + 'T12:00:00');
  const month = getMonthBounds(dt.getFullYear(), dt.getMonth());
  const yearStart = `${todayIso.slice(0, 4)}-01-01`;

  let pagesToday = 0;
  let pagesWeek = 0;
  let pagesMonth = 0;
  let pagesYear = 0;
  let totalPagesLogged = 0;
  for (const ev of progressEvents) {
    const p = Math.max(0, ev.delta_pages);
    totalPagesLogged += p;
    if (ev.date === todayIso) pagesToday += p;
    if (ev.date >= week.from && ev.date <= week.to) pagesWeek += p;
    if (ev.date >= month.from && ev.date <= month.to) pagesMonth += p;
    if (ev.date >= yearStart && ev.date <= todayIso) pagesYear += p;
  }

  let secToday = 0;
  let secWeek = 0;
  let secMonth = 0;
  let secTotal = 0;
  for (const s of mergedSessions) {
    const sec = Math.max(0, s.duration_sec);
    secTotal += sec;
    if (s.study_day === todayIso) secToday += sec;
    if (s.study_day >= week.from && s.study_day <= week.to) secWeek += sec;
    if (s.study_day >= month.from && s.study_day <= month.to) secMonth += sec;
  }

  // Fallback total reading seconds from books if no session rows matched
  const totalBookSec = Math.max(
    secTotal,
    books.reduce((a, b) => a + (b.total_sec ?? 0), 0)
  );

  // Also add un-logged initial pages when books have current_page > 0 without events
  const pagesSumFromBooks = books.reduce((a, b) => a + Math.min(b.total_pages, b.current_page), 0);
  const totalPagesReadOverall = Math.max(totalPagesLogged, pagesSumFromBooks);

  // Medium breakdown even when user logs manual pages without timer
  const mediumAggFallback = new Map<string, { medium: string; booksCount: number; pages: number; sec: number }>();
  for (const b of books) {
    const m = b.medium || 'fisico';
    const prev = mediumAggFallback.get(m) ?? { medium: m, booksCount: 0, pages: 0, sec: 0 };
    prev.booksCount += 1;
    prev.pages += Math.min(b.total_pages, b.current_page);
    prev.sec += b.total_sec ?? 0;
    mediumAggFallback.set(m, prev);
  }
  const byMediumBooks = Array.from(mediumAggFallback.values()).map((r) => ({
    medium: r.medium,
    booksCount: r.booksCount,
    pages: r.pages,
    sec: r.sec,
    pagesPerHour: computePagesPerHour(r.pages, r.sec),
  }));

  // Purpose breakdown across books
  const purposeAggBooks = new Map<string, { purpose: string; booksCount: number; doneCount: number; pages: number; sec: number }>();
  for (const b of books) {
    const list = b.purposes && b.purposes.length > 0 ? b.purposes : [b.purpose || 'Sem finalidade'];
    for (const pName of list) {
      const prev = purposeAggBooks.get(pName) ?? { purpose: pName, booksCount: 0, doneCount: 0, pages: 0, sec: 0 };
      prev.booksCount += 1;
      if (b.status === 'done') prev.doneCount += 1;
      prev.pages += Math.min(b.total_pages, b.current_page);
      prev.sec += b.total_sec ?? 0;
      purposeAggBooks.set(pName, prev);
    }
  }

  // Status counts
  const statusCounts = {
    want: books.filter((b) => b.status === 'want').length,
    reading: books.filter((b) => b.status === 'reading').length,
    paused: books.filter((b) => b.status === 'paused').length,
    done: books.filter((b) => b.status === 'done').length,
    abandoned: books.filter((b) => b.status === 'abandoned').length,
  };

  // Daily series (last 30 days)
  const dailySeries30d = buildReadingHeatmap(progressEvents, mergedSessions, 30, todayIso);

  const booksWithPace = books.map((b) => ({
    ...b,
    pace: computeRequiredReadingPace(b, todayIso),
  }));

  return {
    todayIso,
    kpis: {
      totalBooks: books.length,
      ...statusCounts,
      pagesToday,
      pagesWeek,
      pagesMonth,
      pagesYear,
      totalPagesReadOverall,
      totalPagesCatalog: books.reduce((a, b) => a + b.total_pages, 0),
      secToday,
      secWeek,
      secMonth,
      secTotal: totalBookSec,
      avgPagesPerHour: computePagesPerHour(totalPagesLogged || totalPagesReadOverall, totalBookSec),
      highlightsCount: highlights.length,
      highlightsConvertedCount: highlights.filter((h) => Boolean(h.repertoire_id)).length,
      currentStreak: streak.currentStreak,
      bestStreak: streak.bestStreak,
      activeDaysTotal: streak.activeDaysTotal,
    },
    books: booksWithPace,
    velocity,
    byMediumBooks,
    byPurposeBooks: Array.from(purposeAggBooks.values()).sort((a, b) => b.booksCount - a.booksCount),
    heatmap,
    dailySeries30d,
    recentEvents: progressEvents.slice(0, 30),
    recentSessions: mergedSessions.slice(0, 30),
    highlights: highlights.slice(0, 40),
    coachInsights,
  };
}

export function registerReadingAndRepertoireRoutes(
  router: AppRouterLike,
  db: DbLike,
  platform: BackendPlatform
) {
  const getRollover = () => getSettingValue<number>(db, 'rolloverHour', 5);
  const registerUpload = (
    path: string,
    fieldName: string,
    mode: 'array' | 'single',
    maxCount: number,
    handler: Parameters<AppRouterLike['post']>[1]
  ) => {
    if (router.postUpload) {
      router.postUpload(path, fieldName, mode, maxCount, handler);
    } else {
      router.post(path, handler);
    }
  };

  const getLeituraSubjectId = (): number => {
    const leitura = db
      .prepare("SELECT id FROM subjects WHERE LOWER(name) = 'leitura' AND deleted_at IS NULL LIMIT 1")
      .get() as { id: number } | undefined;
    if (leitura) return leitura.id;
    const interp = db
      .prepare("SELECT id FROM subjects WHERE area = 'LC' AND deleted_at IS NULL LIMIT 1")
      .get() as { id: number } | undefined;
    if (interp) return interp.id;
    const anySub = db.prepare('SELECT id FROM subjects WHERE deleted_at IS NULL LIMIT 1').get() as { id: number } | undefined;
    if (anySub) return anySub.id;
    const now = Date.now();
    const res = db
      .prepare(
        "INSERT INTO subjects (name, color, icon, area, daily_goal_min, weekly_goal_min, position, archived, created_at, updated_at) VALUES ('Leitura', '#0EA5E9', 'book-open', 'LC', 0, 0, 0, 0, ?, ?)"
      )
      .run(now, now);
    return Number(res.lastInsertRowid);
  };

  const syncBookLoanCalendarEvent = (
    bookId: number,
    title: string,
    loanDue: string | null | undefined,
    loanFrom: string | null | undefined,
    color: string | null | undefined
  ) => {
    const now = Date.now();
    const existing = db
      .prepare("SELECT id FROM events WHERE linked_type = 'book' AND linked_id = ? AND deleted_at IS NULL LIMIT 1")
      .get(bookId) as { id: number } | undefined;

    if (!loanDue || !/^\d{4}-\d{2}-\d{2}$/.test(loanDue)) {
      if (existing) {
        db.prepare('UPDATE events SET deleted_at = ?, updated_at = ? WHERE id = ?').run(now, now, existing.id);
      }
      return;
    }

    const evTitle = `Devolver livro: ${title}`;
    const evNotes = loanFrom ? `Emprestado de: ${loanFrom}` : 'Prazo de devolução de leitura';
    const evColor = color && /^#[0-9A-Fa-f]{6}$/.test(color) ? color : '#0EA5E9';

    if (existing) {
      db.prepare(
        'UPDATE events SET title = ?, start_date = ?, end_date = ?, color = ?, category = ?, notes = ?, updated_at = ? WHERE id = ?'
      ).run(evTitle, loanDue, loanDue, evColor, 'leituras', evNotes, now, existing.id);
    } else {
      db.prepare(
        "INSERT INTO events (title, start_date, end_date, all_day, color, category, notes, linked_type, linked_id, created_at, updated_at) VALUES (?, ?, ?, 1, ?, 'leituras', ?, 'book', ?, ?, ?)"
      ).run(evTitle, loanDue, loanDue, evColor, evNotes, bookId, now, now);
    }
  };

  // ==================== LEITURAS: OVERVIEW & PURPOSES ====================
  router.get('/readings/overview', (req, res) => {
    const rollover = getRollover();
    const todayIso = computeStudyDay(Date.now(), rollover);
    const daysBack = Math.min(365, Math.max(7, Number(req.query.days) || 90));
    const stats = buildReadingStatsData(db, todayIso, daysBack);
    const purposes = db
      .prepare('SELECT * FROM reading_purposes WHERE deleted_at IS NULL ORDER BY position ASC, id ASC')
      .all();
    const axes = getAllActiveAxes(db);
    const leituraSubjectId = getLeituraSubjectId();

    res.json({
      ...stats,
      purposes,
      axes,
      leituraSubjectId,
      readingCountsTowardStudyGoal: getSettingValue<boolean>(db, 'readingCountsTowardStudyGoal', true),
    });
  });

  router.get('/reading/purposes', (_req, res) => {
    res.json(db.prepare('SELECT * FROM reading_purposes WHERE deleted_at IS NULL ORDER BY position ASC, id ASC').all());
  });

  router.post('/reading/purposes', (req, res) => {
    const schema = z.object({
      name: z.string().trim().min(2).max(60),
      color: z.string().regex(/^#[0-9A-Fa-f]{6}$/).default('#FF7A1F'),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION', message: 'Informe um nome válido para a finalidade.' } });
      return;
    }
    const maxPos = Number((db.prepare('SELECT COALESCE(MAX(position), -1) as m FROM reading_purposes').get() as { m: number }).m);
    const now = Date.now();
    const info = db
      .prepare('INSERT INTO reading_purposes (name, color, is_system, position, created_at, updated_at) VALUES (?, ?, 0, ?, ?, ?)')
      .run(parsed.data.name, parsed.data.color, maxPos + 1, now, now);
    res.status(201).json(db.prepare('SELECT * FROM reading_purposes WHERE id = ?').get(Number(info.lastInsertRowid)));
  });

  router.delete('/reading/purposes/:id', (req, res) => {
    const id = Number(req.params.id);
    db.prepare('UPDATE reading_purposes SET deleted_at = ?, updated_at = ? WHERE id = ?').run(Date.now(), Date.now(), id);
    res.json({ ok: true });
  });

  // ==================== BOOKS FULL CRUD & COVER UPLOAD ====================
  router.get('/books', (req, res) => {
    const includeArchived = req.query.archived === '1';
    const status = req.query.status ? String(req.query.status) : null;
    const purpose = req.query.purpose ? String(req.query.purpose) : null;
    const medium = req.query.medium ? String(req.query.medium) : null;

    let sql = `SELECT b.*, s.name as subject_name, s.color as subject_color
               FROM books b
               LEFT JOIN subjects s ON s.id = b.subject_id
               WHERE b.deleted_at IS NULL ${includeArchived ? '' : 'AND b.archived = 0'}`;
    const params: unknown[] = [];
    if (status) {
      sql += ' AND b.status = ?';
      params.push(status);
    }
    if (medium) {
      sql += ' AND b.medium = ?';
      params.push(medium);
    }
    sql += ' ORDER BY b.updated_at DESC, b.id DESC';
    const rows = db.prepare(sql).all(...params) as Array<Record<string, unknown>>;
    let books = rows.map((r) => hydrateBookRow(db, r));
    if (purpose) {
      books = books.filter((b) => b.purpose === purpose || (b.purposes ?? []).includes(purpose));
    }
    res.json(books);
  });

  router.get('/books/:id/detail', (req, res) => {
    const id = Number(req.params.id);
    const row = db
      .prepare(
        `SELECT b.*, s.name as subject_name, s.color as subject_color
         FROM books b
         LEFT JOIN subjects s ON s.id = b.subject_id
         WHERE b.id = ? AND b.deleted_at IS NULL`
      )
      .get(id) as Record<string, unknown> | undefined;
    if (!row) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Livro não encontrado' } });
      return;
    }

    const book = hydrateBookRow(db, row);
    const progressEvents = (
      db
        .prepare(
          `SELECT bpe.id, bpe.book_id, bpe.event_date as date, bpe.from_page, bpe.to_page, bpe.delta_pages,
                  bpe.medium, bpe.session_id, bpe.note, bpe.created_at,
                  COALESCE(ss.duration_sec, 0) as duration_sec,
                  CASE WHEN bpe.session_id IS NOT NULL THEN 'timer' ELSE 'manual' END as source
           FROM book_progress_events bpe
           LEFT JOIN study_sessions ss ON ss.id = bpe.session_id AND ss.deleted_at IS NULL
           WHERE bpe.book_id = ?
           ORDER BY bpe.event_date DESC, bpe.id DESC`
        )
        .all(id) as Array<Record<string, unknown>>
    ).map(hydrateProgressEventRow);

    const highlights = (
      db
        .prepare(
          `SELECT bh.*, b.title as book_title, b.author as book_author
           FROM book_highlights bh
           JOIN books b ON b.id = bh.book_id
           WHERE bh.book_id = ? AND bh.deleted_at IS NULL
           ORDER BY COALESCE(bh.page, 999999) ASC, bh.id DESC`
        )
        .all(id) as Array<Record<string, unknown>>
    ).map((r) => hydrateHighlightRow(db, r));

    const sessions = (
      db
        .prepare(
          `SELECT rsd.*, ss.study_day, ss.duration_sec, ss.note
           FROM reading_session_details rsd
           JOIN study_sessions ss ON ss.id = rsd.session_id
           WHERE rsd.book_id = ? AND ss.deleted_at IS NULL
           ORDER BY ss.started_at DESC`
        )
        .all(id) as Array<Record<string, unknown>>
    ).map(hydrateReadingSessionRow);

    const repertoires = (
      db
        .prepare(
          `SELECT r.*, a.name as axis_name, a.color as axis_color, b.title as book_title,
                  (SELECT COUNT(*) FROM essay_repertoires er WHERE er.repertoire_id = r.id) as usage_count
           FROM repertoires r
           LEFT JOIN axes a ON a.id = r.axis_id
           LEFT JOIN books b ON b.id = r.book_id
           WHERE r.book_id = ? AND r.deleted_at IS NULL
           ORDER BY r.id DESC`
        )
        .all(id) as Array<Record<string, unknown>>
    ).map(hydrateRepertoireRow);

    const tasks = db
      .prepare('SELECT * FROM tasks WHERE linked_type = ? AND linked_id = ? AND deleted_at IS NULL ORDER BY date ASC')
      .all('book', id);

    const todayIso = computeStudyDay(Date.now(), getRollover());
    const pace = computeRequiredReadingPace(book, todayIso);
    const totalPagesLogged = progressEvents.reduce((a, e) => a + Math.max(0, e.delta_pages), 0);
    const avgPagesPerHour = computePagesPerHour(Math.max(totalPagesLogged, book.current_page), book.total_sec ?? 0);

    res.json({
      book,
      pace,
      avgPagesPerHour,
      progressEvents,
      highlights,
      sessions,
      repertoires,
      tasks,
    });
  });

  router.post('/books', (req, res) => {
    const schema = z.object({
      title: z.string().trim().min(1, 'Informe o título do livro').max(180),
      subtitle: z.string().max(180).nullable().optional(),
      author: z.string().max(140).nullable().optional(),
      publisher: z.string().max(120).nullable().optional(),
      pub_year: z.coerce.number().int().min(1000).max(2100).nullable().optional(),
      isbn: z.string().max(32).nullable().optional(),
      genre: z.string().max(80).nullable().optional(),
      language: z.string().max(40).nullable().optional(),
      subject_id: z.coerce.number().int().nullable().optional(),
      total_pages: z.coerce.number().int().min(1, 'Informe o total de páginas (>= 1)').max(50000),
      current_page: z.coerce.number().int().min(0).default(0),
      progress_unit: z.enum(['pages', 'chapters', 'percent']).default('pages'),
      status: z.enum(['want', 'reading', 'paused', 'done', 'abandoned']).default('reading'),
      purpose: z.string().max(120).nullable().optional(),
      purposes: z.array(z.string()).optional(),
      medium: z.enum(['fisico', 'celular', 'tablet', 'ereader', 'computador', 'audiobook']).default('fisico'),
      axes: z.array(z.coerce.number().int()).optional(),
      deadline: z.string().nullable().optional(),
      daily_goal_pages: z.coerce.number().int().min(1).max(2000).nullable().optional(),
      is_required: z.boolean().optional(),
      loan_from: z.string().max(120).nullable().optional(),
      loan_due: z.string().nullable().optional(),
      rating: z.coerce.number().int().min(1).max(5).nullable().optional(),
      review: z.string().nullable().optional(),
      abandon_reason: z.string().nullable().optional(),
      color: z.string().nullable().optional(),
      notes: z.string().nullable().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION', message: parsed.error.issues[0]?.message || 'Dados do livro inválidos' } });
      return;
    }

    const d = parsed.data;
    const now = Date.now();
    const subjectId = d.subject_id && d.subject_id > 0 ? d.subject_id : getLeituraSubjectId();
    const safeCurPage = Math.min(d.total_pages, Math.max(0, d.current_page));
    const finalStatus = safeCurPage >= d.total_pages && d.status === 'reading' ? 'done' : d.status;
    const purposesList = d.purposes && d.purposes.length > 0 ? d.purposes : d.purpose ? [d.purpose] : [];
    const primaryPurpose = d.purpose ?? purposesList[0] ?? null;

    const info = db
      .prepare(
        `INSERT INTO books (
          title, subtitle, author, publisher, pub_year, isbn, genre, language,
          subject_id, total_pages, current_page, progress_unit, status, color, notes,
          purpose, purposes_json, medium, axes_json, deadline, daily_goal_pages, is_required,
          loan_from, loan_due, rating, review, abandon_reason, archived, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`
      )
      .run(
        d.title,
        d.subtitle ?? null,
        d.author ?? null,
        d.publisher ?? null,
        d.pub_year ?? null,
        d.isbn ?? null,
        d.genre ?? null,
        d.language ?? 'Português',
        subjectId,
        d.total_pages,
        safeCurPage,
        d.progress_unit,
        finalStatus,
        d.color ?? null,
        d.notes ?? null,
        primaryPurpose,
        JSON.stringify(purposesList),
        d.medium,
        JSON.stringify(d.axes ?? []),
        d.deadline || null,
        d.daily_goal_pages ?? null,
        d.is_required ? 1 : 0,
        d.loan_from ?? null,
        d.loan_due || null,
        d.rating ?? null,
        d.review ?? null,
        d.abandon_reason ?? null,
        now,
        now
      );
    const id = Number(info.lastInsertRowid);

    if (safeCurPage > 0) {
      const todayIso = computeStudyDay(now, getRollover());
      db.prepare(
        'INSERT INTO book_progress_events (book_id, event_date, from_page, to_page, delta_pages, medium, note, created_at) VALUES (?, ?, 0, ?, ?, ?, ?, ?)'
      ).run(id, todayIso, safeCurPage, safeCurPage, d.medium, 'Progresso inicial ao cadastrar livro', now);
    }

    syncBookLoanCalendarEvent(id, d.title, d.loan_due, d.loan_from, d.color);
    logActivity(db, 'book', id, 'create', `Livro "${d.title}" adicionado à estante`);

    const row = db
      .prepare('SELECT b.*, s.name as subject_name, s.color as subject_color FROM books b LEFT JOIN subjects s ON s.id = b.subject_id WHERE b.id = ?')
      .get(id) as Record<string, unknown>;
    res.status(201).json(hydrateBookRow(db, row));
  });

  router.patch('/books/:id', (req, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM books WHERE id = ? AND deleted_at IS NULL').get(id) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Livro não encontrado' } });
      return;
    }

    const b = req.body || {};
    const now = Date.now();
    const totalPages = Math.max(1, Number(b.total_pages ?? existing.total_pages ?? 100));
    const prevPage = Math.max(0, Number(existing.current_page ?? 0));
    const nextPage = b.current_page !== undefined ? Math.min(totalPages, Math.max(0, Number(b.current_page))) : prevPage;

    let nextStatus = String(b.status ?? existing.status ?? 'reading');
    if (b.status === undefined && nextPage >= totalPages && nextStatus === 'reading') {
      nextStatus = 'done';
    }

    const purposesArr =
      b.purposes !== undefined
        ? (Array.isArray(b.purposes) ? b.purposes : [])
        : parseJsonArray<string>(existing.purposes_json, existing.purpose ? [String(existing.purpose)] : []);
    const primaryPurpose =
      b.purpose !== undefined ? (b.purpose || null) : (purposesArr[0] ?? (existing.purpose ? String(existing.purpose) : null));
    const axesArr =
      b.axes !== undefined ? (Array.isArray(b.axes) ? b.axes : []) : parseJsonArray<number>(existing.axes_json, []);

    db.prepare(
      `UPDATE books SET
        title = COALESCE(?, title),
        subtitle = CASE WHEN ? = 1 THEN ? ELSE subtitle END,
        author = CASE WHEN ? = 1 THEN ? ELSE author END,
        publisher = CASE WHEN ? = 1 THEN ? ELSE publisher END,
        pub_year = CASE WHEN ? = 1 THEN ? ELSE pub_year END,
        isbn = CASE WHEN ? = 1 THEN ? ELSE isbn END,
        genre = CASE WHEN ? = 1 THEN ? ELSE genre END,
        language = CASE WHEN ? = 1 THEN ? ELSE language END,
        subject_id = COALESCE(?, subject_id),
        total_pages = ?,
        current_page = ?,
        progress_unit = COALESCE(?, progress_unit),
        status = ?,
        purpose = ?,
        purposes_json = ?,
        medium = COALESCE(?, medium),
        axes_json = ?,
        deadline = CASE WHEN ? = 1 THEN ? ELSE deadline END,
        daily_goal_pages = CASE WHEN ? = 1 THEN ? ELSE daily_goal_pages END,
        is_required = CASE WHEN ? = 1 THEN ? ELSE is_required END,
        loan_from = CASE WHEN ? = 1 THEN ? ELSE loan_from END,
        loan_due = CASE WHEN ? = 1 THEN ? ELSE loan_due END,
        rating = CASE WHEN ? = 1 THEN ? ELSE rating END,
        review = CASE WHEN ? = 1 THEN ? ELSE review END,
        abandon_reason = CASE WHEN ? = 1 THEN ? ELSE abandon_reason END,
        color = CASE WHEN ? = 1 THEN ? ELSE color END,
        notes = CASE WHEN ? = 1 THEN ? ELSE notes END,
        archived = COALESCE(?, archived),
        updated_at = ?
       WHERE id = ?`
    ).run(
      b.title ?? null,
      b.subtitle !== undefined ? 1 : 0, b.subtitle || null,
      b.author !== undefined ? 1 : 0, b.author || null,
      b.publisher !== undefined ? 1 : 0, b.publisher || null,
      b.pub_year !== undefined ? 1 : 0, b.pub_year ? Number(b.pub_year) : null,
      b.isbn !== undefined ? 1 : 0, b.isbn || null,
      b.genre !== undefined ? 1 : 0, b.genre || null,
      b.language !== undefined ? 1 : 0, b.language || null,
      b.subject_id ? Number(b.subject_id) : null,
      totalPages,
      nextPage,
      b.progress_unit ?? null,
      nextStatus,
      primaryPurpose,
      JSON.stringify(purposesArr),
      b.medium ?? null,
      JSON.stringify(axesArr),
      b.deadline !== undefined ? 1 : 0, b.deadline || null,
      b.daily_goal_pages !== undefined ? 1 : 0, b.daily_goal_pages ? Number(b.daily_goal_pages) : null,
      b.is_required !== undefined ? 1 : 0, b.is_required ? 1 : 0,
      b.loan_from !== undefined ? 1 : 0, b.loan_from || null,
      b.loan_due !== undefined ? 1 : 0, b.loan_due || null,
      b.rating !== undefined ? 1 : 0, b.rating ? Number(b.rating) : null,
      b.review !== undefined ? 1 : 0, b.review || null,
      b.abandon_reason !== undefined ? 1 : 0, b.abandon_reason || null,
      b.color !== undefined ? 1 : 0, b.color || null,
      b.notes !== undefined ? 1 : 0, b.notes || null,
      b.archived !== undefined ? (b.archived ? 1 : 0) : null,
      now,
      id
    );

    if (nextPage > prevPage && !b.skipProgressEvent) {
      const todayIso = computeStudyDay(now, getRollover());
      db.prepare(
        'INSERT INTO book_progress_events (book_id, event_date, from_page, to_page, delta_pages, medium, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
      ).run(id, todayIso, prevPage, nextPage, nextPage - prevPage, b.medium ?? existing.medium ?? 'fisico', 'Atualização de página', now);
    }

    const updatedTitle = String(b.title ?? existing.title);
    const updatedLoanDue = b.loan_due !== undefined ? (b.loan_due || null) : (existing.loan_due ? String(existing.loan_due) : null);
    const updatedLoanFrom = b.loan_from !== undefined ? (b.loan_from || null) : (existing.loan_from ? String(existing.loan_from) : null);
    const updatedColor = b.color !== undefined ? (b.color || null) : (existing.color ? String(existing.color) : null);
    syncBookLoanCalendarEvent(id, updatedTitle, updatedLoanDue, updatedLoanFrom, updatedColor);

    logActivity(db, 'book', id, 'update', `Livro "${updatedTitle}" atualizado`);
    const row = db
      .prepare('SELECT b.*, s.name as subject_name, s.color as subject_color FROM books b LEFT JOIN subjects s ON s.id = b.subject_id WHERE b.id = ?')
      .get(id) as Record<string, unknown>;
    res.json(hydrateBookRow(db, row));
  });

  router.post('/books/:id/progress', (req, res) => {
    const id = Number(req.params.id);
    const book = db.prepare('SELECT * FROM books WHERE id = ? AND deleted_at IS NULL').get(id) as Record<string, unknown> | undefined;
    if (!book) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Livro não encontrado' } });
      return;
    }

    const totalPages = Math.max(1, Number(book.total_pages ?? 100));
    const currentPage = Math.max(0, Number(book.current_page ?? 0));
    const deltaInput = req.body?.delta_pages !== undefined ? Number(req.body.delta_pages) : null;
    const toPageInput = req.body?.to_page !== undefined ? Number(req.body.to_page) : null;

    let toPage = currentPage;
    if (toPageInput !== null && Number.isFinite(toPageInput)) {
      toPage = Math.max(0, Math.min(totalPages, Math.round(toPageInput)));
    } else if (deltaInput !== null && Number.isFinite(deltaInput)) {
      toPage = Math.max(0, Math.min(totalPages, Math.round(currentPage + deltaInput)));
    }

    const deltaPages = toPage - currentPage;
    const now = Date.now();
    const eventDate = typeof req.body?.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.body.date)
      ? req.body.date
      : computeStudyDay(now, getRollover());
    const medium = (typeof req.body?.medium === 'string' ? req.body.medium : String(book.medium || 'fisico')) as ReadingMedium;
    const note = typeof req.body?.note === 'string' && req.body.note.trim() ? req.body.note.trim() : null;
    const nextStatus = toPage >= totalPages ? 'done' : String(book.status) === 'want' ? 'reading' : String(book.status);

    const tx = db.transaction(() => {
      db.prepare('UPDATE books SET current_page = ?, status = ?, updated_at = ? WHERE id = ?').run(toPage, nextStatus, now, id);
      const info = db
        .prepare(
          'INSERT INTO book_progress_events (book_id, event_date, from_page, to_page, delta_pages, medium, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
        )
        .run(id, eventDate, currentPage, toPage, deltaPages, medium, note, now);
      logActivity(
        db,
        'book',
        id,
        'update',
        `Leitura "${book.title}" avançou para pág. ${toPage}/${totalPages}`
      );
      return Number(info.lastInsertRowid);
    });
    const eventId = tx();

    const updatedRow = db
      .prepare('SELECT b.*, s.name as subject_name, s.color as subject_color FROM books b LEFT JOIN subjects s ON s.id = b.subject_id WHERE b.id = ?')
      .get(id) as Record<string, unknown>;
    const eventRow = db
      .prepare(
        "SELECT id, book_id, event_date as date, from_page, to_page, delta_pages, 0 as duration_sec, medium, 'manual' as source, note, created_at FROM book_progress_events WHERE id = ?"
      )
      .get(eventId) as Record<string, unknown>;

    res.json({
      book: hydrateBookRow(db, updatedRow),
      event: hydrateProgressEventRow(eventRow),
    });
  });

  registerUpload('/books/:id/cover', 'file', 'single', 1, async (req, res) => {
    const id = Number(req.params.id);
    const book = db.prepare('SELECT id, cover_path FROM books WHERE id = ? AND deleted_at IS NULL').get(id) as
      | { id: number; cover_path: string | null }
      | undefined;
    if (!book) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Livro não encontrado' } });
      return;
    }
    const file = req.file;
    if (!file) {
      res.status(400).json({ error: { code: 'NO_FILE', message: 'Envie uma imagem JPG, PNG ou WebP.' } });
      return;
    }
    const bytes = await platform.readUploadedPayloadBytes(file);
    const detected = detectMagicMime(bytes);
    if (!detected || !detected.startsWith('image/')) {
      res.status(400).json({ error: { code: 'INVALID_FILE_TYPE', message: 'Formato inválido. Use JPG, PNG ou WebP.' } });
      return;
    }
    if (book.cover_path) {
      await platform.deleteStoredFile(book.cover_path.split(/[\\/]/).pop() || book.cover_path);
    }
    const saved = await platform.saveUploadedFile(file, detected);
    db.prepare('UPDATE books SET cover_path = ?, updated_at = ? WHERE id = ?').run(saved.storedName, Date.now(), id);
    res.json({ cover_path: saved.storedName });
  });

  router.get('/books/:id/cover', async (req, res) => {
    const id = Number(req.params.id);
    const book = db.prepare('SELECT cover_path FROM books WHERE id = ?').get(id) as { cover_path: string | null } | undefined;
    if (!book?.cover_path) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Capa não cadastrada' } });
      return;
    }
    const storedName = book.cover_path.split(/[\\/]/).pop() || book.cover_path;
    const bytes = await platform.readStoredFile(storedName);
    if (!bytes) {
      res.status(404).json({ error: { code: 'MISSING_FILE', message: 'Arquivo de capa ausente' } });
      return;
    }
    const ext = storedName.split('.').pop()?.toLowerCase();
    const mime = ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg';
    platform.sendBinary(res, bytes, mime, storedName, false);
  });

  router.delete('/books/:id/cover', async (req, res) => {
    const id = Number(req.params.id);
    const book = db.prepare('SELECT cover_path FROM books WHERE id = ?').get(id) as { cover_path: string | null } | undefined;
    if (book?.cover_path) {
      await platform.deleteStoredFile(book.cover_path.split(/[\\/]/).pop() || book.cover_path);
      db.prepare('UPDATE books SET cover_path = NULL, updated_at = ? WHERE id = ?').run(Date.now(), id);
    }
    res.json({ ok: true });
  });

  // ==================== HIGHLIGHTS & CONVERSION ====================
  router.get('/reading/highlights', (req, res) => {
    const bookId = req.query.bookId ? Number(req.query.bookId) : null;
    const axisId = req.query.axisId ? Number(req.query.axisId) : null;
    let sql = `SELECT bh.*, b.title as book_title, b.author as book_author
               FROM book_highlights bh
               JOIN books b ON b.id = bh.book_id
               WHERE bh.deleted_at IS NULL AND b.deleted_at IS NULL`;
    const params: unknown[] = [];
    if (bookId) {
      sql += ' AND bh.book_id = ?';
      params.push(bookId);
    }
    sql += ' ORDER BY bh.created_at DESC, bh.id DESC';
    let list = (db.prepare(sql).all(...params) as Array<Record<string, unknown>>).map((r) => hydrateHighlightRow(db, r));
    if (axisId) {
      list = list.filter((h) => h.axis_id === axisId);
    }
    res.json(list);
  });

  router.post('/reading/highlights', (req, res) => {
    const schema = z.object({
      book_id: z.coerce.number().int().positive(),
      page: z.coerce.number().int().min(1).nullable().optional(),
      chapter: z.string().max(120).nullable().optional(),
      quote: z.string().trim().min(3, 'Informe a citação ou trecho').max(1500),
      note: z.string().max(1000).nullable().optional(),
      tags: z.array(z.string()).default([]),
      axis_id: z.coerce.number().int().nullable().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION', message: parsed.error.issues[0]?.message || 'Destaque inválido' } });
      return;
    }
    const d = parsed.data;
    const now = Date.now();
    const axesArr = d.axis_id ? [d.axis_id] : [];
    const info = db
      .prepare(
        'INSERT INTO book_highlights (book_id, page, chapter, quote, comment, tags_json, axes_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
      )
      .run(d.book_id, d.page ?? null, d.chapter ?? null, d.quote, d.note ?? null, JSON.stringify(d.tags), JSON.stringify(axesArr), now, now);
    const id = Number(info.lastInsertRowid);
    const row = db
      .prepare('SELECT bh.*, b.title as book_title, b.author as book_author FROM book_highlights bh JOIN books b ON b.id = bh.book_id WHERE bh.id = ?')
      .get(id) as Record<string, unknown>;
    res.status(201).json(hydrateHighlightRow(db, row));
  });

  router.patch('/reading/highlights/:id', (req, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM book_highlights WHERE id = ? AND deleted_at IS NULL').get(id) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Destaque não encontrado' } });
      return;
    }
    const b = req.body || {};
    const axesArr = b.axis_id !== undefined ? (b.axis_id ? [Number(b.axis_id)] : []) : parseJsonArray<number>(existing.axes_json, []);
    const tagsArr = b.tags !== undefined ? b.tags : parseJsonArray<string>(existing.tags_json, []);
    db.prepare(
      'UPDATE book_highlights SET page = CASE WHEN ? = 1 THEN ? ELSE page END, chapter = CASE WHEN ? = 1 THEN ? ELSE chapter END, quote = COALESCE(?, quote), comment = CASE WHEN ? = 1 THEN ? ELSE comment END, tags_json = ?, axes_json = ?, updated_at = ? WHERE id = ?'
    ).run(
      b.page !== undefined ? 1 : 0, b.page ?? null,
      b.chapter !== undefined ? 1 : 0, b.chapter ?? null,
      b.quote ?? null,
      b.note !== undefined ? 1 : 0, b.note ?? null,
      JSON.stringify(tagsArr),
      JSON.stringify(axesArr),
      Date.now(),
      id
    );
    const row = db
      .prepare('SELECT bh.*, b.title as book_title, b.author as book_author FROM book_highlights bh JOIN books b ON b.id = bh.book_id WHERE bh.id = ?')
      .get(id) as Record<string, unknown>;
    res.json(hydrateHighlightRow(db, row));
  });

  router.delete('/reading/highlights/:id', (req, res) => {
    const id = Number(req.params.id);
    db.prepare('UPDATE book_highlights SET deleted_at = ?, updated_at = ? WHERE id = ?').run(Date.now(), Date.now(), id);
    res.json({ ok: true });
  });

  router.post('/reading/highlights/:id/to-repertoire', (req, res) => {
    const id = Number(req.params.id);
    const row = db
      .prepare('SELECT bh.*, b.title as book_title, b.author as book_author FROM book_highlights bh JOIN books b ON b.id = bh.book_id WHERE bh.id = ? AND bh.deleted_at IS NULL')
      .get(id) as Record<string, unknown> | undefined;
    if (!row) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Destaque não encontrado' } });
      return;
    }

    const hl = hydrateHighlightRow(db, row);
    if (hl.repertoire_id) {
      const existingRep = db
        .prepare('SELECT r.*, a.name as axis_name, a.color as axis_color, b.title as book_title FROM repertoires r LEFT JOIN axes a ON a.id = r.axis_id LEFT JOIN books b ON b.id = r.book_id WHERE r.id = ? AND r.deleted_at IS NULL')
        .get(hl.repertoire_id) as Record<string, unknown> | undefined;
      if (existingRep) {
        res.json({ repertoire: hydrateRepertoireRow(existingRep), alreadyExisted: true });
        return;
      }
    }

    const axes = getAllActiveAxes(db);
    let axisId: number | null = req.body?.axis_id ? Number(req.body.axis_id) : hl.axis_id;
    if (!axisId) {
      const cls = classifyEssayAxisDeterministic(`${hl.quote} ${hl.note ?? ''} ${hl.book_title ?? ''}`, hl.tags, axes);
      axisId = cls.axisId ?? axes[0]?.id ?? null;
    }

    const now = Date.now();
    const todayIso = computeStudyDay(now, getRollover());
    const repTitle =
      typeof req.body?.title === 'string' && req.body.title.trim()
        ? req.body.title.trim()
        : `${hl.book_title ?? 'Leitura'}${hl.chapter ? ` — ${hl.chapter}` : ''}${hl.page ? ` (p. ${hl.page})` : ''}`;

    const tx = db.transaction(() => {
      const info = db
        .prepare(
          `INSERT INTO repertoires (
            title, author_or_source, category, quote_or_summary, usage_hint, axis_id, book_id, highlight_id,
            tags_json, review_interval_days, next_review_date, review_count, created_at, updated_at
          ) VALUES (?, ?, 'livro', ?, ?, ?, ?, ?, ?, 1, ?, 0, ?, ?)`
        )
        .run(
          repTitle,
          hl.book_author || hl.book_title || 'Obra literária',
          hl.quote,
          hl.note || 'Trecho extraído da leitura para fundamentação argumentativa.',
          axisId,
          hl.book_id,
          hl.id,
          JSON.stringify(hl.tags),
          todayIso,
          now,
          now
        );
      const repId = Number(info.lastInsertRowid);
      db.prepare('UPDATE book_highlights SET repertoire_id = ?, updated_at = ? WHERE id = ?').run(repId, now, hl.id);
      logActivity(db, 'repertoire', repId, 'create', `Repertório criado a partir de destaque em "${hl.book_title}"`);
      return repId;
    });
    const repId = tx();
    const repRow = db
      .prepare('SELECT r.*, a.name as axis_name, a.color as axis_color, b.title as book_title FROM repertoires r LEFT JOIN axes a ON a.id = r.axis_id LEFT JOIN books b ON b.id = r.book_id WHERE r.id = ?')
      .get(repId) as Record<string, unknown>;
    res.status(201).json({ repertoire: hydrateRepertoireRow(repRow), alreadyExisted: false });
  });

  router.get('/stats/reading', (req, res) => {
    const todayIso = computeStudyDay(Date.now(), getRollover());
    const daysBack = Math.min(365, Math.max(7, Number(req.query.days) || 90));
    res.json(buildReadingStatsData(db, todayIso, daysBack));
  });

  // ==================== AXES & AXIS TOPICS ====================
  router.get('/axes', (_req, res) => {
    res.json(getAllActiveAxes(db));
  });

  router.post('/axes', (req, res) => {
    const schema = z.object({
      name: z.string().trim().min(2, 'Informe o nome do eixo').max(100),
      color: z.string().regex(/^#[0-9A-Fa-f]{6}$/).default('#FF7A1F'),
      description: z.string().max(400).nullable().optional(),
      keywords: z.array(z.string()).default([]),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION', message: parsed.error.issues[0]?.message || 'Eixo inválido' } });
      return;
    }
    const d = parsed.data;
    const slug = d.name
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '');
    const maxPos = Number((db.prepare('SELECT COALESCE(MAX(position), -1) as m FROM axes').get() as { m: number }).m);
    const now = Date.now();
    const info = db
      .prepare(
        'INSERT INTO axes (name, slug, color, description, keywords_json, is_system, position, archived, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 0, ?, 0, ?, ?)'
      )
      .run(d.name, slug || `eixo-${now}`, d.color, d.description ?? null, JSON.stringify(d.keywords), maxPos + 1, now, now);
    const id = Number(info.lastInsertRowid);
    logActivity(db, 'axis', id, 'create', `Eixo temático "${d.name}" criado`);
    const created = getAllActiveAxes(db).find((a) => a.id === id);
    res.status(201).json(created);
  });

  router.patch('/axes/:id', (req, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM axes WHERE id = ? AND deleted_at IS NULL').get(id) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Eixo não encontrado' } });
      return;
    }
    const b = req.body || {};
    const kws = b.keywords !== undefined ? b.keywords : parseJsonArray<string>(existing.keywords_json, []);
    db.prepare(
      'UPDATE axes SET name = COALESCE(?, name), color = COALESCE(?, color), description = CASE WHEN ? = 1 THEN ? ELSE description END, keywords_json = ?, updated_at = ? WHERE id = ?'
    ).run(
      b.name ?? null,
      b.color ?? null,
      b.description !== undefined ? 1 : 0, b.description ?? null,
      JSON.stringify(kws),
      Date.now(),
      id
    );
    const updated = getAllActiveAxes(db).find((a) => a.id === id);
    res.json(updated);
  });

  router.delete('/axes/:id', (req, res) => {
    const id = Number(req.params.id);
    const now = Date.now();
    db.prepare('UPDATE axes SET deleted_at = ?, updated_at = ? WHERE id = ?').run(now, now, id);
    logActivity(db, 'axis', id, 'delete', `Eixo #${id} movido para a lixeira`);
    res.json({ ok: true });
  });

  router.post('/axis-topics', (req, res) => {
    const schema = z.object({
      axis_id: z.coerce.number().int().positive(),
      title: z.string().trim().min(3).max(200),
      board_hint: z.string().max(40).nullable().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION', message: 'Subtópico inválido' } });
      return;
    }
    const now = Date.now();
    const info = db
      .prepare('INSERT INTO axis_topics (axis_id, title, board_hint, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
      .run(parsed.data.axis_id, parsed.data.title, parsed.data.board_hint ?? null, now, now);
    res.status(201).json(db.prepare('SELECT id, axis_id, title, board_hint, created_at FROM axis_topics WHERE id = ?').get(Number(info.lastInsertRowid)));
  });

  router.delete('/axis-topics/:id', (req, res) => {
    const id = Number(req.params.id);
    db.prepare('UPDATE axis_topics SET deleted_at = ?, updated_at = ? WHERE id = ?').run(Date.now(), Date.now(), id);
    res.json({ ok: true });
  });

  // ==================== REPERTOIRES CRUD, SRS TRAINING & ESSAY LINKS ====================
  const selectRepertoireById = (id: number) => {
    const row = db
      .prepare(
        `SELECT r.*, a.name as axis_name, a.color as axis_color, b.title as book_title,
                (SELECT COUNT(*) FROM essay_repertoires er WHERE er.repertoire_id = r.id) as usage_count
         FROM repertoires r
         LEFT JOIN axes a ON a.id = r.axis_id
         LEFT JOIN books b ON b.id = r.book_id
         WHERE r.id = ? AND r.deleted_at IS NULL`
      )
      .get(id) as Record<string, unknown> | undefined;
    return row ? hydrateRepertoireRow(row) : null;
  };

  router.get('/repertoires', (req, res) => {
    const axisId = req.query.axisId ? Number(req.query.axisId) : null;
    const category = req.query.category ? String(req.query.category) : null;
    const bookId = req.query.bookId ? Number(req.query.bookId) : null;
    const q = req.query.q ? String(req.query.q).trim() : '';

    let sql = `SELECT r.*, a.name as axis_name, a.color as axis_color, b.title as book_title,
                      (SELECT COUNT(*) FROM essay_repertoires er WHERE er.repertoire_id = r.id) as usage_count
               FROM repertoires r
               LEFT JOIN axes a ON a.id = r.axis_id
               LEFT JOIN books b ON b.id = r.book_id
               WHERE r.deleted_at IS NULL`;
    const params: unknown[] = [];
    if (axisId) {
      sql += ' AND r.axis_id = ?';
      params.push(axisId);
    }
    if (category) {
      sql += ' AND r.category = ?';
      params.push(category);
    }
    if (bookId) {
      sql += ' AND r.book_id = ?';
      params.push(bookId);
    }
    if (q) {
      sql += ' AND (r.title LIKE ? OR r.author_or_source LIKE ? OR r.quote_or_summary LIKE ? OR r.tags_json LIKE ?)';
      const like = `%${q}%`;
      params.push(like, like, like, like);
    }
    sql += ' ORDER BY r.updated_at DESC, r.id DESC';
    const rows = db.prepare(sql).all(...params) as Array<Record<string, unknown>>;
    res.json(rows.map(hydrateRepertoireRow));
  });

  router.post('/repertoires', (req, res) => {
    const schema = z.object({
      title: z.string().trim().min(2, 'Informe o título do repertório').max(180),
      author_source: z.string().max(140).nullable().optional(),
      author_or_source: z.string().max(140).nullable().optional(),
      category: z
        .enum(['livro', 'filosofo', 'sociologo', 'constituicao', 'filme_serie', 'dado_estatistico', 'fato_historico', 'arte_musica', 'citacao', 'outro'])
        .default('livro'),
      summary: z.string().max(2000).optional(),
      quote_or_summary: z.string().max(2000).optional(),
      how_to_apply: z.string().max(1000).nullable().optional(),
      usage_hint: z.string().max(1000).nullable().optional(),
      axis_id: z.coerce.number().int().nullable().optional(),
      book_id: z.coerce.number().int().nullable().optional(),
      highlight_id: z.coerce.number().int().nullable().optional(),
      tags: z.array(z.string()).default([]),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION', message: parsed.error.issues[0]?.message || 'Repertório inválido' } });
      return;
    }
    const d = parsed.data;
    const summaryText = (d.summary ?? d.quote_or_summary ?? '').trim();
    if (!summaryText) {
      res.status(400).json({ error: { code: 'VALIDATION', message: 'Informe a tese ou citação do repertório.' } });
      return;
    }

    const now = Date.now();
    const todayIso = computeStudyDay(now, getRollover());
    const axes = getAllActiveAxes(db);
    const axisId = d.axis_id ?? classifyEssayAxisDeterministic(`${d.title} ${summaryText}`, d.tags, axes).axisId ?? axes[0]?.id ?? null;

    const info = db
      .prepare(
        `INSERT INTO repertoires (
          title, author_or_source, category, quote_or_summary, usage_hint, axis_id, book_id, highlight_id,
          tags_json, review_interval_days, next_review_date, review_count, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, 0, ?, ?)`
      )
      .run(
        d.title,
        d.author_source ?? d.author_or_source ?? null,
        d.category,
        summaryText,
        d.how_to_apply ?? d.usage_hint ?? null,
        axisId,
        d.book_id ?? null,
        d.highlight_id ?? null,
        JSON.stringify(d.tags),
        todayIso,
        now,
        now
      );
    const id = Number(info.lastInsertRowid);
    logActivity(db, 'repertoire', id, 'create', `Repertório "${d.title}" adicionado`);
    res.status(201).json(selectRepertoireById(id));
  });

  router.patch('/repertoires/:id', (req, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM repertoires WHERE id = ? AND deleted_at IS NULL').get(id) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Repertório não encontrado' } });
      return;
    }
    const b = req.body || {};
    const authorVal = b.author_source !== undefined ? b.author_source : b.author_or_source;
    const summaryVal = b.summary !== undefined ? b.summary : b.quote_or_summary;
    const applyVal = b.how_to_apply !== undefined ? b.how_to_apply : b.usage_hint;
    const tagsArr = b.tags !== undefined ? b.tags : parseJsonArray<string>(existing.tags_json, []);

    db.prepare(
      `UPDATE repertoires SET
        title = COALESCE(?, title),
        author_or_source = CASE WHEN ? = 1 THEN ? ELSE author_or_source END,
        category = COALESCE(?, category),
        quote_or_summary = COALESCE(?, quote_or_summary),
        usage_hint = CASE WHEN ? = 1 THEN ? ELSE usage_hint END,
        axis_id = CASE WHEN ? = 1 THEN ? ELSE axis_id END,
        book_id = CASE WHEN ? = 1 THEN ? ELSE book_id END,
        tags_json = ?,
        updated_at = ?
       WHERE id = ?`
    ).run(
      b.title ?? null,
      authorVal !== undefined ? 1 : 0, authorVal ?? null,
      b.category ?? null,
      summaryVal ?? null,
      applyVal !== undefined ? 1 : 0, applyVal ?? null,
      b.axis_id !== undefined ? 1 : 0, b.axis_id ?? null,
      b.book_id !== undefined ? 1 : 0, b.book_id ?? null,
      JSON.stringify(tagsArr),
      Date.now(),
      id
    );
    res.json(selectRepertoireById(id));
  });

  router.delete('/repertoires/:id', (req, res) => {
    const id = Number(req.params.id);
    db.prepare('UPDATE repertoires SET deleted_at = ?, updated_at = ? WHERE id = ?').run(Date.now(), Date.now(), id);
    logActivity(db, 'repertoire', id, 'delete', `Repertório #${id} movido para a lixeira`);
    res.json({ ok: true });
  });

  router.post('/repertoires/:id/review', (req, res) => {
    const id = Number(req.params.id);
    const existing = db
      .prepare('SELECT id, review_interval_days, review_count, ease_factor, repetitions, lapses FROM repertoires WHERE id = ? AND deleted_at IS NULL')
      .get(id) as
      | {
          id: number;
          review_interval_days: number;
          review_count: number;
          ease_factor: number | null;
          repetitions: number | null;
          lapses: number | null;
        }
      | undefined;
    if (!existing) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Repertório não encontrado' } });
      return;
    }

    const rating = mapQualityToSrsRating(req.body?.rating ?? req.body?.quality ?? 'good');
    const now = Date.now();
    const todayIso = computeStudyDay(now, getRollover());
    const next = computeSm2Next(
      {
        easeFactor: Number(existing.ease_factor ?? DEFAULT_EASE_FACTOR),
        intervalDays: Number(existing.review_interval_days ?? 0),
        repetitions: Number(existing.repetitions ?? existing.review_count ?? 0),
        lapses: Number(existing.lapses ?? 0),
      },
      rating,
      todayIso
    );
    const legacyRecallQuality = rating === 1 ? 1 : rating === 2 ? 2 : rating === 3 ? 3 : 5;

    db.prepare(
      `UPDATE repertoires
       SET ease_factor = ?,
           repetitions = ?,
           lapses = ?,
           review_interval_days = ?,
           next_review_date = ?,
           last_reviewed_at = ?,
           review_count = review_count + 1,
           updated_at = ?
       WHERE id = ?`
    ).run(
      next.easeFactor,
      next.repetitions,
      next.lapses,
      next.intervalDays,
      next.nextReviewDate,
      now,
      now,
      id
    );
    db.prepare(
      'INSERT INTO repertoire_reviews (repertoire_id, reviewed_at, recall_quality, next_interval_days) VALUES (?, ?, ?, ?)'
    ).run(id, now, legacyRecallQuality, next.intervalDays);

    res.json(selectRepertoireById(id));
  });

  router.post('/repertoires/suggest', (req, res) => {
    const theme = String(req.body?.theme || '');
    const tags = Array.isArray(req.body?.tags) ? req.body.tags.map(String) : [];
    const axes = getAllActiveAxes(db);
    const cls = classifyEssayAxisDeterministic(theme, tags, axes);
    const axisId = req.body?.axis_id ? Number(req.body.axis_id) : cls.axisId;
    const limit = Math.min(20, Math.max(1, Number(req.body?.limit) || 6));

    const rows = db
      .prepare(
        `SELECT r.*, a.name as axis_name, a.color as axis_color, b.title as book_title,
                (SELECT COUNT(*) FROM essay_repertoires er WHERE er.repertoire_id = r.id) as usage_count
         FROM repertoires r
         LEFT JOIN axes a ON a.id = r.axis_id
         LEFT JOIN books b ON b.id = r.book_id
         WHERE r.deleted_at IS NULL`
      )
      .all() as Array<Record<string, unknown>>;
    const allReps = rows.map(hydrateRepertoireRow);
    const suggestions = suggestRepertoiresForEssay(theme, axisId, allReps, tags, limit);

    res.json({
      detectedAxisId: axisId,
      detectedAxisName: axes.find((a) => a.id === axisId)?.name ?? null,
      confidence: cls.confidence,
      matchedKeywords: cls.matchedKeywords,
      suggestions,
    });
  });

  router.post('/essays/:id/repertoires', (req, res) => {
    const essayId = Number(req.params.id);
    const essayExists = db.prepare('SELECT id FROM essays WHERE id = ? AND deleted_at IS NULL').get(essayId);
    if (!essayExists) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Redação não encontrada' } });
      return;
    }

    const schema = z.object({
      items: z.array(
        z.object({
          repertoire_id: z.coerce.number().int().positive(),
          role: z.enum(['intro', 'd1', 'd2', 'conclusao']).default('d1'),
        })
      ),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION', message: 'Lista de repertórios inválida' } });
      return;
    }
    const now = Date.now();
    const tx = db.transaction(() => {
      db.prepare('DELETE FROM essay_repertoires WHERE essay_id = ?').run(essayId);
      const ins = db.prepare(
        'INSERT OR IGNORE INTO essay_repertoires (essay_id, repertoire_id, role, created_at) VALUES (?, ?, ?, ?)'
      );
      for (const item of parsed.data.items) {
        ins.run(essayId, item.repertoire_id, item.role, now);
      }
      db.prepare('UPDATE essays SET updated_at = ? WHERE id = ?').run(now, essayId);
    });
    tx();

    const linked = db
      .prepare(
        `SELECT er.rowid as id, er.essay_id, er.repertoire_id, er.role, er.created_at,
                r.title, r.author_or_source as author_source, r.category, r.axis_id, a.name as axis_name
         FROM essay_repertoires er
         JOIN repertoires r ON r.id = er.repertoire_id
         LEFT JOIN axes a ON a.id = r.axis_id
         WHERE er.essay_id = ?`
      )
      .all(essayId);
    res.json(linked);
  });

  router.post('/essays/auto-classify', (req, res) => {
    const onlyMissing = req.body?.onlyMissing !== false;
    const axes = getAllActiveAxes(db);
    const essays = db
      .prepare('SELECT id, theme, tags, axis_id FROM essays WHERE deleted_at IS NULL')
      .all() as Array<{ id: number; theme: string; tags: string; axis_id: number | null }>;

    let updated = 0;
    const now = Date.now();
    const upd = db.prepare('UPDATE essays SET axis_id = ?, updated_at = ? WHERE id = ?');
    const tx = db.transaction(() => {
      for (const e of essays) {
        if (onlyMissing && e.axis_id) continue;
        const tags = parseJsonArray<string>(e.tags, []);
        const cls = classifyEssayAxisDeterministic(e.theme, tags, axes);
        if (cls.axisId && cls.axisId !== e.axis_id) {
          upd.run(cls.axisId, now, e.id);
          updated++;
        }
      }
    });
    tx();
    res.json({ ok: true, updated });
  });

  router.get('/stats/essays-by-axis', (_req, res) => {
    res.json(buildEssaysByAxisStats(db));
  });
}

export function buildEssaysByAxisStats(db: DbLike) {
  const axes = getAllActiveAxes(db);
  const essays = db
    .prepare(
      `SELECT id, theme, exam_board, max_score, total, c2, c3, status, done_date, axis_id
       FROM essays WHERE deleted_at IS NULL ORDER BY done_date DESC`
    )
    .all() as Array<{
    id: number;
    theme: string;
    exam_board: string;
    max_score: number;
    total: number | null;
    c2: number | null;
    c3: number | null;
    status: string;
    done_date: string;
    axis_id: number | null;
  }>;

  const repCounts = db
    .prepare('SELECT axis_id, COUNT(*) as c FROM repertoires WHERE deleted_at IS NULL GROUP BY axis_id')
    .all() as Array<{ axis_id: number; c: number }>;
  const repCountMap = new Map(repCounts.map((r) => [r.axis_id, Number(r.c)]));

  const byAxis = axes.map((ax) => {
    const list = essays.filter((e) => e.axis_id === ax.id);
    const graded = list.filter((e) => (e.status === 'graded' || e.status === 'zero') && typeof e.total === 'number');
    const pcts = graded.map((e) => ((Number(e.total) / Math.max(1, Number(e.max_score || 1000))) * 100));
    const enemOnly = graded.filter((e) => !e.exam_board || e.exam_board === 'ENEM');
    const c2Vals = enemOnly.map((e) => e.c2).filter((v): v is number => typeof v === 'number');
    return {
      axis_id: ax.id,
      name: ax.name,
      color: ax.color,
      essaysCount: list.length,
      gradedCount: graded.length,
      repertoiresCount: repCountMap.get(ax.id) ?? 0,
      avgNormalizedPct: pcts.length > 0 ? Math.round((pcts.reduce((a, b) => a + b, 0) / pcts.length) * 10) / 10 : null,
      avgEnemTotal: enemOnly.length > 0 ? Math.round(enemOnly.reduce((a, b) => a + Number(b.total ?? 0), 0) / enemOnly.length) : null,
      avgC2: c2Vals.length > 0 ? Math.round(c2Vals.reduce((a, b) => a + b, 0) / c2Vals.length) : null,
      lastDoneDate: list[0]?.done_date ?? null,
    };
  });

  const links = db
    .prepare('SELECT essay_id, COUNT(*) as c FROM essay_repertoires GROUP BY essay_id')
    .all() as Array<{ essay_id: number; c: number }>;
  const linkCountMap = new Map(links.map((l) => [l.essay_id, Number(l.c)]));
  const enemGraded = essays.filter((e) => (!e.exam_board || e.exam_board === 'ENEM') && e.status === 'graded' && typeof e.c2 === 'number');
  const withRepC2 = enemGraded.filter((e) => (linkCountMap.get(e.id) ?? 0) > 0).map((e) => Number(e.c2));
  const withoutRepC2 = enemGraded.filter((e) => (linkCountMap.get(e.id) ?? 0) === 0).map((e) => Number(e.c2));
  const avgWithRepC2 = withRepC2.length > 0 ? Math.round(withRepC2.reduce((a, b) => a + b, 0) / withRepC2.length) : null;
  const avgWithoutRepC2 = withoutRepC2.length > 0 ? Math.round(withoutRepC2.reduce((a, b) => a + b, 0) / withoutRepC2.length) : null;

  return {
    byAxis,
    unclassifiedCount: essays.filter((e) => !e.axis_id).length,
    c2Impact: {
      withRepCount: withRepC2.length,
      withoutRepCount: withoutRepC2.length,
      avgWithRepC2,
      avgWithoutRepC2,
      deltaC2: avgWithRepC2 !== null && avgWithoutRepC2 !== null ? avgWithRepC2 - avgWithoutRepC2 : null,
    },
  };
}
