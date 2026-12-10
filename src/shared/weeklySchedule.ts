import { addDaysISO, parseDateISO } from './rules.ts';
import type {
  BuiltinWeeklyBlockType,
  WeeklyBlockPriority,
  WeeklyBlockType,
  WeeklyCustomBlockType,
  WeeklyEntryStatus,
  WeeklyScheduleBreakdownItem,
  WeeklyScheduleDaySummary,
  WeeklyScheduleEntry,
  WeeklyScheduleSummary,
  WeeklyScheduleTemplate,
  WeeklyTempoDaySummary,
  WeeklyTempoEntry,
  WeeklyTempoKind,
  WeeklyTempoSummary,
  WeeklyTempoTemplate,
  WeeklyTimeSlotRow,
} from './types.ts';

export interface WeekdayMeta {
  dayOfWeek: number; // 1..7 (Seg..Dom)
  label: string;
  shortLabel: string;
}

export const WEEKLY_DAYS_META: WeekdayMeta[] = [
  { dayOfWeek: 1, label: 'Segunda-feira', shortLabel: 'Seg' },
  { dayOfWeek: 2, label: 'Terça-feira', shortLabel: 'Ter' },
  { dayOfWeek: 3, label: 'Quarta-feira', shortLabel: 'Qua' },
  { dayOfWeek: 4, label: 'Quinta-feira', shortLabel: 'Qui' },
  { dayOfWeek: 5, label: 'Sexta-feira', shortLabel: 'Sex' },
  { dayOfWeek: 6, label: 'Sábado', shortLabel: 'Sáb' },
  { dayOfWeek: 7, label: 'Domingo', shortLabel: 'Dom' },
];

export const WEEKLY_BLOCK_TYPE_META: Record<
  BuiltinWeeklyBlockType,
  { label: string; shortLabel: string; defaultColor: string; description: string }
> = {
  study: {
    label: 'Estudo de Matéria',
    shortLabel: 'Matéria',
    defaultColor: '#EA6A12',
    description: 'Teoria, listas e exercícios de uma disciplina',
  },
  front: {
    label: 'Frentes',
    shortLabel: 'Frente',
    defaultColor: '#8B5CF6',
    description: 'Estudo por frentes da matéria (Frente A, B, C...) ligadas ao edital',
  },
  exam: {
    label: 'Fazer Simulado',
    shortLabel: 'Simulado',
    defaultColor: '#2563EB',
    description: 'Aplicação cronometrada de simulado ou prova anterior',
  },
  exam_correction: {
    label: 'Corrigir Simulado',
    shortLabel: 'Correção',
    defaultColor: '#0D9488',
    description: 'Análise de erros, revisão de gabarito e caderno de erros',
  },
  essay: {
    label: 'Redação',
    shortLabel: 'Redação',
    defaultColor: '#9333EA',
    description: 'Produção textual, projeto de texto ou reescrita',
  },
  review: {
    label: 'Revisão Ativa',
    shortLabel: 'Revisão',
    defaultColor: '#D97706',
    description: 'Flashcards, revisões espaçadas ou resumos',
  },
  reading: {
    label: 'Leitura',
    shortLabel: 'Leitura',
    defaultColor: '#16A34A',
    description: 'Obra literária, paradidático ou repertório',
  },
  other: {
    label: 'Outro / Compromisso',
    shortLabel: 'Outro',
    defaultColor: '#64748B',
    description: 'Aula, monitoria, descanso programado ou compromisso fixo',
  },
};

export const BUILTIN_WEEKLY_BLOCK_TYPE_KEYS = Object.keys(WEEKLY_BLOCK_TYPE_META) as BuiltinWeeklyBlockType[];

export const DEFAULT_WEEKLY_TIME_SLOTS: WeeklyTimeSlotRow[] = [
  { id: 'slot-0800-0900', start_time: '08:00', end_time: '09:00' },
  { id: 'slot-0900-1000', start_time: '09:00', end_time: '10:00' },
  { id: 'slot-1000-1100', start_time: '10:00', end_time: '11:00' },
  { id: 'slot-1100-1200', start_time: '11:00', end_time: '12:00' },
  { id: 'slot-1400-1500', start_time: '14:00', end_time: '15:00' },
  { id: 'slot-1500-1600', start_time: '15:00', end_time: '16:00' },
  { id: 'slot-1600-1700', start_time: '16:00', end_time: '17:00' },
  { id: 'slot-1900-2000', start_time: '19:00', end_time: '20:00' },
  { id: 'slot-2000-2100', start_time: '20:00', end_time: '21:00' },
];

