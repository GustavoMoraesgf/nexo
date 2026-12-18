import { computeStudyDay, parseDateISO, addDaysISO } from './rules.ts';
import { deriveBoardFromError } from './syllabusData.ts';
import type { ErrorNote, ExamArea, ExamBoard } from './types.ts';

export type BoardFilter = 'ALL' | ExamBoard;

export type ErrorOriginTypeFilter =
  | 'ALL'
  | 'all_exams'
  | 'custom'
  | 'past_all'
  | 'enem_past'
  | 'unirv_past'
  | 'ufg_past'
  | 'fuvest_past'
  | 'standalone';

export type ErrorPeriodFilter = 'ALL' | 'today' | '7d' | '30d' | '90d' | 'custom';

export type ErrorStatusFilter = 'all' | 'active' | 'due' | 'untriaged' | 'resolved';

export type ErrorPlanFilter = 'all' | 'with_plan' | 'without_plan';

export interface NormalizedErrorNote extends ErrorNote {
  resolvedBoard: ExamBoard;
  resolvedDate: string;
  weekday: number; // 0 = Domingo ... 6 = Sábado
  originUnitKey: string;
  originUnitLabel: string;
  originUnitSortDate: string;
  inferredOriginKind: 'custom' | 'enem_past' | 'unirv_past' | 'ufg_past' | 'fuvest_past' | 'standalone';
}

export interface ErrorFilterCriteria {
  board: BoardFilter;
  originType: ErrorOriginTypeFilter;
  recentExamsCount: number | null; // null = todos, >= 1 = últimos N simulados/provas
  originUnitKey: string; // '' = todos, ou originUnitKey específico
  weekdays: number[]; // [] = todos, ou [0..6]
  period: ErrorPeriodFilter;
  dateFrom: string;
  dateTo: string;
  area: string; // '' = todas, ou ExamArea
  subjectId: string; // '' = todas, 'none' = sem matéria, ou String(subject.id)
  reason: string; // '' = todos, ou ErrorNote['reason']
  difficulty: '' | 'facil' | 'media' | 'dificil' | 'erro_base';
  status: ErrorStatusFilter;
  planFilter: ErrorPlanFilter;
  search: string;
}

export interface OriginUnitSummary {
  key: string;
  label: string;
  sortDate: string;
  latestCreatedAt: number;
  kind: NormalizedErrorNote['inferredOriginKind'];
  board: ExamBoard;
  examId: number | null;
  errorCount: number;
}

export interface ErrorFilterResult {
  items: NormalizedErrorNote[];
  allUnitsInPool: OriginUnitSummary[];
  selectedUnits: OriginUnitSummary[];
  availableOriginUnits: OriginUnitSummary[];
  activeFilterCount: number;
}

export const DEFAULT_ERROR_FILTERS: ErrorFilterCriteria = {
  board: 'ALL',
  originType: 'ALL',
  recentExamsCount: null,
  originUnitKey: '',
  weekdays: [],
  period: 'ALL',
  dateFrom: '',
  dateTo: '',
  area: '',
  subjectId: '',
  reason: '',
  difficulty: '',
  status: 'all',
  planFilter: 'all',
  search: '',
};

export const WEEKDAY_FILTER_OPTIONS: Array<{ value: number; short: string; label: string }> = [
  { value: 0, short: 'Dom', label: 'Domingo' },
  { value: 1, short: 'Seg', label: 'Segunda-feira' },
  { value: 2, short: 'Ter', label: 'Terça-feira' },
  { value: 3, short: 'Qua', label: 'Quarta-feira' },
  { value: 4, short: 'Qui', label: 'Quinta-feira' },
  { value: 5, short: 'Sex', label: 'Sexta-feira' },
  { value: 6, short: 'Sáb', label: 'Sábado' },
];

const GENERIC_MANUAL_ORIGINS = new Set([
  '',
  'avulso',
  'lista',
  'lista de exercícios',
  'lista de exercicios',
  'exercício',
  'exercicio',
  'exercícios',
  'exercicios',
  'estudo avulso',
]);

function inferOriginKind(
  err: ErrorNote,
  resolvedBoard: ExamBoard
): NormalizedErrorNote['inferredOriginKind'] {
  if (err.exam_id != null) {
    if (
      err.session_kind === 'custom' ||
      err.session_kind === 'enem_past' ||
      err.session_kind === 'unirv_past' ||
      err.session_kind === 'ufg_past' ||
      err.session_kind === 'fuvest_past'
    ) {
      return err.session_kind;
    }
    return 'custom';
  }

  const originLower = (err.origin || '').toLowerCase();
  if (/\bsimulad/i.test(originLower)) {
    return 'custom';
  }
  if (/\b(prova\s+antiga|edi[cç][aã]o\s+anterior|vestibular|ppl|reaplica[cç][aã]o)\b/i.test(originLower)) {
    if (resolvedBoard === 'UNIRV') return 'unirv_past';
    if (resolvedBoard === 'UFG') return 'ufg_past';
    if (resolvedBoard === 'FUVEST') return 'fuvest_past';
    return 'enem_past';
  }
  if (/\benem\s*(19|20)\d{2}\b/i.test(originLower)) {
    return 'enem_past';
  }
  if (/\bunirv\s*(19|20)\d{2}\b/i.test(originLower)) {
    return 'unirv_past';
  }
  if (/\bufg\s*(19|20)\d{2}\b/i.test(originLower)) {
    return 'ufg_past';
  }
  if (/\bfuvest\s*(19|20)\d{2}\b/i.test(originLower)) {
    return 'fuvest_past';
  }

  return 'standalone';
}

