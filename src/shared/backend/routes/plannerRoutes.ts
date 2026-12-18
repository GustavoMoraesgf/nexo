import { z } from 'zod';
import { computeTopicMastery } from '../../mastery.ts';
import {
  generateAdaptiveWeekPlan,
  computeCutScoreProjection,
  computeTopicPriority,
  getMondayOfIsoWeek,
  WEEKDAY_KEYS_ORDER,
  type PlannerWeights,
} from '../../planner.ts';
import { addDaysISO, computeStudyDay, getExamBlockMeta } from '../../rules.ts';
import { ALL_SYLLABUS_TOPICS } from '../../syllabusData.ts';
import type {
  CutScoreDataPoint,
  ExamBoard,
  MasteryMode,
  PlanBlockKind,
  PlanBlockStatus,
  PlannerOverviewPayload,
  StudyPlanBlock,
  StudyPlanConfig,
  Subject,
  SyllabusProgressRecord,
  WeekdayShortKey,
} from '../../types.ts';
import { getSettingValue } from '../backup.ts';
import { logActivity } from '../schema.ts';
import type { AppRouterLike, BackendPlatform, DbLike } from '../types.ts';

const TOPIC_BY_KEY = new Map(ALL_SYLLABUS_TOPICS.map((t) => [t.key, t]));

const DEFAULT_AVAILABLE_DAYS: WeekdayShortKey[] = ['seg', 'ter', 'qua', 'qui', 'sex', 'sab'];

function parseAvailableDays(raw: unknown): WeekdayShortKey[] {
  if (typeof raw !== 'string') return [...DEFAULT_AVAILABLE_DAYS];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [...DEFAULT_AVAILABLE_DAYS];
    const valid = parsed.filter((d): d is WeekdayShortKey =>
      WEEKDAY_KEYS_ORDER.includes(d as WeekdayShortKey)
    );
    return valid.length > 0 ? valid : [...DEFAULT_AVAILABLE_DAYS];
  } catch {
    return [...DEFAULT_AVAILABLE_DAYS];
  }
}

function hydrateConfigRow(row: Record<string, unknown>): StudyPlanConfig {
  const boardRaw = String(row.board || 'ENEM');
  const board: ExamBoard =
    boardRaw === 'UNIRV' || boardRaw === 'UFG' || boardRaw === 'FUVEST' ? boardRaw : 'ENEM';
  return {
    id: Number(row.id ?? 1),
    board,
    target_course: String(row.target_course || 'Medicina'),
    target_score: Number(row.target_score ?? (board === 'ENEM' ? 790 : board === 'FUVEST' ? 650 : 75)),
    weekly_hours_target: Number(row.weekly_hours_target ?? 30),
    weight_lc: Number(row.weight_lc ?? 1),
    weight_ch: Number(row.weight_ch ?? 1),
    weight_cn: Number(row.weight_cn ?? 2),
    weight_mt: Number(row.weight_mt ?? 2),
    weight_red: Number(row.weight_red ?? 3),
    available_days: parseAvailableDays(row.available_days_json),
    updated_at: Number(row.updated_at ?? Date.now()),
  };
}

function hydratePlanBlockRow(row: Record<string, unknown>): StudyPlanBlock {
  const sylKey = row.syllabus_key ? String(row.syllabus_key) : null;
  const kindRaw = String(row.kind || 'topic');
  const kind: PlanBlockKind =
    kindRaw === 'review' || kindRaw === 'practice' || kindRaw === 'essay' || kindRaw === 'exam'
      ? kindRaw
      : 'topic';
  const statusRaw = String(row.status || 'pending');
  const status: PlanBlockStatus =
    statusRaw === 'done' || statusRaw === 'skipped' ? statusRaw : 'pending';

  return {
    id: Number(row.id),
    plan_date: String(row.plan_date),
    week_start: String(row.week_start),
    kind,
    title: String(row.title ?? ''),
    area: row.area ? String(row.area) : null,
    board: row.board ? String(row.board) : null,
    syllabus_key: sylKey,
    subject_id: row.subject_id !== null && row.subject_id !== undefined ? Number(row.subject_id) : null,
    subject_name: row.subject_name ? String(row.subject_name) : null,
    subject_color: row.subject_color ? String(row.subject_color) : null,
    topic_title: sylKey ? (TOPIC_BY_KEY.get(sylKey)?.title ?? null) : null,
    duration_min: Number(row.duration_min ?? 60),
    priority_score: Number(row.priority_score ?? 0),
    reason: row.reason ? String(row.reason) : null,
    status,
    completed_at: row.completed_at !== null && row.completed_at !== undefined ? Number(row.completed_at) : null,
    deleted_at: row.deleted_at !== null && row.deleted_at !== undefined ? Number(row.deleted_at) : null,
    created_at: Number(row.created_at ?? 0),
    updated_at: Number(row.updated_at ?? 0),
  };
}

