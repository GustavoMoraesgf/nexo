import {
  addDaysISO,
  computeStudyDay,
  formatDateBR,
  formatDateISO,
  formatDateShortBR,
  getEssayNormalizedPercent,
  getMonthBounds,
  getWeekBounds,
  parseDateISO,
} from '../rules.ts';
import { computeStudyStreakSummary } from '../studyStreak.ts';
import { computeGamificationSummary } from '../gamification.ts';
import { getSettingValue } from './backup.ts';
import { computeWorkspaceGamification } from './gamificationReader.ts';
import type { AuthUserRow } from './auth.ts';
import type { DbLike } from './types.ts';
import type {
  ExamBoard,
  RankingBoardSummary,
  RankingEssayScoreEntry,
  RankingPeriod,
  RankingPeriodBucket,
  UserRankingEntry,
  UsersRankingPayload,
} from '../types.ts';

const MONTH_NAMES_PT = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro',
];

const MONTH_SHORT_PT = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
const WEEKDAY_SHORT_PT = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'];

export function normalizeRankingPeriod(raw: unknown): RankingPeriod {
  if (raw === 'today' || raw === 'week' || raw === '30d' || raw === 'month' || raw === 'year' || raw === 'all') {
    return raw;
  }
  return 'week';
}

export function normalizeRankingOffset(raw: unknown, period: RankingPeriod): number {
  if (period === 'all') return 0;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return 0;
  const intVal = Math.trunc(parsed);
  return Math.max(-120, Math.min(0, intVal));
}

interface ResolvedPeriodWindow {
  period: RankingPeriod;
  offset: number;
  periodFrom: string | null;
  periodTo: string | null;
  prevPeriodFrom: string | null;
  prevPeriodTo: string | null;
  periodLabel: string;
  prevPeriodLabel: string | null;
  periodDays: number | null;
  weekFrom: string;
  weekTo: string;
  weekDays: string[];
  prevWeekFrom: string;
  prevWeekTo: string;
  monthFrom: string;
  monthTo: string;
  yearFrom: string;
  yearTo: string;
  todayIso: string;
  bucketTemplates: Array<{ label: string; from: string; to: string }>;
}

