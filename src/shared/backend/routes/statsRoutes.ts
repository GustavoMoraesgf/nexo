import {
  addDaysISO,
  ALL_EXAM_AREA_CODES,
  COMPETENCIES,
  computeDaysDiff,
  computeEnemYearAccuracy,
  computeExamAverages,
  computeFuvestDayScore,
  computeFuvestFinalScore,
  computeFuvestPhase1Score,
  computeStudyDay,
  detectFuvestEliminations,
  EXAM_BOARD_META,
  formatHM,
  FUVEST_AREAS,
  getEnemAccuracyLevel,
  getEssayNormalizedPercent,
  getExamBlockMeta,
  getMonthBounds,
  getWeekBounds,
  parseDateISO,
  UFG_AREAS,
  UNIRV_DISCIPLINES,
} from '../../rules.ts';
import { getSettingValue } from '../backup.ts';
import { buildEssaysByAxisStats, buildReadingStatsData } from './readingAndRepertoireRoutes.ts';
import type { AppRouterLike, BackendPlatform, DbLike } from '../types.ts';
import type {
  EnemArea,
  ExamArea,
  ExamBlock,
  ExamBoard,
  ExamDiscursiveItem,
  FuvestFormat,
  FuvestPastEdition,
  FuvestPhase,
  UniRvModel,
} from '../../types.ts';

const WEEKDAY_NAMES = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

const ORIGIN_LABELS: Record<string, string> = {
  free: 'Avulsa / Livre',
  exam: 'Simulado',
  enem_past: 'ENEM Anterior',
  unirv_past: 'UniRV Anterior',
  ufg_past: 'UFG Anterior',
  fuvest_past: 'FUVEST Anterior',
  course: 'Cursinho',
};

const SOURCE_LABELS: Record<string, string> = {
  timer: 'Cronômetro / Pomodoro',
  manual: 'Registro Manual',
  exam: 'Simulado / Prova',
  essay: 'Redação',
};

function computePeriodBounds(
  db: DbLike,
  todayIso: string,
  range: string,
  customFrom?: string,
  customTo?: string
): { from: string; to: string; range: string } {
  let from = todayIso;
  let to = todayIso;

  if (range === '7d' || range === 'week') {
    if (range === 'week') {
      const wb = getWeekBounds(todayIso);
      from = wb.from;
      to = wb.to;
    } else {
      from = addDaysISO(todayIso, -6);
      to = todayIso;
    }
  } else if (range === '30d' || range === 'month') {
    if (range === 'month') {
      const dt = parseDateISO(todayIso);
      const mb = getMonthBounds(dt.getFullYear(), dt.getMonth());
      from = mb.from;
      to = mb.to;
    } else {
      from = addDaysISO(todayIso, -29);
      to = todayIso;
    }
  } else if (range === '90d') {
    from = addDaysISO(todayIso, -89);
    to = todayIso;
  } else if (range === 'cycle') {
    const cyc = db.prepare('SELECT start_date, end_date FROM cycles WHERE active = 1 AND deleted_at IS NULL LIMIT 1').get() as
      | { start_date: string; end_date: string }
      | undefined;
    if (cyc) {
      from = cyc.start_date;
      to = cyc.end_date;
    }
  } else if (range === 'custom' && customFrom && customTo) {
    from = customFrom <= customTo ? customFrom : customTo;
    to = customFrom <= customTo ? customTo : customFrom;
  } else {
    const bounds = db
      .prepare(
        `SELECT MIN(dt) as min_dt, MAX(dt) as max_dt FROM (
          SELECT study_day as dt FROM study_sessions WHERE deleted_at IS NULL
          UNION ALL
          SELECT done_date as dt FROM essays WHERE deleted_at IS NULL
          UNION ALL
          SELECT date as dt FROM exams WHERE deleted_at IS NULL AND status != 'scheduled'
          UNION ALL
          SELECT date as dt FROM tasks WHERE deleted_at IS NULL AND date IS NOT NULL
          UNION ALL
          SELECT date as dt FROM day_offs
        ) WHERE dt IS NOT NULL AND dt != ''`
      )
      .get() as { min_dt: string | null; max_dt: string | null } | undefined;
    from = bounds?.min_dt && bounds.min_dt < todayIso ? bounds.min_dt : todayIso;
    to = bounds?.max_dt && bounds.max_dt > todayIso ? bounds.max_dt : todayIso;
    return { from, to, range: 'all' };
  }

  return { from, to, range };
}

