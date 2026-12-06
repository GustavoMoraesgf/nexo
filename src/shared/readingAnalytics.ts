import { addDaysISO, computeDaysDiff, parseDateISO } from './rules.ts';
import type {
  Book,
  BookHighlight,
  BookProgressEvent,
  ReadingMedium,
  ReadingSessionDetail,
  Repertoire,
} from './types.ts';

export const REPERTOIRE_SRS_INTERVALS = [1, 3, 7, 15, 30] as const;

export function nextRepertoireInterval(currentIntervalDays: number | null | undefined, recallQuality: 'hard' | 'good' | 'easy' = 'good'): number {
  const cur = Math.max(0, Number(currentIntervalDays ?? 0));
  if (recallQuality === 'hard') return 1;
  if (cur < 1) return recallQuality === 'easy' ? 3 : 1;
  const idx = REPERTOIRE_SRS_INTERVALS.findIndex((v) => v >= cur);
  if (idx === -1) return 30;
  const step = recallQuality === 'easy' ? 2 : 1;
  return REPERTOIRE_SRS_INTERVALS[Math.min(REPERTOIRE_SRS_INTERVALS.length - 1, idx + step)];
}

export function computeRequiredReadingPace(
  book: Pick<Book, 'total_pages' | 'current_page' | 'deadline'>,
  todayIso: string
): {
  remainingPages: number;
  percent: number;
  daysUntilDeadline: number | null;
  pagesPerDayNeeded: number | null;
  overdue: boolean;
} {
  const total = Math.max(1, Number(book.total_pages || 1));
  const cur = Math.max(0, Math.min(total, Number(book.current_page || 0)));
  const remainingPages = Math.max(0, total - cur);
  const percent = Math.min(100, Math.round((cur / total) * 100));

  if (!book.deadline) {
    return {
      remainingPages,
      percent,
      daysUntilDeadline: null,
      pagesPerDayNeeded: null,
      overdue: false,
    };
  }

  const diff = computeDaysDiff(todayIso, book.deadline);
  if (diff < 0) {
    return {
      remainingPages,
      percent,
      daysUntilDeadline: diff,
      pagesPerDayNeeded: remainingPages > 0 ? remainingPages : 0,
      overdue: remainingPages > 0,
    };
  }

  const days = Math.max(1, diff + 1);
  return {
    remainingPages,
    percent,
    daysUntilDeadline: diff,
    pagesPerDayNeeded: remainingPages > 0 ? Math.ceil(remainingPages / days) : 0,
    overdue: false,
  };
}

export function computePagesPerHour(pagesRead: number, durationSec: number): number | null {
  if (pagesRead <= 0 || durationSec <= 0) return null;
  const hours = durationSec / 3600;
  if (hours <= 0) return null;
  return Number((pagesRead / hours).toFixed(1));
}

export function computeReadingStreak(
  progressEvents: Array<Pick<BookProgressEvent, 'date' | 'delta_pages'>>,
  readingSessions: Array<Pick<ReadingSessionDetail, 'study_day' | 'duration_sec'>>,
  todayIso: string
): { currentStreak: number; bestStreak: number; activeDaysTotal: number } {
  const activeDaysSet = new Set<string>();
  for (const ev of progressEvents) {
    if (ev.delta_pages > 0 && ev.date) activeDaysSet.add(ev.date);
  }
  for (const rs of readingSessions) {
    if (rs.duration_sec > 0 && rs.study_day) activeDaysSet.add(rs.study_day);
  }

  if (activeDaysSet.size === 0) {
    return { currentStreak: 0, bestStreak: 0, activeDaysTotal: 0 };
  }

  let currentStreak = 0;
  let cursor = activeDaysSet.has(todayIso) ? todayIso : addDaysISO(todayIso, -1);
  for (let i = 0; i < 1200; i++) {
    if (activeDaysSet.has(cursor)) {
      currentStreak++;
      cursor = addDaysISO(cursor, -1);
    } else {
      break;
    }
  }

  const sorted = Array.from(activeDaysSet).sort();
  let bestStreak = 0;
  let run = 0;
  let prev: string | null = null;
  for (const day of sorted) {
    if (prev && computeDaysDiff(prev, day) === 1) {
      run++;
    } else {
      run = 1;
    }
    if (run > bestStreak) bestStreak = run;
    prev = day;
  }

  return { currentStreak, bestStreak, activeDaysTotal: activeDaysSet.size };
}