export function getOrCreatePlanConfig(db: DbLike): StudyPlanConfig {
  const existing = db.prepare('SELECT * FROM study_plan_config WHERE id = 1').get() as
    | Record<string, unknown>
    | undefined;
  if (existing) {
    return hydrateConfigRow(existing);
  }
  const now = Date.now();
  db.prepare(
    `INSERT INTO study_plan_config
     (id, board, target_course, target_score, weekly_hours_target, weight_lc, weight_ch, weight_cn, weight_mt, weight_red, available_days_json, updated_at)
     VALUES (1, 'ENEM', 'Medicina', 790, 30, 1, 1, 2, 2, 3, ?, ?)`
  ).run(JSON.stringify(DEFAULT_AVAILABLE_DAYS), now);
  const created = db.prepare('SELECT * FROM study_plan_config WHERE id = 1').get() as Record<string, unknown>;
  return hydrateConfigRow(created);
}

function getNearestDday(db: DbLike, todayIso: string, board: ExamBoard) {
  const rows = db
    .prepare('SELECT id, title, date, color, pinned FROM ddays WHERE deleted_at IS NULL AND date >= ? ORDER BY date ASC')
    .all(todayIso) as Array<{ id: number; title: string; date: string; color: string; pinned: number }>;
  if (rows.length === 0) return null;

  const boardUpper = board.toUpperCase();
  const preferred =
    rows.find((r) => r.title.toUpperCase().includes(boardUpper)) ??
    rows.find((r) => r.pinned === 1) ??
    rows[0];

  const [y1, m1, d1] = todayIso.split('-').map(Number);
  const [y2, m2, d2] = preferred.date.split('-').map(Number);
  const t1 = Date.UTC(y1, (m1 || 1) - 1, d1 || 1);
  const t2 = Date.UTC(y2, (m2 || 1) - 1, d2 || 1);
  const daysRemaining = Math.max(0, Math.round((t2 - t1) / 86_400_000));

  return {
    id: Number(preferred.id),
    title: String(preferred.title),
    date: String(preferred.date),
    daysRemaining,
    color: String(preferred.color || '#FF7A1F'),
  };
}

function getDueReviewsCounts(db: DbLike, todayIso: string) {
  const flashcardsDue = Number(
    (
      db
        .prepare(
          `SELECT COUNT(*) as c FROM flashcards f
           JOIN flashcard_decks d ON d.id = f.deck_id AND d.deleted_at IS NULL
           WHERE f.deleted_at IS NULL AND COALESCE(f.suspended, 0) = 0
             AND (f.next_review_date IS NULL OR f.next_review_date <= ?)`
        )
        .get(todayIso) as { c: number }
    )?.c ?? 0
  );

  const errorsDue = Number(
    (
      db
        .prepare(
          `SELECT COUNT(*) as c FROM errors
           WHERE deleted_at IS NULL AND COALESCE(resolved, 0) = 0
             AND (next_review_date IS NULL OR next_review_date <= ?)`
        )
        .get(todayIso) as { c: number }
    )?.c ?? 0
  );

  const repertoiresDue = Number(
    (
      db
        .prepare(
          `SELECT COUNT(*) as c FROM repertoires
           WHERE deleted_at IS NULL
             AND (next_review_date IS NULL OR next_review_date <= ?)`
        )
        .get(todayIso) as { c: number }
    )?.c ?? 0
  );

  const contentReviewsDue = Number(
    (
      db
        .prepare(
          `SELECT COUNT(*) as c FROM content_reviews
           WHERE deleted_at IS NULL AND COALESCE(status, 'ativo') = 'ativo'
             AND (next_review_date IS NULL OR next_review_date <= ?)`
        )
        .get(todayIso) as { c: number }
    )?.c ?? 0
  );

  return {
    total: flashcardsDue + errorsDue + repertoiresDue,
    flashcardsDue,
    errorsDue,
    repertoiresDue,
    contentReviewsDue,
  };
}