export function resolveBlockTypeMeta(
  blockType: WeeklyBlockType,
  customTypes: WeeklyCustomBlockType[] = []
): { key: string; label: string; shortLabel: string; defaultColor: string; description: string; isCustom: boolean } {
  if (blockType in WEEKLY_BLOCK_TYPE_META) {
    const builtin = WEEKLY_BLOCK_TYPE_META[blockType as BuiltinWeeklyBlockType];
    return { key: blockType, ...builtin, isCustom: false };
  }
  const found = customTypes.find((c) => c.key === blockType);
  if (found) {
    return {
      key: found.key,
      label: found.label,
      shortLabel: found.shortLabel || found.label,
      defaultColor: found.defaultColor || '#64748B',
      description: found.description || 'Tipo personalizado',
      isCustom: true,
    };
  }
  return {
    key: String(blockType),
    label: String(blockType || 'Outro'),
    shortLabel: String(blockType || 'Outro'),
    defaultColor: '#64748B',
    description: 'Bloco personalizado',
    isCustom: true,
  };
}

export function getAllBlockTypeOptions(customTypes: WeeklyCustomBlockType[] = []) {
  const builtins = BUILTIN_WEEKLY_BLOCK_TYPE_KEYS.map((key) => ({
    key,
    ...WEEKLY_BLOCK_TYPE_META[key],
    isCustom: false,
  }));
  const customs = customTypes.map((c) => ({
    key: c.key,
    label: c.label,
    shortLabel: c.shortLabel || c.label,
    defaultColor: c.defaultColor || '#64748B',
    description: c.description || 'Tipo personalizado',
    isCustom: true,
  }));
  return [...builtins, ...customs];
}

export function generateTimeSlotsRange(
  startTime: string,
  endTime: string,
  stepMinutes: number
): WeeklyTimeSlotRow[] {
  const startMin = parseTimeToMinutes(startTime);
  const endMin = parseTimeToMinutes(endTime);
  const step = Math.max(15, Math.min(360, Math.round(stepMinutes)));
  if (endMin <= startMin) return [];
  const rows: WeeklyTimeSlotRow[] = [];
  for (let cur = startMin; cur + step <= endMin; cur += step) {
    const s = minutesToTimeStr(cur);
    const e = minutesToTimeStr(cur + step);
    rows.push({
      id: `slot-${s.replace(':', '')}-${e.replace(':', '')}`,
      start_time: s,
      end_time: e,
    });
  }
  return rows;
}

export function normalizeAndSortTimeSlots(slots: WeeklyTimeSlotRow[]): WeeklyTimeSlotRow[] {
  const seen = new Set<string>();
  const valid: WeeklyTimeSlotRow[] = [];
  for (const s of slots) {
    const st = minutesToTimeStr(parseTimeToMinutes(s.start_time));
    const et = minutesToTimeStr(parseTimeToMinutes(s.end_time));
    if (parseTimeToMinutes(et) <= parseTimeToMinutes(st)) continue;
    const key = `${st}-${et}`;
    if (seen.has(key)) continue;
    seen.add(key);
    valid.push({
      id: s.id || `slot-${st.replace(':', '')}-${et.replace(':', '')}`,
      start_time: st,
      end_time: et,
    });
  }
  return valid.sort((a, b) => {
    const sa = parseTimeToMinutes(a.start_time);
    const sb = parseTimeToMinutes(b.start_time);
    if (sa !== sb) return sa - sb;
    return parseTimeToMinutes(a.end_time) - parseTimeToMinutes(b.end_time);
  });
}

export const WEEKLY_ENTRY_STATUS_META: Record<
  WeeklyEntryStatus,
  { label: string; shortLabel: string }
> = {
  pending: { label: 'Feito (padrão)', shortLabel: 'Feito' },
  done: { label: 'Feito', shortLabel: 'Feito' },
  partial: { label: 'Parcial', shortLabel: 'Parcial' },
  missed: { label: 'Não fiz', shortLabel: 'Não fiz' },
};

export const WEEKLY_PRIORITY_META: Record<WeeklyBlockPriority, string> = {
  high: 'Alta prioridade',
  normal: 'Normal',
  low: 'Flexível',
};

export function getMondayOfWeekISO(dateIso: string): string {
  const d = parseDateISO(dateIso);
  const jsDay = d.getDay(); // 0=Sun..6=Sat
  const offsetToMon = jsDay === 0 ? -6 : 1 - jsDay;
  return addDaysISO(dateIso, offsetToMon);
}

export function getDayOfWeekMonSun(dateIso: string): number {
  const jsDay = parseDateISO(dateIso).getDay();
  return jsDay === 0 ? 7 : jsDay;
}

export function parseTimeToMinutes(hhmm: string): number {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm || '').trim());
  if (!m) return 0;
  const hh = Math.max(0, Math.min(23, Number(m[1])));
  const mm = Math.max(0, Math.min(59, Number(m[2])));
  return hh * 60 + mm;
}

export function minutesToTimeStr(totalMinutes: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(totalMinutes)));
  const hh = Math.floor(clamped / 60);
  const mm = clamped % 60;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

export function computeBlockDurationMinutes(startTime: string, endTime: string): number {
  const start = parseTimeToMinutes(startTime);
  const end = parseTimeToMinutes(endTime);
  if (end <= start) return 30;
  return end - start;
}