export function computeVelocityByDimension(
  books: Array<Pick<Book, 'id' | 'purpose' | 'genre' | 'medium'>>,
  sessions: Array<Pick<ReadingSessionDetail, 'book_id' | 'pages_read' | 'duration_sec' | 'medium'>>
): {
  byMedium: Array<{ medium: ReadingMedium; pages: number; sec: number; pagesPerHour: number | null }>;
  byPurpose: Array<{ purpose: string; pages: number; sec: number; pagesPerHour: number | null }>;
  byGenre: Array<{ genre: string; pages: number; sec: number; pagesPerHour: number | null }>;
} {
  const bookMap = new Map(books.map((b) => [b.id, b]));
  const mediumAgg = new Map<ReadingMedium, { pages: number; sec: number }>();
  const purposeAgg = new Map<string, { pages: number; sec: number }>();
  const genreAgg = new Map<string, { pages: number; sec: number }>();

  for (const s of sessions) {
    const b = bookMap.get(s.book_id);
    const medium: ReadingMedium = s.medium || b?.medium || 'fisico';
    const mRec = mediumAgg.get(medium) ?? { pages: 0, sec: 0 };
    mRec.pages += Math.max(0, s.pages_read);
    mRec.sec += Math.max(0, s.duration_sec);
    mediumAgg.set(medium, mRec);

    const purpose = b?.purpose?.trim() || 'Sem finalidade';
    const pRec = purposeAgg.get(purpose) ?? { pages: 0, sec: 0 };
    pRec.pages += Math.max(0, s.pages_read);
    pRec.sec += Math.max(0, s.duration_sec);
    purposeAgg.set(purpose, pRec);

    const genre = b?.genre?.trim() || 'Não informado';
    const gRec = genreAgg.get(genre) ?? { pages: 0, sec: 0 };
    gRec.pages += Math.max(0, s.pages_read);
    gRec.sec += Math.max(0, s.duration_sec);
    genreAgg.set(genre, gRec);
  }

  const byMedium = Array.from(mediumAgg.entries())
    .map(([medium, r]) => ({ medium, pages: r.pages, sec: r.sec, pagesPerHour: computePagesPerHour(r.pages, r.sec) }))
    .sort((a, b) => b.sec - a.sec);

  const byPurpose = Array.from(purposeAgg.entries())
    .map(([purpose, r]) => ({ purpose, pages: r.pages, sec: r.sec, pagesPerHour: computePagesPerHour(r.pages, r.sec) }))
    .sort((a, b) => b.sec - a.sec);

  const byGenre = Array.from(genreAgg.entries())
    .map(([genre, r]) => ({ genre, pages: r.pages, sec: r.sec, pagesPerHour: computePagesPerHour(r.pages, r.sec) }))
    .sort((a, b) => b.sec - a.sec);

  return { byMedium, byPurpose, byGenre };
}