function computeTopicPrioritiesForConfig(
  db: DbLike,
  config: StudyPlanConfig,
  todayIso: string,
  daysToExam: number | null
) {
  const masteryRaw = getSettingValue<string>(db, 'masteryMode', 'automatico');
  const masteryMode: MasteryMode = masteryRaw === 'manual' ? 'manual' : 'automatico';

  const progRows = db.prepare('SELECT * FROM syllabus_progress').all() as SyllabusProgressRecord[];
  const progMap = new Map(progRows.map((p) => [p.topic_key, p]));

  const practiceRows = db
    .prepare(
      'SELECT syllabus_key, date, total, correct, perceived_difficulty FROM practice_log WHERE deleted_at IS NULL AND syllabus_key IS NOT NULL'
    )
    .all() as Array<{
    syllabus_key: string;
    date: string;
    total: number;
    correct: number;
    perceived_difficulty: number | null;
  }>;
  const practiceByTopic = new Map<string, typeof practiceRows>();
  for (const r of practiceRows) {
    const list = practiceByTopic.get(r.syllabus_key) ?? [];
    list.push(r);
    practiceByTopic.set(r.syllabus_key, list);
  }

  const sessionRows = db
    .prepare(
      'SELECT syllabus_key, study_day, duration_sec FROM study_sessions WHERE deleted_at IS NULL AND syllabus_key IS NOT NULL'
    )
    .all() as Array<{ syllabus_key: string; study_day: string; duration_sec: number }>;
  const sessionsByTopic = new Map<string, typeof sessionRows>();
  for (const s of sessionRows) {
    const list = sessionsByTopic.get(s.syllabus_key) ?? [];
    list.push(s);
    sessionsByTopic.set(s.syllabus_key, list);
  }

  const errorRows = db
    .prepare(
      'SELECT syllabus_key, error_date, created_at, updated_at, reviewed, resolved FROM errors WHERE deleted_at IS NULL AND syllabus_key IS NOT NULL'
    )
    .all() as Array<{
    syllabus_key: string;
    error_date: string | null;
    created_at: number;
    updated_at: number;
    reviewed: number;
    resolved: number;
  }>;
  const errorsByTopic = new Map<string, typeof errorRows>();
  for (const e of errorRows) {
    const list = errorsByTopic.get(e.syllabus_key) ?? [];
    list.push(e);
    errorsByTopic.set(e.syllabus_key, list);
  }

  // Average exam accuracy by ENEM category and specific block area
  const blockRows = db
    .prepare(
      `SELECT eb.area, eb.questions, eb.correct, eb.annulled
       FROM exam_blocks eb
       JOIN exams e ON e.id = eb.exam_id
       WHERE e.deleted_at IS NULL AND e.status != 'scheduled'`
    )
    .all() as Array<{ area: string; questions: number; correct: number; annulled: number }>;

  const accByArea = new Map<string, { eff: number; corr: number }>();
  for (const b of blockRows) {
    const eff = Math.max(0, Number(b.questions ?? 0) - Number(b.annulled ?? 0));
    const corr = Math.max(0, Number(b.correct ?? 0));
    if (eff <= 0 || (corr === 0 && Number(b.annulled ?? 0) === 0)) continue;
    const cat = getExamBlockMeta(b.area).enemCategory;
    for (const k of [b.area, cat]) {
      const prev = accByArea.get(k) ?? { eff: 0, corr: 0 };
      prev.eff += eff;
      prev.corr += corr;
      accByArea.set(k, prev);
    }
  }

  const weights: PlannerWeights = {
    LC: config.weight_lc,
    CH: config.weight_ch,
    CN: config.weight_cn,
    MT: config.weight_mt,
    RED: config.weight_red,
  };

  const easyWrongRows = db
    .prepare(
      `SELECT eq.syllabus_key, COUNT(*) as easy_wrong
       FROM exam_questions eq
       LEFT JOIN exams e ON e.id = eq.exam_id
       LEFT JOIN exam_sessions es ON es.id = e.session_id
       WHERE eq.deleted_at IS NULL
         AND eq.syllabus_key IS NOT NULL
         AND eq.difficulty = 'facil'
         AND eq.is_correct = 0
         AND (eq.exam_id IS NULL OR (e.deleted_at IS NULL AND COALESCE(e.exam_board, 'ENEM') NOT IN ('UNIRV', 'UFG', 'FUVEST') AND COALESCE(es.kind, 'custom') NOT IN ('unirv_past', 'ufg_past', 'fuvest_past')))
       GROUP BY eq.syllabus_key`
    )
    .all() as Array<{ syllabus_key: string; easy_wrong: number }>;
  const easyWrongMap = new Map(easyWrongRows.map((r) => [String(r.syllabus_key), Number(r.easy_wrong || 0)]));

  const boardTopics = ALL_SYLLABUS_TOPICS.filter((t) => t.board === config.board);
  const scored = boardTopics.map((topic) => {
    const mastery = computeTopicMastery({
      topicKey: topic.key,
      todayIso,
      masteryMode,
      manualRecord: progMap.get(topic.key) ?? null,
      practiceLogs: practiceByTopic.get(topic.key) ?? [],
      errors: errorsByTopic.get(topic.key) ?? [],
      studySessions: sessionsByTopic.get(topic.key) ?? [],
    });

    const cat = getExamBlockMeta(topic.area).enemCategory;
    const areaStat = accByArea.get(topic.area) ?? accByArea.get(cat);
    const areaAccuracyPct =
      areaStat && areaStat.eff > 0 ? Math.round((areaStat.corr / areaStat.eff) * 100) : null;

    return computeTopicPriority({
      topic,
      mastery,
      weights,
      areaAccuracyPct,
      daysToExam,
      easyWrongCount: easyWrongMap.get(topic.key) ?? 0,
    });
  });

  scored.sort((a, b) => b.priorityScore - a.priorityScore || b.percent - a.percent);
  return { priorities: scored, weights };
}