export function normalizeErrorNote(err: ErrorNote, rolloverHour = 5): NormalizedErrorNote {
  const resolvedBoard = deriveBoardFromError(err.area, err.board, err.exam_board);
  const resolvedDate = err.error_date || err.exam_date || computeStudyDay(err.created_at, rolloverHour);
  const weekday = parseDateISO(resolvedDate).getDay();
  const cleanOrigin = (err.origin || '').trim();
  const cleanOriginLower = cleanOrigin.toLowerCase();

  let originUnitKey: string;
  let originUnitLabel: string;
  let originUnitSortDate: string;

  if (err.exam_id != null) {
    originUnitKey = `exam:${err.exam_id}`;
    originUnitLabel = err.exam_name || cleanOrigin || `Simulado #${err.exam_id}`;
    originUnitSortDate = err.exam_date || resolvedDate;
  } else if (GENERIC_MANUAL_ORIGINS.has(cleanOriginLower)) {
    originUnitKey = `manual-dated:${cleanOriginLower || 'avulso'}::${resolvedDate}`;
    originUnitLabel = cleanOrigin || 'Avulso';
    originUnitSortDate = resolvedDate;
  } else {
    originUnitKey = `manual-named:${cleanOriginLower}`;
    originUnitLabel = cleanOrigin;
    originUnitSortDate = resolvedDate;
  }

  return {
    ...err,
    resolvedBoard,
    resolvedDate,
    weekday,
    originUnitKey,
    originUnitLabel,
    originUnitSortDate,
    inferredOriginKind: inferOriginKind(err, resolvedBoard),
  };
}

export function matchesOriginTypeFilter(
  err: NormalizedErrorNote,
  originType: ErrorOriginTypeFilter
): boolean {
  switch (originType) {
    case 'ALL':
      return true;
    case 'all_exams':
      return err.exam_id != null || err.inferredOriginKind !== 'standalone';
    case 'custom':
      return err.inferredOriginKind === 'custom';
    case 'past_all':
      return (
        err.inferredOriginKind === 'enem_past' ||
        err.inferredOriginKind === 'unirv_past' ||
        err.inferredOriginKind === 'ufg_past' ||
        err.inferredOriginKind === 'fuvest_past'
      );
    case 'enem_past':
      return err.inferredOriginKind === 'enem_past';
    case 'unirv_past':
      return err.inferredOriginKind === 'unirv_past';
    case 'ufg_past':
      return err.inferredOriginKind === 'ufg_past';
    case 'fuvest_past':
      return err.inferredOriginKind === 'fuvest_past';
    case 'standalone':
      return err.exam_id == null && err.inferredOriginKind === 'standalone';
    default:
      return true;
  }
}

export function resolveDateBounds(
  period: ErrorPeriodFilter,
  dateFrom: string,
  dateTo: string,
  todayIso: string
): { from: string | null; to: string | null } {
  switch (period) {
    case 'today':
      return { from: todayIso, to: todayIso };
    case '7d':
      return { from: addDaysISO(todayIso, -6), to: todayIso };
    case '30d':
      return { from: addDaysISO(todayIso, -29), to: todayIso };
    case '90d':
      return { from: addDaysISO(todayIso, -89), to: todayIso };
    case 'custom':
      return {
        from: dateFrom.trim() || null,
        to: dateTo.trim() || null,
      };
    case 'ALL':
    default:
      return { from: null, to: null };
  }
}

function buildOriginUnitSummaries(errors: NormalizedErrorNote[]): OriginUnitSummary[] {
  const map = new Map<string, OriginUnitSummary>();
  for (const e of errors) {
    const existing = map.get(e.originUnitKey);
    if (!existing) {
      map.set(e.originUnitKey, {
        key: e.originUnitKey,
        label: e.originUnitLabel,
        sortDate: e.originUnitSortDate,
        latestCreatedAt: e.created_at,
        kind: e.inferredOriginKind,
        board: e.resolvedBoard,
        examId: e.exam_id,
        errorCount: 1,
      });
    } else {
      existing.errorCount += 1;
      if (e.originUnitSortDate > existing.sortDate) {
        existing.sortDate = e.originUnitSortDate;
      }
      if (e.created_at > existing.latestCreatedAt) {
        existing.latestCreatedAt = e.created_at;
      }
    }
  }

  return Array.from(map.values()).sort((a, b) => {
    const dateCmp = b.sortDate.localeCompare(a.sortDate);
    if (dateCmp !== 0) return dateCmp;
    const createdCmp = b.latestCreatedAt - a.latestCreatedAt;
    if (createdCmp !== 0) return createdCmp;
    return b.key.localeCompare(a.key);
  });
}