export function buildReadingHeatmap(
  events: Array<Pick<BookProgressEvent, 'date' | 'delta_pages' | 'duration_sec'>>,
  sessions: Array<Pick<ReadingSessionDetail, 'study_day' | 'pages_read' | 'duration_sec'>>,
  daysBack: number,
  todayIso: string
): Array<{ date: string; pages: number; minutes: number; level: 0 | 1 | 2 | 3 | 4 }> {
  const byDay = new Map<string, { pages: number; sec: number }>();
  for (const ev of events) {
    const rec = byDay.get(ev.date) ?? { pages: 0, sec: 0 };
    rec.pages += Math.max(0, ev.delta_pages);
    byDay.set(ev.date, rec);
  }
  for (const s of sessions) {
    const rec = byDay.get(s.study_day) ?? { pages: 0, sec: 0 };
    rec.sec += Math.max(0, s.duration_sec);
    if (rec.pages === 0 && s.pages_read > 0) rec.pages += s.pages_read;
    byDay.set(s.study_day, rec);
  }

  const count = Math.max(7, Math.min(365, daysBack));
  const out: Array<{ date: string; pages: number; minutes: number; level: 0 | 1 | 2 | 3 | 4 }> = [];
  for (let i = count - 1; i >= 0; i--) {
    const d = addDaysISO(todayIso, -i);
    const rec = byDay.get(d);
    const pages = rec?.pages ?? 0;
    const minutes = Math.round((rec?.sec ?? 0) / 60);
    let level: 0 | 1 | 2 | 3 | 4 = 0;
    if (pages >= 45 || minutes >= 90) level = 4;
    else if (pages >= 25 || minutes >= 50) level = 3;
    else if (pages >= 10 || minutes >= 20) level = 2;
    else if (pages > 0 || minutes > 0) level = 1;
    out.push({ date: d, pages, minutes, level });
  }
  return out;
}

export function generateReadingCoachInsights(input: {
  books: Book[];
  events: BookProgressEvent[];
  sessions: ReadingSessionDetail[];
  highlights: BookHighlight[];
  todayIso: string;
}): Array<{ id: string; tone: 'info' | 'warning' | 'success'; title: string; text: string }> {
  const insights: Array<{ id: string; tone: 'info' | 'warning' | 'success'; title: string; text: string }> = [];
  const activeRequired = input.books.filter((b) => b.status !== 'done' && b.status !== 'abandoned' && Boolean(b.is_required));

  for (const b of activeRequired) {
    const pace = computeRequiredReadingPace(b, input.todayIso);
    if (pace.overdue) {
      insights.push({
        id: `overdue-${b.id}`,
        tone: 'warning',
        title: `Prazo vencido em obra obrigatória`,
        text: `"${b.title}" ainda tem ${pace.remainingPages} páginas pendentes. Ajuste a meta diária ou conclua os capítulos finais.`,
      });
    } else if (pace.pagesPerDayNeeded !== null && pace.pagesPerDayNeeded > 25) {
      insights.push({
        id: `pace-${b.id}`,
        tone: 'warning',
        title: `Ritmo exigido elevado`,
        text: `Para terminar "${b.title}" até ${b.deadline?.split('-').reverse().join('/')}, você precisa de ~${pace.pagesPerDayNeeded} pág/dia.`,
      });
    }
  }

  const vel = computeVelocityByDimension(input.books, input.sessions);
  const validMedia = vel.byMedium.filter((m) => m.pagesPerHour !== null && m.sec >= 900);
  if (validMedia.length >= 2) {
    const sorted = [...validMedia].sort((a, b) => (b.pagesPerHour ?? 0) - (a.pagesPerHour ?? 0));
    const fastest = sorted[0];
    const slowest = sorted[sorted.length - 1];
    if (fastest.pagesPerHour && slowest.pagesPerHour && fastest.pagesPerHour > slowest.pagesPerHour * 1.15) {
      insights.push({
        id: 'medium-speed',
        tone: 'info',
        title: 'Eficiência por formato de leitura',
        text: `Você lê ${fastest.pagesPerHour} pág/h no formato "${fastest.medium}" contra ${slowest.pagesPerHour} pág/h em "${slowest.medium}".`,
      });
    }
  }

  const unusedHighlights = input.highlights.filter((h) => !h.repertoire_id);
  if (unusedHighlights.length > 0) {
    insights.push({
      id: 'highlights-to-rep',
      tone: 'success',
      title: 'Destaques prontos para redação',
      text: `Você tem ${unusedHighlights.length} citação(ões)/destaque(s) ainda não convertidos em repertório sociocultural.`,
    });
  }

  const sevenAgo = addDaysISO(input.todayIso, -7);
  const readingBooks = input.books.filter((b) => b.status === 'reading');
  for (const b of readingBooks) {
    const lastEv = input.events.filter((e) => e.book_id === b.id).sort((a, c) => c.date.localeCompare(a.date))[0];
    if (!lastEv || lastEv.date < sevenAgo) {
      insights.push({
        id: `stalled-${b.id}`,
        tone: 'info',
        title: 'Leitura em pausa silenciosa',
        text: `"${b.title}" está marcada como Lendo, mas não recebe avanço há mais de 7 dias.`,
      });
      break;
    }
  }

  if (insights.length === 0 && readingBooks.length > 0) {
    insights.push({
      id: 'steady-pace',
      tone: 'success',
      title: 'Constância de leitura saudável',
      text: `Você acompanha ${readingBooks.length} obra(s) ativa(s) com ritmo equilibrado.`,
    });
  }

  return insights.slice(0, 4);
}