export function formatDurationHM(totalMinutes: number): string {
  const mins = Math.max(0, Math.round(totalMinutes));
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h === 0) return `${m}min`;
  if (m === 0) return `${h}h`;
  return `${h}h${String(m).padStart(2, '0')}`;
}

export function sortScheduleBlocks<T extends { day_of_week: number; start_time: string; end_time: string; id: number }>(
  blocks: T[]
): T[] {
  return [...blocks].sort((a, b) => {
    if (a.day_of_week !== b.day_of_week) return a.day_of_week - b.day_of_week;
    const sa = parseTimeToMinutes(a.start_time);
    const sb = parseTimeToMinutes(b.start_time);
    if (sa !== sb) return sa - sb;
    const ea = parseTimeToMinutes(a.end_time);
    const eb = parseTimeToMinutes(b.end_time);
    if (ea !== eb) return ea - eb;
    return a.id - b.id;
  });
}

export interface RescheduleSlotResult {
  targetDayOfWeek: number;
  targetDate: string;
  startTime: string;
  endTime: string;
  durationMinutes: number;
  note: string;
}

/**
 * Finds the best non-overlapping time slot on another day within the SAME week
 * for a missed schedule block. Searches subsequent days first (`day+1 .. 7`),
 * preferring days that stay balanced and avoiding overlaps with existing blocks.
 */
export function findNextAvailableSlotInWeek(opts: {
  missedEntry: Pick<WeeklyScheduleEntry, 'id' | 'day_of_week' | 'start_time' | 'end_time'>;
  weekEntries: WeeklyScheduleEntry[];
  weekStart: string;
  dayStartMin?: number;
  dayEndMin?: number;
}): RescheduleSlotResult | null {
  const { missedEntry, weekEntries, weekStart } = opts;
  const duration = Math.max(15, computeBlockDurationMinutes(missedEntry.start_time, missedEntry.end_time));
  const dayStartMin = opts.dayStartMin ?? 7 * 60; // 07:00
  const dayEndMin = opts.dayEndMin ?? 22 * 60 + 30; // 22:30
  const origStartMin = parseTimeToMinutes(missedEntry.start_time);

  // Build ordered list of candidate days: strictly later days in the same week first, then earlier days if Sunday
  const candidateDays: number[] = [];
  for (let d = missedEntry.day_of_week + 1; d <= 7; d++) candidateDays.push(d);
  if (candidateDays.length === 0) {
    // Missed on Sunday: no later day in this week; still offer Saturday -> Friday -> etc. if requested or return null?
    // Actually returning null when no remaining day exists in the current week makes Sunday explicit, OR we check if caller passes allowEarlier.
    return null;
  }

  const getIntervalsForDay = (day: number) => {
    const dayBlocks = weekEntries.filter(
      (e) => !e.deleted_at && e.day_of_week === day && e.status !== 'missed' && e.id !== missedEntry.id
    );
    const raw = dayBlocks
      .map((b) => ({
        start: parseTimeToMinutes(b.start_time),
        end: Math.max(parseTimeToMinutes(b.start_time) + 15, parseTimeToMinutes(b.end_time)),
      }))
      .sort((a, b) => a.start - b.start);

    const merged: Array<{ start: number; end: number }> = [];
    for (const iv of raw) {
      if (merged.length === 0 || iv.start > merged[merged.length - 1].end) {
        merged.push({ ...iv });
      } else {
        merged[merged.length - 1].end = Math.max(merged[merged.length - 1].end, iv.end);
      }
    }
    const occupiedMinutes = dayBlocks.reduce(
      (sum, b) => sum + computeBlockDurationMinutes(b.start_time, b.end_time),
      0
    );
    return { merged, occupiedMinutes };
  };

  const findGapOnDay = (
    merged: Array<{ start: number; end: number }>,
    winStart: number,
    winEnd: number,
    gapBuffer: number
  ): { start: number; end: number } | null => {
    const gaps: Array<{ start: number; end: number }> = [];
    let cursor = winStart;
    for (const iv of merged) {
      const paddedStart = iv.start - gapBuffer;
      if (paddedStart - cursor >= duration) {
        gaps.push({ start: cursor, end: paddedStart });
      }
      cursor = Math.max(cursor, iv.end + gapBuffer);
    }
    if (winEnd - cursor >= duration) {
      gaps.push({ start: cursor, end: winEnd });
    }
    if (gaps.length === 0) return null;

    // Prefer gap closest to original start time if within +/- 2h, else earliest gap of the day
    const exactOrClose = gaps.find((g) => g.start <= origStartMin && g.end - origStartMin >= duration);
    if (exactOrClose) {
      return { start: origStartMin, end: origStartMin + duration };
    }
    return { start: gaps[0].start, end: gaps[0].start + duration };
  };

  interface ScoredCandidate {
    day: number;
    start: number;
    end: number;
    overloaded: number;
    occupiedMinutes: number;
    sameTimeBonus: number;
  }

  const candidates: ScoredCandidate[] = [];

  for (const day of candidateDays) {
    const { merged, occupiedMinutes } = getIntervalsForDay(day);
    let slot = findGapOnDay(merged, Math.max(dayStartMin, 8 * 60), dayEndMin, 15);
    if (!slot) slot = findGapOnDay(merged, dayStartMin, dayEndMin, 0);
    if (!slot) slot = findGapOnDay(merged, 6 * 60, 23 * 60 + 50, 0);
    if (slot) {
      const overloaded = occupiedMinutes + duration > 10 * 60 ? 1 : 0;
      const sameTimeBonus = Math.abs(slot.start - origStartMin) <= 90 ? 0 : 1;
      candidates.push({
        day,
        start: slot.start,
        end: slot.end,
        overloaded,
        occupiedMinutes,
        sameTimeBonus,
      });
    }
  }

  if (candidates.length === 0) return null;

  // Pick non-overloaded days first; prefer earliest subsequent day with reasonable load
  candidates.sort((a, b) => {
    if (a.overloaded !== b.overloaded) return a.overloaded - b.overloaded;
    if (a.day !== b.day) return a.day - b.day;
    return a.sameTimeBonus - b.sameTimeBonus;
  });

  const best = candidates[0];
  const targetDate = addDaysISO(weekStart, best.day - 1);
  const targetDayMeta = WEEKLY_DAYS_META[best.day - 1];
  const origDayMeta = WEEKLY_DAYS_META[missedEntry.day_of_week - 1];

  return {
    targetDayOfWeek: best.day,
    targetDate,
    startTime: minutesToTimeStr(best.start),
    endTime: minutesToTimeStr(best.end),
    durationMinutes: duration,
    note: `Reagendado automaticamente de ${origDayMeta?.shortLabel ?? 'dia anterior'} para ${targetDayMeta?.label ?? targetDate}`,
  };
}