export function countActiveErrorFilters(
  filters: ErrorFilterCriteria,
  options: { includeBoard?: boolean } = {}
): number {
  let count = 0;
  if (options.includeBoard && filters.board !== 'ALL') count += 1;
  if (filters.originType !== 'ALL') count += 1;
  if (filters.recentExamsCount !== null && filters.recentExamsCount > 0) count += 1;
  if (filters.originUnitKey) count += 1;
  if (filters.weekdays.length > 0) count += 1;
  if (filters.period !== 'ALL') count += 1;
  if (filters.area) count += 1;
  if (filters.subjectId) count += 1;
  if (filters.reason) count += 1;
  if (filters.difficulty) count += 1;
  if (filters.status !== 'all') count += 1;
  if (filters.planFilter !== 'all') count += 1;
  if (filters.search.trim()) count += 1;
  return count;
}

export function applyErrorFilters(
  normalizedErrors: NormalizedErrorNote[],
  filters: ErrorFilterCriteria,
  todayIso: string
): ErrorFilterResult {
  // Stage 1: Board + Origin Type + Date Period (defines pool of simulados/provas)
  const bounds = resolveDateBounds(filters.period, filters.dateFrom, filters.dateTo, todayIso);

  const boardOriginPool = normalizedErrors.filter((e) => {
    if (filters.board !== 'ALL' && e.resolvedBoard !== filters.board) return false;
    if (!matchesOriginTypeFilter(e, filters.originType)) return false;
    return true;
  });
  const availableOriginUnits = buildOriginUnitSummaries(boardOriginPool);

  const stage1Pool = boardOriginPool.filter((e) => {
    if (bounds.from && e.resolvedDate < bounds.from) return false;
    if (bounds.to && e.resolvedDate > bounds.to) return false;
    return true;
  });

  const allUnitsInPool = buildOriginUnitSummaries(stage1Pool);

  // Stage 2: Specific origin unit OR Last N simulados/provas
  let selectedUnits = allUnitsInPool;
  let stage2Pool = stage1Pool;

  if (filters.originUnitKey) {
    selectedUnits = allUnitsInPool.filter((u) => u.key === filters.originUnitKey);
    stage2Pool = stage1Pool.filter((e) => e.originUnitKey === filters.originUnitKey);
  } else if (filters.recentExamsCount !== null && filters.recentExamsCount > 0) {
    selectedUnits = allUnitsInPool.slice(0, filters.recentExamsCount);
    const allowedKeys = new Set(selectedUnits.map((u) => u.key));
    stage2Pool = stage1Pool.filter((e) => allowedKeys.has(e.originUnitKey));
  }

  // Stage 3: Weekday, Area, Subject, Reason, Status, Action Plan, Search
  const weekdaySet = filters.weekdays.length > 0 ? new Set(filters.weekdays) : null;
  const searchLower = filters.search.trim().toLowerCase();

  const items = stage2Pool.filter((e) => {
    if (weekdaySet && !weekdaySet.has(e.weekday)) return false;
    if (filters.area && e.area !== (filters.area as ExamArea)) return false;

    if (filters.subjectId === 'none') {
      if (e.subject_id != null) return false;
    } else if (filters.subjectId) {
      if (String(e.subject_id ?? '') !== filters.subjectId) return false;
    }

    if (filters.reason && e.reason !== filters.reason) return false;

    if (filters.difficulty === 'erro_base') {
      if (e.question_difficulty !== 'facil' && !e.is_careless_easy) return false;
    } else if (filters.difficulty) {
      if (e.question_difficulty !== filters.difficulty) return false;
    }

    if (filters.status === 'active' && e.resolved) return false;
    if (filters.status === 'resolved' && !e.resolved) return false;
    if (filters.status === 'untriaged' && (e.resolved || (e.triage_status && e.triage_status !== 'pending'))) return false;
    if (
      filters.status === 'due' &&
      (e.resolved || (e.next_review_date && e.next_review_date > todayIso))
    ) {
      return false;
    }

    if (filters.planFilter === 'with_plan' && !(e.action_plan && e.action_plan.trim())) return false;
    if (filters.planFilter === 'without_plan' && e.action_plan && e.action_plan.trim()) return false;

    if (searchLower) {
      const qNum = e.question_number ? `q.${e.question_number} q${e.question_number}` : '';
      const hay = `${e.topic} ${e.origin} ${e.exam_name ?? ''} ${e.subject_name ?? ''} ${e.question_note ?? ''} ${e.action_plan ?? ''} ${e.resolution ?? ''} ${qNum}`.toLowerCase();
      if (!hay.includes(searchLower)) return false;
    }

    return true;
  });

  return {
    items,
    allUnitsInPool,
    selectedUnits,
    availableOriginUnits,
    activeFilterCount: countActiveErrorFilters(filters),
  };
}