function buildCutScoreDataPoints(db: DbLike, config: StudyPlanConfig): CutScoreDataPoint[] {
  const exams = db
    .prepare(
      `SELECT e.id, e.session_id, sess.kind as session_kind, e.exam_board, e.exam_edition, e.enem_year,
              e.name, e.date, e.status, e.essay_id, es.total as essay_total
       FROM exams e
       LEFT JOIN exam_sessions sess ON sess.id = e.session_id
       LEFT JOIN essays es ON es.id = e.essay_id AND es.deleted_at IS NULL
       WHERE e.deleted_at IS NULL AND e.status != 'scheduled'
         AND COALESCE(e.exam_board, 'ENEM') = ?
       ORDER BY e.date ASC, e.id ASC`
    )
    .all(config.board) as Array<{
    id: number;
    session_id: number | null;
    session_kind: string | null;
    exam_board: string | null;
    exam_edition: string | null;
    enem_year: number | null;
    name: string;
    date: string;
    status: string;
    essay_id: number | null;
    essay_total: number | null;
  }>;

  if (exams.length === 0) return [];

  const blocks = db
    .prepare('SELECT exam_id, area, questions, correct, annulled, tri_score FROM exam_blocks ORDER BY id ASC')
    .all() as Array<{
    exam_id: number;
    area: string;
    questions: number;
    correct: number;
    annulled: number;
    tri_score: number | null;
  }>;

  const blocksByExam = new Map<number, typeof blocks>();
  for (const b of blocks) {
    const list = blocksByExam.get(b.exam_id) ?? [];
    list.push(b);
    blocksByExam.set(b.exam_id, list);
  }

  if (config.board === 'ENEM') {
    const grouped = new Map<
      string,
      {
        date: string;
        label: string;
        triByCat: Partial<Record<'LC' | 'CH' | 'CN' | 'MT', number>>;
        essayTotal: number | null;
      }
    >();

    for (const ex of exams) {
      const groupKey =
        ex.session_kind === 'enem_past' && ex.session_id
          ? `session:${ex.session_id}:${ex.enem_year ?? ex.exam_edition ?? ex.id}`
          : `exam:${ex.id}`;
      const existing = grouped.get(groupKey) ?? {
        date: ex.date,
        label:
          ex.session_kind === 'enem_past' && ex.enem_year
            ? `ENEM ${ex.enem_year}`
            : ex.name,
        triByCat: {},
        essayTotal: null,
      };
      if (ex.date > existing.date) existing.date = ex.date;
      if (typeof ex.essay_total === 'number' && !Number.isNaN(ex.essay_total)) {
        existing.essayTotal = ex.essay_total;
      }
      for (const b of blocksByExam.get(ex.id) ?? []) {
        if (typeof b.tri_score === 'number' && !Number.isNaN(b.tri_score) && b.tri_score > 0) {
          const cat = getExamBlockMeta(b.area).enemCategory;
          existing.triByCat[cat] = b.tri_score;
        }
      }
      grouped.set(groupKey, existing);
    }

    const points: CutScoreDataPoint[] = [];
    for (const g of grouped.values()) {
      const parts: Array<{ score: number; weight: number }> = [];
      if (typeof g.triByCat.LC === 'number') parts.push({ score: g.triByCat.LC, weight: Math.max(0.1, config.weight_lc) });
      if (typeof g.triByCat.CH === 'number') parts.push({ score: g.triByCat.CH, weight: Math.max(0.1, config.weight_ch) });
      if (typeof g.triByCat.CN === 'number') parts.push({ score: g.triByCat.CN, weight: Math.max(0.1, config.weight_cn) });
      if (typeof g.triByCat.MT === 'number') parts.push({ score: g.triByCat.MT, weight: Math.max(0.1, config.weight_mt) });
      if (typeof g.essayTotal === 'number') parts.push({ score: g.essayTotal, weight: Math.max(0.1, config.weight_red) });

      const areasCount = Object.keys(g.triByCat).length;
      if (areasCount < 2) continue;

      const weightSum = parts.reduce((acc, p) => acc + p.weight, 0);
      const weightedScore = parts.reduce((acc, p) => acc + p.score * p.weight, 0) / weightSum;
      points.push({
        date: g.date,
        label: g.label,
        score: Number(weightedScore.toFixed(1)),
      });
    }
    return points.sort((a, b) => a.date.localeCompare(b.date));
  }

  // UNIRV / UFG / FUVEST (percentage 0-100 scale, or 0-1000 when FUVEST target_score > 100)
  const fuvestUseThousandScale = config.board === 'FUVEST' && config.target_score > 100;
  const points: CutScoreDataPoint[] = [];
  for (const ex of exams) {
    const exBlocks = blocksByExam.get(ex.id) ?? [];
    let totalEff = 0;
    let totalCorr = 0;
    let triSum = 0;
    let triCount = 0;
    for (const b of exBlocks) {
      const eff = Math.max(0, Number(b.questions ?? 0) - Number(b.annulled ?? 0));
      totalEff += eff;
      totalCorr += Math.max(0, Number(b.correct ?? 0));
      if (typeof b.tri_score === 'number' && !Number.isNaN(b.tri_score)) {
        triSum += b.tri_score;
        triCount++;
      }
    }
    let pct: number | null = null;
    if (totalEff > 0 && (totalCorr > 0 || ex.status === 'done')) {
      pct = (totalCorr / totalEff) * 100;
    } else if (config.board === 'FUVEST' && triCount > 0) {
      pct = triSum / triCount;
    }
    if (pct === null) continue;
    const score = fuvestUseThousandScale ? pct * 10 : pct;
    points.push({
      date: ex.date,
      label: ex.name,
      score: Number(score.toFixed(1)),
    });
  }
  return points.sort((a, b) => a.date.localeCompare(b.date));
}