export function summarizeWeeklySchedule(
  blocks: Array<{
    day_of_week: number;
    start_time: string;
    end_time: string;
    block_type: WeeklyBlockType;
    subject_id: number | null;
    subject_name?: string | null;
    subject_color?: string | null;
    color: string;
    status?: WeeklyEntryStatus;
    rescheduled_from_id?: number | null;
    actual_minutes?: number | null;
    deleted_at?: number | null;
  }>,
  weekStart: string,
  customBlockTypes: WeeklyCustomBlockType[] = []
): WeeklyScheduleSummary {
  const active = blocks.filter((b) => !b.deleted_at);

  const days: WeeklyScheduleDaySummary[] = WEEKLY_DAYS_META.map((meta) => ({
    dayOfWeek: meta.dayOfWeek,
    date: addDaysISO(weekStart, meta.dayOfWeek - 1),
    label: meta.label,
    shortLabel: meta.shortLabel,
    plannedMinutes: 0,
    completedMinutes: 0,
    missedMinutes: 0,
    blocksCount: 0,
    doneCount: 0,
    missedCount: 0,
  }));

  const byTypeMap = new Map<WeeklyBlockType, WeeklyScheduleBreakdownItem>();
  const bySubjectMap = new Map<string, WeeklyScheduleBreakdownItem>();

  let totalPlannedMinutes = 0;
  let totalCompletedMinutes = 0;
  let totalMissedMinutes = 0;
  let totalPendingMinutes = 0;
  let doneBlocks = 0;
  let partialBlocks = 0;
  let missedBlocks = 0;
  let pendingBlocks = 0;
  let rescheduledBlocks = 0;

  for (const b of active) {
    const dur = computeBlockDurationMinutes(b.start_time, b.end_time);
    const status: WeeklyEntryStatus = b.status ?? 'pending';
    const dayObj = days[Math.max(0, Math.min(6, b.day_of_week - 1))];

    if (b.rescheduled_from_id) rescheduledBlocks += 1;

    // A missed block was skipped on that day; if rescheduled, its active load moves to the target day.
    // Still count missed count/minutes cleanly for visibility while excluding double-counting planned hours if rescheduled?
    // Wait: let's track plannedMinutes on a day for active (non-missed) blocks so the heaviest day reflects actual active schedule,
    // while missed blocks count in missedCount & missedMinutes!
    const isMissed = status === 'missed';
    const completedMin =
      status === 'done'
        ? (typeof b.actual_minutes === 'number' && b.actual_minutes > 0 ? b.actual_minutes : dur)
        : status === 'pending'
          ? dur
          : status === 'partial'
            ? (typeof b.actual_minutes === 'number' && b.actual_minutes > 0 ? b.actual_minutes : Math.round(dur * 0.5))
            : 0;

    if (isMissed) {
      missedBlocks += 1;
      totalMissedMinutes += dur;
      dayObj.missedCount += 1;
      dayObj.missedMinutes += dur;
    } else {
      dayObj.plannedMinutes += dur;
      dayObj.blocksCount += 1;
      totalPlannedMinutes += dur;

      if (status === 'partial') {
        partialBlocks += 1;
      } else {
        // Both 'pending' (untouched default) and 'done' count as fulfilled ("se não clicar, fiz")
        doneBlocks += 1;
        dayObj.doneCount += 1;
      }
      dayObj.completedMinutes += completedMin;
      totalCompletedMinutes += completedMin;

      // Type breakdown
      const tMeta = resolveBlockTypeMeta(b.block_type, customBlockTypes);
      const tCur = byTypeMap.get(b.block_type) ?? {
        key: b.block_type,
        label: tMeta.label,
        color: tMeta.defaultColor,
        plannedMinutes: 0,
        completedMinutes: 0,
        blocksCount: 0,
      };
      tCur.plannedMinutes += dur;
      tCur.completedMinutes += completedMin;
      tCur.blocksCount += 1;
      byTypeMap.set(b.block_type, tCur);

      // Subject breakdown
      const subKey = b.subject_id ? `sub_${b.subject_id}` : `type_${b.block_type}`;
      const subLabel = b.subject_name || tMeta.label;
      const subColor = b.subject_color || b.color || tMeta.defaultColor;
      const sCur = bySubjectMap.get(subKey) ?? {
        key: subKey,
        label: subLabel,
        color: subColor,
        plannedMinutes: 0,
        completedMinutes: 0,
        blocksCount: 0,
      };
      sCur.plannedMinutes += dur;
      sCur.completedMinutes += completedMin;
      sCur.blocksCount += 1;
      bySubjectMap.set(subKey, sCur);
    }
  }

  const activeDays = days.filter((d) => d.plannedMinutes > 0);
  const heaviestDay =
    activeDays.length > 0
      ? [...activeDays].sort((a, b) => b.plannedMinutes - a.plannedMinutes || a.dayOfWeek - b.dayOfWeek)[0]
      : null;
  const lightestActiveDay =
    activeDays.length > 0
      ? [...activeDays].sort((a, b) => a.plannedMinutes - b.plannedMinutes || a.dayOfWeek - b.dayOfWeek)[0]
      : null;

  const totalFeedbackEligible = doneBlocks + partialBlocks + missedBlocks;
  const adherencePct =
    totalFeedbackEligible > 0
      ? Math.round(((doneBlocks + partialBlocks * 0.5) / totalFeedbackEligible) * 100)
      : null;

  return {
    totalPlannedMinutes,
    totalCompletedMinutes,
    totalMissedMinutes,
    totalPendingMinutes,
    totalBlocks: doneBlocks + partialBlocks + pendingBlocks,
    doneBlocks,
    partialBlocks,
    missedBlocks,
    pendingBlocks,
    rescheduledBlocks,
    adherencePct,
    avgDailyMinutes: Math.round(totalPlannedMinutes / 7),
    heaviestDay,
    lightestActiveDay,
    days,
    byBlockType: Array.from(byTypeMap.values()).sort((a, b) => b.plannedMinutes - a.plannedMinutes),
    bySubject: Array.from(bySubjectMap.values()).sort((a, b) => b.plannedMinutes - a.plannedMinutes),
  };
}