function normalizeText(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

export function suggestRepertoiresForEssay(
  theme: string,
  axisId: number | null | undefined,
  repertoires: Repertoire[],
  tags: string[] = [],
  limit = 6
): Array<{ repertoire: Repertoire; score: number; reason: string }> {
  const tokens = normalizeText(`${theme} ${tags.join(' ')}`)
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 4);
  const tokenSet = new Set(tokens);

  const scored: Array<{ repertoire: Repertoire; score: number; reason: string }> = [];
  for (const r of repertoires) {
    let score = 0;
    const reasons: string[] = [];
    if (axisId && r.axis_id === axisId) {
      score += 45;
      reasons.push('Mesmo eixo temático');
    }

    const rText = normalizeText(`${r.title} ${r.author_source ?? ''} ${r.summary} ${r.how_to_apply ?? ''} ${(r.tags ?? []).join(' ')}`);
    let overlapCount = 0;
    for (const tok of tokenSet) {
      if (rText.includes(tok)) overlapCount++;
    }
    if (overlapCount > 0) {
      score += Math.min(40, overlapCount * 12);
      reasons.push(`${overlapCount} palavra(s)-chave em comum`);
    }

    if (r.ready_quote) score += 5;
    if (score > 0) {
      scored.push({
        repertoire: r,
        score,
        reason: reasons.join(' · ') || 'Aderência temática',
      });
    }
  }

  scored.sort((a, b) => b.score - a.score || (b.repertoire.usage_count ?? 0) - (a.repertoire.usage_count ?? 0));
  return scored.slice(0, limit);
}

const BOOK_COVER_PALETTES: Array<[string, string]> = [
  ['#FF7A1F', '#B71C1C'],
  ['#0EA5E9', '#1D4ED8'],
  ['#10B981', '#065F46'],
  ['#EC4899', '#9D174D'],
  ['#8B5CF6', '#4C1D95'],
  ['#F59E0B', '#B45309'],
  ['#14B8A6', '#115E59'],
  ['#6366F1', '#312E81'],
];

export function buildBookCoverGradient(title: string, customColor?: string | null): { from: string; to: string; monogram: string } {
  let hash = 0;
  for (let i = 0; i < title.length; i++) {
    hash = (hash * 31 + title.charCodeAt(i)) >>> 0;
  }
  const palette = BOOK_COVER_PALETTES[hash % BOOK_COVER_PALETTES.length];
  const from = customColor && /^#[0-9a-fA-F]{6}$/.test(customColor) ? customColor : palette[0];
  const to = palette[1];
  const words = title.trim().split(/\s+/).filter(Boolean);
  const monogram = words.length >= 2 ? `${words[0][0]}${words[1][0]}`.toUpperCase() : title.slice(0, 2).toUpperCase() || 'LV';
  return { from, to, monogram };
}

export function getReadingWeekWindow(todayIso: string): { from: string; to: string; label: string } {
  const dt = parseDateISO(todayIso);
  const day = dt.getDay();
  const diffToMon = day === 0 ? -6 : 1 - day;
  const from = addDaysISO(todayIso, diffToMon);
  const to = addDaysISO(from, 6);
  return { from, to, label: `${from.slice(8, 10)}/${from.slice(5, 7)} – ${to.slice(8, 10)}/${to.slice(5, 7)}` };
}
