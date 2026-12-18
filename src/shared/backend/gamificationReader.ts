import { getSettingValue } from './backup.ts';
import type { DbLike } from './types.ts';
import {
  addDaysISO,
  computeStudyDay,
  getWeekBounds,
  parseDateISO,
  taskOccursOnDate,
} from '../rules.ts';
import { computeMilestoneSummary } from '../milestones.ts';
import { computeGamificationSummary } from '../gamification.ts';
import { computeStudyStreakSummary } from '../studyStreak.ts';
import type { GamificationSummary, RepeatRule } from '../types.ts';
import { buildReadingStatsData } from './routes/readingAndRepertoireRoutes.ts';

function parseJsonSafe<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function computeWorkspaceMilestoneSummary(db: DbLike, refTodayIso?: string) {
  const rollover = getSettingValue<number>(db, 'rolloverHour', 5);
  const todayIso = refTodayIso || computeStudyDay(Date.now(), rollover);
  const start14d = addDaysISO(todayIso, -13);
  const subjectRows = db
    .prepare(
      `SELECT s.id as subjectId, s.name, s.color, s.area, COALESCE(SUM(ss.duration_sec), 0) as seconds
       FROM subjects s
       LEFT JOIN study_sessions ss ON ss.subject_id = s.id AND ss.deleted_at IS NULL
       WHERE s.deleted_at IS NULL
       GROUP BY s.id
       ORDER BY seconds DESC, s.position ASC`
    )
    .all() as Array<{ subjectId: number; name: string; color: string; area: string; seconds: number }>;

  const totalStudySec = subjectRows.reduce((acc, r) => acc + Math.max(0, Number(r.seconds || 0)), 0);
  const recent14Row = db
    .prepare(
      `SELECT COALESCE(SUM(ss.duration_sec), 0) as s
       FROM study_sessions ss
       JOIN subjects s ON s.id = ss.subject_id
       WHERE ss.deleted_at IS NULL AND s.deleted_at IS NULL AND ss.study_day BETWEEN ? AND ?`
    )
    .get(start14d, todayIso) as { s: number } | undefined;

  const equippedMilestoneId = getSettingValue<string | null>(db, 'equippedMilestoneId', null);
  const seenMilestoneIds = getSettingValue<string[]>(db, 'seenMilestoneIds', []);

  return computeMilestoneSummary({
    totalStudySec,
    recent14dStudySec: Number(recent14Row?.s || 0),
    subjectTotals: subjectRows,
    equippedMilestoneId,
    seenMilestoneIds: Array.isArray(seenMilestoneIds) ? seenMilestoneIds : [],
  });
}