export function templatesToComparableEntries(
  templates: WeeklyScheduleTemplate[],
  weekStart: string
): WeeklyScheduleEntry[] {
  return templates
    .filter((t) => !t.deleted_at && Number(t.active) === 1)
    .map((t) => ({
      id: t.id,
      week_start: weekStart,
      entry_date: addDaysISO(weekStart, t.day_of_week - 1),
      template_id: t.id,
      day_of_week: t.day_of_week,
      start_time: t.start_time,
      end_time: t.end_time,
      title: t.title,
      block_type: t.block_type,
      subject_id: t.subject_id,
      subject_name: t.subject_name,
      subject_color: t.subject_color,
      front_id: t.front_id ?? null,
      front_code: t.front_code ?? null,
      front_name: t.front_name ?? null,
      syllabus_key: t.syllabus_key,
      color: t.color,
      notes: t.notes,
      priority: t.priority,
      status: 'pending',
      rescheduled_from_id: null,
      rescheduled_from_day: null,
      rescheduled_to_entry_id: null,
      feedback_focus: null,
      feedback_fatigue: null,
      feedback_note: null,
      actual_minutes: null,
      deleted_at: null,
      created_at: t.created_at,
      updated_at: t.updated_at,
    }));
}

export interface ScheduleGridRow<T extends { id: number; day_of_week: number; start_time: string; end_time: string }> {
  slot: WeeklyTimeSlotRow;
  isConfiguredRow: boolean;
  cells: Record<number, {
    kind: 'item' | 'spanned' | 'empty';
    items: T[];
    rowSpan: number;
  }>;
}

/**
 * Builds a true Word/Excel-style timetable matrix (`rows x 7 days`).
 * - Configured `timeSlots` always appear in chronological order.
 * - If an item spans consecutive contiguous rows on that day (e.g. `08:00-10:00` across `08:00-09:00` and `09:00-10:00`)
 *   and no other item starts inside that covered window on that day, it merges cleanly via `rowSpan`.
 * - Any item whose time range does not align cleanly with configured rows automatically creates an extra row so
 *   no block or temporary reschedule is ever hidden.
 */
