import { addDaysISO, pad2 } from './rules.ts';
import type {
  QuestionStreakDay,
  QuestionStreakDayStatus,
  QuestionStreakMonthGoal,
  QuestionStreakPayload,
  QuestionStreakSummary,
} from './types.ts';

export const DEFAULT_DAILY_QUESTION_GOAL = 20;

export function isValidMonthIso(month: string): boolean {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(month);
}

export function isValidDateIso(date: string): boolean {
  if (!/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(date)) return false;
  const [y, m, d] = date.split('-').map(Number);
  const dt = new Date(y, m - 1, d, 12, 0, 0, 0);
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
}

export function getDaysInMonth(month: string): number {
  if (!isValidMonthIso(month)) return 30;
  const [y, m] = month.split('-').map(Number);
  return new Date(y, m, 0, 12, 0, 0, 0).getDate();
}

export function getWeekdayForDateIso(dateIso: string): number {
  const [y, m, d] = dateIso.split('-').map(Number);
  return new Date(y, m - 1, d, 12, 0, 0, 0).getDay();
}

const WEEKDAY_SHORT_PT = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'] as const;

export function shiftMonthIso(month: string, delta: number): string {
  const [y, m] = month.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1 + delta, 1, 12, 0, 0, 0);
  return `${dt.getFullYear()}-${pad2(dt.getMonth() + 1)}`;
}

/**
 * Resolves the effective daily question goal for a target `YYYY-MM` month:
 * 1) Exact row configured for `month`
 * 2) Otherwise inherits the most recent configured month strictly before `month`
 * 3) Otherwise falls back to `DEFAULT_DAILY_QUESTION_GOAL` (20)
 */
export function resolveDailyGoalForMonth(
  month: string,
  monthGoals: Array<Pick<QuestionStreakMonthGoal, 'month' | 'daily_goal'>>
): { dailyGoal: number; hasExplicitGoal: boolean; inheritedFromMonth: string | null } {
  const exact = monthGoals.find((g) => g.month === month);
  if (exact && Number.isFinite(Number(exact.daily_goal)) && Number(exact.daily_goal) >= 1) {
    return {
      dailyGoal: Math.round(Number(exact.daily_goal)),
      hasExplicitGoal: true,
      inheritedFromMonth: null,
    };
  }

  const prior = monthGoals
    .filter((g) => g.month < month && Number.isFinite(Number(g.daily_goal)) && Number(g.daily_goal) >= 1)
    .sort((a, b) => b.month.localeCompare(a.month))[0];

  if (prior) {
    return {
      dailyGoal: Math.round(Number(prior.daily_goal)),
      hasExplicitGoal: false,
      inheritedFromMonth: prior.month,
    };
  }

  return {
    dailyGoal: DEFAULT_DAILY_QUESTION_GOAL,
    hasExplicitGoal: false,
    inheritedFromMonth: null,
  };
}

