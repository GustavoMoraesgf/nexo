import {
  addDaysISO,
  computeDaysDiff,
  computeStudyDay,
  formatDateBR,
  parseDateISO,
  taskOccursOnDate,
} from './rules.ts';
import type {
  RepeatRule,
  StudyCheckin,
  YieldDayPoint,
  YieldExamCorrelation,
  YieldLateNightEpisode,
  YieldLoadZone,
  YieldPanoramaCard,
  YieldPayload,
  YieldScheduleSummary,
  YieldSleepBucketStat,
  YieldSleepStatus,
  YieldZoneStat,
} from './types.ts';
import { computeBlockDurationMinutes, WEEKLY_DAYS_META } from './weeklySchedule.ts';

const WEEKDAY_SHORT = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

export const LOAD_ZONE_META: Record<
  YieldLoadZone,
  { label: string; rangeHint: string; order: number }
> = {
  rest: { label: 'Descanso (0h)', rangeHint: '0h na véspera', order: 0 },
  light: { label: 'Carga Leve', rangeHint: '0,1h – 3,9h na véspera', order: 1 },
  balanced: { label: 'Carga Equilibrada', rangeHint: '4h – 9,5h na véspera', order: 2 },
  heavy: { label: 'Carga Pesada', rangeHint: '9,6h – 11,9h na véspera', order: 3 },
  overload: { label: 'Sobrecarga Extrema', rangeHint: '12h+ na véspera', order: 4 },
};

export interface YieldSessionInput {
  id: number;
  subject_id: number;
  started_at: number;
  ended_at: number;
  duration_sec: number;
  study_day: string;
}

export interface YieldExamInput {
  id: number;
  name: string;
  date: string;
  status: string;
  duration_sec: number;
  percent: number | null;
  avg_tri: number | null;
  min_per_question: number | null;
  essay_total: number | null;
}

export interface YieldEssayInput {
  id: number;
  theme: string;
  done_date: string;
  total: number | null;
  status: string;
  time_spent_sec: number | null;
}

export interface YieldTaskInput {
  id: number;
  date: string;
  repeat_rule: RepeatRule | string | null;
  done: number;
  duration_min: number | null;
}

export interface YieldTaskOccInput {
  task_id: number;
  occ_date: string;
  done: number;
}

export interface YieldErrorInput {
  id: number;
  reason: string;
  created_at: number;
}

export interface YieldScheduleTemplateInput {
  day_of_week: number;
  start_time: string;
  end_time: string;
  active: number;
}

export interface YieldScheduleEntryInput {
  entry_date: string;
  day_of_week: number;
  start_time: string;
  end_time: string;
  status: string;
  feedback_focus: number | null;
  feedback_fatigue: number | null;
}

export interface YieldAnalyticsInput {
  from: string;
  to: string;
  todayIso: string;
  range: string;
  rolloverHour: number;
  sessions: YieldSessionInput[];
  exams: YieldExamInput[];
  essays: YieldEssayInput[];
  tasks: YieldTaskInput[];
  taskOccurrences: YieldTaskOccInput[];
  errors: YieldErrorInput[];
  dayOffs: Array<{ date: string }>;
  checkins: StudyCheckin[];
  scheduleTemplates?: YieldScheduleTemplateInput[];
  scheduleEntries?: YieldScheduleEntryInput[];
}

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

function round1(n: number): number {
  return Number(n.toFixed(1));
}

function round2(n: number): number {
  return Number(n.toFixed(2));
}

function avgNums(nums: number[]): number | null {
  if (nums.length === 0) return null;
  return nums.reduce((a, b) => a + b, 0) / nums.length;
}

function parseRepeatRule(raw: RepeatRule | string | null | undefined): RepeatRule | null {
  if (!raw) return null;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed || trimmed === 'none') return null;
    try {
      return JSON.parse(trimmed) as RepeatRule;
    } catch {
      return null;
    }
  }
  return raw;
}