export function buildScheduleTableGrid<
  T extends { id: number; day_of_week: number; start_time: string; end_time: string }
>(
  configuredSlots: WeeklyTimeSlotRow[],
  items: T[],
  options?: { repeatMultiHourRows?: boolean }
): ScheduleGridRow<T>[] {
  const repeatMultiHourRows = options?.repeatMultiHourRows !== false;
  const baseSlots = normalizeAndSortTimeSlots(configuredSlots);
  const configuredKeys = new Set(baseSlots.map((s) => `${s.start_time}-${s.end_time}`));

  // Detect contiguous row spans for items starting on a configured slot
  const rowSpanCandidateMap = new Map<string, { rowStartIdx: number; rowSpan: number }>();

  const tryMatchContiguousRows = (item: T): { rowStartIdx: number; rowSpan: number } | null => {
    const startIdx = baseSlots.findIndex((s) => s.start_time === item.start_time);
    if (startIdx === -1) return null;
    if (baseSlots[startIdx].end_time === item.end_time) {
      return { rowStartIdx: startIdx, rowSpan: 1 };
    }
    const itemEndMin = parseTimeToMinutes(item.end_time);
    let idx = startIdx;
    while (idx < baseSlots.length) {
      const cur = baseSlots[idx];
      const curEndMin = parseTimeToMinutes(cur.end_time);
      if (curEndMin === itemEndMin) {
        return { rowStartIdx: startIdx, rowSpan: idx - startIdx + 1 };
      }
      if (curEndMin > itemEndMin) return null;
      const next = baseSlots[idx + 1];
      if (!next || next.start_time !== cur.end_time) return null;
      idx += 1;
    }
    return null;
  };

  // Check each item against baseSlots; fallback to adding an extra slot row if it doesn't align cleanly
  const extraSlotsMap = new Map<string, WeeklyTimeSlotRow>();
  const resolvedItems = items.map((item) => {
    const exactMatch = tryMatchContiguousRows(item);
    if (exactMatch) {
      const hasInnerConflict =
        !repeatMultiHourRows &&
        items.some((other) => {
          if (other.id === item.id || other.day_of_week !== item.day_of_week) return false;
          const oStart = parseTimeToMinutes(other.start_time);
          const iStart = parseTimeToMinutes(item.start_time);
          const iEnd = parseTimeToMinutes(item.end_time);
          return oStart >= iStart && oStart < iEnd;
        });
      if (!hasInnerConflict) {
        rowSpanCandidateMap.set(`${item.day_of_week}:${item.id}`, exactMatch);
        return { item, mode: 'base' as const };
      }
    }
    const key = `${item.start_time}-${item.end_time}`;
    if (!configuredKeys.has(key) && !extraSlotsMap.has(key)) {
      extraSlotsMap.set(key, {
        id: `extra-${item.start_time.replace(':', '')}-${item.end_time.replace(':', '')}`,
        start_time: item.start_time,
        end_time: item.end_time,
      });
    }
    return { item, mode: 'exact_key' as const };
  });

  // Merge baseSlots + extraSlotsMap sorted chronologically
  const allRowsSlots = normalizeAndSortTimeSlots([...baseSlots, ...Array.from(extraSlotsMap.values())]);
  const slotIndexByKey = new Map<string, number>();
  allRowsSlots.forEach((s, idx) => slotIndexByKey.set(`${s.start_time}-${s.end_time}`, idx));

  const gridRows: ScheduleGridRow<T>[] = allRowsSlots.map((slot) => {
    const cells: ScheduleGridRow<T>['cells'] = {};
    for (let d = 1; d <= 7; d++) {
      cells[d] = { kind: 'empty', items: [], rowSpan: 1 };
    }
    return {
      slot,
      isConfiguredRow: configuredKeys.has(`${slot.start_time}-${slot.end_time}`),
      cells,
    };
  });

  for (const entry of resolvedItems) {
    const { item } = entry;
    const spanCandidate = entry.mode === 'base' ? rowSpanCandidateMap.get(`${item.day_of_week}:${item.id}`) : null;
    if (spanCandidate) {
      if (repeatMultiHourRows) {
        let placedAll = true;
        const targetRowIndices: number[] = [];
        for (let offset = 0; offset < spanCandidate.rowSpan; offset++) {
          const baseSlot = baseSlots[spanCandidate.rowStartIdx + offset];
          const mergedIdx = slotIndexByKey.get(`${baseSlot.start_time}-${baseSlot.end_time}`);
          if (mergedIdx === undefined) {
            placedAll = false;
            break;
          }
          targetRowIndices.push(mergedIdx);
        }
        if (placedAll && targetRowIndices.length > 0) {
          for (const mergedIdx of targetRowIndices) {
            const cell = gridRows[mergedIdx].cells[item.day_of_week];
            cell.kind = 'item';
            cell.rowSpan = 1;
            if (!cell.items.some((x) => x.id === item.id)) {
              cell.items.push(item);
            }
          }
          continue;
        }
      } else {
        const startSlot = baseSlots[spanCandidate.rowStartIdx];
        const mergedStartIdx = slotIndexByKey.get(`${startSlot.start_time}-${startSlot.end_time}`);
        if (mergedStartIdx !== undefined) {
          let canSpanMerged = true;
          for (let offset = 1; offset < spanCandidate.rowSpan; offset++) {
            const expectedBase = baseSlots[spanCandidate.rowStartIdx + offset];
            const actualMerged = gridRows[mergedStartIdx + offset];
            if (
              !actualMerged ||
              actualMerged.slot.start_time !== expectedBase.start_time ||
              actualMerged.slot.end_time !== expectedBase.end_time ||
              actualMerged.cells[item.day_of_week].kind !== 'empty'
            ) {
              canSpanMerged = false;
              break;
            }
          }
          if (canSpanMerged && gridRows[mergedStartIdx].cells[item.day_of_week].kind === 'empty') {
            gridRows[mergedStartIdx].cells[item.day_of_week] = {
              kind: 'item',
              items: [item],
              rowSpan: spanCandidate.rowSpan,
            };
            for (let offset = 1; offset < spanCandidate.rowSpan; offset++) {
              gridRows[mergedStartIdx + offset].cells[item.day_of_week] = {
                kind: 'spanned',
                items: [],
                rowSpan: 1,
              };
            }
            continue;
          }
        }
      }
    }

    // Place on exact matching slot row (either existing configured row or extra row)
    const targetKey = `${item.start_time}-${item.end_time}`;
    let targetRowIdx = slotIndexByKey.get(targetKey);
    if (targetRowIdx === undefined) {
      targetRowIdx = gridRows.findIndex((r) => r.slot.start_time === item.start_time);
    }
    if (targetRowIdx !== undefined && targetRowIdx >= 0) {
      const cell = gridRows[targetRowIdx].cells[item.day_of_week];
      if (cell.kind === 'spanned') {
        cell.kind = 'item';
        cell.items = [item];
      } else {
        cell.kind = 'item';
        cell.items.push(item);
      }
    }
  }

  return gridRows;
}