export function computeWorkspaceGamification(db: DbLike, refTodayIso?: string): GamificationSummary {
  const rollover = getSettingValue<number>(db, 'rolloverHour', 5);
  const todayIso = refTodayIso || computeStudyDay(Date.now(), rollover);
  const weekStart = addDaysISO(todayIso, -6);
  const wb = getWeekBounds(todayIso);
  const weekStartMs = parseDateISO(wb.from).getTime();

  const ms = computeWorkspaceMilestoneSummary(db, todayIso);
  const todayStudySec = Number(
    (
      db
        .prepare('SELECT COALESCE(SUM(duration_sec), 0) as s FROM study_sessions WHERE deleted_at IS NULL AND study_day = ?')
        .get(todayIso) as { s: number } | undefined
    )?.s ?? 0
  );
  const weekStudySec = Number(
    (
      db
        .prepare('SELECT COALESCE(SUM(duration_sec), 0) as s FROM study_sessions WHERE deleted_at IS NULL AND study_day BETWEEN ? AND ?')
        .get(wb.from, wb.to) as { s: number } | undefined
    )?.s ?? 0
  );
  const weekActiveDays = Number(
    (
      db
        .prepare('SELECT COUNT(DISTINCT study_day) as c FROM study_sessions WHERE deleted_at IS NULL AND study_day BETWEEN ? AND ? AND duration_sec >= 300')
        .get(wb.from, wb.to) as { c: number } | undefined
    )?.c ?? 0
  );

  const minStreakMinutes = Math.max(1, Number(getSettingValue<number>(db, 'minStreakMinutes', 15)) || 15);
  const dayTotals = db
    .prepare(
      `SELECT ss.study_day, SUM(ss.duration_sec) as total_sec
       FROM study_sessions ss
       JOIN subjects s ON s.id = ss.subject_id
       WHERE ss.deleted_at IS NULL AND s.deleted_at IS NULL
       GROUP BY ss.study_day
       ORDER BY ss.study_day ASC`
    )
    .all() as Array<{ study_day: string; total_sec: number }>;
  const dayOffRows = db.prepare('SELECT date FROM day_offs').all() as Array<{ date: string }>;
  const streakSummary = computeStudyStreakSummary({
    todayIso,
    minStreakMinutes,
    dayTotals,
    dayOffDates: dayOffRows.map((d) => d.date),
  });

  const readingStats = buildReadingStatsData(db, todayIso, 30);
  const pagesRow = db
    .prepare(
      `SELECT COALESCE(SUM(CASE WHEN bpe.delta_pages > 0 THEN bpe.delta_pages ELSE 0 END), 0) as total_pages
       FROM book_progress_events bpe
       JOIN books b ON b.id = bpe.book_id
       WHERE b.deleted_at IS NULL`
    )
    .get() as { total_pages: number } | undefined;
  const pagesFallbackRow = db
    .prepare('SELECT COALESCE(SUM(current_page), 0) as s FROM books WHERE deleted_at IS NULL')
    .get() as { s: number } | undefined;
  const pagesReadTotal = Math.max(Number(pagesRow?.total_pages ?? 0), Number(pagesFallbackRow?.s ?? 0));
  const booksDoneCount = Number(
    (
      db
        .prepare("SELECT COUNT(*) as c FROM books WHERE deleted_at IS NULL AND status = 'done'")
        .get() as { c: number } | undefined
    )?.c ?? 0
  );
  const highlightsCount = Number(
    (
      db
        .prepare(
          'SELECT COUNT(*) as c FROM book_highlights bh JOIN books b ON b.id = bh.book_id WHERE bh.deleted_at IS NULL AND b.deleted_at IS NULL'
        )
        .get() as { c: number } | undefined
    )?.c ?? 0
  );

  const essayRows = db
    .prepare(
      `SELECT id, exam_board, max_score, total, status, done_date
       FROM essays WHERE deleted_at IS NULL`
    )
    .all() as Array<{
    id: number;
    exam_board: string | null;
    max_score: number | null;
    total: number | null;
    status: string;
    done_date: string;
  }>;
  const gradedEssays = essayRows.filter((e) => e.status === 'graded' || e.status === 'zero');
  const weekEssaysCount = essayRows.filter((e) => e.done_date >= weekStart && e.done_date <= todayIso).length;
  const bestEssayNormalizedPct = gradedEssays.reduce((max, e) => {
    const mScore = Math.max(1, Number(e.max_score || 1000));
    const pct = e.total !== null && e.total !== undefined ? Math.round((Number(e.total) / mScore) * 100) : 0;
    return Math.max(max, pct);
  }, 0);
  const essayBoardsPracticedCount = new Set(essayRows.map((e) => e.exam_board || 'ENEM')).size;

  const essayRepStats = db
    .prepare(
      `SELECT COUNT(*) as links_count, COUNT(DISTINCT er.essay_id) as essays_count
       FROM essay_repertoires er
       JOIN essays e ON e.id = er.essay_id
       WHERE e.deleted_at IS NULL`
    )
    .get() as { links_count: number; essays_count: number } | undefined;

  const doneExams = db
    .prepare(
      `SELECT e.id, e.date,
              COALESCE(SUM(b.correct), 0) as correct,
              COALESCE(SUM(MAX(0, b.questions - COALESCE(b.annulled, 0))), 0) as valid_q
       FROM exams e
       LEFT JOIN exam_blocks b ON b.exam_id = e.id
       WHERE e.deleted_at IS NULL AND e.status = 'done'
       GROUP BY e.id`
    )
    .all() as Array<{ id: number; date: string; correct: number; valid_q: number }>;

  const examsDoneCount = doneExams.length;
  const weekExamsCount = doneExams.filter((ex) => ex.date >= weekStart && ex.date <= todayIso).length;
  const totalCorrectAnswers = doneExams.reduce((acc, ex) => acc + Number(ex.correct || 0), 0);
  const examPcts = doneExams
    .filter((ex) => ex.valid_q > 0)
    .map((ex) => Math.round((Number(ex.correct) / Number(ex.valid_q)) * 100));
  const bestExamAccuracyPct = examPcts.length > 0 ? Math.max(...examPcts) : 0;
  const avgExamAccuracyPct =
    examPcts.length > 0 ? Math.round(examPcts.reduce((a, b) => a + b, 0) / examPcts.length) : null;

  const repertoiresCount = Number(
    (db.prepare('SELECT COUNT(*) as c FROM repertoires WHERE deleted_at IS NULL').get() as { c: number } | undefined)
      ?.c ?? 0
  );
  const repertoireReviewsCount = Number(
    (
      db
        .prepare(
          'SELECT COUNT(*) as c FROM repertoire_reviews rr JOIN repertoires r ON r.id = rr.repertoire_id WHERE r.deleted_at IS NULL'
        )
        .get() as { c: number } | undefined
    )?.c ?? 0
  );
  const weekRepReviews = Number(
    (
      db
        .prepare(
          'SELECT COUNT(*) as c FROM repertoire_reviews rr JOIN repertoires r ON r.id = rr.repertoire_id WHERE r.deleted_at IS NULL AND rr.reviewed_at >= ?'
        )
        .get(weekStartMs) as { c: number } | undefined
    )?.c ?? 0
  );
  const errorsReviewedCount = Number(
    (
      db
        .prepare('SELECT COALESCE(SUM(reviewed), 0) as c FROM errors WHERE deleted_at IS NULL')
        .get() as { c: number } | undefined
    )?.c ?? 0
  );
  const weekErrReviews = Number(
    (
      db
        .prepare('SELECT COUNT(*) as c FROM errors WHERE deleted_at IS NULL AND reviewed > 0 AND updated_at >= ?')
        .get(weekStartMs) as { c: number } | undefined
    )?.c ?? 0
  );

  const tasksDoneCount = Number(
    (db.prepare('SELECT COUNT(*) as c FROM tasks WHERE deleted_at IS NULL AND done = 1').get() as { c: number } | undefined)
      ?.c ?? 0
  );

  const allTasks = db
    .prepare(
      `SELECT t.id, t.date, t.done, t.repeat_rule
       FROM tasks t
       JOIN subjects s ON s.id = t.subject_id
       WHERE t.deleted_at IS NULL`
    )
    .all() as Array<{ id: number; date: string; done: number; repeat_rule: string | null }>;
  const occRows = db.prepare('SELECT task_id, done FROM task_occurrences WHERE date = ?').all(todayIso) as Array<{
    task_id: number;
    done: number;
  }>;
  const occMap = new Map(occRows.map((o) => [Number(o.task_id), Number(o.done)]));
  let todayTasksDoneCount = 0;
  for (const t of allTasks) {
    const rule = parseJsonSafe<RepeatRule | null>(t.repeat_rule, null);
    if (!taskOccursOnDate(String(t.date), rule, todayIso)) continue;
    const isRepeating = Boolean(rule && rule.type !== 'none');
    const isDone = isRepeating ? occMap.get(Number(t.id)) === 1 : Number(t.done) === 1;
    if (isDone) todayTasksDoneCount += 1;
  }

  const checkinsCount = Number(
    (db.prepare('SELECT COUNT(*) as c FROM study_checkins').get() as { c: number } | undefined)?.c ?? 0
  );
  const todayHasCheckin = Boolean(db.prepare('SELECT 1 FROM study_checkins WHERE date = ?').get(todayIso));

  const solvedBankRows = db
    .prepare(
      `SELECT eq.attempts_count, eq.updated_at
       FROM exam_questions eq
       LEFT JOIN exams e ON e.id = eq.exam_id
       LEFT JOIN exam_sessions es ON es.id = e.session_id
       WHERE eq.deleted_at IS NULL
         AND eq.attempts_count > 0
         AND (eq.exam_id IS NULL OR (e.deleted_at IS NULL AND COALESCE(e.exam_board, 'ENEM') NOT IN ('UNIRV', 'UFG', 'FUVEST') AND COALESCE(es.kind, 'custom') NOT IN ('unirv_past', 'ufg_past', 'fuvest_past')))`
    )
    .all() as Array<{ attempts_count: number; updated_at: number }>;

  let questionsBankSolvedCount = 0;
  let todayQuestionsBankSolved = 0;
  for (const r of solvedBankRows) {
    questionsBankSolvedCount += Math.max(1, Number(r.attempts_count || 1));
    if (r.updated_at && computeStudyDay(Number(r.updated_at), rollover) === todayIso) {
      todayQuestionsBankSolved += 1;
    }
  }

  return computeGamificationSummary({
    totalStudySec: ms.totalStudySec,
    todayStudySec,
    weekStudySec,
    subjectsTrackedCount: ms.subjectsTrackedCount,
    streakDays: streakSummary.currentStreak,
    weekActiveDays,
    pagesReadTotal,
    todayPagesRead: readingStats.kpis.pagesToday,
    weekPagesRead: readingStats.kpis.pagesWeek,
    booksDoneCount,
    highlightsCount,
    readingStreakDays: readingStats.kpis.currentStreak,
    essaysGradedCount: gradedEssays.length,
    weekEssaysCount,
    bestEssayNormalizedPct,
    essayBoardsPracticedCount,
    essayRepertoireLinksCount: Number(essayRepStats?.links_count ?? 0),
    essaysWithRepertoireCount: Number(essayRepStats?.essays_count ?? 0),
    examsDoneCount,
    weekExamsCount,
    totalCorrectAnswers,
    bestExamAccuracyPct,
    avgExamAccuracyPct,
    repertoiresCount,
    repertoireReviewsCount,
    errorsReviewedCount,
    weekReviewsCount: weekRepReviews + weekErrReviews,
    tasksDoneCount,
    todayTasksDoneCount,
    goalsCompletedCount: 0,
    goalsAvgPct: 0,
    checkinsCount,
    todayHasCheckin,
    questionsBankSolvedCount,
    todayQuestionsBankSolved,
  });
}