function formatClock(ms: number): string {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function classifyLoadZone(prevDayHours: number): YieldLoadZone {
  if (prevDayHours <= 0.05) return 'rest';
  if (prevDayHours < 4) return 'light';
  if (prevDayHours <= 9.5) return 'balanced';
  if (prevDayHours < 12) return 'heavy';
  return 'overload';
}

export function parseCheckinBedWakeSleepHours(
  bedtime: string | null | undefined,
  wakeTime: string | null | undefined
): number | null {
  if (!bedtime || !wakeTime) return null;
  const bm = /^(\d{2}):(\d{2})$/.exec(bedtime.trim());
  const wm = /^(\d{2}):(\d{2})$/.exec(wakeTime.trim());
  if (!bm || !wm) return null;
  const bMin = Number(bm[1]) * 60 + Number(bm[2]);
  const wMin = Number(wm[1]) * 60 + Number(wm[2]);
  if (bMin >= 24 * 60 || wMin >= 24 * 60) return null;
  const diffMin = wMin >= bMin ? wMin - bMin : 24 * 60 - bMin + wMin;
  const hours = diffMin / 60;
  if (hours <= 0.5 || hours > 18) return null;
  return round1(hours);
}

/**
 * Calcula quantos minutos de uma sessão acontecem na janela de madrugada
 * que antecede `dayIso` (entre 23:00 do dia anterior e 04:59 de `dayIso`).
 */
function computeOvernightLateNightWindowMs(
  dayIso: string,
  prevDaySessions: YieldSessionInput[]
): { lateNightMs: number; latestNightEndMs: number | null } {
  const dObj = parseDateISO(dayIso);
  const prevObj = parseDateISO(addDaysISO(dayIso, -1));
  const lateWindowStart = new Date(
    prevObj.getFullYear(),
    prevObj.getMonth(),
    prevObj.getDate(),
    23,
    0,
    0,
    0
  ).getTime();
  const lateWindowEnd = new Date(
    dObj.getFullYear(),
    dObj.getMonth(),
    dObj.getDate(),
    5,
    0,
    0,
    0
  ).getTime();

  let lateNightMs = 0;
  let latestNightEndMs: number | null = null;

  for (const s of prevDaySessions) {
    if (s.ended_at <= s.started_at) continue;
    const overlapStart = Math.max(s.started_at, lateWindowStart);
    const overlapEnd = Math.min(s.ended_at, lateWindowEnd);
    if (overlapEnd > overlapStart) {
      lateNightMs += overlapEnd - overlapStart;
      if (latestNightEndMs === null || s.ended_at > latestNightEndMs) {
        latestNightEndMs = s.ended_at;
      }
    }
  }

  return { lateNightMs, latestNightEndMs };
}

export function buildYieldAnalysis(input: YieldAnalyticsInput): YieldPayload {
  const { from, to, todayIso, range, rolloverHour } = input;
  const spanDays = Math.max(1, computeDaysDiff(from, to) + 1);
  const extFrom = addDaysISO(from, -2);
  const totalLoopDays = Math.max(1, computeDaysDiff(extFrom, to) + 1);

  // Index sessions by study_day
  const sessionsByDay = new Map<string, YieldSessionInput[]>();
  const studySecByDay = new Map<string, number>();

  for (const s of input.sessions) {
    const day = s.study_day || computeStudyDay(s.started_at, rolloverHour);
    const arr = sessionsByDay.get(day) ?? [];
    arr.push(s);
    sessionsByDay.set(day, arr);
    studySecByDay.set(day, (studySecByDay.get(day) ?? 0) + Math.max(0, s.duration_sec));
  }

  // Sort day sessions chronologically
  for (const arr of sessionsByDay.values()) {
    arr.sort((a, b) => a.started_at - b.started_at);
  }

  // Index checkins by date
  const checkinByDay = new Map<string, StudyCheckin>();
  for (const c of input.checkins) {
    checkinByDay.set(c.date, c);
  }

  // Index dayOffs
  const dayOffSet = new Set(input.dayOffs.map((d) => d.date));

  // Index done exams by date (keep primary/highest-question or average if multiple on same day)
  const doneExams = input.exams
    .filter((e) => e.status === 'done' && e.date)
    .sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id);
  const examsByDay = new Map<string, YieldExamInput[]>();
  for (const ex of doneExams) {
    const list = examsByDay.get(ex.date) ?? [];
    list.push(ex);
    examsByDay.set(ex.date, list);
  }

  // Index essays by done_date
  const gradedEssays = input.essays
    .filter((e) => (e.status === 'graded' || e.status === 'zero') && typeof e.total === 'number' && e.done_date)
    .sort((a, b) => a.done_date.localeCompare(b.done_date) || a.id - b.id);
  const essaysByDay = new Map<string, YieldEssayInput[]>();
  for (const es of gradedEssays) {
    const list = essaysByDay.get(es.done_date) ?? [];
    list.push(es);
    essaysByDay.set(es.done_date, list);
  }

  // Index errors by study_day
  const errorsByDay = new Map<string, { total: number; distraction: number }>();
  for (const er of input.errors) {
    const day = computeStudyDay(er.created_at, rolloverHour);
    const rec = errorsByDay.get(day) ?? { total: 0, distraction: 0 };
    rec.total += 1;
    if (er.reason === 'desatencao' || er.reason === 'tempo') {
      rec.distraction += 1;
    }
    errorsByDay.set(day, rec);
  }

  // Index task occurrences
  const occDoneMap = new Map<string, number>();
  for (const o of input.taskOccurrences) {
    occDoneMap.set(`${o.task_id}:${o.occ_date}`, o.done);
  }

  // Build DayPoints for [extFrom..to], keep [from..to] in trajectory
  const dayPointMap = new Map<string, YieldDayPoint>();
  const trajectory: YieldDayPoint[] = [];
  const lateNightEpisodes: YieldLateNightEpisode[] = [];

  for (let i = 0; i < totalLoopDays; i++) {
    const d = addDaysISO(extFrom, i);
    const prevDate = addDaysISO(d, -1);
    const prev2Date = addDaysISO(d, -2);
    const dObj = parseDateISO(d);
    const weekdayShort = WEEKDAY_SHORT[dObj.getDay()];

    const studyHours = round2((studySecByDay.get(d) ?? 0) / 3600);
    const prevDayHours = round2((studySecByDay.get(prevDate) ?? 0) / 3600);
    const prev2DayHours = round2(prevDayHours + (studySecByDay.get(prev2Date) ?? 0) / 3600);
    const loadZone = classifyLoadZone(prevDayHours);

    const todaySessions = sessionsByDay.get(d) ?? [];
    const prevSessions = sessionsByDay.get(prevDate) ?? [];

    // Overnight transition: late-night study from night before (23:00 of prevDate -> 05:00 of d)
    const { lateNightMs, latestNightEndMs } = computeOvernightLateNightWindowMs(d, prevSessions);
    const lateNightMin = Math.round(lateNightMs / 60000);
    const lastPrevSession = prevSessions.length > 0 ? prevSessions[prevSessions.length - 1] : null;
    const latestEndMs = latestNightEndMs ?? (lastPrevSession ? lastPrevSession.ended_at : null);
    const latestEndClock = latestNightEndMs !== null ? formatClock(latestNightEndMs) : null;

    // Early morning start on day `d` (clock hour >= rolloverHour and < 9)
    const morningSessions = todaySessions.filter((s) => {
      const h = new Date(s.started_at).getHours();
      return h >= rolloverHour && h < 23;
    });
    const firstTodaySession = morningSessions[0] ?? todaySessions[0] ?? null;
    const firstStartHour = firstTodaySession ? new Date(firstTodaySession.started_at).getHours() : null;
    const earlyStart = firstStartHour !== null && firstStartHour >= rolloverHour && firstStartHour < 9;
    const firstStartClock = firstTodaySession ? formatClock(firstTodaySession.started_at) : null;

    // Gap between last session of prevDate and first morning session of d
    let overnightGapHours: number | null = null;
    if (latestEndMs !== null && firstTodaySession) {
      const gapHrs = (firstTodaySession.started_at - latestEndMs) / 3_600_000;
      if (gapHrs > 0 && gapHrs <= 18) {
        overnightGapHours = round1(gapHrs);
      }
    }

    const dayExams = examsByDay.get(d) ?? [];
    const dayEssays = essaysByDay.get(d) ?? [];
    const hasExamToday = dayExams.length > 0;

    // If user didn't log morning study on an exam day after studying past 23:30,
    // assume standard 08:00 exam wake/start for overnight recovery calculation
    let examAssumedGapHours: number | null = null;
    if (overnightGapHours === null && hasExamToday && lateNightMin >= 15 && latestEndMs !== null) {
      const examMorningMs = new Date(
        dObj.getFullYear(),
        dObj.getMonth(),
        dObj.getDate(),
        8,
        0,
        0,
        0
      ).getTime();
      const gap = (examMorningMs - latestEndMs) / 3_600_000;
      if (gap > 1 && gap <= 12) {
        examAssumedGapHours = round1(gap);
      }
    }

    const effectiveGapForSleep = overnightGapHours ?? examAssumedGapHours;
    const lateNightStudy = lateNightMin >= 15;
    const lateNightThenEarly =
      lateNightStudy &&
      (earlyStart || (effectiveGapForSleep !== null && effectiveGapForSleep < 7.5) || hasExamToday);

    // Check-in + Sleep resolution
    const checkin = checkinByDay.get(d) ?? null;
    let effectiveSleepHours: number | null = null;
    let sleepSource: 'checkin' | 'inferred' | 'none' = 'none';

    if (checkin && typeof checkin.sleep_hours === 'number' && !Number.isNaN(checkin.sleep_hours)) {
      effectiveSleepHours = round1(clamp(checkin.sleep_hours, 0, 24));
      sleepSource = 'checkin';
    } else if (checkin) {
      const derived = parseCheckinBedWakeSleepHours(checkin.bedtime, checkin.wake_time);
      if (derived !== null) {
        effectiveSleepHours = derived;
        sleepSource = 'checkin';
      }
    }

    if (effectiveSleepHours === null && effectiveGapForSleep !== null) {
      if (effectiveGapForSleep >= 2 && effectiveGapForSleep <= 11.5) {
        effectiveSleepHours = round1(clamp(effectiveGapForSleep - 0.65, 2.0, 9.5));
        sleepSource = 'inferred';
      }
    }

    let sleepStatus: YieldSleepStatus = 'unknown';
    if (effectiveSleepHours !== null) {
      if (effectiveSleepHours < 6 || (lateNightThenEarly && effectiveSleepHours < 6.5)) {
        sleepStatus = 'deprived';
      } else if (effectiveSleepHours < 7) {
        sleepStatus = 'short';
      } else {
        sleepStatus = 'rested';
      }
    } else if (lateNightThenEarly) {
      sleepStatus = 'deprived';
    }

    // Tasks for day d (only compute for range [from..to] to save work, or all)
    let tasksTotal = 0;
    let tasksDone = 0;
    if (d >= from && d <= to) {
      for (const t of input.tasks) {
        const repeat = parseRepeatRule(t.repeat_rule);
        if (taskOccursOnDate(t.date, repeat, d)) {
          tasksTotal += 1;
          const isDone =
            !repeat || repeat.type === 'none'
              ? Number(t.done) === 1
              : (occDoneMap.get(`${t.id}:${d}`) ?? 0) === 1;
          if (isDone) tasksDone += 1;
        }
      }
    }
    const taskCompletionPct = tasksTotal > 0 ? Math.round((tasksDone / tasksTotal) * 100) : null;

    const errRec = errorsByDay.get(d) ?? { total: 0, distraction: 0 };

    // Readiness score
    let readiness = 82;
    if (effectiveSleepHours !== null) {
      if (effectiveSleepHours < 5) readiness -= 32;
      else if (effectiveSleepHours < 6) readiness -= 22;
      else if (effectiveSleepHours < 7) readiness -= 10;
      else if (effectiveSleepHours <= 9) readiness += 8;
      else readiness += 4;
    }
    if (prevDayHours >= 14) readiness -= 28;
    else if (prevDayHours >= 12) readiness -= 22;
    else if (prevDayHours >= 9.6) readiness -= 12;
    else if (prevDayHours >= 4) readiness += 8;
    else if (prevDayHours === 0) readiness += 4;

    if (prev2DayHours >= 22) readiness -= 10;
    if (lateNightThenEarly) readiness -= 12;

    if (checkin) {
      if (typeof checkin.energy_level === 'number') {
        readiness += (checkin.energy_level - 3) * 5;
      }
      if (typeof checkin.fatigue_level === 'number') {
        readiness -= (checkin.fatigue_level - 3) * 5;
      }
      if (Number(checkin.caffeine_late) === 1) {
        readiness -= 4;
      }
    }
    if (dayOffSet.has(d)) readiness += 4;

    const readinessScore = Math.round(clamp(readiness, 10, 100));
    const fatigueRiskScore = Math.round(clamp(100 - readinessScore, 0, 100));

    const validExamPcts = dayExams.map((e) => e.percent).filter((p): p is number => p !== null);
    const validExamTris = dayExams.map((e) => e.avg_tri).filter((t): t is number => t !== null);
    const validEssayTotals = dayEssays.map((e) => e.total).filter((t): t is number => t !== null);

    const examPercent = validExamPcts.length > 0 ? Math.round(avgNums(validExamPcts)!) : null;
    const examTri = validExamTris.length > 0 ? round1(avgNums(validExamTris)!) : null;
    const essayTotal = validEssayTotals.length > 0 ? Math.round(avgNums(validEssayTotals)!) : null;

    const point: YieldDayPoint = {
      date: d,
      label: `${d.slice(8, 10)}/${d.slice(5, 7)}`,
      weekdayShort,
      studyHours,
      prevDayHours,
      prev2DayHours,
      loadZone,
      lateNightStudy,
      lateNightMin,
      latestEndClock,
      earlyStart,
      firstStartClock,
      lateNightThenEarly,
      overnightGapHours: effectiveGapForSleep,
      effectiveSleepHours,
      sleepSource,
      sleepStatus,
      energyLevel: checkin?.energy_level ?? null,
      fatigueLevel: checkin?.fatigue_level ?? null,
      sleepQuality: checkin?.sleep_quality ?? null,
      caffeineLate: Number(checkin?.caffeine_late ?? 0) === 1,
      readinessScore,
      fatigueRiskScore,
      tasksTotal,
      tasksDone,
      taskCompletionPct,
      errorsCount: errRec.total,
      distractionErrorsCount: errRec.distraction,
      dayOff: dayOffSet.has(d),
      examPercent,
      examTri,
      examName: dayExams[0]?.name ?? null,
      essayTotal,
      essayTheme: dayEssays[0]?.theme ?? null,
    };

    dayPointMap.set(d, point);
    if (d >= from && d <= to) {
      trajectory.push(point);

      if (lateNightStudy) {
        lateNightEpisodes.push({
          date: d,
          prevDate,
          weekdayPair: `${WEEKDAY_SHORT[parseDateISO(prevDate).getDay()]} noite → ${weekdayShort} manhã`,
          latestEndClock: latestEndClock ?? '00:00',
          nextStartClock: firstStartClock ?? (hasExamToday ? '08:00 (prova)' : null),
          overnightGapHours: effectiveGapForSleep,
          lateNightMin,
          nextDayStudyHours: studyHours,
          nextDayExamName: dayExams[0]?.name ?? null,
          nextDayExamPercent: examPercent,
          nextDayEssayTotal: essayTotal,
          nextDayTaskPct: taskCompletionPct,
        });
      }
    }
  }

  // Pair every completed exam & graded essay inside [from..to] with its D-1 & sleep context
  const examCorrelations: YieldExamCorrelation[] = [];

  const buildVerdict = (
    dp: YieldDayPoint,
    scorePct: number | null,
    essayTotal: number | null
  ): {
    tag: YieldExamCorrelation['verdictTag'];
    label: string;
    explanation: string;
  } => {
    const prevWeekday = WEEKDAY_SHORT[parseDateISO(addDaysISO(dp.date, -1)).getDay()];
    const hasBadSleep = dp.sleepStatus === 'deprived' || dp.lateNightThenEarly;
    const isOverload = dp.loadZone === 'overload' || dp.loadZone === 'heavy';

    if (hasBadSleep && isOverload) {
      return {
        tag: 'sleep_deprived',
        label: 'Fadiga + Privação de Sono',
        explanation: `Véspera (${prevWeekday}) com ${dp.prevDayHours}h de carga e apenas ${
          dp.effectiveSleepHours !== null ? `${dp.effectiveSleepHours}h` : 'pouco'
        } de sono antes da prova.`,
      };
    }
    if (hasBadSleep) {
      return {
        tag: 'sleep_deprived',
        label: 'Impacto de Madrugada / Sono Curto',
        explanation: dp.lateNightThenEarly
          ? `Estudo até ${dp.latestEndClock ?? 'tarde'} na véspera seguido de início cedo (${dp.firstStartClock ?? 'manhã'}).`
          : `Sono reduzido (${dp.effectiveSleepHours ?? '<6'}h) na noite anterior à avaliação.`,
      };
    }
    if (isOverload) {
      return {
        tag: 'overload',
        label: 'Sobrecarga na Véspera',
        explanation: `Você estudou ${dp.prevDayHours}h na ${prevWeekday}, entrando com alta fadiga acumulada (${dp.fatigueRiskScore}/100).`,
      };
    }
    if (dp.loadZone === 'balanced' && (dp.sleepStatus === 'rested' || dp.sleepStatus === 'unknown')) {
      return {
        tag: 'ideal',
        label: 'Ritmo Ideal Pré-Prova',
        explanation: `${prevWeekday} equilibrada (${dp.prevDayHours}h) preservou energia e clareza mental (${
          scorePct !== null ? `${scorePct}% de acertos` : `${essayTotal ?? 0} pts`
        }).`,
      };
    }
    if (dp.loadZone === 'rest' || dp.loadZone === 'light') {
      return {
        tag: 'rest_boost',
        label: 'Descanso Estratégico',
        explanation: `Carga leve na ${prevWeekday} (${dp.prevDayHours}h) favoreceu recuperação cognitiva antes do teste.`,
      };
    }
    return {
      tag: 'neutral',
      label: 'Condição Regular',
      explanation: `Véspera com ${dp.prevDayHours}h de estudo e prontidão estimada de ${dp.readinessScore}/100.`,
    };
  };

  for (const ex of doneExams) {
    if (range !== 'all' && (ex.date < from || ex.date > to)) continue;
    const dp = dayPointMap.get(ex.date);
    if (!dp) continue;
    const verdict = buildVerdict(dp, ex.percent, null);
    examCorrelations.push({
      id: ex.id,
      kind: 'exam',
      title: ex.name,
      date: ex.date,
      weekdayShort: dp.weekdayShort,
      scorePercent: ex.percent,
      triScore: ex.avg_tri,
      essayTotal: ex.essay_total,
      minPerQuestion: ex.min_per_question,
      prevDayHours: dp.prevDayHours,
      prev2DayHours: dp.prev2DayHours,
      loadZone: dp.loadZone,
      loadZoneLabel: LOAD_ZONE_META[dp.loadZone].label,
      effectiveSleepHours: dp.effectiveSleepHours,
      sleepSource: dp.sleepSource,
      sleepStatus: dp.sleepStatus,
      hadLateNightBefore: dp.lateNightStudy,
      lateNightThenEarly: dp.lateNightThenEarly,
      readinessScore: dp.readinessScore,
      verdictTag: verdict.tag,
      verdictLabel: verdict.label,
      explanation: verdict.explanation,
    });
  }

  for (const es of gradedEssays) {
    if (range !== 'all' && (es.done_date < from || es.done_date > to)) continue;
    const dp = dayPointMap.get(es.done_date);
    if (!dp) continue;
    const scorePct = es.total !== null ? Math.round((es.total / 1000) * 100) : null;
    const verdict = buildVerdict(dp, null, es.total);
    examCorrelations.push({
      id: es.id,
      kind: 'essay',
      title: `Redação: ${es.theme}`,
      date: es.done_date,
      weekdayShort: dp.weekdayShort,
      scorePercent: scorePct,
      triScore: null,
      essayTotal: es.total,
      minPerQuestion: es.time_spent_sec ? round2(es.time_spent_sec / 60) : null,
      prevDayHours: dp.prevDayHours,
      prev2DayHours: dp.prev2DayHours,
      loadZone: dp.loadZone,
      loadZoneLabel: LOAD_ZONE_META[dp.loadZone].label,
      effectiveSleepHours: dp.effectiveSleepHours,
      sleepSource: dp.sleepSource,
      sleepStatus: dp.sleepStatus,
      hadLateNightBefore: dp.lateNightStudy,
      lateNightThenEarly: dp.lateNightThenEarly,
      readinessScore: dp.readinessScore,
      verdictTag: verdict.tag,
      verdictLabel: verdict.label,
      explanation: verdict.explanation,
    });
  }

  examCorrelations.sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id);

  // Aggregate by Pre-Exam Load Zone
  const zonesOrder: YieldLoadZone[] = ['rest', 'light', 'balanced', 'heavy', 'overload'];
  const byPrevDayZone: YieldZoneStat[] = zonesOrder.map((zone) => {
    const items = examCorrelations.filter((c) => c.loadZone === zone);
    const examsOnly = items.filter((c) => c.kind === 'exam');
    const essaysOnly = items.filter((c) => c.kind === 'essay');
    const pcts = examsOnly.map((e) => e.scorePercent).filter((v): v is number => v !== null);
    const tris = examsOnly.map((e) => e.triScore).filter((v): v is number => v !== null);
    const essayTotals = essaysOnly.map((e) => e.essayTotal).filter((v): v is number => v !== null);
    const minPqs = examsOnly.map((e) => e.minPerQuestion).filter((v): v is number => v !== null);

    return {
      zone,
      label: LOAD_ZONE_META[zone].label,
      rangeHint: LOAD_ZONE_META[zone].rangeHint,
      examsCount: examsOnly.length,
      essaysCount: essaysOnly.length,
      avgExamPercent: pcts.length > 0 ? round1(avgNums(pcts)!) : null,
      avgTri: tris.length > 0 ? round1(avgNums(tris)!) : null,
      avgEssayTotal: essayTotals.length > 0 ? Math.round(avgNums(essayTotals)!) : null,
      avgMinPerQuestion: minPqs.length > 0 ? round2(avgNums(minPqs)!) : null,
    };
  });

  // Aggregate Sleep Impact Buckets across all trajectory days + exams
  const sleepBucketsMeta: Array<{
    status: Exclude<YieldSleepStatus, 'unknown'>;
    label: string;
    description: string;
  }> = [
    {
      status: 'rested',
      label: 'Descansado (7h+)',
      description: 'Noite adequada de recuperação antes dos estudos ou provas.',
    },
    {
      status: 'short',
      label: 'Sono Curto (6h–6,9h)',
      description: 'Recuperação parcial — atenção oscila em provas longas.',
    },
    {
      status: 'deprived',
      label: 'Privação / Madrugada (<6h)',
      description: 'Menos de 6h de sono ou estudo de madrugada seguido de manhã cedo.',
    },
  ];

  const sleepImpact: YieldSleepBucketStat[] = sleepBucketsMeta.map((bm) => {
    const days = trajectory.filter((dp) => dp.sleepStatus === bm.status);
    const corrExams = examCorrelations.filter((c) => c.kind === 'exam' && c.sleepStatus === bm.status);
    const corrEssays = examCorrelations.filter((c) => c.kind === 'essay' && c.sleepStatus === bm.status);

    const pcts = corrExams.map((e) => e.scorePercent).filter((v): v is number => v !== null);
    const tris = corrExams.map((e) => e.triScore).filter((v): v is number => v !== null);
    const essayTotals = corrEssays.map((e) => e.essayTotal).filter((v): v is number => v !== null);

    const tasksTotal = days.reduce((a, d) => a + d.tasksTotal, 0);
    const tasksDone = days.reduce((a, d) => a + d.tasksDone, 0);
    const errTotal = days.reduce((a, d) => a + d.errorsCount, 0);
    const errDistraction = days.reduce((a, d) => a + d.distractionErrorsCount, 0);

    return {
      status: bm.status,
      label: bm.label,
      description: bm.description,
      daysCount: days.length,
      examsCount: corrExams.length,
      essaysCount: corrEssays.length,
      avgExamPercent: pcts.length > 0 ? round1(avgNums(pcts)!) : null,
      avgTri: tris.length > 0 ? round1(avgNums(tris)!) : null,
      avgEssayTotal: essayTotals.length > 0 ? Math.round(avgNums(essayTotals)!) : null,
      avgStudyHours: days.length > 0 ? round1(days.reduce((a, d) => a + d.studyHours, 0) / days.length) : 0,
      taskCompletionPct: tasksTotal > 0 ? Math.round((tasksDone / tasksTotal) * 100) : null,
      distractionErrorPct: errTotal > 0 ? Math.round((errDistraction / errTotal) * 100) : null,
    };
  });

  // KPIs
  const avgReadiness =
    trajectory.length > 0
      ? Math.round(trajectory.reduce((a, d) => a + d.readinessScore, 0) / trajectory.length)
      : 80;
  const latestReadiness = trajectory.length > 0 ? trajectory[trajectory.length - 1].readinessScore : 80;

  const restedBucket = sleepImpact.find((b) => b.status === 'rested');
  const deprivedBucket = sleepImpact.find((b) => b.status === 'deprived');
  const shortBucket = sleepImpact.find((b) => b.status === 'short');
  const lowSleepAvgPct =
    deprivedBucket?.avgExamPercent ?? shortBucket?.avgExamPercent ?? null;
  const sleepImpactDeltaPct =
    restedBucket?.avgExamPercent !== null &&
    restedBucket?.avgExamPercent !== undefined &&
    lowSleepAvgPct !== null
      ? round1(restedBucket.avgExamPercent - lowSleepAvgPct)
      : null;

  const examOnlyCorrs = examCorrelations.filter((c) => c.kind === 'exam' && c.scorePercent !== null);
  const overloadedExams = examOnlyCorrs.filter((c) => c.loadZone === 'overload' || c.loadZone === 'heavy');
  const nonOverloadedExams = examOnlyCorrs.filter(
    (c) => c.loadZone === 'balanced' || c.loadZone === 'light' || c.loadZone === 'rest'
  );
  const overloadedAvg = avgNums(overloadedExams.map((e) => e.scorePercent!));
  const balancedZoneStat = byPrevDayZone.find((z) => z.zone === 'balanced');
  const baselineForOverload =
    balancedZoneStat?.avgExamPercent ??
    (nonOverloadedExams.length > 0 ? avgNums(nonOverloadedExams.map((e) => e.scorePercent!)) : null);
  const overloadImpactDeltaPct =
    baselineForOverload !== null && overloadedAvg !== null
      ? round1(overloadedAvg - baselineForOverload)
      : null;

  const bestExamZone =
    [...byPrevDayZone]
      .filter((z) => z.avgExamPercent !== null && z.examsCount > 0)
      .sort((a, b) => (b.avgExamPercent ?? -1) - (a.avgExamPercent ?? -1))[0] ?? null;

  const sleepKnownDays = trajectory.filter((d) => d.effectiveSleepHours !== null);
  const avgSleepHours =
    sleepKnownDays.length > 0
      ? round1(sleepKnownDays.reduce((a, d) => a + (d.effectiveSleepHours ?? 0), 0) / sleepKnownDays.length)
      : null;

  // Narrative Panorama Cards
  const panoramas: YieldPanoramaCard[] = [];

  // Panorama 1: Heavy / Overload vs Balanced / Optimal Contrast
  if (overloadedExams.length > 0 && nonOverloadedExams.length > 0) {
    const worstOverloaded = [...overloadedExams].sort((a, b) => (a.scorePercent ?? 100) - (b.scorePercent ?? 100))[0];
    const bestBalanced = [...nonOverloadedExams].sort((a, b) => (b.scorePercent ?? 0) - (a.scorePercent ?? 0))[0];
    const prevOverWd = WEEKDAY_SHORT[parseDateISO(addDaysISO(worstOverloaded.date, -1)).getDay()];
    const prevBalWd = WEEKDAY_SHORT[parseDateISO(addDaysISO(bestBalanced.date, -1)).getDay()];
    const delta = round1((overloadedAvg ?? 0) - (baselineForOverload ?? 0));

    panoramas.push({
      id: 'overload-contrast',
      kind: delta < 0 ? 'warning' : 'insight',
      badge: 'Carga Pré-Prova × Desempenho',
      title:
        delta < 0
          ? `Véspera sobrecarregada reduziu suas notas em ${Math.abs(delta)} p.p.`
          : 'Comparativo de carga horária na véspera',
      summary: `Ao estudar ${worstOverloaded.prevDayHours}h na ${prevOverWd} (${formatDateBR(
        addDaysISO(worstOverloaded.date, -1)
      )}), seu rendimento em ${worstOverloaded.title} foi de ${worstOverloaded.scorePercent}%. Já com ${bestBalanced.prevDayHours}h na ${prevBalWd}, você alcançou ${bestBalanced.scorePercent}% em ${bestBalanced.title}.`,
      metricLeft: `${round1(overloadedAvg ?? 0)}% (véspera 9,6h+)`,
      metricRight: `${round1(baselineForOverload ?? 0)}% (véspera equilibrada)`,
    });
  } else if (bestExamZone) {
    panoramas.push({
      id: 'optimal-zone',
      kind: 'positive',
      badge: 'Faixa Ouro Pré-Prova',
      title: `${bestExamZone.label} lidera seus acertos`,
      summary: `Nos ${bestExamZone.examsCount} simulado(s) precedidos por "${bestExamZone.label.toLowerCase()}" (${bestExamZone.rangeHint}), sua média foi de ${bestExamZone.avgExamPercent}%.`,
      metricLeft: `${bestExamZone.avgExamPercent}% média`,
      metricRight: `${bestExamZone.examsCount} prova(s)`,
    });
  }

  // Panorama 2: Sleep deprivation impact
  if (
    restedBucket &&
    restedBucket.daysCount > 0 &&
    ((deprivedBucket && deprivedBucket.daysCount > 0) || (shortBucket && shortBucket.daysCount > 0))
  ) {
    const tiredBucket = deprivedBucket && deprivedBucket.daysCount > 0 ? deprivedBucket : shortBucket!;
    const examCompare =
      restedBucket.avgExamPercent !== null && tiredBucket.avgExamPercent !== null
        ? `Nos simulados, dias descansados tiveram ${restedBucket.avgExamPercent}% de acertos contra ${tiredBucket.avgExamPercent}% após sono curto/privação.`
        : `Em dias com sono adequado (7h+), sua média de estudo foi de ${restedBucket.avgStudyHours}h/dia${
            restedBucket.taskCompletionPct !== null ? ` (${restedBucket.taskCompletionPct}% das tarefas concluídas)` : ''
          }, contra ${tiredBucket.avgStudyHours}h/dia com sono insuficiente.`;

    panoramas.push({
      id: 'sleep-impact',
      kind: 'warning',
      badge: 'Impacto do Sono',
      title:
        sleepImpactDeltaPct !== null && sleepImpactDeltaPct > 0
          ? `Sono preservado rende +${sleepImpactDeltaPct} p.p. em provas`
          : 'Falta de sono compromete ritmo e retenção',
      summary: examCompare,
      metricLeft: restedBucket.avgExamPercent !== null ? `${restedBucket.avgExamPercent}% descansado` : `${restedBucket.avgStudyHours}h/dia (7h+)`,
      metricRight: tiredBucket.avgExamPercent !== null ? `${tiredBucket.avgExamPercent}% sem sono` : `${tiredBucket.avgStudyHours}h/dia (<7h)`,
    });
  }

  // Panorama 3: Madrugada + early next day
  const lateNightThenEarlyCount = trajectory.filter((d) => d.lateNightThenEarly).length;
  if (lateNightEpisodes.length > 0) {
    const avgNextHours = round1(
      lateNightEpisodes.reduce((a, e) => a + e.nextDayStudyHours, 0) / lateNightEpisodes.length
    );
    const episodesWithGap = lateNightEpisodes.filter((e) => e.overnightGapHours !== null);
    const avgGap =
      episodesWithGap.length > 0
        ? round1(episodesWithGap.reduce((a, e) => a + (e.overnightGapHours ?? 0), 0) / episodesWithGap.length)
        : null;
    const latestEp = lateNightEpisodes[lateNightEpisodes.length - 1];

    panoramas.push({
      id: 'late-night-pattern',
      kind: lateNightThenEarlyCount > 0 ? 'warning' : 'insight',
      badge: 'Madrugada × Manhã Seguinte',
      title:
        lateNightThenEarlyCount > 0
          ? `${lateNightThenEarlyCount} episódio(s) de madrugada + manhã cedo`
          : `${lateNightEpisodes.length} noite(s) com estudo após 23h`,
      summary: `Último episódio em ${latestEp.weekdayPair} (encerrou às ${latestEp.latestEndClock}${
        latestEp.nextStartClock ? `, retomou às ${latestEp.nextStartClock}` : ''
      }). ${avgGap !== null ? `Janela média noturna: ${avgGap}h. ` : ''}No dia seguinte às madrugadas, seu volume médio foi de ${avgNextHours}h.`,
      metricLeft: `${lateNightEpisodes.length} madrugada(s)`,
      metricRight: avgGap !== null ? `${avgGap}h janela média` : `${avgNextHours}h no dia seguinte`,
    });
  }

  // Panorama 4: Overall Trajectory over time
  if (examOnlyCorrs.length >= 2) {
    const chrono = [...examOnlyCorrs].sort((a, b) => a.date.localeCompare(b.date));
    const mid = Math.max(1, Math.floor(chrono.length / 2));
    const firstAvg = round1(avgNums(chrono.slice(0, mid).map((e) => e.scorePercent!))!);
    const secondAvg = round1(avgNums(chrono.slice(mid).map((e) => e.scorePercent!))!);
    const diff = round1(secondAvg - firstAvg);
    panoramas.push({
      id: 'trajectory-trend',
      kind: diff >= 0 ? 'positive' : 'warning',
      badge: 'Trajetória Completa',
      title:
        diff >= 2
          ? `Curva ascendente de +${diff} p.p. ao longo do período`
          : diff <= -2
            ? `Queda recente de ${Math.abs(diff)} p.p. exige ajuste de descanso`
            : 'Desempenho estável ao longo da trajetória',
      summary: `Comparando a primeira metade das provas (${firstAvg}%) com os resultados mais recentes (${secondAvg}%), sua prontidão atual está em ${latestReadiness}/100.`,
      metricLeft: `Início: ${firstAvg}%`,
      metricRight: `Recente: ${secondAvg}%`,
    });
  } else if (panoramas.length === 0) {
    panoramas.push({
      id: 'getting-started',
      kind: 'insight',
      badge: 'Monitoramento Ativo',
      title: 'Base pronta para mapear correlações',
      summary:
        'Continue cronometrando suas sessões, registrando simulados/redações e fazendo check-ins rápidos de sono para cruzar automaticamente cansaço, madrugada e desempenho.',
      metricLeft: `${trajectory.filter((d) => d.studyHours > 0).length} dia(s) com estudo`,
      metricRight: `Prontidão ${latestReadiness}/100`,
    });
  }

  // Weekly schedule workload & fatigue summary
  const tplList = (input.scheduleTemplates ?? []).filter((t) => Number(t.active) === 1);
  const tplMinutesByDay = new Map<number, number>();
  let tplTotalMin = 0;
  for (const t of tplList) {
    const dur = computeBlockDurationMinutes(t.start_time, t.end_time);
    tplTotalMin += dur;
    tplMinutesByDay.set(t.day_of_week, (tplMinutesByDay.get(t.day_of_week) ?? 0) + dur);
  }
  let heaviestWeekdayLabel: string | null = null;
  let heaviestWeekdayHours = 0;
  let overloadDaysCount = 0;
  for (const [dow, mins] of tplMinutesByDay.entries()) {
    if (mins >= 8 * 60) overloadDaysCount += 1;
    if (mins / 60 > heaviestWeekdayHours) {
      heaviestWeekdayHours = round1(mins / 60);
      heaviestWeekdayLabel = WEEKLY_DAYS_META.find((d) => d.dayOfWeek === dow)?.label ?? null;
    }
  }

  const schedEntries = (input.scheduleEntries ?? []).filter((e) => e.entry_date >= from && e.entry_date <= to);
  const schedDone = schedEntries.filter((e) => e.status === 'done' || e.status === 'pending').length;
  const schedPartial = schedEntries.filter((e) => e.status === 'partial').length;
  const schedMissed = schedEntries.filter((e) => e.status === 'missed').length;
  const schedChecked = schedDone + schedPartial + schedMissed;
  const schedAdherencePct = schedChecked > 0 ? Math.round(((schedDone + schedPartial * 0.5) / schedChecked) * 100) : null;
  const focusVals = schedEntries.map((e) => e.feedback_focus).filter((v): v is number => typeof v === 'number');
  const fatigueVals = schedEntries.map((e) => e.feedback_fatigue).filter((v): v is number => typeof v === 'number');

  const scheduleSummary: YieldScheduleSummary = {
    hasSchedule: tplList.length > 0 || schedEntries.length > 0,
    plannedWeeklyHours: round1(tplTotalMin / 60),
    heaviestWeekdayLabel,
    heaviestWeekdayHours,
    entriesCount: schedEntries.length,
    doneCount: schedDone,
    partialCount: schedPartial,
    missedCount: schedMissed,
    adherencePct: schedAdherencePct,
    avgFeedbackFocus: focusVals.length > 0 ? round1(avgNums(focusVals)!) : null,
    avgFeedbackFatigue: fatigueVals.length > 0 ? round1(avgNums(fatigueVals)!) : null,
    overloadDaysCount,
  };

  if (scheduleSummary.hasSchedule && (tplTotalMin > 0 || schedChecked > 0)) {
    const fatigueText =
      scheduleSummary.avgFeedbackFatigue !== null
        ? ` Cansaço médio nos blocos: ${scheduleSummary.avgFeedbackFatigue}/5 (foco ${scheduleSummary.avgFeedbackFocus ?? '—'}/5).`
        : '';
    const heavyText = heaviestWeekdayLabel
      ? ` O dia mais pesado é ${heaviestWeekdayLabel} (${heaviestWeekdayHours}h).`
      : '';
    panoramas.push({
      id: 'weekly-schedule-workload',
      kind:
        overloadDaysCount > 0 || (scheduleSummary.avgFeedbackFatigue ?? 0) >= 4 || (schedAdherencePct !== null && schedAdherencePct < 65)
          ? 'warning'
          : 'positive',
      badge: 'Cronograma Semanal × Fadiga',
      title:
        schedAdherencePct !== null
          ? `Aderência ao cronograma de ${schedAdherencePct}% com ${scheduleSummary.plannedWeeklyHours}h/semana`
          : `Carga semanal planejada de ${scheduleSummary.plannedWeeklyHours}h`,
      summary: `Seu cronograma semanal prevê ${scheduleSummary.plannedWeeklyHours}h fixas.${heavyText}${
        schedMissed > 0 ? ` ${schedMissed} bloco(s) não estudado(s) foram remanejados no período.` : ''
      }${fatigueText}`,
      metricLeft: heaviestWeekdayLabel ? `Pico: ${heaviestWeekdayLabel.split('-')[0]} (${heaviestWeekdayHours}h)` : `${scheduleSummary.plannedWeeklyHours}h/sem`,
      metricRight: schedAdherencePct !== null ? `Aderência: ${schedAdherencePct}%` : `${tplList.length} blocos fixos`,
    });
  }

  return {
    meta: {
      todayIso,
      range,
      from,
      to,
      spanDays,
    },
    kpis: {
      avgReadiness,
      latestReadiness,
      sleepImpactDeltaPct,
      overloadImpactDeltaPct,
      optimalZoneLabel: bestExamZone?.label ?? null,
      optimalZoneAvgPct: bestExamZone?.avgExamPercent ?? null,
      lateNightDaysCount: lateNightEpisodes.length,
      lateNightThenEarlyCount,
      avgSleepHours,
      checkinsCount: input.checkins.filter((c) => c.date >= from && c.date <= to).length,
      examsAnalyzed: examOnlyCorrs.length,
      essaysAnalyzed: examCorrelations.filter((c) => c.kind === 'essay').length,
    },
    panoramas,
    byPrevDayZone,
    sleepImpact,
    lateNightEpisodes: [...lateNightEpisodes].sort((a, b) => b.date.localeCompare(a.date)),
    examCorrelations,
    trajectory,
    checkins: [...input.checkins].sort((a, b) => b.date.localeCompare(a.date)),
    scheduleSummary,
  };
}