export function buildFullStatisticsPayload(
  db: DbLike,
  rawRange: string,
  customFrom?: string,
  customTo?: string
) {
  const rollover = getSettingValue<number>(db, 'rolloverHour', 5);
  const todayIso = computeStudyDay(Date.now(), rollover);
  const { from, to, range } = computePeriodBounds(db, todayIso, rawRange, customFrom, customTo);
  const spanDays = Math.max(1, computeDaysDiff(from, to) + 1);
  const prevTo = addDaysISO(from, -1);
  const prevFrom = addDaysISO(prevTo, -(spanDays - 1));

  const readingGoal = getSettingValue<boolean>(db, 'readingCountsTowardStudyGoal', true);
  const readingGoalClause = readingGoal
    ? ''
    : " AND ss.book_id IS NULL AND NOT EXISTS (SELECT 1 FROM subjects s_r WHERE s_r.id = ss.subject_id AND LOWER(s_r.name) = 'leitura')";

  // ---------- 1. STUDY TIME ----------
  const rawSessions = db
    .prepare(
      `SELECT ss.id, ss.subject_id, ss.book_id, ss.task_id, ss.started_at, ss.ended_at, ss.duration_sec, ss.study_day, ss.source,
              s.name as subject_name, s.color as subject_color, s.area as subject_area,
              s.daily_goal_min, s.weekly_goal_min
       FROM study_sessions ss
       JOIN subjects s ON s.id = ss.subject_id
       WHERE ss.deleted_at IS NULL AND ss.study_day BETWEEN ? AND ? ${readingGoalClause}
       ORDER BY ss.started_at ASC`
    )
    .all(from, to) as Array<{
    id: number;
    subject_id: number;
    book_id: number | null;
    task_id: number | null;
    started_at: number;
    ended_at: number;
    duration_sec: number;
    study_day: string;
    source: string;
    subject_name: string;
    subject_color: string;
    subject_area: EnemArea;
    daily_goal_min: number | null;
    weekly_goal_min: number;
  }>;

  const prevTotalSec =
    range === 'all'
      ? 0
      : Number(
          (
            db
              .prepare(`SELECT COALESCE(SUM(ss.duration_sec), 0) as s FROM study_sessions ss WHERE ss.deleted_at IS NULL AND ss.study_day BETWEEN ? AND ? ${readingGoalClause}`)
              .get(prevFrom, prevTo) as { s: number }
          ).s
        );

  const allSubjects = db
    .prepare(
      'SELECT id, name, color, area, daily_goal_min, weekly_goal_min, archived FROM subjects WHERE deleted_at IS NULL AND archived = 0 ORDER BY position ASC, id ASC'
    )
    .all() as Array<{
    id: number;
    name: string;
    color: string;
    area: EnemArea;
    daily_goal_min: number;
    weekly_goal_min: number;
    archived: number;
  }>;

  let studyTotalSec = 0;
  let longestSessionSec = 0;
  let shortestSessionSec = rawSessions.length > 0 ? Number.MAX_SAFE_INTEGER : 0;
  const durations: number[] = [];

  const subjectAgg = new Map<
    number,
    {
      subject_id: number;
      name: string;
      color: string;
      area: EnemArea;
      total_sec: number;
      sessions_count: number;
      daily_goal_min: number | null;
      weekly_goal_min: number;
      last_study_day: string | null;
    }
  >();

  for (const subj of allSubjects) {
    subjectAgg.set(subj.id, {
      subject_id: subj.id,
      name: subj.name,
      color: subj.color,
      area: subj.area,
      total_sec: 0,
      sessions_count: 0,
      daily_goal_min: subj.daily_goal_min > 0 ? subj.daily_goal_min : null,
      weekly_goal_min: subj.weekly_goal_min,
      last_study_day: null,
    });
  }

  const areaAgg = new Map<EnemArea, { total_sec: number; sessions_count: number; subjectIds: Set<number> }>();
  const sourceAgg = new Map<string, { total_sec: number; sessions_count: number }>();
  const dayAgg = new Map<string, { total_sec: number; sessions_count: number }>();
  const monthAgg = new Map<string, { total_sec: number; sessions_count: number; activeDays: Set<string> }>();
  const weekdayAgg = Array.from({ length: 7 }, (_, i) => ({
    weekday: i,
    label: WEEKDAY_NAMES[i],
    total_sec: 0,
    sessions_count: 0,
  }));
  const hourBuckets = Array.from({ length: 24 }, (_, h) => ({
    hour: h,
    label: `${String(h).padStart(2, '0')}h`,
    minutes: 0,
    sessions_count: 0,
  }));

  for (const s of rawSessions) {
    studyTotalSec += s.duration_sec;
    durations.push(s.duration_sec);
    if (s.duration_sec > longestSessionSec) longestSessionSec = s.duration_sec;
    if (s.duration_sec < shortestSessionSec) shortestSessionSec = s.duration_sec;

    const existingSubj = subjectAgg.get(s.subject_id) ?? {
      subject_id: s.subject_id,
      name: s.subject_name,
      color: s.subject_color,
      area: s.subject_area,
      total_sec: 0,
      sessions_count: 0,
      daily_goal_min: s.daily_goal_min,
      weekly_goal_min: s.weekly_goal_min,
      last_study_day: null,
    };
    existingSubj.total_sec += s.duration_sec;
    existingSubj.sessions_count += 1;
    if (!existingSubj.last_study_day || s.study_day > existingSubj.last_study_day) {
      existingSubj.last_study_day = s.study_day;
    }
    subjectAgg.set(s.subject_id, existingSubj);

    const aRec = areaAgg.get(s.subject_area) ?? { total_sec: 0, sessions_count: 0, subjectIds: new Set<number>() };
    aRec.total_sec += s.duration_sec;
    aRec.sessions_count += 1;
    aRec.subjectIds.add(s.subject_id);
    areaAgg.set(s.subject_area, aRec);

    const srcRec = sourceAgg.get(s.source) ?? { total_sec: 0, sessions_count: 0 };
    srcRec.total_sec += s.duration_sec;
    srcRec.sessions_count += 1;
    sourceAgg.set(s.source, srcRec);

    const dRec = dayAgg.get(s.study_day) ?? { total_sec: 0, sessions_count: 0 };
    dRec.total_sec += s.duration_sec;
    dRec.sessions_count += 1;
    dayAgg.set(s.study_day, dRec);

    const ym = s.study_day.slice(0, 7);
    const mRec = monthAgg.get(ym) ?? { total_sec: 0, sessions_count: 0, activeDays: new Set<string>() };
    mRec.total_sec += s.duration_sec;
    mRec.sessions_count += 1;
    mRec.activeDays.add(s.study_day);
    monthAgg.set(ym, mRec);

    const wd = parseDateISO(s.study_day).getDay();
    weekdayAgg[wd].total_sec += s.duration_sec;
    weekdayAgg[wd].sessions_count += 1;

    const startHour = new Date(s.started_at).getHours();
    hourBuckets[startHour].sessions_count += 1;
    if (s.duration_sec <= 3600) {
      hourBuckets[startHour].minutes += Math.round(s.duration_sec / 60);
    } else {
      let rem = s.duration_sec;
      let h = startHour;
      let guard = 0;
      while (rem > 0 && guard < 24) {
        const slice = Math.min(rem, 3600);
        hourBuckets[h % 24].minutes += Math.round(slice / 60);
        rem -= slice;
        h++;
        guard++;
      }
    }
  }

  durations.sort((a, b) => a - b);
  const medianSessionSec =
    durations.length === 0
      ? 0
      : durations.length % 2 === 1
        ? durations[(durations.length - 1) / 2]
        : Math.round((durations[durations.length / 2 - 1] + durations[durations.length / 2]) / 2);

  const globalLastDays = db
    .prepare(`SELECT ss.subject_id, MAX(ss.study_day) as last_day FROM study_sessions ss WHERE ss.deleted_at IS NULL ${readingGoalClause} GROUP BY ss.subject_id`)
    .all() as Array<{ subject_id: number; last_day: string }>;
  const globalLastDayMap = new Map(globalLastDays.map((r) => [r.subject_id, r.last_day]));

  const bySubject = Array.from(subjectAgg.values())
    .map((s) => {
      const globalLast = s.last_study_day ?? globalLastDayMap.get(s.subject_id) ?? null;
      return {
        ...s,
        avg_session_sec: s.sessions_count > 0 ? Math.round(s.total_sec / s.sessions_count) : 0,
        share_pct: studyTotalSec > 0 ? Number(((s.total_sec / studyTotalSec) * 100).toFixed(1)) : 0,
        last_study_day: globalLast,
        days_since_last: globalLast ? Math.max(0, computeDaysDiff(globalLast, todayIso)) : null,
      };
    })
    .sort((a, b) => b.total_sec - a.total_sec);

  const byArea = (['LC', 'CH', 'CN', 'MT', 'RED', 'OUTRA'] as EnemArea[])
    .map((area) => {
      const rec = areaAgg.get(area);
      const sec = rec?.total_sec ?? 0;
      return {
        area,
        total_sec: sec,
        sessions_count: rec?.sessions_count ?? 0,
        subjects_count: rec?.subjectIds.size ?? 0,
        share_pct: studyTotalSec > 0 ? Number(((sec / studyTotalSec) * 100).toFixed(1)) : 0,
      };
    })
    .sort((a, b) => b.total_sec - a.total_sec);

  const bySource = Array.from(sourceAgg.entries())
    .map(([source, rec]) => ({
      source,
      label: SOURCE_LABELS[source] ?? source,
      total_sec: rec.total_sec,
      sessions_count: rec.sessions_count,
      share_pct: studyTotalSec > 0 ? Number(((rec.total_sec / studyTotalSec) * 100).toFixed(1)) : 0,
    }))
    .sort((a, b) => b.total_sec - a.total_sec);

  const periodsSummary = [
    { key: 'madrugada', label: 'Madrugada (00h–05h)', minutes: hourBuckets.slice(0, 6).reduce((a, b) => a + b.minutes, 0) },
    { key: 'manha', label: 'Manhã (06h–11h)', minutes: hourBuckets.slice(6, 12).reduce((a, b) => a + b.minutes, 0) },
    { key: 'tarde', label: 'Tarde (12h–17h)', minutes: hourBuckets.slice(12, 18).reduce((a, b) => a + b.minutes, 0) },
    { key: 'noite', label: 'Noite (18h–23h)', minutes: hourBuckets.slice(18, 24).reduce((a, b) => a + b.minutes, 0) },
  ];

  let bestDay: { date: string; total_sec: number } | null = null;
  for (const [d, rec] of dayAgg.entries()) {
    if (!bestDay || rec.total_sec > bestDay.total_sec) {
      bestDay = { date: d, total_sec: rec.total_sec };
    }
  }

  const chartSpan = Math.min(90, spanDays);
  const chartStart = spanDays > 90 ? addDaysISO(to, -89) : from;
  let runningHrs =
    chartStart > from
      ? rawSessions
          .filter((s) => s.study_day < chartStart)
          .reduce((a, b) => a + b.duration_sec, 0) / 3600
      : 0;
  const dailySeries: Array<{
    date: string;
    label: string;
    total_hours: number;
    cumulative_hours: number;
    sessions_count: number;
  }> = [];
  for (let i = 0; i < chartSpan; i++) {
    const d = addDaysISO(chartStart, i);
    const rec = dayAgg.get(d);
    const hrs = Number(((rec?.total_sec ?? 0) / 3600).toFixed(2));
    runningHrs = Number((runningHrs + hrs).toFixed(2));
    dailySeries.push({
      date: d,
      label: `${d.slice(8, 10)}/${d.slice(5, 7)}`,
      total_hours: hrs,
      cumulative_hours: runningHrs,
      sessions_count: rec?.sessions_count ?? 0,
    });
  }

  const monthlySeries = Array.from(monthAgg.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([monthKey, rec]) => ({
      monthKey,
      label: `${monthKey.slice(5, 7)}/${monthKey.slice(0, 4)}`,
      total_sec: rec.total_sec,
      total_hours: Number((rec.total_sec / 3600).toFixed(1)),
      active_days: rec.activeDays.size,
      sessions_count: rec.sessions_count,
    }));

  const bestWeekday = [...weekdayAgg].sort((a, b) => b.total_sec - a.total_sec)[0] ?? null;

  // ---------- 2. CUSTOM EXAMS BY USER SESSION ----------
  const customSessionRows = db
    .prepare(
      `SELECT id, name, color, icon, position, kind
       FROM exam_sessions
       WHERE deleted_at IS NULL AND archived = 0 AND kind = 'custom'
       ORDER BY position ASC, id ASC`
    )
    .all() as Array<{ id: number; name: string; color: string; icon: string | null; position: number; kind: string }>;

  const allExamRows = db
    .prepare(
      `SELECT e.*, es.name as session_name, es.kind as session_kind, es.color as session_color,
              es2.total as essay_score
       FROM exams e
       JOIN exam_sessions es ON es.id = e.session_id
       LEFT JOIN essays es2 ON es2.id = e.essay_id AND es2.deleted_at IS NULL
       WHERE e.deleted_at IS NULL
       ORDER BY e.date DESC, e.id DESC`
    )
    .all() as Array<Record<string, unknown>>;

  const allExamIds = allExamRows.map((e) => Number(e.id));
  const blocksByExam = new Map<number, ExamBlock[]>();
  const discursiveByExam = new Map<number, ExamDiscursiveItem[]>();
  if (allExamIds.length > 0) {
    const blocks = db
      .prepare('SELECT id, exam_id, area, questions, start_question, correct, blank, annulled, tri_score, time_sec FROM exam_blocks ORDER BY COALESCE(start_question, id) ASC, id ASC')
      .all() as ExamBlock[];
    for (const b of blocks) {
      const list = blocksByExam.get(b.exam_id) ?? [];
      list.push(b);
      blocksByExam.set(b.exam_id, list);
    }
    const dRows = db
      .prepare(
        `SELECT id, exam_id, area, question_number, subitem, points, max_points, self_assessed,
                my_answer, expected_answer, discount_reason, notes, created_at, updated_at
         FROM exam_discursive_items
         ORDER BY question_number ASC, id ASC`
      )
      .all() as ExamDiscursiveItem[];
    for (const d of dRows) {
      if (typeof d.exam_id !== 'number') continue;
      const list = discursiveByExam.get(d.exam_id) ?? [];
      list.push(d);
      discursiveByExam.set(d.exam_id, list);
    }
  }

  const inPeriodExam = (exDate: string) => range === 'all' || (exDate >= from && exDate <= to);

  const customExamRows = allExamRows.filter(
    (e) => e.session_kind === 'custom' && inPeriodExam(String(e.date || ''))
  );

  const enrichExam = (raw: Record<string, unknown>) => {
    const id = Number(raw.id);
    const blocks = blocksByExam.get(id) ?? [];
    const discursiveItems = discursiveByExam.get(id) ?? [];
    let totalCorrect = 0;
    let totalValidQuestions = 0;
    let totalAnnulled = 0;
    let totalBlank = 0;
    const triValues: number[] = [];

    for (const b of blocks) {
      const ann = Math.max(0, Number(b.annulled ?? 0));
      const valid = Math.max(0, Number(b.questions ?? 45) - ann);
      totalCorrect += Math.max(0, Math.min(valid, Number(b.correct ?? 0)));
      totalValidQuestions += valid;
      totalAnnulled += ann;
      totalBlank += Math.max(0, Number(b.blank ?? 0));
      if (typeof b.tri_score === 'number' && !Number.isNaN(b.tri_score)) {
        triValues.push(b.tri_score);
      }
    }

    const board = (
      raw.exam_board
        ? String(raw.exam_board)
        : raw.session_kind === 'unirv_past'
          ? 'UNIRV'
          : raw.session_kind === 'ufg_past'
            ? 'UFG'
            : raw.session_kind === 'fuvest_past'
              ? 'FUVEST'
              : 'ENEM'
    ) as ExamBoard;
    const fuvestPhase = (raw.fuvest_phase ? String(raw.fuvest_phase) : null) as FuvestPhase | null;
    const fuvestFormat = (raw.fuvest_format ? String(raw.fuvest_format) : 'v2027') as FuvestFormat;
    const fuvestIsSimulado = Number(raw.fuvest_is_simulado ?? 0) === 1;
    const essayTotal =
      raw.essay_score !== null && raw.essay_score !== undefined ? Number(raw.essay_score) : null;

    let percent: number | null = null;
    if (
      board === 'FUVEST' &&
      (fuvestPhase === 'fase2_dia1' || fuvestPhase === 'fase2_dia2' || fuvestPhase === 'competencias_especificas')
    ) {
      const dayScore = computeFuvestDayScore({
        phase: fuvestPhase,
        discursiveItems,
        blocks,
        essayTotal,
      });
      if ((raw.status === 'done' || dayScore.dayTotal100 !== null) && dayScore.dayTotal100 !== null) {
        percent = Number(dayScore.dayTotal100.toFixed(1));
      }
    } else if (raw.status === 'done' && totalValidQuestions > 0) {
      percent = Math.round((totalCorrect / totalValidQuestions) * 100);
    }

    const avgTri =
      triValues.length > 0 ? Number((triValues.reduce((a, b) => a + b, 0) / triValues.length).toFixed(1)) : null;
    const durationSec = Number(raw.duration_sec ?? 0);
    const minPerQuestion =
      durationSec > 0 && totalValidQuestions > 0 ? Number((durationSec / 60 / totalValidQuestions).toFixed(2)) : null;

    return {
      id,
      session_id: Number(raw.session_id),
      session_name: String(raw.session_name ?? ''),
      session_kind: String(raw.session_kind ?? 'custom'),
      exam_board: board,
      unirv_model: ((raw.unirv_model as UniRvModel) || 'multiple_choice'),
      fuvest_phase: fuvestPhase,
      fuvest_format: fuvestFormat,
      fuvest_booklet: raw.fuvest_booklet ? String(raw.fuvest_booklet) : null,
      fuvest_career: raw.fuvest_career ? String(raw.fuvest_career) : null,
      fuvest_is_simulado: fuvestIsSimulado,
      exam_edition: raw.exam_edition ? String(raw.exam_edition) : null,
      shift_kind: raw.shift_kind ? String(raw.shift_kind) : null,
      foreign_language: raw.foreign_language ? String(raw.foreign_language) : null,
      essay_id: raw.essay_id !== null && raw.essay_id !== undefined ? Number(raw.essay_id) : null,
      essay_max_score:
        raw.essay_max_score !== null && raw.essay_max_score !== undefined
          ? Number(raw.essay_max_score)
          : board === 'FUVEST' && fuvestPhase === 'fase2_dia1'
            ? 50
            : null,
      name: String(raw.name ?? ''),
      date: String(raw.date ?? ''),
      status: String(raw.status ?? 'scheduled'),
      color: String(raw.color ?? '#FF7A1F'),
      delivery_mode: String(raw.delivery_mode ?? 'digital'),
      booklet_color: raw.booklet_color ? String(raw.booklet_color) : null,
      duration_sec: durationSec,
      total_correct: totalCorrect,
      total_questions: totalValidQuestions,
      total_annulled: totalAnnulled,
      total_blank: totalBlank,
      percent,
      avg_tri: avgTri,
      min_per_question: minPerQuestion,
      essay_total: essayTotal,
      discursive_items: discursiveItems,
      blocks: blocks.map((b) => {
        const ann = Math.max(0, Number(b.annulled ?? 0));
        const valid = Math.max(0, Number(b.questions ?? 45) - ann);
        return {
          area: b.area,
          questions: valid,
          start_question: b.start_question ?? null,
          correct: b.correct,
          blank: b.blank,
          annulled: ann,
          tri_score: b.tri_score,
          time_sec: b.time_sec,
          percent: valid > 0 ? Math.round((b.correct / valid) * 100) : null,
        };
      }),
    };
  };

  const enrichedCustomExams = customExamRows.map(enrichExam);
  const doneCustomExams = enrichedCustomExams.filter((e) => e.status === 'done');

  const customAreaMap = new Map<
    ExamArea,
    { correct: number; validQuestions: number; annulled: number; blank: number; triSum: number; triCount: number; timeSec: number }
  >();
  for (const area of ['LC', 'CH', 'CN', 'MT'] as ExamArea[]) {
    customAreaMap.set(area, { correct: 0, validQuestions: 0, annulled: 0, blank: 0, triSum: 0, triCount: 0, timeSec: 0 });
  }

  let customPrintedCount = 0;
  let customDigitalCount = 0;
  let customPrintedCorrect = 0;
  let customPrintedQ = 0;
  let customDigitalCorrect = 0;
  let customDigitalQ = 0;
  let customDurationSec = 0;
  let customTimedQ = 0;

  for (const ex of doneCustomExams) {
    if (ex.delivery_mode === 'printed') {
      customPrintedCount++;
      customPrintedCorrect += ex.total_correct;
      customPrintedQ += ex.total_questions;
    } else {
      customDigitalCount++;
      customDigitalCorrect += ex.total_correct;
      customDigitalQ += ex.total_questions;
    }
    if (ex.duration_sec > 0 && ex.total_questions > 0) {
      customDurationSec += ex.duration_sec;
      customTimedQ += ex.total_questions;
    }
    for (const b of ex.blocks) {
      const rec = customAreaMap.get(b.area) ?? {
        correct: 0,
        validQuestions: 0,
        annulled: 0,
        blank: 0,
        triSum: 0,
        triCount: 0,
        timeSec: 0,
      };
      rec.correct += b.correct;
      rec.validQuestions += b.questions;
      rec.annulled += b.annulled;
      rec.blank += b.blank;
      rec.timeSec += b.time_sec;
      if (b.tri_score !== null && b.tri_score !== undefined) {
        rec.triSum += b.tri_score;
        rec.triCount++;
      }
      customAreaMap.set(b.area, rec);
    }
  }

  const customSessionsDetail = customSessionRows.map((sess) => {
    const sessExams = enrichedCustomExams.filter((e) => e.session_id === sess.id);
    const doneList = sessExams.filter((e) => e.status === 'done');
    const scheduledList = sessExams.filter((e) => e.status !== 'done');
    const pcts = doneList.map((e) => e.percent).filter((p): p is number => p !== null);
    const totalCorrect = doneList.reduce((a, b) => a + b.total_correct, 0);
    const totalQuestions = doneList.reduce((a, b) => a + b.total_questions, 0);
    const totalAnnulled = doneList.reduce((a, b) => a + b.total_annulled, 0);
    const totalBlank = doneList.reduce((a, b) => a + b.total_blank, 0);
    const avgPercent = totalQuestions > 0 ? Math.round((totalCorrect / totalQuestions) * 100) : null;
    const bestExam = [...doneList].sort((a, b) => (b.percent ?? -1) - (a.percent ?? -1))[0] ?? null;
    const worstPercent = pcts.length > 0 ? Math.min(...pcts) : null;
    const tris = doneList.map((e) => e.avg_tri).filter((t): t is number => t !== null);
    const avgTri = tris.length > 0 ? Number((tris.reduce((a, b) => a + b, 0) / tris.length).toFixed(1)) : null;

    let sDuration = 0;
    let sTimedQ = 0;
    let printed = 0;
    let digital = 0;
    const sAreaMap = new Map<ExamArea, { correct: number; questions: number; annulled: number; triSum: number; triCount: number }>();

    for (const ex of doneList) {
      if (ex.delivery_mode === 'printed') printed++;
      else digital++;
      if (ex.duration_sec > 0 && ex.total_questions > 0) {
        sDuration += ex.duration_sec;
        sTimedQ += ex.total_questions;
      }
      for (const b of ex.blocks) {
        const rec = sAreaMap.get(b.area) ?? { correct: 0, questions: 0, annulled: 0, triSum: 0, triCount: 0 };
        rec.correct += b.correct;
        rec.questions += b.questions;
        rec.annulled += b.annulled;
        if (b.tri_score !== null && b.tri_score !== undefined) {
          rec.triSum += b.tri_score;
          rec.triCount++;
        }
        sAreaMap.set(b.area, rec);
      }
    }

    const areaBreakdown = Array.from(sAreaMap.entries()).map(([area, rec]) => ({
      area,
      correct: rec.correct,
      questions: rec.questions,
      annulled: rec.annulled,
      percent: rec.questions > 0 ? Math.round((rec.correct / rec.questions) * 100) : null,
      avgTri: rec.triCount > 0 ? Number((rec.triSum / rec.triCount).toFixed(1)) : null,
    }));

    const evolution = [...doneList]
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((ex) => ({
        id: ex.id,
        name: ex.name,
        date: ex.date,
        percent: ex.percent,
        correct: ex.total_correct,
        questions: ex.total_questions,
        avg_tri: ex.avg_tri,
      }));

    return {
      id: sess.id,
      name: sess.name,
      color: sess.color,
      totalExams: sessExams.length,
      doneExams: doneList.length,
      scheduledExams: scheduledList.length,
      totalCorrect,
      totalQuestions,
      totalAnnulled,
      totalBlank,
      avgPercent,
      bestPercent: bestExam?.percent ?? null,
      worstPercent,
      bestExamName: bestExam?.name ?? null,
      avgTri,
      avgMinPerQuestion: sTimedQ > 0 ? Number((sDuration / 60 / sTimedQ).toFixed(2)) : null,
      printedCount: printed,
      digitalCount: digital,
      areaBreakdown,
      evolution,
      exams: sessExams,
    };
  });

  const customTotalCorrect = doneCustomExams.reduce((a, b) => a + b.total_correct, 0);
  const customTotalQuestions = doneCustomExams.reduce((a, b) => a + b.total_questions, 0);
  const customTotalAnnulled = doneCustomExams.reduce((a, b) => a + b.total_annulled, 0);
  const customTotalBlank = doneCustomExams.reduce((a, b) => a + b.total_blank, 0);
  const customPcts = doneCustomExams.map((e) => e.percent).filter((p): p is number => p !== null);

  // ---------- 3. ENEM PAST EXAMS ----------
  const yearsCfg = db
    .prepare('SELECT year, color, day1_areas, day2_areas FROM enem_years_config ORDER BY year DESC')
    .all() as Array<{ year: number; color: string; day1_areas: string; day2_areas: string }>;
  const cfgColorByYear = new Map(yearsCfg.map((c) => [c.year, c.color]));

  const enemPastExams = allExamRows.filter((e) => e.session_kind === 'enem_past').map((raw) => ({
    raw,
    enriched: enrichExam(raw),
  }));

  const enemByEdition = new Map<
    string,
    {
      year: number;
      application_type: string;
      color: string;
      d1: ReturnType<typeof enrichExam> | null;
      d2: ReturnType<typeof enrichExam> | null;
    }
  >();

  for (const cfg of yearsCfg) {
    enemByEdition.set(`${cfg.year}::Regular`, {
      year: cfg.year,
      application_type: 'Regular',
      color: cfg.color,
      d1: null,
      d2: null,
    });
  }

  for (const item of enemPastExams) {
    const yr = Number(item.raw.enem_year);
    if (!Number.isFinite(yr)) continue;
    const day = Number(item.raw.enem_day);
    const appType = String(item.raw.application_type || 'Regular').trim() || 'Regular';
    const edKey = `${yr}::${appType}`;
    const pair = enemByEdition.get(edKey) ?? {
      year: yr,
      application_type: appType,
      color: String(item.raw.color || cfgColorByYear.get(yr) || '#FF7A1F'),
      d1: null,
      d2: null,
    };
    if (item.raw.color) pair.color = String(item.raw.color);
    if (day === 1) pair.d1 = item.enriched;
    if (day === 2) pair.d2 = item.enriched;
    enemByEdition.set(edKey, pair);
  }

  const enemAreaStats = new Map<
    ExamArea,
    { correct: number; validQuestions: number; annulled: number; tris: number[]; examsCount: number }
  >();
  for (const area of ['LC', 'CH', 'CN', 'MT'] as ExamArea[]) {
    enemAreaStats.set(area, { correct: 0, validQuestions: 0, annulled: 0, tris: [], examsCount: 0 });
  }

  const bookletStatsMap = new Map<string, { count: number; correct: number; questions: number }>();
  const dayStats = {
    day1: { count: 0, correct: 0, questions: 0, annulled: 0, triSum: 0, triCount: 0 },
    day2: { count: 0, correct: 0, questions: 0, annulled: 0, triSum: 0, triCount: 0 },
  };

  let enemPrinted = 0;
  let enemDigital = 0;
  let enemDurationSec = 0;
  let enemTimedQ = 0;

  const editionOrderWeight = (app: string) =>
    app === 'Regular' ? 0 : app === 'PPL' ? 1 : app === 'Reaplicação' ? 2 : 3;

  const sortedEnemEntries = Array.from(enemByEdition.entries()).sort(([, a], [, b]) => {
    if (b.year !== a.year) return b.year - a.year;
    const wa = editionOrderWeight(a.application_type);
    const wb = editionOrderWeight(b.application_type);
    if (wa !== wb) return wa - wb;
    return a.application_type.localeCompare(b.application_type, 'pt-BR');
  });

  const enemYearsList = sortedEnemEntries.map(([editionKey, pair]) => {
    const d1Blocks = pair.d1?.blocks ?? [];
    const d2Blocks = pair.d2?.blocks ?? [];
    const allBlocks = [...d1Blocks, ...d2Blocks];
    const essayTotal = pair.d1?.essay_total ?? pair.d2?.essay_total ?? null;
    const avg = computeExamAverages(
      allBlocks.map((b) => ({ tri_score: b.tri_score })),
      essayTotal
    );

    const d1Done = pair.d1?.status === 'done';
    const d2Done = pair.d2?.status === 'done';
    const d1Active = d1Done || d1Blocks.some((b) => b.correct > 0 || b.annulled > 0 || b.tri_score !== null);
    const d2Active = d2Done || d2Blocks.some((b) => b.correct > 0 || b.annulled > 0 || b.tri_score !== null);

    const accuracy = computeEnemYearAccuracy(
      d1Blocks.map((b) => ({ questions: b.questions, correct: b.correct, annulled: b.annulled })),
      d2Blocks.map((b) => ({ questions: b.questions, correct: b.correct, annulled: b.annulled })),
      d1Active,
      d2Active
    );
    const level = getEnemAccuracyLevel(accuracy.accuracyPercent);

    const status: 'complete' | 'partial' | 'not_done' =
      d1Done && d2Done
        ? 'complete'
        : d1Done || d2Done || avg.areasWithScore > 0 || accuracy.accuracyPercent !== null
          ? 'partial'
          : 'not_done';

    const triByArea: Partial<Record<ExamArea, number | null>> = {};
    const areaHits: Partial<Record<ExamArea, { correct: number; questions: number; annulled: number }>> = {};

    for (const dayItem of [
      { dayNum: 1 as const, ex: pair.d1, active: d1Active },
      { dayNum: 2 as const, ex: pair.d2, active: d2Active },
    ]) {
      if (!dayItem.ex || !dayItem.active) continue;
      const ex = dayItem.ex;
      if (ex.delivery_mode === 'printed') enemPrinted++;
      else enemDigital++;

      if (ex.duration_sec > 0 && ex.total_questions > 0) {
        enemDurationSec += ex.duration_sec;
        enemTimedQ += ex.total_questions;
      }

      if (ex.booklet_color) {
        const bc = bookletStatsMap.get(ex.booklet_color) ?? { count: 0, correct: 0, questions: 0 };
        bc.count++;
        bc.correct += ex.total_correct;
        bc.questions += ex.total_questions;
        bookletStatsMap.set(ex.booklet_color, bc);
      }

      const ds = dayItem.dayNum === 1 ? dayStats.day1 : dayStats.day2;
      ds.count++;
      ds.correct += ex.total_correct;
      ds.questions += ex.total_questions;
      ds.annulled += ex.total_annulled;

      for (const b of ex.blocks) {
        triByArea[b.area] = b.tri_score;
        areaHits[b.area] = { correct: b.correct, questions: b.questions, annulled: b.annulled };
        const as = enemAreaStats.get(b.area);
        if (as) {
          as.correct += b.correct;
          as.validQuestions += b.questions;
          as.annulled += b.annulled;
          as.examsCount++;
          if (b.tri_score !== null && b.tri_score !== undefined) {
            as.tris.push(b.tri_score);
            ds.triSum += b.tri_score;
            ds.triCount++;
          }
        }
      }
    }

    return {
      year: pair.year,
      edition_key: editionKey,
      application_type: pair.application_type,
      color: pair.color,
      status,
      media_sem_redacao: avg.mediaSemRedacao,
      media_com_redacao: avg.mediaComRedacao,
      partial: avg.partial,
      essay_total: essayTotal,
      day1_correct: accuracy.day1Correct,
      day1_questions: accuracy.day1Questions,
      day2_correct: accuracy.day2Correct,
      day2_questions: accuracy.day2Questions,
      total_correct: accuracy.totalCorrect,
      total_questions: accuracy.totalQuestions,
      total_annulled: accuracy.totalAnnulled,
      accuracy_percent: accuracy.accuracyPercent,
      level_label: level.label,
      level_tone: level.tone,
      d1_booklet: pair.d1?.booklet_color ?? null,
      d2_booklet: pair.d2?.booklet_color ?? null,
      d1_delivery: pair.d1?.delivery_mode ?? null,
      d2_delivery: pair.d2?.delivery_mode ?? null,
      d1_duration_sec: pair.d1?.duration_sec ?? 0,
      d2_duration_sec: pair.d2?.duration_sec ?? 0,
      tri_by_area: triByArea,
      area_hits: areaHits,
    };
  });

  const activeYears = enemYearsList.filter((y) => y.status !== 'not_done');
  const semRedList = activeYears.map((y) => y.media_sem_redacao).filter((v): v is number => v !== null);
  const comRedList = activeYears.map((y) => y.media_com_redacao).filter((v): v is number => v !== null);
  const enemTotalCorrect = activeYears.reduce((a, b) => a + b.total_correct, 0);
  const enemTotalQuestions = activeYears.reduce((a, b) => a + b.total_questions, 0);
  const enemTotalAnnulled = activeYears.reduce((a, b) => a + b.total_annulled, 0);

  // ---------- 3B. UNIRV & UFG PAST EXAMS ----------
  const unirvPastExams = allExamRows
    .filter((e) => e.session_kind === 'unirv_past')
    .map((raw) => enrichExam(raw));

  const unirvEditionsMap = new Map<string, ReturnType<typeof enrichExam>>();
  for (const ex of unirvPastExams) {
    const edition = ex.exam_edition || ex.name;
    if (!unirvEditionsMap.has(edition)) unirvEditionsMap.set(edition, ex);
  }
  const unirvEditionsList = Array.from(unirvEditionsMap.entries())
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([edition, ex]) => {
      const hasActivity =
        ex.status === 'done' ||
        ex.blocks.some((b) => b.correct > 0 || b.annulled > 0) ||
        ex.essay_total !== null;
      const status = ex.status === 'done' ? 'complete' : hasActivity ? 'partial' : 'not_done';
      const acc = hasActivity && ex.total_questions > 0 ? Math.round((ex.total_correct / ex.total_questions) * 100) : null;
      return {
        edition,
        color: ex.color,
        status,
        unirv_model: ex.unirv_model,
        date: ex.date,
        foreign_language: ex.foreign_language,
        delivery_mode: ex.delivery_mode,
        duration_sec: ex.duration_sec,
        total_correct: ex.total_correct,
        total_questions: ex.total_questions,
        total_annulled: ex.total_annulled,
        accuracy_percent: acc,
        essay_total: ex.essay_total,
      };
    });

  const activeUniRvExams = [
    ...unirvPastExams.filter((ex) => ex.status === 'done' || ex.blocks.some((b) => b.correct > 0 || b.annulled > 0)),
    ...doneCustomExams.filter((ex) => ex.exam_board === 'UNIRV'),
  ];
  const unirvDiscMap = new Map<string, { examsCount: number; correct: number; validQuestions: number; annulled: number }>();
  for (const d of UNIRV_DISCIPLINES) {
    unirvDiscMap.set(d.code, { examsCount: 0, correct: 0, validQuestions: 0, annulled: 0 });
  }
  const unirvModelAcc: Record<UniRvModel, { count: number; correct: number; validQuestions: number }> = {
    multiple_choice: { count: 0, correct: 0, validQuestions: 0 },
    true_false: { count: 0, correct: 0, validQuestions: 0 },
  };
  const unirvDeliveryAcc: Record<string, { count: number; correct: number; validQuestions: number }> = {
    printed: { count: 0, correct: 0, validQuestions: 0 },
    digital: { count: 0, correct: 0, validQuestions: 0 },
  };
  const unirvLangMap = new Map<string, { count: number; correct: number; validQuestions: number }>();
  let unirvDurSec = 0;
  let unirvTimedQ = 0;
  const unirvEssayCorrelation: Array<{ edition: string; objPercent: number; essayScore: number; model: UniRvModel }> = [];

  for (const ex of activeUniRvExams) {
    const m: UniRvModel = ex.unirv_model || 'multiple_choice';
    unirvModelAcc[m].count++;
    unirvModelAcc[m].correct += ex.total_correct;
    unirvModelAcc[m].validQuestions += ex.total_questions;

    const dm = ex.delivery_mode === 'printed' ? 'printed' : 'digital';
    unirvDeliveryAcc[dm].count++;
    unirvDeliveryAcc[dm].correct += ex.total_correct;
    unirvDeliveryAcc[dm].validQuestions += ex.total_questions;

    const lang = ex.foreign_language || 'Não informado';
    const lr = unirvLangMap.get(lang) ?? { count: 0, correct: 0, validQuestions: 0 };
    lr.count++;
    lr.correct += ex.total_correct;
    lr.validQuestions += ex.total_questions;
    unirvLangMap.set(lang, lr);

    if (ex.duration_sec > 0 && ex.total_questions > 0) {
      unirvDurSec += ex.duration_sec;
      unirvTimedQ += ex.total_questions;
    }
    if (ex.total_questions > 0 && typeof ex.essay_total === 'number') {
      unirvEssayCorrelation.push({
        edition: ex.exam_edition || ex.name,
        objPercent: Math.round((ex.total_correct / ex.total_questions) * 100),
        essayScore: ex.essay_total,
        model: m,
      });
    }

    for (const b of ex.blocks) {
      const rec = unirvDiscMap.get(b.area);
      if (rec) {
        rec.examsCount++;
        rec.correct += b.correct;
        rec.validQuestions += b.questions;
        rec.annulled += b.annulled;
      }
    }
  }
  const unirvByDiscipline = UNIRV_DISCIPLINES.map((d) => {
    const rec = unirvDiscMap.get(d.code)!;
    return {
      area: d.code,
      name: d.name,
      short: d.short,
      color: d.color,
      examsCount: rec.examsCount,
      correct: rec.correct,
      validQuestions: rec.validQuestions,
      annulled: rec.annulled,
      percent: rec.validQuestions > 0 ? Math.round((rec.correct / rec.validQuestions) * 100) : null,
    };
  });

  const ufgPastExams = allExamRows
    .filter((e) => e.session_kind === 'ufg_past')
    .map((raw) => enrichExam(raw));

  const ufgByEditionMap = new Map<
    string,
    { color: string; matutino: ReturnType<typeof enrichExam> | null; vespertino: ReturnType<typeof enrichExam> | null }
  >();
  for (const ex of ufgPastExams) {
    const edition = ex.exam_edition || ex.name;
    const pair = ufgByEditionMap.get(edition) ?? { color: ex.color, matutino: null, vespertino: null };
    if (ex.shift_kind === 'vespertino') pair.vespertino = ex;
    else pair.matutino = ex;
    ufgByEditionMap.set(edition, pair);
  }
  const ufgEditionsList = Array.from(ufgByEditionMap.entries())
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([edition, pair]) => {
      const mActive =
        pair.matutino?.status === 'done' ||
        Boolean(pair.matutino?.blocks.some((b) => b.correct > 0 || b.annulled > 0) || pair.matutino?.essay_total !== null);
      const vActive =
        pair.vespertino?.status === 'done' ||
        Boolean(pair.vespertino?.blocks.some((b) => b.correct > 0 || b.annulled > 0));
      const totalCorrect = (mActive ? pair.matutino?.total_correct ?? 0 : 0) + (vActive ? pair.vespertino?.total_correct ?? 0 : 0);
      const activeQuestions =
        (mActive ? pair.matutino?.total_questions ?? 24 : 0) + (vActive ? pair.vespertino?.total_questions ?? 72 : 0);
      const totalQuestions =
        activeQuestions > 0 ? activeQuestions : (pair.matutino?.total_questions ?? 24) + (pair.vespertino?.total_questions ?? 72);
      const totalAnnulled = (pair.matutino?.total_annulled ?? 0) + (pair.vespertino?.total_annulled ?? 0);
      const accuracyPercent = activeQuestions > 0 ? Math.round((totalCorrect / activeQuestions) * 100) : null;
      const status =
        pair.matutino?.status === 'done' && pair.vespertino?.status === 'done'
          ? 'complete'
          : mActive || vActive
            ? 'partial'
            : 'not_done';
      return {
        edition,
        color: pair.color,
        status,
        booklet_color: pair.matutino?.booklet_color ?? pair.vespertino?.booklet_color ?? null,
        foreign_language: pair.matutino?.foreign_language ?? pair.vespertino?.foreign_language ?? null,
        total_correct: totalCorrect,
        total_questions: totalQuestions,
        total_annulled: totalAnnulled,
        accuracy_percent: accuracyPercent,
        essay_total: pair.matutino?.essay_total ?? pair.vespertino?.essay_total ?? null,
        matutino_percent:
          mActive && (pair.matutino?.total_questions ?? 0) > 0
            ? Math.round(((pair.matutino?.total_correct ?? 0) / (pair.matutino?.total_questions ?? 1)) * 100)
            : null,
        vespertino_percent:
          vActive && (pair.vespertino?.total_questions ?? 0) > 0
            ? Math.round(((pair.vespertino?.total_correct ?? 0) / (pair.vespertino?.total_questions ?? 1)) * 100)
            : null,
      };
    });

  const activeUfgExams = [
    ...ufgPastExams.filter((ex) => ex.status === 'done' || ex.blocks.some((b) => b.correct > 0 || b.annulled > 0)),
    ...doneCustomExams.filter((ex) => ex.exam_board === 'UFG'),
  ];
  const ufgAreaMap = new Map<string, { examsCount: number; correct: number; validQuestions: number; annulled: number }>();
  for (const a of UFG_AREAS) {
    ufgAreaMap.set(a.code, { examsCount: 0, correct: 0, validQuestions: 0, annulled: 0 });
  }
  const ufgBookletMap = new Map<string, { count: number; correct: number; validQuestions: number }>();
  const ufgLangMap = new Map<string, { count: number; correct: number; validQuestions: number }>();
  const ufgDeliveryAcc: Record<string, { count: number; correct: number; validQuestions: number }> = {
    printed: { count: 0, correct: 0, validQuestions: 0 },
    digital: { count: 0, correct: 0, validQuestions: 0 },
  };
  let ufgMatCorrect = 0;
  let ufgMatQ = 0;
  let ufgVespCorrect = 0;
  let ufgVespQ = 0;
  let ufgDurSec = 0;
  let ufgTimedQ = 0;
  for (const ex of activeUfgExams) {
    const dm = ex.delivery_mode === 'printed' ? 'printed' : 'digital';
    ufgDeliveryAcc[dm].count++;
    ufgDeliveryAcc[dm].correct += ex.total_correct;
    ufgDeliveryAcc[dm].validQuestions += ex.total_questions;

    const bk = ex.booklet_color || 'Não informado';
    const bkr = ufgBookletMap.get(bk) ?? { count: 0, correct: 0, validQuestions: 0 };
    bkr.count++;
    bkr.correct += ex.total_correct;
    bkr.validQuestions += ex.total_questions;
    ufgBookletMap.set(bk, bkr);

    const lang = ex.foreign_language || 'Não informado';
    const lr = ufgLangMap.get(lang) ?? { count: 0, correct: 0, validQuestions: 0 };
    lr.count++;
    lr.correct += ex.total_correct;
    lr.validQuestions += ex.total_questions;
    ufgLangMap.set(lang, lr);

    if (ex.duration_sec > 0 && ex.total_questions > 0) {
      ufgDurSec += ex.duration_sec;
      ufgTimedQ += ex.total_questions;
    }

    for (const b of ex.blocks) {
      const rec = ufgAreaMap.get(b.area);
      if (rec) {
        rec.examsCount++;
        rec.correct += b.correct;
        rec.validQuestions += b.questions;
        rec.annulled += b.annulled;
      }
      if (b.area === 'UFG_L') {
        ufgMatCorrect += b.correct;
        ufgMatQ += b.questions;
      } else {
        ufgVespCorrect += b.correct;
        ufgVespQ += b.questions;
      }
    }
  }
  const ufgByArea = UFG_AREAS.map((a) => {
    const rec = ufgAreaMap.get(a.code)!;
    return {
      area: a.code,
      name: a.name,
      short: a.short,
      color: a.color,
      shift: a.shift,
      examsCount: rec.examsCount,
      correct: rec.correct,
      validQuestions: rec.validQuestions,
      annulled: rec.annulled,
      percent: rec.validQuestions > 0 ? Math.round((rec.correct / rec.validQuestions) * 100) : null,
    };
  });

  // ---------- 3C. FUVEST PAST EXAMS & SIMULADOS ----------
  const fuvestPastExams = allExamRows
    .filter((e) => e.session_kind === 'fuvest_past')
    .map((raw) => enrichExam(raw));

  const fuvestNonSimuladoPast = fuvestPastExams.filter((ex) => !ex.fuvest_is_simulado);
  const fuvestByEditionMap = new Map<
    string,
    {
      color: string;
      format: FuvestFormat;
      f1: ReturnType<typeof enrichExam> | null;
      d1: ReturnType<typeof enrichExam> | null;
      d2: ReturnType<typeof enrichExam> | null;
      ce: ReturnType<typeof enrichExam> | null;
    }
  >();

  for (const ex of fuvestNonSimuladoPast) {
    const edition = ex.exam_edition || ex.name;
    const entry = fuvestByEditionMap.get(edition) ?? {
      color: ex.color,
      format: ex.fuvest_format,
      f1: null,
      d1: null,
      d2: null,
      ce: null,
    };
    const phase = ex.fuvest_phase || 'fase1';
    if (phase === 'fase1') entry.f1 = ex;
    else if (phase === 'fase2_dia1') entry.d1 = ex;
    else if (phase === 'fase2_dia2') entry.d2 = ex;
    else if (phase === 'competencias_especificas') entry.ce = ex;
    fuvestByEditionMap.set(edition, entry);
  }

  const fuvestEditionsList = Array.from(fuvestByEditionMap.entries())
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([edition, group]) => {
      const f1Active =
        group.f1 !== null &&
        (group.f1.status === 'done' || group.f1.blocks.some((b) => b.correct > 0 || b.annulled > 0));
      const f1Res = group.f1 && f1Active ? computeFuvestPhase1Score(group.f1.blocks) : null;

      const d1Score = group.d1
        ? computeFuvestDayScore({
            phase: 'fase2_dia1',
            discursiveItems: group.d1.discursive_items,
            blocks: group.d1.blocks,
            essayTotal: group.d1.essay_total,
          })
        : null;
      const d1Active =
        group.d1 !== null &&
        (group.d1.status === 'done' ||
          group.d1.discursive_items.some((it) => it.points !== null) ||
          group.d1.blocks.some((b) => b.tri_score !== null) ||
          group.d1.essay_total !== null);
      const d1Total100 = d1Active && d1Score ? d1Score.dayTotal100 : null;

      const d2Score = group.d2
        ? computeFuvestDayScore({
            phase: 'fase2_dia2',
            discursiveItems: group.d2.discursive_items,
            blocks: group.d2.blocks,
          })
        : null;
      const d2Active =
        group.d2 !== null &&
        (group.d2.status === 'done' ||
          group.d2.discursive_items.some((it) => it.points !== null) ||
          group.d2.blocks.some((b) => b.tri_score !== null));
      const d2Total100 = d2Active && d2Score ? d2Score.dayTotal100 : null;

      const ceScore = group.ce
        ? computeFuvestDayScore({
            phase: 'competencias_especificas',
            discursiveItems: group.ce.discursive_items,
            blocks: group.ce.blocks,
          })
        : null;
      const ceActive =
        group.ce !== null &&
        (group.ce.status === 'done' || group.ce.blocks.some((b) => b.tri_score !== null));
      const ceTotal100 = ceActive && ceScore ? ceScore.dayTotal100 : null;

      const finalScore = computeFuvestFinalScore({
        f1: f1Res?.normalized100 ?? null,
        d1: d1Total100,
        d2: d2Total100,
        ce: ceTotal100,
      });

      const eliminationReasons = detectFuvestEliminations({
        f1Correct: f1Active ? (f1Res?.correct ?? null) : null,
        f1TotalQuestions: f1Active ? (f1Res?.validQuestions ?? null) : null,
        essayTotal: d1Active ? (group.d1?.essay_total ?? null) : null,
        d1QuestionsRaw: d1Active && group.d1?.status === 'done' ? (d1Score?.rawPoints ?? null) : null,
        d2QuestionsRaw: d2Active && group.d2?.status === 'done' ? (d2Score?.rawPoints ?? null) : null,
        ceScore: ceActive && group.ce?.status === 'done' ? ceTotal100 : null,
      });

      const doneCore =
        group.f1?.status === 'done' &&
        group.d1?.status === 'done' &&
        group.d2?.status === 'done' &&
        (!group.ce || group.ce.status === 'done');
      const status: FuvestPastEdition['status'] = doneCore
        ? 'complete'
        : f1Active || d1Active || d2Active || ceActive
          ? 'partial'
          : 'not_done';

      const dates = [group.f1?.date, group.d1?.date, group.d2?.date, group.ce?.date]
        .filter((d): d is string => Boolean(d))
        .sort();

      return {
        edition,
        format: group.format,
        color: group.color,
        status,
        latest_date: dates[dates.length - 1] ?? '',
        f1_percent: f1Res?.percent ?? null,
        f1_correct: f1Active ? (group.f1?.total_correct ?? null) : null,
        f1_questions: f1Active ? (group.f1?.total_questions ?? null) : null,
        d1_total_100: d1Total100,
        d1_discursive_50: d1Active && d1Score ? d1Score.questionsNormalized50 : null,
        d1_essay_50: d1Active ? (group.d1?.essay_total ?? null) : null,
        d2_total_100: d2Total100,
        ce_total_100: ceTotal100,
        nota_final_estimada: finalScore.scale1000,
        eliminated: eliminationReasons.length > 0,
        elimination_reasons: eliminationReasons,
      };
    });

  const activeFuvestExams = [
    ...fuvestPastExams.filter(
      (ex) =>
        ex.status === 'done' ||
        ex.blocks.some((b) => b.correct > 0 || b.annulled > 0 || (b.tri_score ?? 0) > 0) ||
        ex.discursive_items.some((d) => d.points !== null)
    ),
    ...doneCustomExams.filter((ex) => ex.exam_board === 'FUVEST'),
  ];
  const uniqueFuvestMap = new Map<number, ReturnType<typeof enrichExam>>();
  for (const ex of activeFuvestExams) {
    uniqueFuvestMap.set(ex.id, ex);
  }
  const uniqueFuvestExams = Array.from(uniqueFuvestMap.values());

  const f1History = uniqueFuvestExams
    .filter((ex) => (ex.fuvest_phase === 'fase1' || !ex.fuvest_phase) && ex.total_questions > 0)
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((ex) => ({
      id: ex.id,
      name: ex.exam_edition || ex.name,
      date: ex.date,
      correct: ex.total_correct,
      questions: ex.total_questions,
      percent: Number(((ex.total_correct / ex.total_questions) * 100).toFixed(1)),
      is_simulado: ex.fuvest_is_simulado || ex.session_kind === 'custom',
    }));

  const phase2History = uniqueFuvestExams
    .filter(
      (ex) =>
        ex.fuvest_phase === 'fase2_dia1' ||
        ex.fuvest_phase === 'fase2_dia2' ||
        ex.fuvest_phase === 'competencias_especificas'
    )
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((ex) => {
      const score = computeFuvestDayScore({
        phase: ex.fuvest_phase || 'fase2_dia2',
        discursiveItems: ex.discursive_items,
        blocks: ex.blocks,
        essayTotal: ex.essay_total,
      });
      return {
        id: ex.id,
        name: ex.exam_edition || ex.name,
        phase: ex.fuvest_phase,
        date: ex.date,
        dayTotal100: score.dayTotal100,
        discursive50: score.questionsNormalized50,
        essay50: score.essayScore50,
        is_simulado: ex.fuvest_is_simulado || ex.session_kind === 'custom',
      };
    });

  const finalScoreHistory = [...fuvestEditionsList]
    .filter((ed) => ed.nota_final_estimada !== null)
    .sort((a, b) => a.latest_date.localeCompare(b.latest_date))
    .map((ed) => ({
      edition: ed.edition,
      date: ed.latest_date,
      nota_final_1000: ed.nota_final_estimada!,
      f1_percent: ed.f1_percent,
      d1_total_100: ed.d1_total_100,
      d2_total_100: ed.d2_total_100,
      ce_total_100: ed.ce_total_100,
      eliminated: ed.eliminated,
    }));

  const fuvestAreaAgg = new Map<
    string,
    { examsCount: number; correct: number; validQuestions: number; annulled: number; pointsSum: number; maxPointsSum: number }
  >();
  for (const areaMeta of FUVEST_AREAS) {
    fuvestAreaAgg.set(areaMeta.code, {
      examsCount: 0,
      correct: 0,
      validQuestions: 0,
      annulled: 0,
      pointsSum: 0,
      maxPointsSum: 0,
    });
  }
  let fuvestDurSec = 0;
  let fuvestTimedQ = 0;
  for (const ex of uniqueFuvestExams) {
    if (ex.duration_sec > 0 && ex.total_questions > 0) {
      fuvestDurSec += ex.duration_sec;
      fuvestTimedQ += ex.total_questions;
    }
    const seenAreaInExam = new Set<string>();
    for (const b of ex.blocks) {
      const rec = fuvestAreaAgg.get(b.area);
      if (rec) {
        if (!seenAreaInExam.has(b.area)) {
          rec.examsCount++;
          seenAreaInExam.add(b.area);
        }
        rec.correct += b.correct;
        rec.validQuestions += b.questions;
        rec.annulled += b.annulled;
      }
    }
    for (const d of ex.discursive_items) {
      if (d.points === null) continue;
      const rec = fuvestAreaAgg.get(d.area);
      if (rec) {
        rec.pointsSum += Number(d.points);
        rec.maxPointsSum += Number(d.max_points || 5);
      }
    }
  }

  const fuvestByDiscipline = FUVEST_AREAS.map((a) => {
    const rec = fuvestAreaAgg.get(a.code)!;
    const pct =
      rec.maxPointsSum > 0
        ? Number(((rec.pointsSum / rec.maxPointsSum) * 100).toFixed(1))
        : rec.validQuestions > 0
          ? Number(((rec.correct / rec.validQuestions) * 100).toFixed(1))
          : null;
    return {
      area: a.code,
      name: a.name,
      short: a.short,
      color: a.color,
      phase:
        a.code === 'FUVEST_CG'
          ? ('fase1' as const)
          : a.code.startsWith('FUVEST_D1_')
            ? ('fase2_dia1' as const)
            : ('fase2_dia2' as const),
      examsCount: rec.examsCount,
      correct: rec.correct,
      validQuestions: rec.validQuestions,
      annulled: rec.annulled,
      pointsSum: Number(rec.pointsSum.toFixed(1)),
      maxPointsSum: Number(rec.maxPointsSum.toFixed(1)),
      percent: pct,
    };
  });

  // ---------- 4. ESSAYS ----------
  const essayRows = db
    .prepare(
      `SELECT e.*, g.name as grader_name, g.color as grader_color, g.type as grader_type
       FROM essays e
       LEFT JOIN essay_graders g ON g.id = e.grader_id
       WHERE e.deleted_at IS NULL
       ${range === 'all' ? '' : 'AND e.done_date BETWEEN ? AND ?'}
       ORDER BY e.done_date ASC, e.id ASC`
    )
    .all(...(range === 'all' ? [] : [from, to])) as Array<{
    id: number;
    exam_board: string | null;
    max_score: number | null;
    line_count: number | null;
    essay_title: string | null;
    theme_option: string | null;
    theme: string;
    done_date: string;
    graded_date: string | null;
    grader_id: number | null;
    grader_name: string | null;
    grader_color: string | null;
    grader_type: string | null;
    c1: number | null;
    c2: number | null;
    c3: number | null;
    c4: number | null;
    c5: number | null;
    total: number | null;
    status: string;
    time_spent_sec: number | null;
    origin: string;
  }>;

  const getBoardOfEssay = (e: { exam_board?: string | null }): ExamBoard =>
    e.exam_board === 'UNIRV' || e.exam_board === 'UFG' || e.exam_board === 'FUVEST' ? e.exam_board : 'ENEM';

  const enemEssayRows = essayRows.filter((e) => getBoardOfEssay(e) === 'ENEM');
  const gradedEnemOnly = enemEssayRows.filter((e) => e.status === 'graded' || e.status === 'zero');
  const validScores = gradedEnemOnly
    .map((e) => e.total)
    .filter((v): v is number => typeof v === 'number' && !Number.isNaN(v));
  const sortedScores = [...validScores].sort((a, b) => a - b);

  const essayAvgTotal = validScores.length > 0 ? Math.round(validScores.reduce((a, b) => a + b, 0) / validScores.length) : null;
  const essayMedianTotal =
    sortedScores.length === 0
      ? null
      : sortedScores.length % 2 === 1
        ? sortedScores[(sortedScores.length - 1) / 2]
        : Math.round((sortedScores[sortedScores.length / 2 - 1] + sortedScores[sortedScores.length / 2]) / 2);
  const essayBest = validScores.length > 0 ? Math.max(...validScores) : null;
  const essayWorst = validScores.length > 0 ? Math.min(...validScores) : null;
  const essayStdDev =
    validScores.length > 1 && essayAvgTotal !== null
      ? Math.round(Math.sqrt(validScores.reduce((a, b) => a + (b - essayAvgTotal) ** 2, 0) / validScores.length))
      : null;

  const last5Scores = validScores.slice(-5);
  const prev5Scores = validScores.slice(-10, -5);
  const recentAvg5 = last5Scores.length > 0 ? Math.round(last5Scores.reduce((a, b) => a + b, 0) / last5Scores.length) : null;
  const prevAvg5 = prev5Scores.length > 0 ? Math.round(prev5Scores.reduce((a, b) => a + b, 0) / prev5Scores.length) : null;
  const trendDelta = recentAvg5 !== null && prevAvg5 !== null ? recentAvg5 - prevAvg5 : null;

  const gradedAllBoards = essayRows.filter((e) => e.status === 'graded' || e.status === 'zero');
  const allNormalizedPcts = gradedAllBoards
    .map((e) => getEssayNormalizedPercent(e.total, e.max_score, getBoardOfEssay(e)))
    .filter((v): v is number => v !== null);
  const avgNormalizedPct =
    allNormalizedPcts.length > 0
      ? Math.round((allNormalizedPcts.reduce((a, b) => a + b, 0) / allNormalizedPcts.length) * 10) / 10
      : null;

  const timedEssays = essayRows.filter((e) => typeof e.time_spent_sec === 'number' && e.time_spent_sec > 0);
  const avgEssayTimeSec =
    timedEssays.length > 0
      ? Math.round(timedEssays.reduce((a, b) => a + Number(b.time_spent_sec || 0), 0) / timedEssays.length)
      : null;

  const correctionDurations: number[] = [];
  for (const e of essayRows) {
    if (e.graded_date && e.done_date && e.graded_date >= e.done_date) {
      correctionDurations.push(computeDaysDiff(e.done_date, e.graded_date));
    }
  }
  const avgCorrectionDays =
    correctionDurations.length > 0
      ? Number((correctionDurations.reduce((a, b) => a + b, 0) / correctionDurations.length).toFixed(1))
      : null;

  const gradedPositive = essayRows.filter((e) => e.status === 'graded');
  const gradedEnemPositive = enemEssayRows.filter((e) => e.status === 'graded');
  const competenciesDetail = COMPETENCIES.map((c) => {
    const vals = gradedEnemPositive
      .map((e) => e[c.key])
      .filter((v): v is number => typeof v === 'number' && !Number.isNaN(v));
    const recentVals = vals.slice(-5);
    const avg = vals.length > 0 ? Math.round(vals.reduce((a, b) => a + b, 0) / vals.length) : null;
    return {
      code: c.code,
      short: c.short,
      avg,
      min: vals.length > 0 ? Math.min(...vals) : null,
      max: vals.length > 0 ? Math.max(...vals) : null,
      count200: vals.filter((v) => v === 200).length,
      pctOfMax: avg !== null ? Math.round((avg / 200) * 100) : null,
      recentAvg5: recentVals.length > 0 ? Math.round(recentVals.reduce((a, b) => a + b, 0) / recentVals.length) : null,
    };
  });

  const graderMap = new Map<
    string,
    { grader_id: number | null; name: string; color: string; type: string; enemScores: number[]; pcts: number[]; count: number; gradedCount: number; corrDays: number[] }
  >();
  for (const e of essayRows) {
    const key = e.grader_id ? String(e.grader_id) : 'none';
    const rec = graderMap.get(key) ?? {
      grader_id: e.grader_id,
      name: e.grader_name || 'Sem corretor definido',
      color: e.grader_color || '#78909C',
      type: e.grader_type || 'outro',
      enemScores: [],
      pcts: [],
      count: 0,
      gradedCount: 0,
      corrDays: [],
    };
    rec.count++;
    const board = getBoardOfEssay(e);
    if ((e.status === 'graded' || e.status === 'zero') && typeof e.total === 'number') {
      rec.gradedCount++;
      if (board === 'ENEM') rec.enemScores.push(e.total);
      const np = getEssayNormalizedPercent(e.total, e.max_score, board);
      if (np !== null) rec.pcts.push(np);
    }
    if (e.graded_date && e.done_date && e.graded_date >= e.done_date) {
      rec.corrDays.push(computeDaysDiff(e.done_date, e.graded_date));
    }
    graderMap.set(key, rec);
  }
  const byGrader = Array.from(graderMap.values())
    .map((g) => ({
      grader_id: g.grader_id,
      name: g.name,
      color: g.color,
      type: g.type,
      count: g.count,
      graded_count: g.gradedCount,
      avg_total: g.enemScores.length > 0 ? Math.round(g.enemScores.reduce((a, b) => a + b, 0) / g.enemScores.length) : null,
      best_total: g.enemScores.length > 0 ? Math.max(...g.enemScores) : null,
      avg_percent: g.pcts.length > 0 ? Math.round((g.pcts.reduce((a, b) => a + b, 0) / g.pcts.length) * 10) / 10 : null,
      avg_correction_days:
        g.corrDays.length > 0 ? Number((g.corrDays.reduce((a, b) => a + b, 0) / g.corrDays.length).toFixed(1)) : null,
    }))
    .sort((a, b) => b.count - a.count);

  const originMap = new Map<string, { count: number; enemScores: number[]; pcts: number[] }>();
  for (const e of essayRows) {
    const rec = originMap.get(e.origin || 'free') ?? { count: 0, enemScores: [], pcts: [] };
    rec.count++;
    const board = getBoardOfEssay(e);
    if ((e.status === 'graded' || e.status === 'zero') && typeof e.total === 'number') {
      if (board === 'ENEM') rec.enemScores.push(e.total);
      const np = getEssayNormalizedPercent(e.total, e.max_score, board);
      if (np !== null) rec.pcts.push(np);
    }
    originMap.set(e.origin || 'free', rec);
  }
  const byOrigin = Array.from(originMap.entries()).map(([origin, rec]) => ({
    origin,
    label: ORIGIN_LABELS[origin] ?? origin,
    count: rec.count,
    avg_total: rec.enemScores.length > 0 ? Math.round(rec.enemScores.reduce((a, b) => a + b, 0) / rec.enemScores.length) : null,
    avg_percent: rec.pcts.length > 0 ? Math.round((rec.pcts.reduce((a, b) => a + b, 0) / rec.pcts.length) * 10) / 10 : null,
  }));

  const essaysByBoard = (['ENEM', 'UNIRV', 'UFG', 'FUVEST'] as ExamBoard[]).map((board) => {
    const list = essayRows.filter((e) => getBoardOfEssay(e) === board);
    const gradedList = list.filter((e) => (e.status === 'graded' || e.status === 'zero') && typeof e.total === 'number');
    const totals = gradedList.map((e) => Number(e.total));
    const pcts = gradedList
      .map((e) => getEssayNormalizedPercent(e.total, e.max_score, board))
      .filter((v): v is number => v !== null);
    const avgNative =
      totals.length > 0
        ? Number((totals.reduce((a, b) => a + b, 0) / totals.length).toFixed(board === 'ENEM' ? 0 : 2))
        : null;
    const bestNative = totals.length > 0 ? Math.max(...totals) : null;
    return {
      board,
      name: EXAM_BOARD_META[board].name,
      short: EXAM_BOARD_META[board].short,
      color: EXAM_BOARD_META[board].color,
      maxScore: EXAM_BOARD_META[board].essayMax,
      count: list.length,
      gradedCount: gradedList.length,
      avgNative,
      bestNative,
      avgPercent: pcts.length > 0 ? Math.round((pcts.reduce((a, b) => a + b, 0) / pcts.length) * 10) / 10 : null,
    };
  });

  const scoreDistribution = [
    { band: 'Zero', count: validScores.filter((v) => v === 0).length },
    { band: '1–499', count: validScores.filter((v) => v >= 1 && v <= 499).length },
    { band: '500–699', count: validScores.filter((v) => v >= 500 && v <= 699).length },
    { band: '700–849', count: validScores.filter((v) => v >= 700 && v <= 849).length },
    { band: '850–999', count: validScores.filter((v) => v >= 850 && v <= 999).length },
    { band: '1000', count: validScores.filter((v) => v === 1000).length },
  ];

  // ---------- 4B. MULTI-VESTIBULAR COMPARISON (ENEM vs UNIRV vs UFG vs FUVEST) ----------
  const activeEnemPastExams = enemPastExams
    .map((x) => x.enriched)
    .filter((ex) => ex.status === 'done' || ex.blocks.some((b) => b.correct > 0 || b.annulled > 0));
  const allBoardExamPool = [
    ...doneCustomExams,
    ...activeEnemPastExams,
    ...unirvPastExams.filter((ex) => ex.status === 'done' || ex.blocks.some((b) => b.correct > 0 || b.annulled > 0)),
    ...ufgPastExams.filter((ex) => ex.status === 'done' || ex.blocks.some((b) => b.correct > 0 || b.annulled > 0)),
    ...uniqueFuvestExams,
  ];
  const uniqueBoardExamsMap = new Map<number, ReturnType<typeof enrichExam>>();
  for (const ex of allBoardExamPool) {
    uniqueBoardExamsMap.set(ex.id, ex);
  }
  const uniqueBoardExams = Array.from(uniqueBoardExamsMap.values());

  const vestibularComparison = (['ENEM', 'UNIRV', 'UFG', 'FUVEST'] as ExamBoard[]).map((board) => {
    const meta = EXAM_BOARD_META[board];
    const bExams = uniqueBoardExams.filter((ex) => ex.exam_board === board);
    const totalCorrect = bExams.reduce((a, b) => a + b.total_correct, 0);
    const totalQuestions = bExams.reduce((a, b) => a + b.total_questions, 0);
    const totalAnnulled = bExams.reduce((a, b) => a + b.total_annulled, 0);
    const examPcts = bExams
      .map((ex) => ex.percent ?? (ex.total_questions > 0 ? Math.round((ex.total_correct / ex.total_questions) * 100) : null))
      .filter((p): p is number => p !== null);
    const timed = bExams.filter((ex) => ex.duration_sec > 0 && ex.total_questions > 0);
    const durSec = timed.reduce((a, b) => a + b.duration_sec, 0);
    const durQ = timed.reduce((a, b) => a + b.total_questions, 0);
    const essaySummary = essaysByBoard.find((eb) => eb.board === board)!;

    const avgPercent =
      board === 'FUVEST'
        ? examPcts.length > 0
          ? Math.round(examPcts.reduce((a, b) => a + b, 0) / examPcts.length)
          : null
        : totalQuestions > 0
          ? Math.round((totalCorrect / totalQuestions) * 100)
          : null;

    return {
      board,
      name: meta.name,
      short: meta.short,
      color: meta.color,
      objectiveQuestionsPerExam: meta.objectiveQuestions,
      examsCount: bExams.length,
      totalCorrect,
      totalQuestions,
      totalAnnulled,
      avgPercent,
      bestPercent: examPcts.length > 0 ? Math.max(...examPcts) : null,
      avgMinPerQuestion: durQ > 0 ? Number((durSec / 60 / durQ).toFixed(2)) : null,
      essaysCount: essaySummary.count,
      essaysGradedCount: essaySummary.gradedCount,
      essayAvgNative: essaySummary.avgNative,
      essayBestNative: essaySummary.bestNative,
      essayMax: meta.essayMax,
      essayAvgPercent: essaySummary.avgPercent,
    };
  });

  // ---------- 5. HABITS ----------
  const errorRows = db
    .prepare(
      `SELECT er.id, er.area, er.reason, er.topic, er.reviewed, er.next_review_date, er.review_interval_days, er.origin,
              s.name as subject_name
       FROM errors er
       LEFT JOIN subjects s ON s.id = er.subject_id
       WHERE er.deleted_at IS NULL`
    )
    .all() as Array<{
    id: number;
    area: ExamArea;
    reason: string;
    topic: string;
    reviewed: number;
    next_review_date: string | null;
    review_interval_days: number;
    origin: string;
    subject_name: string | null;
  }>;

  const errorByReason: Record<string, number> = {};
  const errorByArea: Record<string, number> = {};
  const topicCounts = new Map<string, { topic: string; area: string; count: number }>();
  let dueTodayCount = 0;
  let reviewedErrorsCount = 0;

  for (const er of errorRows) {
    errorByReason[er.reason] = (errorByReason[er.reason] ?? 0) + 1;
    errorByArea[er.area] = (errorByArea[er.area] ?? 0) + 1;
    if (er.reviewed > 0) reviewedErrorsCount++;
    if (!er.next_review_date || er.next_review_date <= todayIso) dueTodayCount++;
    const tk = `${er.area}:${er.topic.trim().toLowerCase()}`;
    const prevT = topicCounts.get(tk) ?? { topic: er.topic.trim(), area: er.area, count: 0 };
    prevT.count++;
    topicCounts.set(tk, prevT);
  }
  const topErrorTopics = Array.from(topicCounts.values()).sort((a, b) => b.count - a.count).slice(0, 10);

  const taskRows = db
    .prepare(
      `SELECT t.id, t.subject_id, t.title, t.date, t.duration_min, t.done, t.priority,
              s.name as subject_name, s.color as subject_color
       FROM tasks t
       JOIN subjects s ON s.id = t.subject_id
       WHERE t.deleted_at IS NULL
       ${range === 'all' ? '' : 'AND t.date BETWEEN ? AND ?'}`
    )
    .all(...(range === 'all' ? [] : [from, to])) as Array<{
    id: number;
    subject_id: number;
    title: string;
    date: string;
    duration_min: number | null;
    done: number;
    priority: string;
    subject_name: string;
    subject_color: string;
  }>;

  const tasksDoneCount = taskRows.filter((t) => Number(t.done) === 1).length;
  const tasksOverdueCount = taskRows.filter((t) => Number(t.done) === 0 && t.date < todayIso).length;
  const taskByPriority: Record<string, { total: number; done: number }> = {
    high: { total: 0, done: 0 },
    medium: { total: 0, done: 0 },
    low: { total: 0, done: 0 },
  };
  const taskBySubjectMap = new Map<number, { name: string; color: string; total: number; done: number }>();
  let tasksScheduledMin = 0;

  for (const t of taskRows) {
    tasksScheduledMin += t.duration_min ?? 0;
    const pKey = taskByPriority[t.priority] ? t.priority : 'medium';
    taskByPriority[pKey].total++;
    if (Number(t.done) === 1) taskByPriority[pKey].done++;
    const ts = taskBySubjectMap.get(t.subject_id) ?? { name: t.subject_name, color: t.subject_color, total: 0, done: 0 };
    ts.total++;
    if (Number(t.done) === 1) ts.done++;
    taskBySubjectMap.set(t.subject_id, ts);
  }

  const bookRows = db
    .prepare(
      `SELECT b.id, b.title, b.author, b.total_pages, b.current_page, b.status,
              s.name as subject_name, s.color as subject_color,
              COALESCE((SELECT SUM(ss.duration_sec) FROM study_sessions ss WHERE ss.book_id = b.id AND ss.deleted_at IS NULL), 0) as total_sec
       FROM books b
       JOIN subjects s ON s.id = b.subject_id
       WHERE b.deleted_at IS NULL AND b.archived = 0
       ORDER BY b.updated_at DESC`
    )
    .all() as Array<{
    id: number;
    title: string;
    author: string | null;
    total_pages: number;
    current_page: number;
    status: string;
    subject_name: string;
    subject_color: string;
    total_sec: number;
  }>;

  const totalPagesAll = bookRows.reduce((a, b) => a + Math.max(0, b.total_pages), 0);
  const pagesReadAll = bookRows.reduce((a, b) => a + Math.min(Math.max(0, b.total_pages), Math.max(0, b.current_page)), 0);

  const goalRows = db
    .prepare('SELECT id, title, kind, target_value, current_value, unit, active FROM goals WHERE deleted_at IS NULL ORDER BY active DESC, id ASC')
    .all() as Array<{
    id: number;
    title: string;
    kind: string;
    target_value: number;
    current_value: number;
    unit: string;
    active: number;
  }>;
  const activeGoals = goalRows.filter((g) => Number(g.active) === 1);
  const completedGoals = activeGoals.filter((g) => g.target_value > 0 && g.current_value >= g.target_value);
  const goalsAvgPct =
    activeGoals.length > 0
      ? Math.round(
          activeGoals.reduce((a, g) => a + Math.min(100, (g.current_value / Math.max(1, g.target_value)) * 100), 0) /
            activeGoals.length
        )
      : 0;

  const libraryRows = db
    .prepare('SELECT kind, COUNT(*) as count FROM library_items WHERE deleted_at IS NULL GROUP BY kind')
    .all() as Array<{ kind: string; count: number }>;
  const libraryTotal = libraryRows.reduce((a, b) => a + Number(b.count), 0);

  const minStreakMinutes = getSettingValue<number>(db, 'minStreakMinutes', 15);
  const minStreakSec = minStreakMinutes * 60;
  const allStudyDays = db
    .prepare(`SELECT ss.study_day, SUM(ss.duration_sec) as s FROM study_sessions ss WHERE ss.deleted_at IS NULL ${readingGoalClause} GROUP BY ss.study_day ORDER BY ss.study_day ASC`)
    .all() as Array<{ study_day: string; s: number }>;
  const qualifiedSet = new Set(allStudyDays.filter((d) => d.s >= minStreakSec).map((d) => d.study_day));
  const dayOffRows = db.prepare('SELECT date, note FROM day_offs ORDER BY date DESC').all() as Array<{ date: string; note: string | null }>;
  const dayOffSet = new Set(dayOffRows.map((d) => d.date));

  let currentStreak = 0;
  let cursorDay = todayIso;
  if (!qualifiedSet.has(cursorDay) && !dayOffSet.has(cursorDay)) {
    cursorDay = addDaysISO(todayIso, -1);
  }
  for (let guard = 0; guard < 1200; guard++) {
    if (qualifiedSet.has(cursorDay)) {
      currentStreak++;
      cursorDay = addDaysISO(cursorDay, -1);
    } else if (dayOffSet.has(cursorDay)) {
      cursorDay = addDaysISO(cursorDay, -1);
    } else {
      break;
    }
  }

  let bestStreak = 0;
  let run = 0;
  let prevQual: string | null = null;
  for (const d of Array.from(qualifiedSet).sort()) {
    if (!prevQual) {
      run = 1;
    } else {
      const gap = computeDaysDiff(prevQual, d);
      if (gap === 1) {
        run += 1;
      } else if (gap > 1 && gap <= 14) {
        let bridged = true;
        for (let i = 1; i < gap; i++) {
          if (!dayOffSet.has(addDaysISO(prevQual, i))) {
            bridged = false;
            break;
          }
        }
        run = bridged ? run + 1 : 1;
      } else {
        run = 1;
      }
    }
    if (run > bestStreak) bestStreak = run;
    prevQual = d;
  }

  const fourteenAgo = addDaysISO(todayIso, -13);
  const activeDaysLast14 = Array.from(qualifiedSet).filter((d) => d >= fourteenAgo && d <= todayIso).length;

  return {
    meta: {
      todayIso,
      range,
      from,
      to,
      spanDays,
    },
    overview: {
      studyTotalSec,
      studySessionsCount: rawSessions.length,
      activeStudyDays: dayAgg.size,
      customExamsDone: doneCustomExams.length,
      customExamsTotal: enrichedCustomExams.length,
      customAvgPercent: customTotalQuestions > 0 ? Math.round((customTotalCorrect / customTotalQuestions) * 100) : null,
      enemYearsStarted: activeYears.length,
      enemYearsCompleted: enemYearsList.filter((y) => y.status === 'complete').length,
      enemAvgPercent: enemTotalQuestions > 0 ? Math.round((enemTotalCorrect / enemTotalQuestions) * 100) : null,
      enemAvgTriWithoutEssay:
        semRedList.length > 0 ? Number((semRedList.reduce((a, b) => a + b, 0) / semRedList.length).toFixed(1)) : null,
      essaysTotal: essayRows.length,
      essaysAvg: essayAvgTotal,
      tasksTotal: taskRows.length,
      tasksDone: tasksDoneCount,
      errorsTotal: errorRows.length,
      errorsDue: dueTodayCount,
      booksTotal: bookRows.length,
      goalsActive: activeGoals.length,
      goalsAvgPct,
      libraryTotal,
      currentStreak,
      bestStreak,
      dayOffsTotal: dayOffRows.length,
    },
    study: {
      totalSec: studyTotalSec,
      prevTotalSec,
      deltaPct: prevTotalSec > 0 ? Math.round(((studyTotalSec - prevTotalSec) / prevTotalSec) * 100) : null,
      sessionsCount: rawSessions.length,
      avgSessionSec: rawSessions.length > 0 ? Math.round(studyTotalSec / rawSessions.length) : 0,
      medianSessionSec,
      longestSessionSec,
      shortestSessionSec,
      activeDays: dayAgg.size,
      spanDays,
      avgPerCalendarDaySec: Math.round(studyTotalSec / spanDays),
      avgPerActiveDaySec: dayAgg.size > 0 ? Math.round(studyTotalSec / dayAgg.size) : 0,
      bestDay,
      bestWeekday,
      bySubject,
      byArea,
      bySource,
      byWeekday: weekdayAgg,
      byHour: hourBuckets,
      byPeriod: periodsSummary,
      dailySeries,
      monthlySeries,
    },
    customExams: {
      sessionsCount: customSessionRows.length,
      totalExams: enrichedCustomExams.length,
      doneExams: doneCustomExams.length,
      scheduledExams: enrichedCustomExams.length - doneCustomExams.length,
      totalCorrect: customTotalCorrect,
      totalQuestions: customTotalQuestions,
      totalAnnulled: customTotalAnnulled,
      totalBlank: customTotalBlank,
      avgPercent: customTotalQuestions > 0 ? Math.round((customTotalCorrect / customTotalQuestions) * 100) : null,
      bestPercent: customPcts.length > 0 ? Math.max(...customPcts) : null,
      worstPercent: customPcts.length > 0 ? Math.min(...customPcts) : null,
      printedCount: customPrintedCount,
      digitalCount: customDigitalCount,
      printedAvgPct: customPrintedQ > 0 ? Math.round((customPrintedCorrect / customPrintedQ) * 100) : null,
      digitalAvgPct: customDigitalQ > 0 ? Math.round((customDigitalCorrect / customDigitalQ) * 100) : null,
      totalDurationSec: customDurationSec,
      avgMinPerQuestion: customTimedQ > 0 ? Number((customDurationSec / 60 / customTimedQ).toFixed(2)) : null,
      areaTotals: Array.from(customAreaMap.entries())
        .sort(([a], [b]) => ALL_EXAM_AREA_CODES.indexOf(a) - ALL_EXAM_AREA_CODES.indexOf(b))
        .map(([area, rec]) => ({
          area,
          correct: rec.correct,
          validQuestions: rec.validQuestions,
          annulled: rec.annulled,
          blank: rec.blank,
          percent: rec.validQuestions > 0 ? Math.round((rec.correct / rec.validQuestions) * 100) : null,
          avgTri: rec.triCount > 0 ? Number((rec.triSum / rec.triCount).toFixed(1)) : null,
          timeSec: rec.timeSec,
        })),
      sessions: customSessionsDetail,
    },
    enemPast: {
      yearsTotal: enemYearsList.length,
      completedYears: enemYearsList.filter((y) => y.status === 'complete').length,
      partialYears: enemYearsList.filter((y) => y.status === 'partial').length,
      notDoneYears: enemYearsList.filter((y) => y.status === 'not_done').length,
      avgWithoutEssay:
        semRedList.length > 0 ? Number((semRedList.reduce((a, b) => a + b, 0) / semRedList.length).toFixed(1)) : null,
      avgWithEssay:
        comRedList.length > 0 ? Number((comRedList.reduce((a, b) => a + b, 0) / comRedList.length).toFixed(1)) : null,
      bestWithoutEssay: semRedList.length > 0 ? Math.max(...semRedList) : null,
      bestWithEssay: comRedList.length > 0 ? Math.max(...comRedList) : null,
      totalCorrect: enemTotalCorrect,
      totalQuestions: enemTotalQuestions,
      totalAnnulled: enemTotalAnnulled,
      avgAccuracyPercent: enemTotalQuestions > 0 ? Math.round((enemTotalCorrect / enemTotalQuestions) * 100) : null,
      printedCount: enemPrinted,
      digitalCount: enemDigital,
      totalDurationSec: enemDurationSec,
      avgMinPerQuestion: enemTimedQ > 0 ? Number((enemDurationSec / 60 / enemTimedQ).toFixed(2)) : null,
      dayComparison: {
        day1: {
          count: dayStats.day1.count,
          correct: dayStats.day1.correct,
          questions: dayStats.day1.questions,
          annulled: dayStats.day1.annulled,
          percent: dayStats.day1.questions > 0 ? Math.round((dayStats.day1.correct / dayStats.day1.questions) * 100) : null,
          avgTri: dayStats.day1.triCount > 0 ? Number((dayStats.day1.triSum / dayStats.day1.triCount).toFixed(1)) : null,
        },
        day2: {
          count: dayStats.day2.count,
          correct: dayStats.day2.correct,
          questions: dayStats.day2.questions,
          annulled: dayStats.day2.annulled,
          percent: dayStats.day2.questions > 0 ? Math.round((dayStats.day2.correct / dayStats.day2.questions) * 100) : null,
          avgTri: dayStats.day2.triCount > 0 ? Number((dayStats.day2.triSum / dayStats.day2.triCount).toFixed(1)) : null,
        },
      },
      byArea: (['LC', 'CH', 'CN', 'MT'] as ExamArea[]).map((area) => {
        const rec = enemAreaStats.get(area)!;
        return {
          area,
          examsCount: rec.examsCount,
          correct: rec.correct,
          validQuestions: rec.validQuestions,
          annulled: rec.annulled,
          percent: rec.validQuestions > 0 ? Math.round((rec.correct / rec.validQuestions) * 100) : null,
          avgTri: rec.tris.length > 0 ? Number((rec.tris.reduce((a, b) => a + b, 0) / rec.tris.length).toFixed(1)) : null,
          bestTri: rec.tris.length > 0 ? Math.max(...rec.tris) : null,
          worstTri: rec.tris.length > 0 ? Math.min(...rec.tris) : null,
        };
      }),
      byBookletColor: Array.from(bookletStatsMap.entries())
        .map(([color, rec]) => ({
          color,
          count: rec.count,
          percent: rec.questions > 0 ? Math.round((rec.correct / rec.questions) * 100) : null,
        }))
        .sort((a, b) => b.count - a.count),
      years: enemYearsList,
    },
    unirvPast: {
      editionsTotal: unirvEditionsList.length,
      completedEditions: unirvEditionsList.filter((e) => e.status === 'complete').length,
      partialEditions: unirvEditionsList.filter((e) => e.status === 'partial').length,
      avgAccuracyPercent: (() => {
        const c = unirvByDiscipline.reduce((a, b) => a + b.correct, 0);
        const q = unirvByDiscipline.reduce((a, b) => a + b.validQuestions, 0);
        return q > 0 ? Math.round((c / q) * 100) : null;
      })(),
      avgMinPerQuestion: unirvTimedQ > 0 ? Number((unirvDurSec / 60 / unirvTimedQ).toFixed(2)) : null,
      byModel: {
        multiple_choice: {
          count: unirvModelAcc.multiple_choice.count,
          percent: unirvModelAcc.multiple_choice.validQuestions > 0 ? Math.round((unirvModelAcc.multiple_choice.correct / unirvModelAcc.multiple_choice.validQuestions) * 100) : null,
        },
        true_false: {
          count: unirvModelAcc.true_false.count,
          percent: unirvModelAcc.true_false.validQuestions > 0 ? Math.round((unirvModelAcc.true_false.correct / unirvModelAcc.true_false.validQuestions) * 100) : null,
        },
      },
      byDeliveryMode: {
        printed: {
          count: unirvDeliveryAcc.printed.count,
          percent: unirvDeliveryAcc.printed.validQuestions > 0 ? Math.round((unirvDeliveryAcc.printed.correct / unirvDeliveryAcc.printed.validQuestions) * 100) : null,
        },
        digital: {
          count: unirvDeliveryAcc.digital.count,
          percent: unirvDeliveryAcc.digital.validQuestions > 0 ? Math.round((unirvDeliveryAcc.digital.correct / unirvDeliveryAcc.digital.validQuestions) * 100) : null,
        },
      },
      byForeignLanguage: Array.from(unirvLangMap.entries()).map(([language, rec]) => ({
        language,
        count: rec.count,
        percent: rec.validQuestions > 0 ? Math.round((rec.correct / rec.validQuestions) * 100) : null,
      })),
      essayCorrelation: unirvEssayCorrelation,
      editions: unirvEditionsList,
      byDiscipline: unirvByDiscipline,
    },
    ufgPast: {
      editionsTotal: ufgEditionsList.length,
      completedEditions: ufgEditionsList.filter((e) => e.status === 'complete').length,
      partialEditions: ufgEditionsList.filter((e) => e.status === 'partial').length,
      matutinoAvgPct: ufgMatQ > 0 ? Math.round((ufgMatCorrect / ufgMatQ) * 100) : null,
      vespertinoAvgPct: ufgVespQ > 0 ? Math.round((ufgVespCorrect / ufgVespQ) * 100) : null,
      avgAccuracyPercent: (() => {
        const c = ufgByArea.reduce((a, b) => a + b.correct, 0);
        const q = ufgByArea.reduce((a, b) => a + b.validQuestions, 0);
        return q > 0 ? Math.round((c / q) * 100) : null;
      })(),
      avgMinPerQuestion: ufgTimedQ > 0 ? Number((ufgDurSec / 60 / ufgTimedQ).toFixed(2)) : null,
      byDeliveryMode: {
        printed: {
          count: ufgDeliveryAcc.printed.count,
          percent: ufgDeliveryAcc.printed.validQuestions > 0 ? Math.round((ufgDeliveryAcc.printed.correct / ufgDeliveryAcc.printed.validQuestions) * 100) : null,
        },
        digital: {
          count: ufgDeliveryAcc.digital.count,
          percent: ufgDeliveryAcc.digital.validQuestions > 0 ? Math.round((ufgDeliveryAcc.digital.correct / ufgDeliveryAcc.digital.validQuestions) * 100) : null,
        },
      },
      byBookletColor: Array.from(ufgBookletMap.entries()).map(([booklet, rec]) => ({
        booklet,
        count: rec.count,
        percent: rec.validQuestions > 0 ? Math.round((rec.correct / rec.validQuestions) * 100) : null,
      })),
      byForeignLanguage: Array.from(ufgLangMap.entries()).map(([language, rec]) => ({
        language,
        count: rec.count,
        percent: rec.validQuestions > 0 ? Math.round((rec.correct / rec.validQuestions) * 100) : null,
      })),
      editions: ufgEditionsList,
      byArea: ufgByArea,
    },
    fuvestPast: {
      editionsTotal: fuvestEditionsList.length,
      completedEditions: fuvestEditionsList.filter((e) => e.status === 'complete').length,
      partialEditions: fuvestEditionsList.filter((e) => e.status === 'partial').length,
      avgF1Percent: (() => {
        const vals = fuvestEditionsList.map((e) => e.f1_percent).filter((v): v is number => v !== null);
        return vals.length > 0 ? Number((vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(1)) : null;
      })(),
      avgD1Total100: (() => {
        const vals = fuvestEditionsList.map((e) => e.d1_total_100).filter((v): v is number => v !== null);
        return vals.length > 0 ? Number((vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(1)) : null;
      })(),
      avgD2Total100: (() => {
        const vals = fuvestEditionsList.map((e) => e.d2_total_100).filter((v): v is number => v !== null);
        return vals.length > 0 ? Number((vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(1)) : null;
      })(),
      avgFinalScore1000: (() => {
        const vals = finalScoreHistory.map((h) => h.nota_final_1000);
        return vals.length > 0 ? Number((vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(2)) : null;
      })(),
      bestFinalScore1000:
        finalScoreHistory.length > 0 ? Math.max(...finalScoreHistory.map((h) => h.nota_final_1000)) : null,
      avgMinPerQuestion: fuvestTimedQ > 0 ? Number((fuvestDurSec / 60 / fuvestTimedQ).toFixed(2)) : null,
      eliminationsCount: fuvestEditionsList.filter((e) => e.eliminated).length,
      editions: fuvestEditionsList,
      f1History,
      phase2History,
      finalScoreHistory,
      byDiscipline: fuvestByDiscipline,
    },
    vestibularComparison,
    essays: {
      total: essayRows.length,
      gradedCount: gradedPositive.length,
      waitingCount: essayRows.filter((e) => e.status === 'waiting').length,
      draftCount: essayRows.filter((e) => e.status === 'draft').length,
      zeroCount: essayRows.filter((e) => e.status === 'zero').length,
      avgTotal: essayAvgTotal,
      medianTotal: essayMedianTotal,
      bestTotal: essayBest,
      worstTotal: essayWorst,
      stdDev: essayStdDev,
      avgNormalizedPct,
      recentAvg5,
      prevAvg5,
      trendDelta,
      avgTimeSpentSec: avgEssayTimeSec,
      avgCorrectionDays,
      competencies: competenciesDetail,
      byGrader,
      byOrigin,
      byBoard: essaysByBoard,
      scoreDistribution,
      evolution: essayRows.map((e) => {
        const board = getBoardOfEssay(e);
        const maxScore = e.max_score ?? (board === 'UNIRV' ? 8 : board === 'UFG' ? 24 : board === 'FUVEST' ? 50 : 1000);
        return {
          id: e.id,
          exam_board: board,
          max_score: maxScore,
          line_count: e.line_count ?? null,
          essay_title: e.essay_title ?? null,
          theme_option: e.theme_option ?? null,
          theme: e.theme,
          done_date: e.done_date,
          graded_date: e.graded_date,
          status: e.status,
          c1: e.c1,
          c2: e.c2,
          c3: e.c3,
          c4: e.c4,
          c5: e.c5,
          total: e.total,
          normalizedPct: getEssayNormalizedPercent(e.total, maxScore, board),
          grader_name: e.grader_name,
          origin: e.origin,
          origin_label: ORIGIN_LABELS[e.origin] ?? e.origin,
          time_spent_sec: e.time_spent_sec,
        };
      }),
    },
    habits: {
      errors: {
        total: errorRows.length,
        reviewedCount: reviewedErrorsCount,
        pendingReviewCount: errorRows.length - reviewedErrorsCount,
        dueTodayCount,
        byReason: errorByReason,
        byArea: errorByArea,
        topTopics: topErrorTopics,
      },
      tasks: {
        total: taskRows.length,
        doneCount: tasksDoneCount,
        pendingCount: taskRows.length - tasksDoneCount,
        completionRate: taskRows.length > 0 ? Math.round((tasksDoneCount / taskRows.length) * 100) : null,
        overdueCount: tasksOverdueCount,
        scheduledMinutesTotal: tasksScheduledMin,
        byPriority: taskByPriority,
        bySubjectTop: Array.from(taskBySubjectMap.values())
          .sort((a, b) => b.total - a.total)
          .slice(0, 8),
      },
      books: {
        total: bookRows.length,
        readingCount: bookRows.filter((b) => b.status === 'reading').length,
        doneCount: bookRows.filter((b) => b.status === 'done').length,
        pausedCount: bookRows.filter((b) => b.status === 'paused').length,
        wantCount: bookRows.filter((b) => b.status === 'want').length,
        totalPagesAll,
        pagesReadAll,
        completionPct: totalPagesAll > 0 ? Math.round((pagesReadAll / totalPagesAll) * 100) : null,
        totalReadingSec: bookRows.reduce((a, b) => a + b.total_sec, 0),
        items: bookRows,
      },
      goals: {
        total: goalRows.length,
        activeCount: activeGoals.length,
        completedCount: completedGoals.length,
        avgPct: goalsAvgPct,
        items: goalRows,
      },
      consistency: {
        currentStreak,
        bestStreak,
        minStreakMinutes,
        qualifiedDaysCount: qualifiedSet.size,
        activeStudyDaysCount: allStudyDays.length,
        dayOffsCount: dayOffRows.length,
        activeDaysLast14,
        recentDayOffs: dayOffRows.slice(0, 10),
      },
      library: {
        total: libraryTotal,
        byKind: libraryRows,
      },
    },
    reading: buildReadingStatsData(db, todayIso, Math.min(365, Math.max(30, spanDays))),
    essaysByAxis: buildEssaysByAxisStats(db),
  };
}

export function registerStatsRoutes(router: AppRouterLike, db: DbLike, _platform: BackendPlatform) {
  router.get('/stats/full', (req, res) => {
    const range = String(req.query.range || 'all');
    const customFrom = req.query.from ? String(req.query.from) : undefined;
    const customTo = req.query.to ? String(req.query.to) : undefined;

    const payload = buildFullStatisticsPayload(db, range, customFrom, customTo);
    res.json(payload);
  });
}