export function resolveRankingPeriodWindow(
  todayIso: string,
  rawPeriod: RankingPeriod,
  rawOffset: number
): ResolvedPeriodWindow {
  const period = normalizeRankingPeriod(rawPeriod);
  const offset = normalizeRankingOffset(rawOffset, period);
  const todayDt = parseDateISO(todayIso);
  const weekBounds = getWeekBounds(todayIso);
  const prevWeekBounds = getWeekBounds(addDaysISO(weekBounds.from, -1));
  const monthBounds = getMonthBounds(todayDt.getFullYear(), todayDt.getMonth());
  const currentYear = todayDt.getFullYear();
  const yearFrom = `${currentYear}-01-01`;
  const yearTo = `${currentYear}-12-31`;

  if (period === 'today') {
    const targetDay = addDaysISO(todayIso, offset);
    const prevDay = addDaysISO(targetDay, -1);
    const prefix = offset === 0 ? 'Hoje' : offset === -1 ? 'Ontem' : 'Dia';
    return {
      period,
      offset,
      periodFrom: targetDay,
      periodTo: targetDay,
      prevPeriodFrom: prevDay,
      prevPeriodTo: prevDay,
      periodLabel: `${prefix} (${formatDateShortBR(targetDay)})`,
      prevPeriodLabel: offset === 0 ? 'Ontem' : formatDateShortBR(prevDay),
      periodDays: 1,
      weekFrom: weekBounds.from,
      weekTo: weekBounds.to,
      weekDays: weekBounds.days,
      prevWeekFrom: prevWeekBounds.from,
      prevWeekTo: prevWeekBounds.to,
      monthFrom: monthBounds.from,
      monthTo: monthBounds.to,
      yearFrom,
      yearTo,
      todayIso,
      bucketTemplates: [
        { label: '00–04h', from: targetDay, to: targetDay },
        { label: '04–08h', from: targetDay, to: targetDay },
        { label: '08–12h', from: targetDay, to: targetDay },
        { label: '12–16h', from: targetDay, to: targetDay },
        { label: '16–20h', from: targetDay, to: targetDay },
        { label: '20–24h', from: targetDay, to: targetDay },
      ],
    };
  }

  if (period === 'week') {
    const targetRef = addDaysISO(todayIso, offset * 7);
    const w = getWeekBounds(targetRef);
    const prevW = getWeekBounds(addDaysISO(w.from, -1));
    const prefix = offset === 0 ? 'Semana atual' : offset === -1 ? 'Semana passada' : 'Semana';
    return {
      period,
      offset,
      periodFrom: w.from,
      periodTo: w.to,
      prevPeriodFrom: prevW.from,
      prevPeriodTo: prevW.to,
      periodLabel: `${prefix} (${formatDateShortBR(w.from)} a ${formatDateShortBR(w.to)})`,
      prevPeriodLabel: offset === 0 ? 'Semana anterior' : `${formatDateShortBR(prevW.from)} a ${formatDateShortBR(prevW.to)}`,
      periodDays: 7,
      weekFrom: weekBounds.from,
      weekTo: weekBounds.to,
      weekDays: weekBounds.days,
      prevWeekFrom: prevWeekBounds.from,
      prevWeekTo: prevWeekBounds.to,
      monthFrom: monthBounds.from,
      monthTo: monthBounds.to,
      yearFrom,
      yearTo,
      todayIso,
      bucketTemplates: w.days.map((d, idx) => ({
        label: WEEKDAY_SHORT_PT[idx],
        from: d,
        to: d,
      })),
    };
  }

  if (period === '30d') {
    const end = addDaysISO(todayIso, offset * 30);
    const start = addDaysISO(end, -29);
    const prevEnd = addDaysISO(start, -1);
    const prevStart = addDaysISO(prevEnd, -29);
    const prefix = offset === 0 ? 'Últimos 30 dias' : 'Janela de 30 dias';
    const bucketTemplates: Array<{ label: string; from: string; to: string }> = [];
    for (let i = 0; i < 5; i++) {
      const bFrom = addDaysISO(start, i * 6);
      const bTo = addDaysISO(bFrom, 5);
      bucketTemplates.push({
        label: `${formatDateShortBR(bFrom)}`,
        from: bFrom,
        to: bTo,
      });
    }
    return {
      period,
      offset,
      periodFrom: start,
      periodTo: end,
      prevPeriodFrom: prevStart,
      prevPeriodTo: prevEnd,
      periodLabel: `${prefix} (${formatDateShortBR(start)} a ${formatDateShortBR(end)})`,
      prevPeriodLabel: '30 dias anteriores',
      periodDays: 30,
      weekFrom: weekBounds.from,
      weekTo: weekBounds.to,
      weekDays: weekBounds.days,
      prevWeekFrom: prevWeekBounds.from,
      prevWeekTo: prevWeekBounds.to,
      monthFrom: monthBounds.from,
      monthTo: monthBounds.to,
      yearFrom,
      yearTo,
      todayIso,
      bucketTemplates,
    };
  }

  if (period === 'month') {
    const targetMonthDt = new Date(todayDt.getFullYear(), todayDt.getMonth() + offset, 1, 12);
    const targetYear = targetMonthDt.getFullYear();
    const targetMonth0 = targetMonthDt.getMonth();
    const m = getMonthBounds(targetYear, targetMonth0);

    const prevMonthDt = new Date(targetYear, targetMonth0 - 1, 1, 12);
    const prevM = getMonthBounds(prevMonthDt.getFullYear(), prevMonthDt.getMonth());
    const lastDayNum = parseDateISO(m.to).getDate();

    const weekSlices: Array<{ label: string; fromDay: number; toDay: number }> = [
      { label: 'Sem 1', fromDay: 1, toDay: 7 },
      { label: 'Sem 2', fromDay: 8, toDay: 14 },
      { label: 'Sem 3', fromDay: 15, toDay: 21 },
      { label: 'Sem 4', fromDay: 22, toDay: Math.min(28, lastDayNum) },
    ];
    if (lastDayNum > 28) {
      weekSlices.push({ label: 'Sem 5', fromDay: 29, toDay: lastDayNum });
    }
    const bucketTemplates = weekSlices.map((s) => ({
      label: s.label,
      from: formatDateISO(new Date(targetYear, targetMonth0, s.fromDay, 12)),
      to: formatDateISO(new Date(targetYear, targetMonth0, s.toDay, 12)),
    }));

    return {
      period,
      offset,
      periodFrom: m.from,
      periodTo: m.to,
      prevPeriodFrom: prevM.from,
      prevPeriodTo: prevM.to,
      periodLabel: `${MONTH_NAMES_PT[targetMonth0]} de ${targetYear}`,
      prevPeriodLabel: `${MONTH_NAMES_PT[prevMonthDt.getMonth()]} de ${prevMonthDt.getFullYear()}`,
      periodDays: lastDayNum,
      weekFrom: weekBounds.from,
      weekTo: weekBounds.to,
      weekDays: weekBounds.days,
      prevWeekFrom: prevWeekBounds.from,
      prevWeekTo: prevWeekBounds.to,
      monthFrom: monthBounds.from,
      monthTo: monthBounds.to,
      yearFrom,
      yearTo,
      todayIso,
      bucketTemplates,
    };
  }

  if (period === 'year') {
    const targetYear = currentYear + offset;
    const prevYear = targetYear - 1;
    const bucketTemplates = MONTH_SHORT_PT.map((label, mIdx) => {
      const mb = getMonthBounds(targetYear, mIdx);
      return { label, from: mb.from, to: mb.to };
    });

    return {
      period,
      offset,
      periodFrom: `${targetYear}-01-01`,
      periodTo: `${targetYear}-12-31`,
      prevPeriodFrom: `${prevYear}-01-01`,
      prevPeriodTo: `${prevYear}-12-31`,
      periodLabel: `Ano de ${targetYear}`,
      prevPeriodLabel: `Ano de ${prevYear}`,
      periodDays: 365,
      weekFrom: weekBounds.from,
      weekTo: weekBounds.to,
      weekDays: weekBounds.days,
      prevWeekFrom: prevWeekBounds.from,
      prevWeekTo: prevWeekBounds.to,
      monthFrom: monthBounds.from,
      monthTo: monthBounds.to,
      yearFrom,
      yearTo,
      todayIso,
      bucketTemplates,
    };
  }

  // 'all' — Todo o período
  const allMonthBuckets: Array<{ label: string; from: string; to: string }> = [];
  for (let i = 11; i >= 0; i--) {
    const dt = new Date(todayDt.getFullYear(), todayDt.getMonth() - i, 1, 12);
    const mb = getMonthBounds(dt.getFullYear(), dt.getMonth());
    allMonthBuckets.push({
      label: `${MONTH_SHORT_PT[dt.getMonth()]}/${String(dt.getFullYear()).slice(-2)}`,
      from: mb.from,
      to: mb.to,
    });
  }

  return {
    period: 'all',
    offset: 0,
    periodFrom: null,
    periodTo: null,
    prevPeriodFrom: null,
    prevPeriodTo: null,
    periodLabel: 'Todo o período',
    prevPeriodLabel: null,
    periodDays: null,
    weekFrom: weekBounds.from,
    weekTo: weekBounds.to,
    weekDays: weekBounds.days,
    prevWeekFrom: prevWeekBounds.from,
    prevWeekTo: prevWeekBounds.to,
    monthFrom: monthBounds.from,
    monthTo: monthBounds.to,
    yearFrom,
    yearTo,
    todayIso,
    bucketTemplates: allMonthBuckets,
  };
}