export function buildPlannerOverview(db: DbLike, weekStartInput?: string | null): PlannerOverviewPayload {
  const rollover = getSettingValue<number>(db, 'rolloverHour', 5);
  const todayIso = computeStudyDay(Date.now(), rollover);
  const weekStart = weekStartInput && /^\d{4}-\d{2}-\d{2}$/.test(weekStartInput)
    ? getMondayOfIsoWeek(weekStartInput)
    : getMondayOfIsoWeek(todayIso);
  const weekEnd = addDaysISO(weekStart, 6);

  const config = getOrCreatePlanConfig(db);
  const nearestDday = getNearestDday(db, todayIso, config.board);
  const dueReviewCounts = getDueReviewsCounts(db, todayIso);
  const dueReviewsCount = dueReviewCounts.total;

  const { priorities } = computeTopicPrioritiesForConfig(
    db,
    config,
    todayIso,
    nearestDday ? nearestDday.daysRemaining : null
  );

  const blockRows = db
    .prepare(
      `SELECT pb.*, s.name as subject_name, s.color as subject_color
       FROM study_plan_blocks pb
       LEFT JOIN subjects s ON s.id = pb.subject_id
       WHERE pb.deleted_at IS NULL AND pb.week_start = ?
       ORDER BY pb.plan_date ASC, CASE pb.status WHEN 'pending' THEN 0 WHEN 'done' THEN 1 ELSE 2 END ASC, pb.priority_score DESC, pb.id ASC`
    )
    .all(weekStart) as Array<Record<string, unknown>>;
  const blocks = blockRows.map(hydratePlanBlockRow);

  const dataPoints = buildCutScoreDataPoints(db, config);
  const projection = computeCutScoreProjection({
    board: config.board,
    targetScore: config.target_score,
    dataPoints,
    targetExamDate: nearestDday?.date ?? null,
    todayIso,
  });

  const activeBlocks = blocks.filter((b) => b.status !== 'skipped');
  const doneBlocks = activeBlocks.filter((b) => b.status === 'done');
  const pendingBlocks = activeBlocks.filter((b) => b.status === 'pending');
  const plannedMinutes = activeBlocks.reduce((acc, b) => acc + b.duration_min, 0);
  const completedMinutes = doneBlocks.reduce((acc, b) => acc + b.duration_min, 0);
  const compliancePct =
    plannedMinutes > 0 ? Math.min(100, Math.round((completedMinutes / plannedMinutes) * 100)) : 0;

  return {
    todayIso,
    weekStart,
    weekEnd,
    config,
    blocks,
    topPriorities: priorities.slice(0, 15),
    projection,
    nearestDday,
    dueReviewsCount,
    dueReviewsBreakdown: {
      flashcardsDue: dueReviewCounts.flashcardsDue,
      errorsDue: dueReviewCounts.errorsDue,
      repertoiresDue: dueReviewCounts.repertoiresDue,
      contentReviewsDue: dueReviewCounts.contentReviewsDue,
    },
    weekCompliance: {
      totalBlocks: activeBlocks.length,
      doneBlocks: doneBlocks.length,
      pendingBlocks: pendingBlocks.length,
      plannedMinutes,
      completedMinutes,
      compliancePct,
    },
  };
}