export function computeQuestionStreakSummary(params: {
  month: string;
  todayIso: string;
  monthGoals: QuestionStreakMonthGoal[];
  dayRecords: Array<{
    date: string;
    count: number;
    timer_count?: number;
    note?: string | null;
    updated_at?: number;
  }>;
}): QuestionStreakPayload {
  const safeMonth = isValidMonthIso(params.month) ? params.month : params.todayIso.slice(0, 7);
  const todayIso = isValidDateIso(params.todayIso) ? params.todayIso : new Date().toISOString().slice(0, 10);
  const currentMonthIso = todayIso.slice(0, 7);

  const goalResolution = resolveDailyGoalForMonth(safeMonth, params.monthGoals);
  const dailyGoal = goalResolution.dailyGoal;
  const daysInMonth = getDaysInMonth(safeMonth);

  const recordMap = new Map<
    string,
    { count: number; timerCount: number; note: string | null; updatedAt: number | null }
  >();
  for (const row of params.dayRecords) {
    if (!isValidDateIso(row.date)) continue;
    const count = Math.max(0, Math.round(Number(row.count) || 0));
    const timerCount = Math.max(0, Math.round(Number(row.timer_count) || 0));
    recordMap.set(row.date, {
      count,
      timerCount,
      note: row.note ?? null,
      updatedAt: typeof row.updated_at === 'number' ? row.updated_at : null,
    });
  }

  const days: QuestionStreakDay[] = [];
  let totalQuestions = 0;
  let daysHit = 0;
  let daysBelow = 0;
  let recordedDaysCount = 0;

  for (let dayNum = 1; dayNum <= daysInMonth; dayNum++) {
    const date = `${safeMonth}-${pad2(dayNum)}`;
    const isFuture = date > todayIso;
    const isToday = date === todayIso;
    const rec = recordMap.get(date);
    const weekdayIdx = getWeekdayForDateIso(date);

    let status: QuestionStreakDayStatus = 'empty';
    let count: number | null = null;
    let timerCount = 0;

    if (isFuture) {
      status = 'future';
      count = null;
    } else if (rec) {
      count = rec.count;
      timerCount = rec.timerCount;
      recordedDaysCount += 1;
      totalQuestions += count;
      if (count >= dailyGoal) {
        status = 'hit';
        daysHit += 1;
      } else {
        status = 'below';
        daysBelow += 1;
      }
    }

    days.push({
      date,
      dayNumber: dayNum,
      weekdayShort: WEEKDAY_SHORT_PT[weekdayIdx],
      count,
      timerCount,
      note: rec?.note ?? null,
      goal: dailyGoal,
      status,
      isToday,
      isFuture,
    });
  }

  const daysEligible =
    safeMonth < currentMonthIso
      ? daysInMonth
      : safeMonth === currentMonthIso
        ? Math.max(1, Math.min(daysInMonth, Number(todayIso.slice(8, 10))))
        : 0;

  const targetMonthQuestions = dailyGoal * daysInMonth;
  const targetElapsedQuestions = dailyGoal * Math.max(0, daysEligible);
  const daysHitRatioPct = daysEligible > 0 ? Math.min(100, Math.round((daysHit / daysEligible) * 100)) : 0;
  const monthlyProgressPct =
    targetMonthQuestions > 0 ? Math.min(100, Math.round((totalQuestions / targetMonthQuestions) * 100)) : 0;
  const dailyAverage = daysEligible > 0 ? Number((totalQuestions / daysEligible).toFixed(1)) : 0;
  const recordedAverage = recordedDaysCount > 0 ? Number((totalQuestions / recordedDaysCount).toFixed(1)) : 0;

  // Global streaks across all recorded history up to todayIso
  const goalByMonthCache = new Map<string, number>();
  const getGoalForDate = (dateIso: string): number => {
    const m = dateIso.slice(0, 7);
    const cached = goalByMonthCache.get(m);
    if (cached !== undefined) return cached;
    const resolved = resolveDailyGoalForMonth(m, params.monthGoals).dailyGoal;
    goalByMonthCache.set(m, resolved);
    return resolved;
  };

  const hitDatesSorted = Array.from(recordMap.entries())
    .filter(([date, rec]) => date <= todayIso && rec.count >= getGoalForDate(date))
    .map(([date]) => date)
    .sort();

  const hitSet = new Set(hitDatesSorted);

  // Best streak across entire history
  let bestStreak = 0;
  let running = 0;
  let prevHitDate: string | null = null;
  for (const date of hitDatesSorted) {
    if (prevHitDate && addDaysISO(prevHitDate, 1) === date) {
      running += 1;
    } else {
      running = 1;
    }
    if (running > bestStreak) bestStreak = running;
    prevHitDate = date;
  }

  // Current streak: include today if today already hit goal; otherwise keep yesterday's active streak alive until end of today
  let currentStreak = 0;
  let cursor = hitSet.has(todayIso) ? todayIso : addDaysISO(todayIso, -1);
  while (hitSet.has(cursor)) {
    currentStreak += 1;
    cursor = addDaysISO(cursor, -1);
  }

  const todayRecord = recordMap.get(todayIso);
  const todayGoal = getGoalForDate(todayIso);

  const summary: QuestionStreakSummary = {
    currentStreak,
    bestStreak,
    dailyGoal,
    hasExplicitGoal: goalResolution.hasExplicitGoal,
    inheritedFromMonth: goalResolution.inheritedFromMonth,
    totalQuestions,
    daysHit,
    daysBelow,
    recordedDaysCount,
    daysEligible,
    daysInMonth,
    targetMonthQuestions,
    targetElapsedQuestions,
    daysHitRatioPct,
    monthlyProgressPct,
    dailyAverage,
    recordedAverage,
    todayQuestions: todayRecord?.count ?? 0,
    todayTimerQuestions: todayRecord?.timerCount ?? 0,
    todayGoal,
    todayHit: Boolean(todayRecord && todayRecord.count >= todayGoal),
  };

  return {
    month: safeMonth,
    todayIso,
    days,
    summary,
  };
}