function normalizeEssayBoard(raw: string | null | undefined): ExamBoard {
  if (raw === 'UNIRV' || raw === 'UFG' || raw === 'FUVEST') return raw;
  return 'ENEM';
}

function defaultMaxScoreForBoard(board: ExamBoard): number {
  if (board === 'UNIRV') return 8;
  if (board === 'UFG') return 24;
  if (board === 'FUVEST') return 50;
  return 1000;
}

function summarizeEssayScores(scores: RankingEssayScoreEntry[]): {
  gradedCount: number;
  waitingCount: number;
  avgEnemScore: number | null;
  bestEnemScore: number | null;
  avgPct: number | null;
  bestPct: number | null;
  latestScore: RankingEssayScoreEntry | null;
  trendDelta: number | null;
  byBoard: RankingBoardSummary[];
} {
  let gradedCount = 0;
  let waitingCount = 0;
  for (const s of scores) {
    if (s.status === 'graded' || s.status === 'zero') gradedCount += 1;
    else waitingCount += 1;
  }

  const gradedScores = scores.filter((e) => (e.status === 'graded' || e.status === 'zero') && e.total !== null);
  const enemGradedTotals = gradedScores
    .filter((e) => e.exam_board === 'ENEM' && e.total !== null)
    .map((e) => Number(e.total));
  const allNormalizedPcts = gradedScores
    .map((e) => e.normalized_pct)
    .filter((p): p is number => p !== null);

  const avgEnemScore =
    enemGradedTotals.length > 0
      ? Math.round(enemGradedTotals.reduce((a, b) => a + b, 0) / enemGradedTotals.length)
      : null;
  const bestEnemScore = enemGradedTotals.length > 0 ? Math.max(...enemGradedTotals) : null;
  const avgPct =
    allNormalizedPcts.length > 0
      ? Math.round((allNormalizedPcts.reduce((a, b) => a + b, 0) / allNormalizedPcts.length) * 10) / 10
      : null;
  const bestPct = allNormalizedPcts.length > 0 ? Math.max(...allNormalizedPcts) : null;
  const latestScore = gradedScores[0] ?? scores[0] ?? null;

  let trendDelta: number | null = null;
  if (enemGradedTotals.length >= 2) {
    const half = Math.min(3, Math.floor(enemGradedTotals.length / 2));
    const recent = enemGradedTotals.slice(0, half);
    const previous = enemGradedTotals.slice(half, half * 2);
    if (recent.length > 0 && previous.length > 0) {
      const recentAvg = recent.reduce((a, b) => a + b, 0) / recent.length;
      const prevAvg = previous.reduce((a, b) => a + b, 0) / previous.length;
      trendDelta = Math.round(recentAvg - prevAvg);
    }
  }

  const byBoard: RankingBoardSummary[] = (['ENEM', 'UNIRV', 'UFG', 'FUVEST'] as ExamBoard[]).map((board) => {
    const boardAll = scores.filter((e) => e.exam_board === board);
    const boardGraded = boardAll.filter((e) => (e.status === 'graded' || e.status === 'zero') && e.total !== null);
    const totals = boardGraded.map((e) => Number(e.total));
    const pcts = boardGraded.map((e) => e.normalized_pct).filter((p): p is number => p !== null);
    return {
      board,
      total_count: boardAll.length,
      graded_count: boardGraded.length,
      avg_native:
        totals.length > 0
          ? Number((totals.reduce((a, b) => a + b, 0) / totals.length).toFixed(board === 'ENEM' ? 0 : 1))
          : null,
      best_native: totals.length > 0 ? Math.max(...totals) : null,
      avg_pct: pcts.length > 0 ? Math.round((pcts.reduce((a, b) => a + b, 0) / pcts.length) * 10) / 10 : null,
      best_pct: pcts.length > 0 ? Math.max(...pcts) : null,
    };
  });

  return {
    gradedCount,
    waitingCount,
    avgEnemScore,
    bestEnemScore,
    avgPct,
    bestPct,
    latestScore,
    trendDelta,
    byBoard,
  };
}

function summarizeExamPerf(
  examBlockRows: Array<{
    exam_id: number;
    date: string;
    questions: number | null;
    correct: number | null;
    annulled: number | null;
  }>,
  from: string | null,
  to: string | null
): { doneCount: number; avgPct: number | null } {
  const examPerfMap = new Map<number, { correct: number; valid: number }>();
  for (const r of examBlockRows) {
    if (from && to && (!r.date || r.date < from || r.date > to)) continue;
    const exId = Number(r.exam_id);
    const cur = examPerfMap.get(exId) ?? { correct: 0, valid: 0 };
    if (r.questions !== null) {
      const ann = Math.max(0, Number(r.annulled ?? 0));
      const valid = Math.max(0, Number(r.questions ?? 0) - ann);
      cur.valid += valid;
      cur.correct += Math.max(0, Math.min(valid, Number(r.correct ?? 0)));
    }
    examPerfMap.set(exId, cur);
  }
  const percents = Array.from(examPerfMap.values())
    .filter((x) => x.valid > 0)
    .map((x) => (x.correct / x.valid) * 100);

  return {
    doneCount: examPerfMap.size,
    avgPct:
      percents.length > 0
        ? Math.round((percents.reduce((a, b) => a + b, 0) / percents.length) * 10) / 10
        : null,
  };
}