export function registerPlannerRoutes(
  router: AppRouterLike,
  db: DbLike,
  _platform: BackendPlatform
) {
  router.get('/planner', (req, res) => {
    const weekStart = req.query.weekStart ? String(req.query.weekStart) : null;
    res.json(buildPlannerOverview(db, weekStart));
  });

  router.put('/planner/config', (req, res) => {
    const schema = z.object({
      board: z.enum(['ENEM', 'UNIRV', 'UFG', 'FUVEST']).optional(),
      target_course: z.string().min(1).max(120).optional(),
      target_score: z.number().min(0).max(1000).optional(),
      weekly_hours_target: z.number().min(2).max(100).optional(),
      weight_lc: z.number().min(0.5).max(10).optional(),
      weight_ch: z.number().min(0.5).max(10).optional(),
      weight_cn: z.number().min(0.5).max(10).optional(),
      weight_mt: z.number().min(0.5).max(10).optional(),
      weight_red: z.number().min(0.5).max(10).optional(),
      available_days: z.array(z.enum(['seg', 'ter', 'qua', 'qui', 'sex', 'sab', 'dom'])).min(1).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION', message: 'Configuração de plano inválida.' } });
      return;
    }

    const current = getOrCreatePlanConfig(db);
    const d = parsed.data;
    const nextBoard = d.board ?? current.board;
    const nextCourse = d.target_course?.trim() || current.target_course;
    const nextTargetScore = d.target_score ?? current.target_score;
    const nextWeeklyHours = d.weekly_hours_target ?? current.weekly_hours_target;
    const nextWlc = d.weight_lc ?? current.weight_lc;
    const nextWch = d.weight_ch ?? current.weight_ch;
    const nextWcn = d.weight_cn ?? current.weight_cn;
    const nextWmt = d.weight_mt ?? current.weight_mt;
    const nextWred = d.weight_red ?? current.weight_red;
    const nextDays = d.available_days ?? current.available_days;
    const now = Date.now();

    db.prepare(
      `UPDATE study_plan_config SET
        board = ?, target_course = ?, target_score = ?, weekly_hours_target = ?,
        weight_lc = ?, weight_ch = ?, weight_cn = ?, weight_mt = ?, weight_red = ?,
        available_days_json = ?, updated_at = ?
       WHERE id = 1`
    ).run(
      nextBoard,
      nextCourse,
      nextTargetScore,
      nextWeeklyHours,
      nextWlc,
      nextWch,
      nextWcn,
      nextWmt,
      nextWred,
      JSON.stringify(nextDays),
      now
    );

    logActivity(db, 'study_plan_config', 1, 'update', `Plano configurado para ${nextCourse} (${nextBoard})`);
    const weekStart = req.query.weekStart ? String(req.query.weekStart) : null;
    res.json(buildPlannerOverview(db, weekStart));
  });

  router.post('/planner/generate', (req, res) => {
    const schema = z.object({
      weekStart: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    });
    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION', message: 'Semana inválida para geração.' } });
      return;
    }

    const rollover = getSettingValue<number>(db, 'rolloverHour', 5);
    const todayIso = computeStudyDay(Date.now(), rollover);
    const weekStart = getMondayOfIsoWeek(parsed.data.weekStart ?? todayIso);
    const config = getOrCreatePlanConfig(db);
    const nearestDday = getNearestDday(db, todayIso, config.board);
    const dueReviewsCount = getDueReviewsCounts(db, todayIso).total;

    const { priorities, weights } = computeTopicPrioritiesForConfig(
      db,
      config,
      todayIso,
      nearestDday ? nearestDday.daysRemaining : null
    );

    const subjects = db
      .prepare('SELECT * FROM subjects WHERE deleted_at IS NULL AND archived = 0 ORDER BY position ASC, id ASC')
      .all() as Subject[];

    const now = Date.now();

    const generateTx = db.transaction(() => {
      // Preserve completed blocks; remove pending/skipped auto blocks before regenerating
      db.prepare(
        `UPDATE study_plan_blocks
         SET deleted_at = ?, updated_at = ?
         WHERE week_start = ? AND deleted_at IS NULL AND status != 'done'`
      ).run(now, now, weekStart);

      const doneRows = db
        .prepare(
          `SELECT plan_date, duration_min FROM study_plan_blocks
           WHERE week_start = ? AND deleted_at IS NULL AND status = 'done'`
        )
        .all(weekStart) as Array<{ plan_date: string; duration_min: number }>;

      const existingMinutesByDate: Record<string, number> = {};
      for (const r of doneRows) {
        existingMinutesByDate[r.plan_date] = (existingMinutesByDate[r.plan_date] ?? 0) + Number(r.duration_min ?? 0);
      }

      const drafts = generateAdaptiveWeekPlan({
        weekStart,
        availableDays: config.available_days,
        weeklyHoursTarget: config.weekly_hours_target,
        board: config.board,
        weights,
        dueReviewsCount,
        priorities,
        subjects,
        existingMinutesByDate,
      });

      const insertStmt = db.prepare(
        `INSERT INTO study_plan_blocks
         (plan_date, week_start, kind, title, area, board, syllabus_key, subject_id, duration_min, priority_score, reason, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)`
      );

      for (const draft of drafts) {
        insertStmt.run(
          draft.plan_date,
          draft.week_start,
          draft.kind,
          draft.title,
          draft.area,
          draft.board,
          draft.syllabus_key,
          draft.subject_id,
          draft.duration_min,
          draft.priority_score,
          draft.reason,
          now,
          now
        );
      }
      return drafts.length;
    });

    const createdCount = generateTx();
    logActivity(db, 'study_plan_blocks', null, 'create', `Plano semanal gerado (${createdCount} blocos em ${weekStart})`);
    res.status(201).json(buildPlannerOverview(db, weekStart));
  });

  router.post('/planner/blocks', (req, res) => {
    const schema = z.object({
      plan_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      kind: z.enum(['topic', 'review', 'practice', 'essay', 'exam']).default('topic'),
      title: z.string().min(1).max(200),
      area: z.string().max(40).nullable().optional(),
      board: z.string().max(20).nullable().optional(),
      syllabus_key: z.string().max(120).nullable().optional(),
      subject_id: z.number().int().nullable().optional(),
      duration_min: z.number().int().min(10).max(600).default(60),
      reason: z.string().max(300).nullable().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION', message: 'Dados inválidos para bloco do plano.' } });
      return;
    }

    const d = parsed.data;
    const weekStart = getMondayOfIsoWeek(d.plan_date);
    const topicMeta = d.syllabus_key ? TOPIC_BY_KEY.get(d.syllabus_key) : undefined;
    const now = Date.now();

    const info = db
      .prepare(
        `INSERT INTO study_plan_blocks
         (plan_date, week_start, kind, title, area, board, syllabus_key, subject_id, duration_min, priority_score, reason, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 'pending', ?, ?)`
      )
      .run(
        d.plan_date,
        weekStart,
        d.kind,
        d.title.trim(),
        d.area ?? topicMeta?.area ?? null,
        d.board ?? topicMeta?.board ?? null,
        d.syllabus_key?.trim() || null,
        d.subject_id ?? null,
        d.duration_min,
        d.reason?.trim() || 'Bloco manual adicionado ao plano semanal',
        now,
        now
      );

    const id = Number(info.lastInsertRowid);
    logActivity(db, 'study_plan_blocks', id, 'create', `Bloco adicionado ao plano: ${d.title.trim()}`);
    const row = db
      .prepare(
        `SELECT pb.*, s.name as subject_name, s.color as subject_color
         FROM study_plan_blocks pb
         LEFT JOIN subjects s ON s.id = pb.subject_id
         WHERE pb.id = ?`
      )
      .get(id) as Record<string, unknown>;
    res.status(201).json(hydratePlanBlockRow(row));
  });

  router.patch('/planner/blocks/:id', (req, res) => {
    const id = Number(req.params.id);
    const existing = db
      .prepare('SELECT * FROM study_plan_blocks WHERE id = ? AND deleted_at IS NULL')
      .get(id) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Bloco do plano não encontrado.' } });
      return;
    }

    const schema = z.object({
      plan_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      kind: z.enum(['topic', 'review', 'practice', 'essay', 'exam']).optional(),
      title: z.string().min(1).max(200).optional(),
      duration_min: z.number().int().min(10).max(600).optional(),
      status: z.enum(['pending', 'done', 'skipped']).optional(),
      syllabus_key: z.string().max(120).nullable().optional(),
      subject_id: z.number().int().nullable().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION', message: 'Dados inválidos para atualizar bloco.' } });
      return;
    }

    const d = parsed.data;
    const nextDate = d.plan_date ?? String(existing.plan_date);
    const nextWeekStart = getMondayOfIsoWeek(nextDate);
    const nextStatus = d.status ?? (String(existing.status) as PlanBlockStatus);
    const now = Date.now();
    const completedAt =
      nextStatus === 'done'
        ? (existing.completed_at !== null && existing.completed_at !== undefined ? Number(existing.completed_at) : now)
        : null;

    db.prepare(
      `UPDATE study_plan_blocks SET
        plan_date = ?, week_start = ?, kind = ?, title = ?, duration_min = ?,
        status = ?, completed_at = ?, syllabus_key = ?, subject_id = ?, updated_at = ?
       WHERE id = ?`
    ).run(
      nextDate,
      nextWeekStart,
      d.kind ?? String(existing.kind),
      d.title?.trim() ?? String(existing.title),
      d.duration_min ?? Number(existing.duration_min),
      nextStatus,
      completedAt,
      d.syllabus_key !== undefined ? d.syllabus_key : (existing.syllabus_key as string | null),
      d.subject_id !== undefined ? d.subject_id : (existing.subject_id as number | null),
      now,
      id
    );

    logActivity(
      db,
      'study_plan_blocks',
      id,
      'update',
      `Bloco "${d.title?.trim() ?? String(existing.title)}" marcado como ${nextStatus}`
    );

    const row = db
      .prepare(
        `SELECT pb.*, s.name as subject_name, s.color as subject_color
         FROM study_plan_blocks pb
         LEFT JOIN subjects s ON s.id = pb.subject_id
         WHERE pb.id = ?`
      )
      .get(id) as Record<string, unknown>;
    res.json(hydratePlanBlockRow(row));
  });

  router.delete('/planner/blocks/:id', (req, res) => {
    const id = Number(req.params.id);
    const now = Date.now();
    db.prepare('UPDATE study_plan_blocks SET deleted_at = ?, updated_at = ? WHERE id = ?').run(now, now, id);
    logActivity(db, 'study_plan_blocks', id, 'delete', `Bloco do plano #${id} removido`);
    res.json({ ok: true });
  });
}