export const TEMPO_DURATION_PRESETS_MIN = [15, 25, 30, 45, 60, 90, 120, 150, 180] as const;
export const INTERVALO_DURATION_PRESETS_MIN = [10, 15, 20, 30, 45, 60] as const;

export function sortTempoItems<T extends { day_of_week: number; position: number; id: number }>(items: T[]): T[] {
  return [...items].sort((a, b) => {
    if (a.day_of_week !== b.day_of_week) return a.day_of_week - b.day_of_week;
    if (a.position !== b.position) return a.position - b.position;
    return a.id - b.id;
  });
}

export function numberTempoItems<
  T extends { day_of_week: number; position: number; kind: WeeklyTempoKind; id: number }
>(items: T[]): Map<number, { ordinal: number; label: string }> {
  const sorted = sortTempoItems(items);
  const map = new Map<number, { ordinal: number; label: string }>();
  const counterByDay = new Map<number, number>();

  for (const item of sorted) {
    if (item.kind === 'intervalo') {
      map.set(item.id, { ordinal: 0, label: 'Intervalo' });
    } else {
      const nextOrd = (counterByDay.get(item.day_of_week) ?? 0) + 1;
      counterByDay.set(item.day_of_week, nextOrd);
      map.set(item.id, { ordinal: nextOrd, label: `${nextOrd}º Tempo` });
    }
  }
  return map;
}

export function tempoTemplatesToComparableEntries(
  templates: WeeklyTempoTemplate[],
  weekStart: string
): WeeklyTempoEntry[] {
  return sortTempoItems(templates)
    .filter((t) => Number(t.active) === 1 && !t.deleted_at)
    .map((t) => ({
      id: t.id,
      week_start: weekStart,
      entry_date: addDaysISO(weekStart, t.day_of_week - 1),
      template_id: t.id,
      day_of_week: t.day_of_week,
      position: t.position,
      kind: t.kind,
      title: t.title,
      duration_min: t.duration_min,
      block_type: t.block_type,
      subject_id: t.subject_id,
      subject_name: t.subject_name,
      subject_color: t.subject_color,
      front_id: t.front_id ?? null,
      front_code: t.front_code ?? null,
      front_name: t.front_name ?? null,
      syllabus_key: t.syllabus_key,
      color: t.color,
      notes: t.notes,
      priority: t.priority,
      status: 'pending',
      rescheduled_from_id: null,
      rescheduled_from_day: null,
      rescheduled_to_entry_id: null,
      feedback_focus: null,
      feedback_fatigue: null,
      feedback_note: null,
      actual_minutes: null,
      deleted_at: null,
      created_at: t.created_at,
      updated_at: t.updated_at,
    }));
}