function emptyBoardSummaries(): RankingBoardSummary[] {
  return (['ENEM', 'UNIRV', 'UFG', 'FUVEST'] as ExamBoard[]).map((board) => ({
    board,
    total_count: 0,
    graded_count: 0,
    avg_native: null,
    best_native: null,
    avg_pct: null,
    best_pct: null,
  }));
}

export function readUserRankingEntry(params: {
  user: AuthUserRow;
  isCurrentUser: boolean;
  workspaceDb: DbLike | null | undefined;
  window: ResolvedPeriodWindow;
}): UserRankingEntry {
  const { user, isCurrentUser, workspaceDb, window: w } = params;

  const emptySeries: RankingPeriodBucket[] = w.bucketTemplates.map((b) => ({
    label: b.label,
    sec: 0,
    essays_count: 0,
    from: b.from,
    to: b.to,
  }));

  const emptyEntry: UserRankingEntry = {
    id: user.id,
    username: user.username,
    display_name: user.display_name,
    role: user.role,
    avatar_color: user.avatar_color,
    avatar_url: user.avatar_url ?? null,
    bio: user.bio,
    is_current_user: isCurrentUser,
    period_study_sec: 0,
    prev_period_study_sec: 0,
    period_delta_sec: 0,
    period_delta_pct: null,
    period_sessions_count: 0,
    period_active_days: 0,
    period_goal_hours: w.periodDays !== null ? Math.round((30 * w.periodDays) / 7) : null,
    period_goal_pct: w.periodDays !== null ? 0 : null,
    period_series: emptySeries,
    week_study_sec: 0,
    prev_week_study_sec: 0,
    week_delta_sec: 0,
    week_delta_pct: null,
    week_sessions_count: 0,
    week_active_days: 0,
    week_daily_sec: Array.from({ length: 7 }, () => 0),
    week_goal_hours: 30,
    week_goal_pct: 0,
    month_study_sec: 0,
    year_study_sec: 0,
    total_study_sec: 0,
    total_sessions_count: 0,
    current_streak_days: 0,
    best_streak_days: 0,
    period_essays_total: 0,
    period_essays_graded_count: 0,
    period_essays_waiting_count: 0,
    period_essay_avg_enem_score: null,
    period_essay_best_enem_score: null,
    period_essay_avg_pct: null,
    period_essay_best_pct: null,
    period_essay_latest_score: null,
    period_essay_trend_delta: null,
    period_essays_by_board: emptyBoardSummaries(),
    period_essay_scores: [],
    essays_total: 0,
    essays_week_count: 0,
    essays_month_count: 0,
    essays_graded_count: 0,
    essays_waiting_count: 0,
    essay_avg_enem_score: null,
    essay_best_enem_score: null,
    essay_avg_pct: null,
    essay_best_pct: null,
    essay_latest_score: null,
    essay_trend_delta: null,
    essays_by_board: emptyBoardSummaries(),
    essay_scores: [],
    period_exams_done_count: 0,
    period_exams_avg_pct: null,
    period_tasks_done_count: 0,
    period_tasks_total_count: 0,
    exams_done_count: 0,
    exams_avg_pct: null,
    tasks_done_count: 0,
    tasks_total_count: 0,
    gamification_total_xp: 0,
    gamification_level: 1,
    gamification_rank_title: 'Explorador Curioso',
    gamification_level_progress_pct: 0,
    gamification_achievements_unlocked: 0,
    gamification_achievements_total: 20,
    gamification_quests_completed: 0,
    gamification_quests_total: 7,
    gamification_streak_multiplier: 1,
    gamification_streak_tier_label: 'Base (1x)',
    gamification_pillars: [],
  };

  if (!workspaceDb) return emptyEntry;

  try {
    const weeklyGoalHours = Math.max(1, Number(getSettingValue<number>(workspaceDb, 'weeklyGoalHours', 30)) || 30);
    const minStreakMinutes = Math.max(1, Number(getSettingValue<number>(workspaceDb, 'minStreakMinutes', 15)) || 15);
    const readingGoal = getSettingValue<boolean>(workspaceDb, 'readingCountsTowardStudyGoal', true);
    const readingGoalClause = readingGoal
      ? ''
      : " AND ss.book_id IS NULL AND NOT EXISTS (SELECT 1 FROM subjects s_r WHERE s_r.id = ss.subject_id AND LOWER(s_r.name) = 'leitura')";

    // 1. Study sessions aggregation
    const dayTotals = workspaceDb
      .prepare(
        `SELECT ss.study_day, SUM(ss.duration_sec) as total_sec, COUNT(*) as cnt
         FROM study_sessions ss
         JOIN subjects s ON s.id = ss.subject_id
         WHERE ss.deleted_at IS NULL AND s.deleted_at IS NULL ${readingGoalClause}
         GROUP BY ss.study_day
         ORDER BY ss.study_day ASC`
      )
      .all() as Array<{ study_day: string; total_sec: number; cnt: number }>;

    const daySecMap = new Map<string, number>();
    let weekStudySec = 0;
    let prevWeekStudySec = 0;
    let monthStudySec = 0;
    let yearStudySec = 0;
    let totalStudySec = 0;
    let weekSessionsCount = 0;
    let totalSessionsCount = 0;
    let weekActiveDays = 0;

    let periodStudySec = 0;
    let prevPeriodStudySec = 0;
    let periodSessionsCount = 0;
    let periodActiveDays = 0;

    for (const row of dayTotals) {
      const sec = Math.max(0, Number(row.total_sec || 0));
      const cnt = Math.max(0, Number(row.cnt || 0));
      totalStudySec += sec;
      totalSessionsCount += cnt;
      const d = row.study_day;
      if (d) {
        daySecMap.set(d, (daySecMap.get(d) ?? 0) + sec);
        if (d >= w.weekFrom && d <= w.weekTo) {
          weekStudySec += sec;
          weekSessionsCount += cnt;
          if (sec > 0) weekActiveDays += 1;
        }
        if (d >= w.prevWeekFrom && d <= w.prevWeekTo) {
          prevWeekStudySec += sec;
        }
        if (d >= w.monthFrom && d <= w.monthTo) {
          monthStudySec += sec;
        }
        if (d >= w.yearFrom && d <= w.yearTo) {
          yearStudySec += sec;
        }

        const inPeriod = w.periodFrom && w.periodTo ? d >= w.periodFrom && d <= w.periodTo : true;
        if (inPeriod) {
          periodStudySec += sec;
          periodSessionsCount += cnt;
          if (sec > 0) periodActiveDays += 1;
        }
        if (w.prevPeriodFrom && w.prevPeriodTo && d >= w.prevPeriodFrom && d <= w.prevPeriodTo) {
          prevPeriodStudySec += sec;
        }
      }
    }

    const weekDailySec = w.weekDays.map((d) => daySecMap.get(d) ?? 0);
    const weekDeltaSec = weekStudySec - prevWeekStudySec;
    const weekDeltaPct =
      prevWeekStudySec > 0 ? Math.round(((weekStudySec - prevWeekStudySec) / prevWeekStudySec) * 100) : null;
    const weekGoalPct = Math.min(999, Math.round((weekStudySec / (weeklyGoalHours * 3600)) * 100));

    const periodGoalHours =
      w.period === 'today'
        ? Number((weeklyGoalHours / 7).toFixed(1))
        : w.period === 'week'
          ? weeklyGoalHours
          : w.period === 'year'
            ? weeklyGoalHours * 52
            : w.periodDays !== null
              ? Math.max(1, Math.round((weeklyGoalHours * w.periodDays) / 7))
              : null;

    const periodGoalPct =
      periodGoalHours && periodGoalHours > 0
        ? Math.min(999, Math.round((periodStudySec / (periodGoalHours * 3600)) * 100))
        : null;

    const periodDeltaSec = w.period === 'all' ? 0 : periodStudySec - prevPeriodStudySec;
    const periodDeltaPct =
      w.period !== 'all' && prevPeriodStudySec > 0
        ? Math.round(((periodStudySec - prevPeriodStudySec) / prevPeriodStudySec) * 100)
        : null;

    const dayOffRows = workspaceDb.prepare('SELECT date FROM day_offs').all() as Array<{ date: string }>;
    const userRollover = Number(getSettingValue<number>(workspaceDb, 'rolloverHour', 5)) || 5;
    const userTodayIso = computeStudyDay(Date.now(), userRollover);
    const streak = computeStudyStreakSummary({
      todayIso: userTodayIso > w.todayIso ? userTodayIso : w.todayIso,
      minStreakMinutes,
      dayTotals,
      dayOffDates: dayOffRows.map((r) => r.date),
    });

    // 2. Essays & scores (strictly non-sensitive scoring metadata only — no theme, comments, or attachments)
    const essayRows = workspaceDb
      .prepare(
        `SELECT id, exam_board, max_score, done_date, graded_date, c1, c2, c3, c4, c5, total, status, origin
         FROM essays
         WHERE deleted_at IS NULL
         ORDER BY done_date DESC, id DESC`
      )
      .all() as Array<{
      id: number;
      exam_board: string | null;
      max_score: number | null;
      done_date: string;
      graded_date: string | null;
      c1: number | null;
      c2: number | null;
      c3: number | null;
      c4: number | null;
      c5: number | null;
      total: number | null;
      status: string;
      origin: string;
    }>;

    let essaysWeekCount = 0;
    let essaysMonthCount = 0;

    const essayScores: RankingEssayScoreEntry[] = essayRows.map((row) => {
      const board = normalizeEssayBoard(row.exam_board);
      const maxScore = row.max_score && row.max_score > 0 ? Number(row.max_score) : defaultMaxScoreForBoard(board);
      const status = (
        row.status === 'graded' || row.status === 'zero' || row.status === 'waiting' ? row.status : 'draft'
      ) as RankingEssayScoreEntry['status'];
      const isGraded = status === 'graded' || status === 'zero';
      const numericTotal =
        row.total !== null && row.total !== undefined && Number.isFinite(Number(row.total)) ? Number(row.total) : null;
      const normalizedPct = isGraded ? getEssayNormalizedPercent(numericTotal, maxScore, board) : null;

      if (row.done_date >= w.weekFrom && row.done_date <= w.weekTo) essaysWeekCount += 1;
      if (row.done_date >= w.monthFrom && row.done_date <= w.monthTo) essaysMonthCount += 1;

      return {
        id: Number(row.id),
        exam_board: board,
        max_score: maxScore,
        total: numericTotal,
        normalized_pct: normalizedPct,
        done_date: String(row.done_date || ''),
        graded_date: row.graded_date ? String(row.graded_date) : null,
        status,
        c1: row.c1 !== null && row.c1 !== undefined ? Number(row.c1) : null,
        c2: row.c2 !== null && row.c2 !== undefined ? Number(row.c2) : null,
        c3: row.c3 !== null && row.c3 !== undefined ? Number(row.c3) : null,
        c4: row.c4 !== null && row.c4 !== undefined ? Number(row.c4) : null,
        c5: row.c5 !== null && row.c5 !== undefined ? Number(row.c5) : null,
        origin: String(row.origin || 'free'),
      };
    });

    const periodEssayScores =
      w.periodFrom && w.periodTo
        ? essayScores.filter((e) => e.done_date >= w.periodFrom! && e.done_date <= w.periodTo!)
        : essayScores;

    const allEssayStats = summarizeEssayScores(essayScores);
    const periodEssayStats = summarizeEssayScores(periodEssayScores);

    // 3. Period breakdown series
    let periodSeries: RankingPeriodBucket[];
    if (w.period === 'today' && w.periodFrom) {
      const hourBuckets = [0, 0, 0, 0, 0, 0];
      const todaySessions = workspaceDb
        .prepare(
          `SELECT ss.started_at, ss.duration_sec
           FROM study_sessions ss
           JOIN subjects s ON s.id = ss.subject_id
           WHERE ss.deleted_at IS NULL AND s.deleted_at IS NULL AND ss.study_day = ? ${readingGoalClause}`
        )
        .all(w.periodFrom) as Array<{ started_at: number; duration_sec: number }>;

      for (const s of todaySessions) {
        const dt = new Date(Number(s.started_at));
        const hr = Number.isNaN(dt.getTime()) ? 12 : dt.getHours();
        const bIdx = Math.min(5, Math.max(0, Math.floor(hr / 4)));
        hourBuckets[bIdx] += Math.max(0, Number(s.duration_sec || 0));
      }
      periodSeries = w.bucketTemplates.map((tpl, idx) => ({
        label: tpl.label,
        sec: hourBuckets[idx],
        essays_count: idx === 0 ? periodEssayScores.length : 0,
        from: tpl.from,
        to: tpl.to,
      }));
    } else if (w.period === 'all') {
      // Check if user's sessions/essays span multiple years beyond the last 12 months
      const allYears = new Set<number>();
      for (const row of dayTotals) {
        if (row.study_day && row.total_sec > 0) allYears.add(Number(row.study_day.slice(0, 4)));
      }
      for (const es of essayScores) {
        if (es.done_date) allYears.add(Number(es.done_date.slice(0, 4)));
      }
      const sortedYears = Array.from(allYears)
        .filter((y) => Number.isFinite(y) && y > 2000)
        .sort((a, b) => a - b);

      const firstMonthBoundary = w.bucketTemplates[0]?.from || w.monthFrom;
      const hasOlderThan12Months =
        dayTotals.some((r) => r.study_day && r.study_day < firstMonthBoundary && r.total_sec > 0) ||
        essayScores.some((e) => e.done_date && e.done_date < firstMonthBoundary);

      if (hasOlderThan12Months && sortedYears.length >= 2) {
        periodSeries = sortedYears.map((yr) => {
          const yFrom = `${yr}-01-01`;
          const yTo = `${yr}-12-31`;
          let sec = 0;
          for (const [d, val] of daySecMap.entries()) {
            if (d >= yFrom && d <= yTo) sec += val;
          }
          const eCnt = essayScores.filter((e) => e.done_date >= yFrom && e.done_date <= yTo).length;
          return { label: String(yr), sec, essays_count: eCnt, from: yFrom, to: yTo };
        });
      } else {
        periodSeries = w.bucketTemplates.map((tpl) => {
          let sec = 0;
          for (const [d, val] of daySecMap.entries()) {
            if (d >= tpl.from && d <= tpl.to) sec += val;
          }
          const eCnt = essayScores.filter((e) => e.done_date >= tpl.from && e.done_date <= tpl.to).length;
          return { label: tpl.label, sec, essays_count: eCnt, from: tpl.from, to: tpl.to };
        });
      }
    } else {
      periodSeries = w.bucketTemplates.map((tpl) => {
        let sec = 0;
        for (const [d, val] of daySecMap.entries()) {
          if (d >= tpl.from && d <= tpl.to) sec += val;
        }
        const eCnt = essayScores.filter((e) => e.done_date >= tpl.from && e.done_date <= tpl.to).length;
        return { label: tpl.label, sec, essays_count: eCnt, from: tpl.from, to: tpl.to };
      });
    }

    // 4. Exams accuracy summary (all-time & period)
    const examBlockRows = workspaceDb
      .prepare(
        `SELECT e.id as exam_id, e.date as date, b.questions, b.correct, b.annulled
         FROM exams e
         LEFT JOIN exam_blocks b ON b.exam_id = e.id
         WHERE e.deleted_at IS NULL AND e.status = 'done'`
      )
      .all() as Array<{
      exam_id: number;
      date: string;
      questions: number | null;
      correct: number | null;
      annulled: number | null;
    }>;

    const allExamPerf = summarizeExamPerf(examBlockRows, null, null);
    const periodExamPerf =
      w.periodFrom && w.periodTo
        ? summarizeExamPerf(examBlockRows, w.periodFrom, w.periodTo)
        : allExamPerf;

    // 5. Tasks summary (all-time & period)
    const taskAggAll = workspaceDb
      .prepare(
        `SELECT COUNT(*) as total,
                SUM(CASE WHEN done = 1 THEN 1 ELSE 0 END) as done_cnt
         FROM tasks
         WHERE deleted_at IS NULL`
      )
      .get() as { total: number; done_cnt: number | null } | undefined;

    const taskAggPeriod =
      w.periodFrom && w.periodTo
        ? (workspaceDb
            .prepare(
              `SELECT COUNT(*) as total,
                      SUM(CASE WHEN done = 1 THEN 1 ELSE 0 END) as done_cnt
               FROM tasks
               WHERE deleted_at IS NULL AND date >= ? AND date <= ?`
            )
            .get(w.periodFrom, w.periodTo) as { total: number; done_cnt: number | null } | undefined)
        : taskAggAll;

    const fallbackGamification = computeGamificationSummary({
      totalStudySec: 0,
      todayStudySec: 0,
      weekStudySec: 0,
      subjectsTrackedCount: 0,
      streakDays: 0,
      weekActiveDays: 0,
      pagesReadTotal: 0,
      todayPagesRead: 0,
      weekPagesRead: 0,
      booksDoneCount: 0,
      highlightsCount: 0,
      readingStreakDays: 0,
      essaysGradedCount: 0,
      weekEssaysCount: 0,
      bestEssayNormalizedPct: 0,
      essayBoardsPracticedCount: 0,
      essayRepertoireLinksCount: 0,
      essaysWithRepertoireCount: 0,
      examsDoneCount: 0,
      weekExamsCount: 0,
      totalCorrectAnswers: 0,
      bestExamAccuracyPct: 0,
      avgExamAccuracyPct: null,
      repertoiresCount: 0,
      repertoireReviewsCount: 0,
      errorsReviewedCount: 0,
      weekReviewsCount: 0,
      tasksDoneCount: 0,
      todayTasksDoneCount: 0,
      goalsCompletedCount: 0,
      goalsAvgPct: 0,
      checkinsCount: 0,
      todayHasCheckin: false,
    });

    let gami = fallbackGamification;
    try {
      gami = computeWorkspaceGamification(workspaceDb, w.todayIso);
    } catch {
      gami = fallbackGamification;
    }

    return {
      id: user.id,
      username: user.username,
      display_name: user.display_name,
      role: user.role,
      avatar_color: user.avatar_color,
      avatar_url: user.avatar_url ?? null,
      bio: user.bio,
      is_current_user: isCurrentUser,
      period_study_sec: periodStudySec,
      prev_period_study_sec: prevPeriodStudySec,
      period_delta_sec: periodDeltaSec,
      period_delta_pct: periodDeltaPct,
      period_sessions_count: periodSessionsCount,
      period_active_days: periodActiveDays,
      period_goal_hours: periodGoalHours,
      period_goal_pct: periodGoalPct,
      period_series: periodSeries,
      week_study_sec: weekStudySec,
      prev_week_study_sec: prevWeekStudySec,
      week_delta_sec: weekDeltaSec,
      week_delta_pct: weekDeltaPct,
      week_sessions_count: weekSessionsCount,
      week_active_days: weekActiveDays,
      week_daily_sec: weekDailySec,
      week_goal_hours: weeklyGoalHours,
      week_goal_pct: weekGoalPct,
      month_study_sec: monthStudySec,
      year_study_sec: yearStudySec,
      total_study_sec: totalStudySec,
      total_sessions_count: totalSessionsCount,
      current_streak_days: streak.currentStreak,
      best_streak_days: streak.bestStreak,
      period_essays_total: periodEssayScores.length,
      period_essays_graded_count: periodEssayStats.gradedCount,
      period_essays_waiting_count: periodEssayStats.waitingCount,
      period_essay_avg_enem_score: periodEssayStats.avgEnemScore,
      period_essay_best_enem_score: periodEssayStats.bestEnemScore,
      period_essay_avg_pct: periodEssayStats.avgPct,
      period_essay_best_pct: periodEssayStats.bestPct,
      period_essay_latest_score: periodEssayStats.latestScore,
      period_essay_trend_delta: periodEssayStats.trendDelta,
      period_essays_by_board: periodEssayStats.byBoard,
      period_essay_scores: periodEssayScores,
      essays_total: essayScores.length,
      essays_week_count: essaysWeekCount,
      essays_month_count: essaysMonthCount,
      essays_graded_count: allEssayStats.gradedCount,
      essays_waiting_count: allEssayStats.waitingCount,
      essay_avg_enem_score: allEssayStats.avgEnemScore,
      essay_best_enem_score: allEssayStats.bestEnemScore,
      essay_avg_pct: allEssayStats.avgPct,
      essay_best_pct: allEssayStats.bestPct,
      essay_latest_score: allEssayStats.latestScore,
      essay_trend_delta: allEssayStats.trendDelta,
      essays_by_board: allEssayStats.byBoard,
      essay_scores: essayScores,
      period_exams_done_count: periodExamPerf.doneCount,
      period_exams_avg_pct: periodExamPerf.avgPct,
      period_tasks_done_count: Number(taskAggPeriod?.done_cnt ?? 0),
      period_tasks_total_count: Number(taskAggPeriod?.total ?? 0),
      exams_done_count: allExamPerf.doneCount,
      exams_avg_pct: allExamPerf.avgPct,
      tasks_done_count: Number(taskAggAll?.done_cnt ?? 0),
      tasks_total_count: Number(taskAggAll?.total ?? 0),
      gamification_total_xp: gami.totalXp,
      gamification_level: gami.level,
      gamification_rank_title: gami.rankTitle,
      gamification_level_progress_pct: gami.levelProgressPct,
      gamification_achievements_unlocked: gami.unlockedAchievementsCount,
      gamification_achievements_total: gami.totalAchievementsCount,
      gamification_quests_completed: gami.completedDailyQuestsCount + gami.completedWeeklyQuestsCount,
      gamification_quests_total: gami.totalDailyQuestsCount + gami.totalWeeklyQuestsCount,
      gamification_streak_multiplier: gami.streakMultiplier,
      gamification_streak_tier_label: gami.streakTierLabel,
      gamification_pillars: gami.pillars.map((p) => ({
        category: p.category,
        label: p.label,
        masteryScore: p.masteryScore,
        xpEarned: p.xpEarned,
      })),
    };
  } catch {
    return emptyEntry;
  }
}

