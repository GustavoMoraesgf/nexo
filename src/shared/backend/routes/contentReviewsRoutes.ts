import { z } from 'zod';
import { addDaysISO, computeStudyDay } from '../../rules.ts';
import {
  computeContentRetrievability,
  computeContentSrsNext,
  previewContentReviewCalculation,
  suggestScheduleSlotForReview,
} from '../../contentSrs.ts';
import { daysBetweenIso, DEFAULT_EASE_FACTOR } from '../../srs.ts';
import { ALL_SYLLABUS_TOPICS } from '../../syllabusData.ts';
import {
  DEFAULT_WEEKLY_TIME_SLOTS,
  WEEKLY_DAYS_META,
  getDayOfWeekMonSun,
  getMondayOfWeekISO,
  normalizeAndSortTimeSlots,
} from '../../weeklySchedule.ts';
import type {
  ContentFeeling,
  ContentReviewFile,
  ContentReviewItem,
  ContentReviewLog,
  ContentReviewsOverviewPayload,
  ContentReviewStatus,
  WeeklyScheduleEntry,
  WeeklyScheduleTemplate,
  WeeklyTimeSlotRow,
} from '../../types.ts';
import { getSettingValue } from '../backup.ts';
import { logActivity } from '../schema.ts';
import { detectMagicMime } from '../sha256.ts';
import type { AppRouterLike, BackendPlatform, DbLike } from '../types.ts';
import { ensureWeekMaterialized } from './weeklyScheduleRoutes.ts';

const TOPIC_BY_KEY = new Map(ALL_SYLLABUS_TOPICS.map((t) => [t.key, t]));

const FEELING_ENUM = z.enum(['muito_dificil', 'dificil', 'bom', 'facil', 'dominado']);
const STATUS_ENUM = z.enum(['ativo', 'pausado', 'concluido']);

function getWeeklyTimeSlots(db: DbLike): WeeklyTimeSlotRow[] {
  const stored = getSettingValue<WeeklyTimeSlotRow[] | null>(db, 'weeklyScheduleTimeSlots', null);
  return Array.isArray(stored) ? normalizeAndSortTimeSlots(stored) : DEFAULT_WEEKLY_TIME_SLOTS;
}

function getActiveWeeklyTemplates(db: DbLike): WeeklyScheduleTemplate[] {
  const rows = db
    .prepare(
      `SELECT t.*, s.name as subject_name, s.color as subject_color
       FROM weekly_schedule_templates t
       LEFT JOIN subjects s ON s.id = t.subject_id
       WHERE t.deleted_at IS NULL AND COALESCE(t.active, 1) = 1
       ORDER BY t.day_of_week ASC, t.start_time ASC, t.id ASC`
    )
    .all() as Array<Record<string, unknown>>;

  return rows.map((row) => ({
    id: Number(row.id),
    title: String(row.title ?? ''),
    block_type: String(row.block_type || 'study'),
    day_of_week: Number(row.day_of_week ?? 1),
    start_time: String(row.start_time ?? '08:00'),
    end_time: String(row.end_time ?? '09:00'),
    subject_id: row.subject_id !== null && row.subject_id !== undefined ? Number(row.subject_id) : null,
    subject_name: row.subject_name ? String(row.subject_name) : null,
    subject_color: row.subject_color ? String(row.subject_color) : null,
    syllabus_key: row.syllabus_key ? String(row.syllabus_key) : null,
    color: String(row.color || row.subject_color || '#EA6A12'),
    notes: row.notes ? String(row.notes) : null,
    priority: (row.priority ? String(row.priority) : 'normal') as WeeklyScheduleTemplate['priority'],
    active: Number(row.active ?? 1),
    deleted_at: null,
    created_at: Number(row.created_at ?? 0),
    updated_at: Number(row.updated_at ?? 0),
  }));
}

function getWeekEntriesMap(db: DbLike, weekStarts: string[]): Map<string, WeeklyScheduleEntry[]> {
  const map = new Map<string, WeeklyScheduleEntry[]>();
  for (const ws of weekStarts) {
    const { entries } = ensureWeekMaterialized(db, ws);
    map.set(ws, entries);
  }
  return map;
}

function isSafeExternalUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function registerContentReviewsRoutes(
  router: AppRouterLike,
  db: DbLike,
  platform: BackendPlatform
): void {
  const getRollover = () => getSettingValue(db, 'rolloverHour', 5);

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

  const hydrateItem = (row: Record<string, unknown>, todayIso: string): ContentReviewItem => {
    const id = Number(row.id);
    const sylKey = row.syllabus_key ? String(row.syllabus_key) : null;
    const topic = sylKey ? TOPIC_BY_KEY.get(sylKey) ?? null : null;
    const lastReviewedDate = String(row.last_reviewed_date || todayIso);
    const nextReviewDate = String(row.next_review_date || todayIso);
    const stabilityDays = Number(row.stability_days ?? 1);
    const elapsedDays = Math.max(0, daysBetweenIso(lastReviewedDate, todayIso));
    const retrievabilityPct = computeContentRetrievability(elapsedDays, stabilityDays);

    const status = String(row.status || 'ativo') as ContentReviewStatus;
    const diffFromDue = daysBetweenIso(nextReviewDate, todayIso); // >0 => overdue, 0 => today, <0 => future
    const isDue = status === 'ativo' && diffFromDue >= 0;
    const isDueToday = status === 'ativo' && diffFromDue === 0;
    const isOverdue = status === 'ativo' && diffFromDue > 0;

    const files = db
      .prepare('SELECT * FROM content_review_files WHERE content_review_id = ? ORDER BY created_at DESC, id DESC')
      .all(id) as ContentReviewFile[];

    const recentLogs = db
      .prepare('SELECT * FROM content_review_logs WHERE content_review_id = ? ORDER BY reviewed_at DESC, id DESC LIMIT 12')
      .all(id) as ContentReviewLog[];

    const logsCountRow = db
      .prepare('SELECT COUNT(*) as c FROM content_review_logs WHERE content_review_id = ?')
      .get(id) as { c: number } | undefined;

    return {
      id,
      title: String(row.title ?? ''),
      subject_id: row.subject_id !== null && row.subject_id !== undefined ? Number(row.subject_id) : null,
      subject_name: row.subject_name ? String(row.subject_name) : null,
      subject_color: row.subject_color ? String(row.subject_color) : null,
      syllabus_key: sylKey,
      topic_title: topic?.title ?? null,
      topic_discipline: topic?.discipline ?? null,
      topic_incidence_label: topic?.incidenceLabel ?? null,
      topic_percent: topic?.percent ?? null,
      board: row.board ? String(row.board) : topic?.board ?? null,
      area: row.area ? String(row.area) : topic?.area ?? null,
      last_total_questions: Number(row.last_total_questions ?? 0),
      last_correct_questions: Number(row.last_correct_questions ?? 0),
      last_wrong_questions: Number(row.last_wrong_questions ?? 0),
      last_accuracy_pct: Number(row.last_accuracy_pct ?? 0),
      last_feeling: String(row.last_feeling || 'bom') as ContentFeeling,
      notes: row.notes ? String(row.notes) : null,
      ease_factor: Number(row.ease_factor ?? DEFAULT_EASE_FACTOR),
      difficulty_score: Number(row.difficulty_score ?? 5),
      stability_days: stabilityDays,
      interval_days: Number(row.interval_days ?? 1),
      repetitions: Number(row.repetitions ?? 0),
      lapses: Number(row.lapses ?? 0),
      last_reviewed_date: lastReviewedDate,
      next_review_date: nextReviewDate,
      sync_schedule: Number(row.sync_schedule ?? 0),
      linked_schedule_entry_id:
        row.linked_schedule_entry_id !== null && row.linked_schedule_entry_id !== undefined
          ? Number(row.linked_schedule_entry_id)
          : null,
      linked_schedule_date: row.linked_schedule_date ? String(row.linked_schedule_date) : null,
      linked_schedule_time:
        row.linked_schedule_start && row.linked_schedule_end
          ? `${String(row.linked_schedule_start)}–${String(row.linked_schedule_end)}`
          : null,
      status,
      retrievability_pct: retrievabilityPct,
      overdue_days: isOverdue ? diffFromDue : 0,
      is_due: isDue,
      is_due_today: isDueToday,
      is_overdue: isOverdue,
      last_algorithm_reason: row.last_algorithm_reason ? String(row.last_algorithm_reason) : null,
      files: files.map((f) => ({
        ...f,
        id: Number(f.id),
        content_review_id: Number(f.content_review_id),
        size: Number(f.size ?? 0),
        created_at: Number(f.created_at ?? 0),
        external_url: f.external_url ? String(f.external_url) : null,
      })),
      logs_count: Number(logsCountRow?.c ?? recentLogs.length),
      recent_logs: recentLogs.map((l) => ({
        ...l,
        id: Number(l.id),
        content_review_id: Number(l.content_review_id),
        total_questions: Number(l.total_questions),
        correct_questions: Number(l.correct_questions),
        wrong_questions: Number(l.wrong_questions),
        accuracy_pct: Number(l.accuracy_pct),
        ease_before: Number(l.ease_before),
        ease_after: Number(l.ease_after),
        stability_before: Number(l.stability_before),
        stability_after: Number(l.stability_after),
        interval_before: Number(l.interval_before),
        interval_after: Number(l.interval_after),
        reviewed_at: Number(l.reviewed_at),
      })),
      deleted_at: row.deleted_at !== null && row.deleted_at !== undefined ? Number(row.deleted_at) : null,
      created_at: Number(row.created_at ?? 0),
      updated_at: Number(row.updated_at ?? 0),
    };
  };

  const selectItemById = (id: number, todayIso: string): ContentReviewItem | null => {
    const row = db
      .prepare(
        `SELECT cr.*,
                s.name as subject_name,
                s.color as subject_color,
                wse.entry_date as linked_schedule_date,
                wse.start_time as linked_schedule_start,
                wse.end_time as linked_schedule_end
         FROM content_reviews cr
         LEFT JOIN subjects s ON s.id = cr.subject_id
         LEFT JOIN weekly_schedule_entries wse ON wse.id = cr.linked_schedule_entry_id AND wse.deleted_at IS NULL
         WHERE cr.id = ? AND cr.deleted_at IS NULL`
      )
      .get(id) as Record<string, unknown> | undefined;
    return row ? hydrateItem(row, todayIso) : null;
  };

  const upsertLinkedScheduleEntry = (opts: {
    contentReviewId: number;
    title: string;
    subjectId: number | null;
    syllabusKey: string | null;
    existingEntryId: number | null;
    targetDate: string;
    startTime: string;
    endTime: string;
    priority: 'low' | 'normal' | 'high';
    reason: string;
  }): number | null => {
    const now = Date.now();
    const weekStart = getMondayOfWeekISO(opts.targetDate);
    const dayOfWeek = getDayOfWeekMonSun(opts.targetDate);
    ensureWeekMaterialized(db, weekStart);

    const subjectRow = opts.subjectId
      ? (db.prepare('SELECT color FROM subjects WHERE id = ?').get(opts.subjectId) as { color: string } | undefined)
      : undefined;
    const color = subjectRow?.color || '#D97706';
    const blockTitle = opts.title.toLowerCase().startsWith('revis')
      ? opts.title
      : `Revisão: ${opts.title}`;

    // If an existing future/pending linked entry exists, update it; otherwise create a fresh one
    if (opts.existingEntryId) {
      const existing = db
        .prepare('SELECT id FROM weekly_schedule_entries WHERE id = ? AND deleted_at IS NULL')
        .get(opts.existingEntryId) as { id: number } | undefined;
      if (existing) {
        db.prepare(
          `UPDATE weekly_schedule_entries
           SET week_start = ?, entry_date = ?, day_of_week = ?, start_time = ?, end_time = ?,
               title = ?, block_type = 'review', subject_id = ?, syllabus_key = ?, color = ?,
               notes = ?, priority = ?, status = 'pending', updated_at = ?
           WHERE id = ?`
        ).run(
          weekStart,
          opts.targetDate,
          dayOfWeek,
          opts.startTime,
          opts.endTime,
          blockTitle,
          opts.subjectId ?? null,
          opts.syllabusKey ?? null,
          color,
          opts.reason,
          opts.priority,
          now,
          existing.id
        );
        return existing.id;
      }
    }

    const info = db
      .prepare(
        `INSERT INTO weekly_schedule_entries (
          week_start, entry_date, template_id, day_of_week, start_time, end_time,
          title, block_type, subject_id, syllabus_key, color, notes, priority,
          status, created_at, updated_at
        ) VALUES (?, ?, NULL, ?, ?, ?, ?, 'review', ?, ?, ?, ?, ?, 'pending', ?, ?)`
      )
      .run(
        weekStart,
        opts.targetDate,
        dayOfWeek,
        opts.startTime,
        opts.endTime,
        blockTitle,
        opts.subjectId ?? null,
        opts.syllabusKey ?? null,
        color,
        opts.reason,
        opts.priority,
        now,
        now
      );
    return Number(info.lastInsertRowid);
  };

  // ==================== LIST & CALENDAR OVERVIEW ====================
  router.get('/content-reviews', (req, res) => {
    const todayIso = computeStudyDay(Date.now(), getRollover());
    const subjectFilter = req.query.subject_id ? Number(req.query.subject_id) : null;
    const statusFilter = typeof req.query.status === 'string' ? req.query.status : 'all';

    const where: string[] = ['cr.deleted_at IS NULL'];
    const params: unknown[] = [];
    if (subjectFilter && Number.isFinite(subjectFilter)) {
      where.push('cr.subject_id = ?');
      params.push(subjectFilter);
    }
    if (statusFilter === 'ativo' || statusFilter === 'pausado' || statusFilter === 'concluido') {
      where.push('cr.status = ?');
      params.push(statusFilter);
    }

    const rows = db
      .prepare(
        `SELECT cr.*,
                s.name as subject_name,
                s.color as subject_color,
                wse.entry_date as linked_schedule_date,
                wse.start_time as linked_schedule_start,
                wse.end_time as linked_schedule_end
         FROM content_reviews cr
         LEFT JOIN subjects s ON s.id = cr.subject_id
         LEFT JOIN weekly_schedule_entries wse ON wse.id = cr.linked_schedule_entry_id AND wse.deleted_at IS NULL
         WHERE ${where.join(' AND ')}
         ORDER BY cr.next_review_date ASC, cr.last_accuracy_pct ASC, cr.id DESC`
      )
      .all(...params) as Array<Record<string, unknown>>;

    const items = rows.map((r) => hydrateItem(r, todayIso));
    const activeItems = items.filter((i) => i.status === 'ativo');

    const dueQueue = activeItems
      .filter((i) => i.is_due)
      .sort((a, b) => {
        if (b.overdue_days !== a.overdue_days) return b.overdue_days - a.overdue_days;
        if (a.last_accuracy_pct !== b.last_accuracy_pct) return a.last_accuracy_pct - b.last_accuracy_pct;
        return b.difficulty_score - a.difficulty_score;
      });

    const weekEndIso = addDaysISO(todayIso, 6);
    const dueTodayCount = activeItems.filter((i) => i.is_due_today).length;
    const overdueCount = activeItems.filter((i) => i.is_overdue).length;
    const upcoming7dCount = activeItems.filter(
      (i) => i.next_review_date > todayIso && i.next_review_date <= weekEndIso
    ).length;
    const masteredCount = activeItems.filter((i) => i.interval_days >= 21 || i.last_feeling === 'dominado').length;
    const syncedScheduleCount = activeItems.filter((i) => Boolean(i.linked_schedule_entry_id)).length;

    const avgAccuracyPct =
      activeItems.length > 0
        ? Math.round(activeItems.reduce((sum, i) => sum + i.last_accuracy_pct, 0) / activeItems.length)
        : null;
    const avgRetrievabilityPct =
      activeItems.length > 0
        ? Math.round(activeItems.reduce((sum, i) => sum + i.retrievability_pct, 0) / activeItems.length)
        : null;

    // 7-day rolling Week Preview starting todayIso
    const templates = getActiveWeeklyTemplates(db);
    const weekPreview: ContentReviewsOverviewPayload['weekPreview'] = [];
    for (let offset = 0; offset < 7; offset++) {
      const date = addDaysISO(todayIso, offset);
      const dow = getDayOfWeekMonSun(date);
      const dayMeta = WEEKLY_DAYS_META[dow - 1];
      const dayItems = activeItems.filter((i) => {
        if (offset === 0) {
          return i.next_review_date <= todayIso;
        }
        return i.next_review_date === date;
      });
      const dayTemplateSubjects = new Set(
        templates.filter((t) => t.day_of_week === dow && t.subject_id).map((t) => Number(t.subject_id))
      );
      weekPreview.push({
        date,
        dayOfWeek: dow,
        shortLabel: dayMeta?.shortLabel ?? date.slice(8),
        label: offset === 0 ? 'Hoje' : offset === 1 ? 'Amanhã' : (dayMeta?.label ?? date),
        isToday: offset === 0,
        hasScheduleMatchCount: dayItems.filter((i) => i.subject_id && dayTemplateSubjects.has(i.subject_id)).length,
        items: dayItems.map((i) => ({
          id: i.id,
          title: i.title,
          subject_name: i.subject_name,
          subject_color: i.subject_color,
          last_accuracy_pct: i.last_accuracy_pct,
          last_feeling: i.last_feeling,
          synced_schedule: Boolean(i.linked_schedule_entry_id),
          is_overdue: i.is_overdue,
        })),
      });
    }

    // Calendar map for month/range view
    const calendarDays: ContentReviewsOverviewPayload['calendarDays'] = {};
    for (const item of activeItems) {
      const key = item.next_review_date;
      if (!calendarDays[key]) {
        calendarDays[key] = { count: 0, overdueCount: 0, syncedCount: 0, items: [] };
      }
      calendarDays[key].count += 1;
      if (item.is_overdue) calendarDays[key].overdueCount += 1;
      if (item.linked_schedule_entry_id) calendarDays[key].syncedCount += 1;
      calendarDays[key].items.push({
        id: item.id,
        title: item.title,
        subject_name: item.subject_name,
        subject_color: item.subject_color,
        last_accuracy_pct: item.last_accuracy_pct,
        synced_schedule: Boolean(item.linked_schedule_entry_id),
      });
    }

    const payload: ContentReviewsOverviewPayload = {
      todayIso,
      summary: {
        totalActive: activeItems.length,
        dueTodayCount,
        overdueCount,
        upcoming7dCount,
        masteredCount,
        avgAccuracyPct,
        avgRetrievabilityPct,
        syncedScheduleCount,
      },
      dueQueue,
      items,
      weekPreview,
      calendarDays,
    };

    res.json(payload);
  });

  // ==================== LIVE ALGORITHM PREVIEW & SCHEDULE SUGGESTION ====================
  router.post('/content-reviews/preview', (req, res) => {
    const schema = z.object({
      content_review_id: z.number().int().positive().optional(),
      subject_id: z.number().int().positive().nullable().optional(),
      syllabus_key: z.string().nullable().optional(),
      total_questions: z.number().int().min(1).max(1000),
      correct_questions: z.number().int().min(0).max(1000),
      feeling: FEELING_ENUM.default('bom'),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION', message: 'Parâmetros inválidos para simulação.' } });
      return;
    }

    const d = parsed.data;
    const todayIso = computeStudyDay(Date.now(), getRollover());
    const topic = d.syllabus_key ? TOPIC_BY_KEY.get(d.syllabus_key) : undefined;

    let prevState: Record<string, number> | undefined;
    if (d.content_review_id) {
      const existing = db
        .prepare('SELECT ease_factor, difficulty_score, stability_days, interval_days, repetitions, lapses FROM content_reviews WHERE id = ? AND deleted_at IS NULL')
        .get(d.content_review_id) as Record<string, number> | undefined;
      if (existing) prevState = existing;
    }

    const preview = previewContentReviewCalculation({
      totalQuestions: d.total_questions,
      correctQuestions: Math.min(d.total_questions, d.correct_questions),
      feeling: d.feeling,
      todayIso,
      editalPercent: topic?.percent ?? null,
      state: prevState
        ? {
            easeFactor: Number(prevState.ease_factor),
            difficultyScore: Number(prevState.difficulty_score),
            stabilityDays: Number(prevState.stability_days),
            intervalDays: Number(prevState.interval_days),
            repetitions: Number(prevState.repetitions),
            lapses: Number(prevState.lapses),
          }
        : undefined,
    });

    const templates = getActiveWeeklyTemplates(db);
    const weekStart = getMondayOfWeekISO(preview.nextReviewDate);
    const weekEntriesMap = getWeekEntriesMap(db, [weekStart, addDaysISO(weekStart, 7)]);
    const scheduleSuggestion = suggestScheduleSlotForReview({
      todayIso,
      idealDateIso: preview.nextReviewDate,
      intervalDays: preview.intervalDays,
      subjectId: d.subject_id ?? null,
      templates,
      weekEntriesMap,
      timeSlots: getWeeklyTimeSlots(db),
    });

    res.json({ preview, scheduleSuggestion });
  });

  // ==================== CREATE CONTENT REVIEW ====================
  router.post('/content-reviews', (req, res) => {
    const schema = z.object({
      title: z.string().trim().max(160).optional(),
      subject_id: z.number().int().positive().nullable().optional(),
      syllabus_key: z.string().max(120).nullable().optional(),
      board: z.string().max(40).nullable().optional(),
      area: z.string().max(40).nullable().optional(),
      total_questions: z.number().int().min(1, 'Informe pelo menos 1 questão').max(1000),
      correct_questions: z.number().int().min(0).max(1000),
      feeling: FEELING_ENUM.default('bom'),
      notes: z.string().max(3000).nullable().optional(),
      sync_schedule: z.boolean().default(false),
      preferred_schedule_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
      preferred_start_time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).nullable().optional(),
      preferred_end_time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).nullable().optional(),
      external_list_url: z.string().trim().max(500).nullable().optional(),
      external_list_name: z.string().trim().max(140).nullable().optional(),
    });

    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: { code: 'VALIDATION', message: parsed.error.issues[0]?.message || 'Dados inválidos.' },
      });
      return;
    }

    const d = parsed.data;
    const sylKey = d.syllabus_key?.trim() || null;
    const topic = sylKey ? TOPIC_BY_KEY.get(sylKey) ?? null : null;
    const finalTitle = (d.title?.trim() || topic?.title || '').trim();
    if (!finalTitle) {
      res.status(400).json({
        error: { code: 'VALIDATION', message: 'Informe o assunto estudado ou selecione um tópico do edital.' },
      });
      return;
    }

    if (d.external_list_url && !isSafeExternalUrl(d.external_list_url)) {
      res.status(400).json({
        error: { code: 'VALIDATION', message: 'Informe uma URL válida (http:// ou https://) para a lista.' },
      });
      return;
    }

    const now = Date.now();
    const todayIso = computeStudyDay(now, getRollover());
    const totalQ = Math.max(1, d.total_questions);
    const correctQ = Math.max(0, Math.min(totalQ, d.correct_questions));

    const calc = computeContentSrsNext({
      totalQuestions: totalQ,
      correctQuestions: correctQ,
      feeling: d.feeling,
      todayIso,
      editalPercent: topic?.percent ?? null,
      state: null,
    });

    let scheduledDate = calc.nextReviewDate;
    let scheduleSlotStart = d.preferred_start_time ?? '19:00';
    let scheduleSlotEnd = d.preferred_end_time ?? '19:45';

    if (d.sync_schedule) {
      const templates = getActiveWeeklyTemplates(db);
      const idealDate = d.preferred_schedule_date || calc.nextReviewDate;
      const ws = getMondayOfWeekISO(idealDate);
      const weekEntriesMap = getWeekEntriesMap(db, [ws, addDaysISO(ws, 7)]);
      const suggestion = suggestScheduleSlotForReview({
        todayIso,
        idealDateIso: idealDate,
        intervalDays: calc.intervalDays,
        subjectId: d.subject_id ?? null,
        templates,
        weekEntriesMap,
        timeSlots: getWeeklyTimeSlots(db),
      });
      scheduledDate = d.preferred_schedule_date || suggestion.suggestedDate;
      if (!d.preferred_start_time) scheduleSlotStart = suggestion.startTime;
      if (!d.preferred_end_time) scheduleSlotEnd = suggestion.endTime;
    }

    const effectiveInterval = Math.max(1, daysBetweenIso(todayIso, scheduledDate));
    let createdId = 0;

    db.transaction(() => {
      const info = db
        .prepare(
          `INSERT INTO content_reviews (
            title, subject_id, syllabus_key, board, area,
            last_total_questions, last_correct_questions, last_wrong_questions, last_accuracy_pct, last_feeling, notes,
            ease_factor, difficulty_score, stability_days, interval_days, repetitions, lapses,
            last_reviewed_date, next_review_date, sync_schedule, linked_schedule_entry_id, status, last_algorithm_reason,
            created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 'ativo', ?, ?, ?)`
        )
        .run(
          finalTitle,
          d.subject_id ?? null,
          sylKey,
          d.board ?? topic?.board ?? null,
          d.area ?? topic?.area ?? null,
          totalQ,
          correctQ,
          calc.wrongQuestions,
          calc.accuracyPct,
          d.feeling,
          d.notes?.trim() || null,
          calc.easeFactor,
          calc.difficultyScore,
          calc.stabilityDays,
          effectiveInterval,
          calc.repetitions,
          calc.lapses,
          todayIso,
          scheduledDate,
          d.sync_schedule ? 1 : 0,
          calc.algorithmReason,
          now,
          now
        );

      createdId = Number(info.lastInsertRowid);

      db.prepare(
        `INSERT INTO content_review_logs (
          content_review_id, reviewed_date, reviewed_at,
          total_questions, correct_questions, wrong_questions, accuracy_pct, feeling, note,
          ease_before, ease_after, stability_before, stability_after, interval_before, interval_after,
          next_review_date, algorithm_reason
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        createdId,
        todayIso,
        now,
        totalQ,
        correctQ,
        calc.wrongQuestions,
        calc.accuracyPct,
        d.feeling,
        d.notes?.trim() || null,
        DEFAULT_EASE_FACTOR,
        calc.easeFactor,
        0,
        calc.stabilityDays,
        0,
        effectiveInterval,
        scheduledDate,
        calc.algorithmReason
      );

      if (d.external_list_url) {
        db.prepare(
          `INSERT INTO content_review_files (
            content_review_id, kind, path, original_name, mime, size, external_url, created_at
          ) VALUES (?, 'lista', '', ?, 'text/uri-list', 0, ?, ?)`
        ).run(
          createdId,
          d.external_list_name?.trim() || 'Lista de exercícios (link)',
          d.external_list_url.trim(),
          now
        );
      }

      if (d.sync_schedule) {
        const linkedId = upsertLinkedScheduleEntry({
          contentReviewId: createdId,
          title: finalTitle,
          subjectId: d.subject_id ?? null,
          syllabusKey: sylKey,
          existingEntryId: null,
          targetDate: scheduledDate,
          startTime: scheduleSlotStart,
          endTime: scheduleSlotEnd,
          priority: calc.accuracyPct < 50 ? 'high' : 'normal',
          reason: calc.algorithmReason,
        });
        if (linkedId) {
          db.prepare('UPDATE content_reviews SET linked_schedule_entry_id = ? WHERE id = ?').run(linkedId, createdId);
        }
      }
    })();

    logActivity(
      db,
      'content_review',
      createdId,
      'create',
      `Revisão de conteúdo "${finalTitle}" agendada para ${scheduledDate} (${correctQ}/${totalQ})`
    );
    res.status(201).json(selectItemById(createdId, todayIso));
  });

  // ==================== LOG A NEW REVIEW ROUND / QUESTION LIST ====================
  router.post('/content-reviews/:id/log', (req, res) => {
    const id = Number(req.params.id);
    const todayIso = computeStudyDay(Date.now(), getRollover());
    const current = db
      .prepare('SELECT * FROM content_reviews WHERE id = ? AND deleted_at IS NULL')
      .get(id) as Record<string, unknown> | undefined;

    if (!current) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Conteúdo não encontrado.' } });
      return;
    }

    const schema = z.object({
      total_questions: z.number().int().min(1).max(1000),
      correct_questions: z.number().int().min(0).max(1000),
      feeling: FEELING_ENUM,
      note: z.string().max(2000).nullable().optional(),
      sync_schedule: z.boolean().optional(),
      preferred_schedule_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
      external_list_url: z.string().trim().max(500).nullable().optional(),
      external_list_name: z.string().trim().max(140).nullable().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: { code: 'VALIDATION', message: parsed.error.issues[0]?.message || 'Dados inválidos.' },
      });
      return;
    }

    const d = parsed.data;
    if (d.external_list_url && !isSafeExternalUrl(d.external_list_url)) {
      res.status(400).json({
        error: { code: 'VALIDATION', message: 'URL da lista inválida (use http:// ou https://).' },
      });
      return;
    }

    const now = Date.now();
    const totalQ = Math.max(1, d.total_questions);
    const correctQ = Math.max(0, Math.min(totalQ, d.correct_questions));
    const sylKey = current.syllabus_key ? String(current.syllabus_key) : null;
    const topic = sylKey ? TOPIC_BY_KEY.get(sylKey) ?? null : null;

    const easeBefore = Number(current.ease_factor ?? DEFAULT_EASE_FACTOR);
    const diffBefore = Number(current.difficulty_score ?? 5);
    const stabBefore = Number(current.stability_days ?? 1);
    const intervalBefore = Number(current.interval_days ?? 1);
    const repsBefore = Number(current.repetitions ?? 0);
    const lapsesBefore = Number(current.lapses ?? 0);

    const calc = computeContentSrsNext({
      totalQuestions: totalQ,
      correctQuestions: correctQ,
      feeling: d.feeling,
      todayIso,
      editalPercent: topic?.percent ?? null,
      state: {
        easeFactor: easeBefore,
        difficultyScore: diffBefore,
        stabilityDays: stabBefore,
        intervalDays: intervalBefore,
        repetitions: repsBefore,
        lapses: lapsesBefore,
      },
    });

    const shouldSync = d.sync_schedule !== undefined ? d.sync_schedule : Number(current.sync_schedule ?? 0) === 1;
    const subjectId =
      current.subject_id !== null && current.subject_id !== undefined ? Number(current.subject_id) : null;

    let scheduledDate = calc.nextReviewDate;
    let slotStart = '19:00';
    let slotEnd = '19:45';

    if (shouldSync) {
      const templates = getActiveWeeklyTemplates(db);
      const idealDate = d.preferred_schedule_date || calc.nextReviewDate;
      const ws = getMondayOfWeekISO(idealDate);
      const weekEntriesMap = getWeekEntriesMap(db, [ws, addDaysISO(ws, 7)]);
      const suggestion = suggestScheduleSlotForReview({
        todayIso,
        idealDateIso: idealDate,
        intervalDays: calc.intervalDays,
        subjectId,
        templates,
        weekEntriesMap,
        timeSlots: getWeeklyTimeSlots(db),
      });
      scheduledDate = d.preferred_schedule_date || suggestion.suggestedDate;
      slotStart = suggestion.startTime;
      slotEnd = suggestion.endTime;
    }

    const effectiveInterval = Math.max(1, daysBetweenIso(todayIso, scheduledDate));
    const existingEntryId =
      current.linked_schedule_entry_id !== null && current.linked_schedule_entry_id !== undefined
        ? Number(current.linked_schedule_entry_id)
        : null;

    db.transaction(() => {
      let nextLinkedEntryId: number | null = existingEntryId;
      if (shouldSync) {
        // Mark previous linked entry as done if it was scheduled on/before today so history stays clean
        if (existingEntryId) {
          const prevEntry = db
            .prepare('SELECT entry_date FROM weekly_schedule_entries WHERE id = ?')
            .get(existingEntryId) as { entry_date: string } | undefined;
          if (prevEntry && prevEntry.entry_date <= todayIso) {
            db.prepare("UPDATE weekly_schedule_entries SET status = 'done', updated_at = ? WHERE id = ?").run(
              now,
              existingEntryId
            );
            nextLinkedEntryId = null;
          }
        }
        nextLinkedEntryId = upsertLinkedScheduleEntry({
          contentReviewId: id,
          title: String(current.title),
          subjectId,
          syllabusKey: sylKey,
          existingEntryId: nextLinkedEntryId,
          targetDate: scheduledDate,
          startTime: slotStart,
          endTime: slotEnd,
          priority: calc.accuracyPct < 50 ? 'high' : 'normal',
          reason: calc.algorithmReason,
        });
      }

      db.prepare(
        `UPDATE content_reviews
         SET last_total_questions = ?, last_correct_questions = ?, last_wrong_questions = ?,
             last_accuracy_pct = ?, last_feeling = ?, notes = COALESCE(?, notes),
             ease_factor = ?, difficulty_score = ?, stability_days = ?, interval_days = ?,
             repetitions = ?, lapses = ?, last_reviewed_date = ?, next_review_date = ?,
             sync_schedule = ?, linked_schedule_entry_id = ?, last_algorithm_reason = ?,
             status = 'ativo', updated_at = ?
         WHERE id = ?`
      ).run(
        totalQ,
        correctQ,
        calc.wrongQuestions,
        calc.accuracyPct,
        d.feeling,
        d.note?.trim() ? d.note.trim() : null,
        calc.easeFactor,
        calc.difficultyScore,
        calc.stabilityDays,
        effectiveInterval,
        calc.repetitions,
        calc.lapses,
        todayIso,
        scheduledDate,
        shouldSync ? 1 : 0,
        nextLinkedEntryId,
        calc.algorithmReason,
        now,
        id
      );

      db.prepare(
        `INSERT INTO content_review_logs (
          content_review_id, reviewed_date, reviewed_at,
          total_questions, correct_questions, wrong_questions, accuracy_pct, feeling, note,
          ease_before, ease_after, stability_before, stability_after, interval_before, interval_after,
          next_review_date, algorithm_reason
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        id,
        todayIso,
        now,
        totalQ,
        correctQ,
        calc.wrongQuestions,
        calc.accuracyPct,
        d.feeling,
        d.note?.trim() || null,
        easeBefore,
        calc.easeFactor,
        stabBefore,
        calc.stabilityDays,
        intervalBefore,
        effectiveInterval,
        scheduledDate,
        calc.algorithmReason
      );

      if (d.external_list_url) {
        db.prepare(
          `INSERT INTO content_review_files (
            content_review_id, kind, path, original_name, mime, size, external_url, created_at
          ) VALUES (?, 'lista', '', ?, 'text/uri-list', 0, ?, ?)`
        ).run(
          id,
          d.external_list_name?.trim() || 'Lista de revisão (link)',
          d.external_list_url.trim(),
          now
        );
      }
    })();

    logActivity(
      db,
      'content_review',
      id,
      'review',
      `Revisão registrada em "${String(current.title)}" (${correctQ}/${totalQ}, próx. ${scheduledDate})`
    );
    res.json(selectItemById(id, todayIso));
  });

  // ==================== UPDATE CONTENT REVIEW ====================
  router.patch('/content-reviews/:id', (req, res) => {
    const id = Number(req.params.id);
    const todayIso = computeStudyDay(Date.now(), getRollover());
    const current = db
      .prepare('SELECT * FROM content_reviews WHERE id = ? AND deleted_at IS NULL')
      .get(id) as Record<string, unknown> | undefined;
    if (!current) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Conteúdo não encontrado.' } });
      return;
    }

    const schema = z.object({
      title: z.string().trim().min(1).max(160).optional(),
      subject_id: z.number().int().positive().nullable().optional(),
      syllabus_key: z.string().max(120).nullable().optional(),
      feeling: FEELING_ENUM.optional(),
      notes: z.string().max(3000).nullable().optional(),
      status: STATUS_ENUM.optional(),
      next_review_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      sync_schedule: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION', message: 'Dados inválidos.' } });
      return;
    }

    const d = parsed.data;
    const now = Date.now();
    const nextTitle = d.title ?? String(current.title);
    const nextSubjectId =
      d.subject_id !== undefined
        ? d.subject_id
        : current.subject_id !== null && current.subject_id !== undefined
          ? Number(current.subject_id)
          : null;
    const nextSylKey =
      d.syllabus_key !== undefined ? d.syllabus_key : current.syllabus_key ? String(current.syllabus_key) : null;
    const nextFeeling = d.feeling ?? (String(current.last_feeling || 'bom') as ContentFeeling);
    const nextNotes = d.notes !== undefined ? d.notes : current.notes ? String(current.notes) : null;
    const nextStatus = d.status ?? (String(current.status || 'ativo') as ContentReviewStatus);
    const nextReviewDate = d.next_review_date ?? String(current.next_review_date);
    const nextSync = d.sync_schedule !== undefined ? (d.sync_schedule ? 1 : 0) : Number(current.sync_schedule ?? 0);

    db.prepare(
      `UPDATE content_reviews
       SET title = ?, subject_id = ?, syllabus_key = ?, last_feeling = ?, notes = ?, status = ?,
           next_review_date = ?, sync_schedule = ?, updated_at = ?
       WHERE id = ?`
    ).run(nextTitle, nextSubjectId, nextSylKey, nextFeeling, nextNotes, nextStatus, nextReviewDate, nextSync, now, id);

    // Keep linked schedule date aligned if user dragged/changed review date while synced
    if (d.next_review_date && current.linked_schedule_entry_id) {
      const entryId = Number(current.linked_schedule_entry_id);
      const weekStart = getMondayOfWeekISO(nextReviewDate);
      const dow = getDayOfWeekMonSun(nextReviewDate);
      ensureWeekMaterialized(db, weekStart);
      db.prepare(
        'UPDATE weekly_schedule_entries SET week_start = ?, entry_date = ?, day_of_week = ?, updated_at = ? WHERE id = ?'
      ).run(weekStart, nextReviewDate, dow, now, entryId);
    }

    res.json(selectItemById(id, todayIso));
  });

  // ==================== SYNC / RESCHEDULE WITH WEEKLY SCHEDULE ====================
  router.post('/content-reviews/:id/sync-schedule', (req, res) => {
    const id = Number(req.params.id);
    const todayIso = computeStudyDay(Date.now(), getRollover());
    const current = db
      .prepare('SELECT * FROM content_reviews WHERE id = ? AND deleted_at IS NULL')
      .get(id) as Record<string, unknown> | undefined;
    if (!current) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Conteúdo não encontrado.' } });
      return;
    }

    const schema = z.object({
      target_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      start_time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional(),
      end_time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional(),
      duration_minutes: z.number().int().min(20).max(180).optional(),
    });
    const parsed = schema.safeParse(req.body || {});
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION', message: 'Horário ou data inválidos.' } });
      return;
    }

    const d = parsed.data;
    const subjectId =
      current.subject_id !== null && current.subject_id !== undefined ? Number(current.subject_id) : null;
    const templates = getActiveWeeklyTemplates(db);
    const baseDate = d.target_date || String(current.next_review_date || todayIso);
    const ws = getMondayOfWeekISO(baseDate);
    const weekEntriesMap = getWeekEntriesMap(db, [ws, addDaysISO(ws, 7)]);

    const suggestion = suggestScheduleSlotForReview({
      todayIso,
      idealDateIso: baseDate,
      intervalDays: Number(current.interval_days ?? 1),
      subjectId,
      templates,
      weekEntriesMap,
      timeSlots: getWeeklyTimeSlots(db),
      durationMinutes: d.duration_minutes ?? 45,
    });

    const finalDate = d.target_date || suggestion.suggestedDate;
    const finalStart = d.start_time || suggestion.startTime;
    const finalEnd = d.end_time || suggestion.endTime;

    const existingEntryId =
      current.linked_schedule_entry_id !== null && current.linked_schedule_entry_id !== undefined
        ? Number(current.linked_schedule_entry_id)
        : null;

    const linkedId = upsertLinkedScheduleEntry({
      contentReviewId: id,
      title: String(current.title),
      subjectId,
      syllabusKey: current.syllabus_key ? String(current.syllabus_key) : null,
      existingEntryId,
      targetDate: finalDate,
      startTime: finalStart,
      endTime: finalEnd,
      priority: Number(current.last_accuracy_pct ?? 50) < 50 ? 'high' : 'normal',
      reason: String(current.last_algorithm_reason || suggestion.reason),
    });

    db.prepare(
      'UPDATE content_reviews SET sync_schedule = 1, linked_schedule_entry_id = ?, next_review_date = ?, updated_at = ? WHERE id = ?'
    ).run(linkedId, finalDate, Date.now(), id);

    logActivity(
      db,
      'content_review',
      id,
      'sync_schedule',
      `Revisão "${String(current.title)}" encaixada no Cronograma (${finalDate} ${finalStart}–${finalEnd})`
    );

    res.json({
      item: selectItemById(id, todayIso),
      suggestion: {
        ...suggestion,
        suggestedDate: finalDate,
        startTime: finalStart,
        endTime: finalEnd,
      },
    });
  });

  // ==================== DELETE CONTENT REVIEW ====================
  router.delete('/content-reviews/:id', (req, res) => {
    const id = Number(req.params.id);
    const now = Date.now();
    db.prepare('UPDATE content_reviews SET deleted_at = ?, updated_at = ? WHERE id = ?').run(now, now, id);
    res.json({ ok: true });
  });

  // ==================== ATTACHMENTS (FILES OR LINKS) ====================
  registerUpload('/content-reviews/:id/files', 'files', 'array', 10, async (req, res) => {
    const contentReviewId = Number(req.params.id);
    const exists = db
      .prepare('SELECT id FROM content_reviews WHERE id = ? AND deleted_at IS NULL')
      .get(contentReviewId) as { id: number } | undefined;
    if (!exists) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Conteúdo não encontrado.' } });
      return;
    }

    const now = Date.now();
    const kind = req.body?.kind === 'resumo' || req.body?.kind === 'gabarito' ? String(req.body.kind) : 'lista';

    // Option 1: JSON link attachment
    if (typeof req.body?.external_url === 'string' && req.body.external_url.trim().length > 0) {
      const url = req.body.external_url.trim();
      if (!isSafeExternalUrl(url)) {
        res.status(400).json({ error: { code: 'VALIDATION', message: 'Informe uma URL válida (http:// ou https://).' } });
        return;
      }
      const name =
        typeof req.body.original_name === 'string' && req.body.original_name.trim()
          ? req.body.original_name.trim().slice(0, 140)
          : 'Lista de exercícios (link)';
      const info = db
        .prepare(
          `INSERT INTO content_review_files (
            content_review_id, kind, path, original_name, mime, size, external_url, created_at
          ) VALUES (?, ?, '', ?, 'text/uri-list', 0, ?, ?)`
        )
        .run(contentReviewId, kind, name, url, now);
      const inserted = db
        .prepare('SELECT * FROM content_review_files WHERE id = ?')
        .get(Number(info.lastInsertRowid)) as ContentReviewFile;
      res.status(201).json([inserted]);
      return;
    }

    // Option 2: Uploaded binary file(s)
    const files = req.files || [];
    if (files.length === 0) {
      res.status(400).json({ error: { code: 'VALIDATION', message: 'Selecione um arquivo ou informe um link.' } });
      return;
    }

    const validated: Array<{
      file: (typeof files)[number];
      mime: 'image/jpeg' | 'image/png' | 'image/webp' | 'application/pdf';
    }> = [];
    for (const f of files) {
      const bytes = await platform.readUploadedPayloadBytes(f);
      const detected = detectMagicMime(bytes);
      if (!detected) {
        for (const x of files) {
          if (x.filename) await platform.deleteStoredFile(x.filename);
        }
        res.status(400).json({
          error: { code: 'INVALID_FILE', message: 'Envie apenas PDF ou imagem JPG/PNG/WebP.' },
        });
        return;
      }
      validated.push({ file: f, mime: detected });
    }

    const inserted: ContentReviewFile[] = [];
    for (const { file, mime } of validated) {
      const saved = await platform.saveUploadedFile(file, mime);
      const info = db
        .prepare(
          `INSERT INTO content_review_files (
            content_review_id, kind, path, original_name, mime, size, external_url, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, NULL, ?)`
        )
        .run(contentReviewId, kind, saved.storedName, file.originalname, saved.mime ?? mime, saved.size, now);
      inserted.push(
        db.prepare('SELECT * FROM content_review_files WHERE id = ?').get(Number(info.lastInsertRowid)) as ContentReviewFile
      );
    }
    res.status(201).json(inserted);
  });

  router.delete('/content-reviews/:id/files/:fileId', async (req, res) => {
    const contentReviewId = Number(req.params.id);
    const fileId = Number(req.params.fileId);
    const row = db
      .prepare('SELECT path FROM content_review_files WHERE id = ? AND content_review_id = ?')
      .get(fileId, contentReviewId) as { path: string } | undefined;
    db.prepare('DELETE FROM content_review_files WHERE id = ? AND content_review_id = ?').run(fileId, contentReviewId);
    if (row && row.path) {
      await platform.deleteStoredFile(row.path.split(/[\\/]/).pop() || row.path);
    }
    res.json({ ok: true });
  });
}