export function summarizeWeeklyTempo(
  entries: WeeklyTempoEntry[],
  weekStart: string,
  customTypes: WeeklyCustomBlockType[] = []
): WeeklyTempoSummary {
  const days: WeeklyTempoDaySummary[] = WEEKLY_DAYS_META.map((d) => ({
    dayOfWeek: d.dayOfWeek,
    date: addDaysISO(weekStart, d.dayOfWeek - 1),
    label: d.label,
    shortLabel: d.shortLabel,
    temposCount: 0,
    breaksCount: 0,
    plannedStudyMinutes: 0,
    plannedBreakMinutes: 0,
    completedStudyMinutes: 0,
    missedStudyMinutes: 0,
    doneTemposCount: 0,
    missedTemposCount: 0,
  }));

  const dayMap = new Map(days.map((d) => [d.dayOfWeek, d]));
  const typeMap = new Map<string, WeeklyScheduleBreakdownItem>();
  const subjectMap = new Map<string, WeeklyScheduleBreakdownItem>();

  let totalStudyMinutes = 0;
  let totalBreakMinutes = 0;
  let totalCompletedMinutes = 0;
  let totalMissedMinutes = 0;
  let totalPendingMinutes = 0;
  let totalTempos = 0;
  let totalBreaks = 0;
  let doneTempos = 0;
  let partialTempos = 0;
  let missedTempos = 0;
  let pendingTempos = 0;
  let rescheduledTempos = 0;

  for (const e of entries) {
    const dur = Math.max(5, Math.round(Number(e.duration_min || 60)));
    const day = dayMap.get(e.day_of_week);

    if (e.kind === 'intervalo') {
      totalBreakMinutes += dur;
      totalBreaks += 1;
      if (day) {
        day.breaksCount += 1;
        day.plannedBreakMinutes += dur;
      }
      continue;
    }

    totalStudyMinutes += dur;
    totalTempos += 1;
    if (e.rescheduled_from_id) rescheduledTempos += 1;

    let completedMin = dur;
    let missedMin = 0;
    if (e.status === 'missed') {
      completedMin = 0;
      missedMin = dur;
      missedTempos += 1;
      totalMissedMinutes += dur;
    } else if (e.status === 'partial') {
      completedMin = Math.min(dur, Math.max(5, Number(e.actual_minutes ?? Math.round(dur * 0.5))));
      missedMin = Math.max(0, dur - completedMin);
      partialTempos += 1;
      totalCompletedMinutes += completedMin;
      totalMissedMinutes += missedMin;
    } else {
      doneTempos += 1;
      if (e.status === 'pending') pendingTempos += 1;
      completedMin = Math.max(0, Number(e.actual_minutes ?? dur));
      totalCompletedMinutes += completedMin;
    }

    if (day) {
      day.temposCount += 1;
      day.plannedStudyMinutes += dur;
      day.completedStudyMinutes += completedMin;
      day.missedStudyMinutes += missedMin;
      if (e.status === 'done' || e.status === 'pending') day.doneTemposCount += 1;
      if (e.status === 'missed') day.missedTemposCount += 1;
    }

    const typeMeta = resolveBlockTypeMeta(e.block_type, customTypes);
    const tKey = e.block_type || 'study';
    const prevType = typeMap.get(tKey) ?? {
      key: tKey,
      label: typeMeta.label,
      color: typeMeta.defaultColor,
      plannedMinutes: 0,
      completedMinutes: 0,
      blocksCount: 0,
    };
    prevType.plannedMinutes += dur;
    prevType.completedMinutes += completedMin;
    prevType.blocksCount += 1;
    typeMap.set(tKey, prevType);

    const subjKey = e.subject_id ? String(e.subject_id) : 'none';
    const subjLabel = e.subject_name || (e.subject_id ? 'Matéria' : 'Sem matéria vinculada');
    const prevSubj = subjectMap.get(subjKey) ?? {
      key: subjKey,
      label: subjLabel,
      color: e.subject_color || e.color || '#64748B',
      plannedMinutes: 0,
      completedMinutes: 0,
      blocksCount: 0,
    };
    prevSubj.plannedMinutes += dur;
    prevSubj.completedMinutes += completedMin;
    prevSubj.blocksCount += 1;
    subjectMap.set(subjKey, prevSubj);
  }

  const adherencePct =
    totalStudyMinutes > 0 ? Math.min(100, Math.round((totalCompletedMinutes / totalStudyMinutes) * 100)) : null;

  return {
    totalStudyMinutes,
    totalBreakMinutes,
    totalCompletedMinutes,
    totalMissedMinutes,
    totalPendingMinutes,
    totalTempos,
    totalBreaks,
    doneTempos,
    partialTempos,
    missedTempos,
    pendingTempos,
    rescheduledTempos,
    adherencePct,
    avgDailyStudyMinutes: Math.round(totalStudyMinutes / 7),
    days,
    byBlockType: Array.from(typeMap.values()).sort((a, b) => b.plannedMinutes - a.plannedMinutes),
    bySubject: Array.from(subjectMap.values()).sort((a, b) => b.plannedMinutes - a.plannedMinutes),
  };
}