export async function buildUsersRankingPayload(params: {
  authDb: DbLike;
  currentUserId: number;
  getWorkspaceDbIfExists: (dbKey: string) => Promise<DbLike | null> | DbLike | null;
  period?: RankingPeriod | string;
  offset?: number;
  referenceTodayIso?: string;
}): Promise<UsersRankingPayload> {
  const { authDb, currentUserId, getWorkspaceDbIfExists, period: rawPeriod, offset: rawOffset, referenceTodayIso } =
    params;

  const currentUserRow = authDb
    .prepare('SELECT * FROM users WHERE id = ? AND deleted_at IS NULL')
    .get(currentUserId) as AuthUserRow | undefined;

  let currentRollover = 5;
  if (currentUserRow) {
    const currentWsDb = await getWorkspaceDbIfExists(currentUserRow.db_key);
    if (currentWsDb) {
      currentRollover = Number(getSettingValue<number>(currentWsDb, 'rolloverHour', 5)) || 5;
    }
  }

  const todayIso = referenceTodayIso || computeStudyDay(Date.now(), currentRollover);
  const period = normalizeRankingPeriod(rawPeriod);
  const offset = normalizeRankingOffset(rawOffset, period);
  const window = resolveRankingPeriodWindow(todayIso, period, offset);

  const userRows = authDb
    .prepare(
      `SELECT * FROM users
       WHERE deleted_at IS NULL AND disabled_at IS NULL AND COALESCE(is_demo, 0) = 0
       ORDER BY CASE WHEN role = 'admin' THEN 0 ELSE 1 END, created_at ASC, id ASC`
    )
    .all() as AuthUserRow[];

  const users: UserRankingEntry[] = [];
  for (const u of userRows) {
    const wsDb = await getWorkspaceDbIfExists(u.db_key);
    users.push(
      readUserRankingEntry({
        user: u,
        isCurrentUser: u.id === currentUserId,
        workspaceDb: wsDb,
        window,
      })
    );
  }

  // Default order: selected period study sec DESC, then total study sec DESC, then period essays DESC
  users.sort((a, b) => {
    if (b.period_study_sec !== a.period_study_sec) return b.period_study_sec - a.period_study_sec;
    if (b.total_study_sec !== a.total_study_sec) return b.total_study_sec - a.total_study_sec;
    if (b.period_essays_total !== a.period_essays_total) return b.period_essays_total - a.period_essays_total;
    return a.id - b.id;
  });

  const pickLeaderId = (
    filterFn: (u: UserRankingEntry) => boolean,
    scoreFn: (u: UserRankingEntry) => number
  ): number | null => {
    const candidates = users.filter(filterFn).sort((a, b) => scoreFn(b) - scoreFn(a));
    return candidates.length > 0 ? candidates[0].id : null;
  };

  const totals = {
    usersCount: users.length,
    totalPeriodStudySec: users.reduce((acc, u) => acc + u.period_study_sec, 0),
    totalPeriodEssaysCount: users.reduce((acc, u) => acc + u.period_essays_total, 0),
    totalPeriodGradedEssaysCount: users.reduce((acc, u) => acc + u.period_essays_graded_count, 0),
    totalWeekStudySec: users.reduce((acc, u) => acc + u.week_study_sec, 0),
    totalMonthStudySec: users.reduce((acc, u) => acc + u.month_study_sec, 0),
    totalYearStudySec: users.reduce((acc, u) => acc + u.year_study_sec, 0),
    totalEssaysCount: users.reduce((acc, u) => acc + u.essays_total, 0),
    totalGradedEssaysCount: users.reduce((acc, u) => acc + u.essays_graded_count, 0),
    totalAllTimeStudySec: users.reduce((acc, u) => acc + u.total_study_sec, 0),
  };

  return {
    period: window.period,
    period_offset: window.offset,
    period_label: window.periodLabel,
    prev_period_label: window.prevPeriodLabel,
    period_from: window.periodFrom,
    period_to: window.periodTo,
    prev_period_from: window.prevPeriodFrom,
    prev_period_to: window.prevPeriodTo,
    week_from: window.weekFrom,
    week_to: window.weekTo,
    prev_week_from: window.prevWeekFrom,
    prev_week_to: window.prevWeekTo,
    month_from: window.monthFrom,
    month_to: window.monthTo,
    year_from: window.yearFrom,
    year_to: window.yearTo,
    today_iso: window.todayIso,
    generated_at: Date.now(),
    totals,
    leaders: {
      periodStudyUserId: pickLeaderId(
        (u) => u.period_study_sec > 0,
        (u) => u.period_study_sec
      ),
      periodEssaysCountUserId: pickLeaderId(
        (u) => u.period_essays_total > 0,
        (u) => u.period_essays_total * 1000 + (u.period_essay_avg_pct ?? 0)
      ),
      periodEssayScoreUserId: pickLeaderId(
        (u) => u.period_essay_avg_pct !== null,
        (u) => (u.period_essay_avg_pct ?? -1) * 100 + (u.period_essay_best_pct ?? -1)
      ),
      weekStudyUserId: pickLeaderId(
        (u) => u.week_study_sec > 0,
        (u) => u.week_study_sec
      ),
      monthStudyUserId: pickLeaderId(
        (u) => u.month_study_sec > 0,
        (u) => u.month_study_sec
      ),
      yearStudyUserId: pickLeaderId(
        (u) => u.year_study_sec > 0,
        (u) => u.year_study_sec
      ),
      essaysCountUserId: pickLeaderId(
        (u) => u.essays_total > 0,
        (u) => u.essays_total * 1000 + (u.essay_avg_pct ?? 0)
      ),
      essayScoreUserId: pickLeaderId(
        (u) => u.essay_avg_pct !== null,
        (u) => (u.essay_avg_pct ?? -1) * 100 + (u.essay_best_pct ?? -1)
      ),
      totalStudyUserId: pickLeaderId(
        (u) => u.total_study_sec > 0,
        (u) => u.total_study_sec
      ),
      streakUserId: pickLeaderId(
        (u) => u.current_streak_days > 0,
        (u) => u.current_streak_days * 1000 + u.best_streak_days
      ),
      xpUserId: pickLeaderId(
        (u) => u.gamification_total_xp > 0,
        (u) => u.gamification_total_xp
      ),
    },
    users,
  };
}
