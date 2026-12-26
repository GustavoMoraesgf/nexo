import { z } from 'zod';
import { getSettingValue } from '../backup.ts';
import { logActivity } from '../schema.ts';
import { detectMagicMime, sha256Hex } from '../sha256.ts';
import type { AppRouterLike, BackendPlatform, DbLike } from '../types.ts';
import {
  addDaysISO,
  computeStudyDay,
  difficultyFromScore,
  getExamBlockMeta,
  getExamBlockQuestionStart,
  getQuestionPedagogicalLabel,
  summarizeGabarito,
} from '../../rules.ts';
import { recomputeAdaptiveDifficulty } from '../../difficultyEstimator.ts';
import { ALL_SYLLABUS_TOPICS } from '../../syllabusData.ts';
import type {
  ExamBlock,
  ExamQuestion,
  ExamQuestionJob,
  ExamQuestionSupport,
  GabaritoChoice,
  GabaritoMap,
  PracticeFile,
  QuestionAlternative,
  QuestionBankStats,
  QuestionDifficulty,
  QuestionDifficultySource,
  QuestionLanguage,
  VisualBbox,
} from '../../types.ts';

const TOPIC_BY_KEY = new Map(ALL_SYLLABUS_TOPICS.map((t) => [t.key, t]));
const UNSUPPORTED_BOARDS = new Set(['UNIRV', 'UFG', 'FUVEST']);
const UNSUPPORTED_SESSION_KINDS = new Set(['unirv_past', 'ufg_past', 'fuvest_past']);

function getDailyGeminiCallsCount(db: DbLike): number {
  const now = new Date();
  const iso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const val = getSettingValue<number>(db, `gemini_daily_calls:${iso}`, 0);
  return Number.isFinite(Number(val)) ? Number(val) : 0;
}

function normalizeTargetKindParam(raw: string): 'exam_file' | 'practice_file' | null {
  if (raw === 'exam_file' || raw === 'exam') return 'exam_file';
  if (raw === 'practice_file' || raw === 'practice') return 'practice_file';
  return null;
}

function parseVisualBbox(raw: unknown): VisualBbox | null {
  if (!raw) return null;
  let arr: unknown = raw;
  if (typeof raw === 'string') {
    if (!raw.trim()) return null;
    try {
      arr = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!Array.isArray(arr) || arr.length !== 4) return null;
  const nums = arr.map((n) => Number(n));
  if (nums.some((n) => !Number.isFinite(n))) return null;
  return [nums[0], nums[1], nums[2], nums[3]];
}

export function hydrateJobRow(row: Record<string, unknown> | undefined | null): ExamQuestionJob | null {
  if (!row) return null;
  return {
    id: Number(row.id),
    target_kind: (row.target_kind === 'practice_file' ? 'practice_file' : 'exam_file') as ExamQuestionJob['target_kind'],
    target_id: Number(row.target_id),
    exam_id: row.exam_id !== null && row.exam_id !== undefined ? Number(row.exam_id) : null,
    file_hash: row.file_hash ? String(row.file_hash) : null,
    status: (row.status ? String(row.status) : 'queued') as ExamQuestionJob['status'],
    total_pages: Number(row.total_pages ?? 0),
    processed_pages: Number(row.processed_pages ?? 0),
    last_page: Number(row.last_page ?? 0),
    last_question_number: Number(row.last_question_number ?? 0),
    questions_extracted: Number(row.questions_extracted ?? 0),
    needs_review_count: Number(row.needs_review_count ?? 0),
    ocr_pages: Number(row.ocr_pages ?? 0),
    error_message: row.error_message ? String(row.error_message) : null,
    prompt_version: row.prompt_version ? String(row.prompt_version) : null,
    range_label: row.range_label ? String(row.range_label) : null,
    detected_kind: row.detected_kind ? String(row.detected_kind) : null,
    detected_booklet_color: row.detected_booklet_color ? String(row.detected_booklet_color) : null,
    detected_day: row.detected_day !== null && row.detected_day !== undefined ? Number(row.detected_day) : null,
    has_foreign_language_choice: Number(row.has_foreign_language_choice ?? 0),
    warnings: safeParseJsonArray<string>(row.warnings_json),
    missing_numbers: safeParseJsonArray<number>(row.missing_numbers_json),
    gemini_calls_count: Number(row.gemini_calls_count ?? 0),
    expected_questions: Number(row.expected_questions ?? 0),
    progress_pct:
      row.status === 'done'
        ? 100
        : Number(row.progress_pct ?? 0) > 0
          ? Number(row.progress_pct)
          : row.status === 'queued'
            ? 5
            : Number(row.total_pages ?? 0) > 0 && Number(row.processed_pages ?? 0) > 0
              ? Math.min(96, Math.round((Number(row.processed_pages) / Number(row.total_pages)) * 100))
              : 0,
    started_at: row.started_at !== null && row.started_at !== undefined ? Number(row.started_at) : null,
    finished_at: row.finished_at !== null && row.finished_at !== undefined ? Number(row.finished_at) : null,
    updated_at: Number(row.updated_at ?? 0),
  };
}

export function isExamSupportedForQuestionBank(db: DbLike, examId: number): {
  exists: boolean;
  supported: boolean;
  board: string | null;
  sessionKind: string | null;
} {
  const row = db
    .prepare(
      `SELECT e.id, e.exam_board, es.kind as session_kind
       FROM exams e
       LEFT JOIN exam_sessions es ON es.id = e.session_id
       WHERE e.id = ? AND e.deleted_at IS NULL`
    )
    .get(examId) as { id: number; exam_board: string | null; session_kind: string | null } | undefined;

  if (!row) {
    return { exists: false, supported: false, board: null, sessionKind: null };
  }
  const board = (row.exam_board ?? '').toUpperCase();
  const sk = (row.session_kind ?? '').toLowerCase();
  const supported = !UNSUPPORTED_BOARDS.has(board) && !UNSUPPORTED_SESSION_KINDS.has(sk);
  return { exists: true, supported, board: row.exam_board, sessionKind: row.session_kind };
}

function safeParseJsonArray<T>(raw: unknown, fallback: T[] = []): T[] {
  if (typeof raw !== 'string' || !raw.trim()) return fallback;
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : fallback;
  } catch {
    return fallback;
  }
}

export function hydrateQuestionRow(row: Record<string, unknown>): ExamQuestion {
  const syllabusKey = row.syllabus_key ? String(row.syllabus_key) : null;
  const topicMeta = syllabusKey ? TOPIC_BY_KEY.get(syllabusKey) : undefined;
  const difficulty = (row.difficulty ? String(row.difficulty) : 'media') as QuestionDifficulty;
  const isCorrect =
    row.is_correct === null || row.is_correct === undefined ? null : Number(row.is_correct);
  const isGuess = Number(row.is_guess ?? 0);
  const ped = getQuestionPedagogicalLabel({ difficulty, isCorrect, isGuess });
  const joinedSupportText = row.support_text_joined ? String(row.support_text_joined) : null;
  const ownSupportText = row.support_text ? String(row.support_text) : null;

  return {
    id: Number(row.id),
    exam_id: row.exam_id !== null && row.exam_id !== undefined ? Number(row.exam_id) : null,
    exam_name: row.exam_name ? String(row.exam_name) : null,
    exam_board: row.exam_board ? String(row.exam_board) : null,
    session_kind: row.session_kind ? String(row.session_kind) : null,
    file_id: row.file_id !== null && row.file_id !== undefined ? Number(row.file_id) : null,
    file_name: row.file_name ? String(row.file_name) : null,
    file_mime: row.file_mime ? String(row.file_mime) : null,
    practice_file_id:
      row.practice_file_id !== null && row.practice_file_id !== undefined
        ? Number(row.practice_file_id)
        : null,
    practice_file_title: row.practice_file_title ? String(row.practice_file_title) : null,
    practice_file_mime: row.practice_file_mime ? String(row.practice_file_mime) : null,
    source_kind: (row.source_kind === 'practice' ? 'practice' : 'exam') as 'exam' | 'practice',
    question_number:
      row.question_number !== null && row.question_number !== undefined
        ? Number(row.question_number)
        : null,
    area: row.area ? String(row.area) : null,
    syllabus_key: syllabusKey,
    topic_title: topicMeta?.title ?? null,
    topic_discipline: topicMeta?.discipline ?? null,
    topic_incidence_label: topicMeta?.incidenceLabel ?? null,
    topic_percent: topicMeta?.percent ?? null,
    syllabus_confidence: Number(row.syllabus_confidence ?? 0),
    syllabus_source: (row.syllabus_source === 'manual' ? 'manual' : 'auto') as 'auto' | 'manual',
    support_id: row.support_id !== null && row.support_id !== undefined ? Number(row.support_id) : null,
    support_title: row.support_title ? String(row.support_title) : null,
    support_source_label: row.support_source_label ? String(row.support_source_label) : null,
    statement: String(row.statement ?? ''),
    support_text: ownSupportText ?? joinedSupportText,
    source_label: row.source_label
      ? String(row.source_label)
      : row.support_source_label
        ? String(row.support_source_label)
        : null,
    language:
      row.language === 'ingles' || row.language === 'espanhol'
        ? (row.language as QuestionLanguage)
        : null,
    alternatives: safeParseJsonArray<QuestionAlternative>(row.alternatives_json),
    official_answer: row.official_answer
      ? (String(row.official_answer) as 'A' | 'B' | 'C' | 'D' | 'E')
      : null,
    my_answer: row.my_answer ? (String(row.my_answer) as 'A' | 'B' | 'C' | 'D' | 'E') : null,
    is_correct: isCorrect,
    is_annulled: Number(row.is_annulled ?? 0),
    is_guess: isGuess,
    difficulty,
    difficulty_score: Number(row.difficulty_score ?? 50),
    difficulty_source: (row.difficulty_source ? String(row.difficulty_source) : 'estimada') as QuestionDifficultySource,
    difficulty_reason: row.difficulty_reason ? String(row.difficulty_reason) : null,
    difficulty_reasons: safeParseJsonArray<string>(row.difficulty_reasons_json),
    confidence: Number(row.confidence ?? 0),
    edited_manually: Number(row.edited_manually ?? 0),
    perceived_difficulty:
      row.perceived_difficulty !== null && row.perceived_difficulty !== undefined
        ? Number(row.perceived_difficulty)
        : null,
    attempts_count: Number(row.attempts_count ?? 0),
    wrong_count: Number(row.wrong_count ?? 0),
    avg_time_sec:
      row.avg_time_sec !== null && row.avg_time_sec !== undefined ? Number(row.avg_time_sec) : null,
    has_visual: Number(row.has_visual ?? 0),
    visual_description: row.visual_description ? String(row.visual_description) : null,
    visual_bbox: parseVisualBbox(row.visual_bbox_json),
    page_number:
      row.page_number !== null && row.page_number !== undefined ? Number(row.page_number) : null,
    status: (row.status ? String(row.status) : 'ok') as ExamQuestion['status'],
    raw_text: row.raw_text ? String(row.raw_text) : null,
    error_id: row.error_id !== null && row.error_id !== undefined ? Number(row.error_id) : null,
    pedagogical_label: ped.label,
    deleted_at: row.deleted_at !== null && row.deleted_at !== undefined ? Number(row.deleted_at) : null,
    created_at: Number(row.created_at ?? 0),
    updated_at: Number(row.updated_at ?? 0),
  };
}

export function buildQuestionBankStats(db: DbLike, filters: { examId?: number | null } = {}): QuestionBankStats {
  const whereExtra = filters.examId ? 'AND eq.exam_id = ?' : '';
  const params = filters.examId ? [filters.examId] : [];
  const boardFilterSql = `
    AND (eq.exam_id IS NULL OR (e.deleted_at IS NULL AND COALESCE(e.exam_board, 'ENEM') NOT IN ('UNIRV', 'UFG', 'FUVEST') AND COALESCE(es.kind, 'custom') NOT IN ('unirv_past', 'ufg_past', 'fuvest_past')))
  `;

  const aggRow = db
    .prepare(
      `SELECT
         COUNT(*) as total,
         SUM(CASE WHEN eq.is_correct IS NOT NULL THEN 1 ELSE 0 END) as answered,
         SUM(CASE WHEN eq.is_correct = 1 THEN 1 ELSE 0 END) as correct,
         SUM(CASE WHEN eq.is_correct = 0 THEN 1 ELSE 0 END) as wrong,
         SUM(CASE WHEN eq.status = 'needs_review' THEN 1 ELSE 0 END) as needs_review,
         SUM(CASE WHEN eq.status = 'conferida' THEN 1 ELSE 0 END) as conferida_count,
         SUM(CASE WHEN eq.official_answer IS NOT NULL OR eq.is_annulled = 1 THEN 1 ELSE 0 END) as with_gabarito,
         SUM(CASE WHEN eq.difficulty = 'facil' AND eq.is_correct = 0 THEN 1 ELSE 0 END) as base_errors,
         SUM(CASE WHEN eq.is_correct = 1 AND eq.is_guess = 1 THEN 1 ELSE 0 END) as fragile_hits
       FROM exam_questions eq
       LEFT JOIN exams e ON e.id = eq.exam_id
       LEFT JOIN exam_sessions es ON es.id = e.session_id
       WHERE eq.deleted_at IS NULL
         ${boardFilterSql}
         ${whereExtra}`
    )
    .get(...params) as Record<string, unknown>;

  const diffRows = db
    .prepare(
      `SELECT
         eq.difficulty,
         COUNT(*) as total,
         SUM(CASE WHEN eq.is_correct IS NOT NULL THEN 1 ELSE 0 END) as answered,
         SUM(CASE WHEN eq.is_correct = 1 THEN 1 ELSE 0 END) as correct,
         SUM(CASE WHEN eq.is_correct = 0 THEN 1 ELSE 0 END) as wrong,
         AVG(CASE WHEN eq.avg_time_sec IS NOT NULL AND eq.avg_time_sec > 0 THEN eq.avg_time_sec ELSE NULL END) as avg_sec
       FROM exam_questions eq
       LEFT JOIN exams e ON e.id = eq.exam_id
       LEFT JOIN exam_sessions es ON es.id = e.session_id
       WHERE eq.deleted_at IS NULL
         ${boardFilterSql}
         ${whereExtra}
       GROUP BY eq.difficulty`
    )
    .all(...params) as Array<Record<string, unknown>>;

  const emptyBucket = () => ({
    total: 0,
    answered: 0,
    correct: 0,
    wrong: 0,
    accuracyPct: null as number | null,
    avgTimeSec: null as number | null,
  });
  const byDifficulty: QuestionBankStats['byDifficulty'] = {
    facil: emptyBucket(),
    media: emptyBucket(),
    dificil: emptyBucket(),
  };

  for (const r of diffRows) {
    const key = String(r.difficulty) as QuestionDifficulty;
    if (!byDifficulty[key]) continue;
    const total = Number(r.total ?? 0);
    const answered = Number(r.answered ?? 0);
    const correct = Number(r.correct ?? 0);
    const wrong = Number(r.wrong ?? 0);
    const avgSec = r.avg_sec !== null && r.avg_sec !== undefined ? Math.round(Number(r.avg_sec)) : null;
    byDifficulty[key] = {
      total,
      answered,
      correct,
      wrong,
      accuracyPct: answered > 0 ? Math.round((correct / answered) * 100) : null,
      avgTimeSec: avgSec,
    };
  }

  const areaRows = db
    .prepare(
      `SELECT
         COALESCE(eq.area, 'OUTRA') as area_key,
         COUNT(*) as total,
         SUM(CASE WHEN eq.is_correct IS NOT NULL THEN 1 ELSE 0 END) as answered,
         SUM(CASE WHEN eq.is_correct = 1 THEN 1 ELSE 0 END) as correct,
         SUM(CASE WHEN eq.is_correct = 0 THEN 1 ELSE 0 END) as wrong
       FROM exam_questions eq
       LEFT JOIN exams e ON e.id = eq.exam_id
       LEFT JOIN exam_sessions es ON es.id = e.session_id
       WHERE eq.deleted_at IS NULL
         ${boardFilterSql}
         ${whereExtra}
       GROUP BY COALESCE(eq.area, 'OUTRA')`
    )
    .all(...params) as Array<Record<string, unknown>>;

  const byArea = areaRows
    .map((r) => {
      const answered = Number(r.answered ?? 0);
      const correct = Number(r.correct ?? 0);
      return {
        area: String(r.area_key),
        total: Number(r.total ?? 0),
        answered,
        correct,
        wrong: Number(r.wrong ?? 0),
        accuracyPct: answered > 0 ? Math.round((correct / answered) * 100) : null,
      };
    })
    .filter((a) => a.total > 0);

  const topicRows = db
    .prepare(
      `SELECT
         eq.syllabus_key,
         eq.area,
         COUNT(*) as total,
         SUM(CASE WHEN eq.is_correct IS NOT NULL THEN 1 ELSE 0 END) as answered,
         SUM(CASE WHEN eq.is_correct = 1 THEN 1 ELSE 0 END) as correct,
         SUM(CASE WHEN eq.is_correct = 0 THEN 1 ELSE 0 END) as wrong,
         SUM(CASE WHEN eq.difficulty = 'facil' AND eq.is_correct = 0 THEN 1 ELSE 0 END) as easy_wrong
       FROM exam_questions eq
       LEFT JOIN exams e ON e.id = eq.exam_id
       LEFT JOIN exam_sessions es ON es.id = e.session_id
       WHERE eq.deleted_at IS NULL
         AND eq.syllabus_key IS NOT NULL
         ${boardFilterSql}
         ${whereExtra}
       GROUP BY eq.syllabus_key`
    )
    .all(...params) as Array<Record<string, unknown>>;

  const weakTopicRows = [...topicRows]
    .filter((w) => Number(w.wrong ?? 0) > 0)
    .sort((a, b) => Number(b.easy_wrong ?? 0) - Number(a.easy_wrong ?? 0) || Number(b.wrong ?? 0) - Number(a.wrong ?? 0))
    .slice(0, 8);

  const byTopic = [...topicRows]
    .sort((a, b) => Number(b.answered ?? 0) - Number(a.answered ?? 0) || Number(b.total ?? 0) - Number(a.total ?? 0))
    .slice(0, 12)
    .map((r) => {
      const sk = String(r.syllabus_key);
      const tMeta = TOPIC_BY_KEY.get(sk);
      const ans = Number(r.answered ?? 0);
      const cor = Number(r.correct ?? 0);
      return {
        syllabus_key: sk,
        title: tMeta?.title ?? sk,
        area: r.area ? String(r.area) : tMeta?.area ? String(tMeta.area) : null,
        total: Number(r.total ?? 0),
        answered: ans,
        correct: cor,
        wrong: Number(r.wrong ?? 0),
        accuracyPct: ans > 0 ? Math.round((cor / ans) * 100) : null,
      };
    });

  const langRows = db
    .prepare(
      `SELECT
         eq.language,
         COUNT(*) as total,
         SUM(CASE WHEN eq.is_correct IS NOT NULL THEN 1 ELSE 0 END) as answered,
         SUM(CASE WHEN eq.is_correct = 1 THEN 1 ELSE 0 END) as correct
       FROM exam_questions eq
       LEFT JOIN exams e ON e.id = eq.exam_id
       LEFT JOIN exam_sessions es ON es.id = e.session_id
       WHERE eq.deleted_at IS NULL
         AND eq.language IN ('ingles', 'espanhol')
         ${boardFilterSql}
         ${whereExtra}
       GROUP BY eq.language`
    )
    .all(...params) as Array<Record<string, unknown>>;

  const byLanguage: QuestionBankStats['byLanguage'] = {
    ingles: { total: 0, answered: 0, correct: 0, accuracyPct: null },
    espanhol: { total: 0, answered: 0, correct: 0, accuracyPct: null },
  };
  for (const lr of langRows) {
    const langKey = String(lr.language) as 'ingles' | 'espanhol';
    if (!byLanguage[langKey]) continue;
    const ans = Number(lr.answered ?? 0);
    const cor = Number(lr.correct ?? 0);
    byLanguage[langKey] = {
      total: Number(lr.total ?? 0),
      answered: ans,
      correct: cor,
      accuracyPct: ans > 0 ? Math.round((cor / ans) * 100) : null,
    };
  }

  const hardEvoRows = db
    .prepare(
      `SELECT
         COALESCE(e.name, 'Questões Avulsas') as label,
         COALESCE(e.date, substr(datetime(eq.updated_at / 1000, 'unixepoch', 'localtime'), 1, 10)) as dt,
         SUM(CASE WHEN eq.is_correct IS NOT NULL THEN 1 ELSE 0 END) as answered,
         SUM(CASE WHEN eq.is_correct = 1 THEN 1 ELSE 0 END) as correct
       FROM exam_questions eq
       LEFT JOIN exams e ON e.id = eq.exam_id
       LEFT JOIN exam_sessions es ON es.id = e.session_id
       WHERE eq.deleted_at IS NULL
         AND eq.difficulty = 'dificil'
         AND eq.is_correct IS NOT NULL
         ${boardFilterSql}
         ${whereExtra}
       GROUP BY COALESCE(eq.exam_id, 0), label, dt
       ORDER BY dt ASC, COALESCE(eq.exam_id, 0) ASC
       LIMIT 12`
    )
    .all(...params) as Array<Record<string, unknown>>;

  const hardEvolution = hardEvoRows
    .filter((r) => Number(r.answered ?? 0) > 0)
    .map((r) => {
      const ans = Number(r.answered ?? 0);
      const cor = Number(r.correct ?? 0);
      return {
        label: String(r.label),
        date: String(r.dt),
        answered: ans,
        correct: cor,
        accuracyPct: Math.round((cor / ans) * 100),
      };
    });

  const activeBaseErrorRows = db
    .prepare(
      `SELECT eq.id, eq.question_number, eq.area, eq.syllabus_key, eq.statement, eq.error_id, e.name as exam_name
       FROM exam_questions eq
       LEFT JOIN exams e ON e.id = eq.exam_id
       LEFT JOIN exam_sessions es ON es.id = e.session_id
       LEFT JOIN errors err ON err.id = eq.error_id AND err.deleted_at IS NULL
       WHERE eq.deleted_at IS NULL
         AND eq.difficulty = 'facil'
         AND eq.is_correct = 0
         AND (eq.error_id IS NULL OR COALESCE(err.resolved, 0) = 0)
         ${boardFilterSql}
         ${whereExtra}
       ORDER BY eq.updated_at DESC
       LIMIT 8`
    )
    .all(...params) as Array<Record<string, unknown>>;

  const total = Number(aggRow?.total ?? 0);
  const answered = Number(aggRow?.answered ?? 0);
  const correct = Number(aggRow?.correct ?? 0);
  const wrong = Number(aggRow?.wrong ?? 0);

  return {
    total,
    answered,
    correct,
    wrong,
    accuracyPct: answered > 0 ? Math.round((correct / answered) * 100) : null,
    needsReviewCount: Number(aggRow?.needs_review ?? 0),
    conferidaCount: Number(aggRow?.conferida_count ?? 0),
    withGabaritoCount: Number(aggRow?.with_gabarito ?? 0),
    dailyGeminiCalls: getDailyGeminiCallsCount(db),
    byDifficulty,
    byArea,
    byTopic,
    byLanguage,
    avgTimeByDifficulty: {
      facil: byDifficulty.facil.avgTimeSec ?? null,
      media: byDifficulty.media.avgTimeSec ?? null,
      dificil: byDifficulty.dificil.avgTimeSec ?? null,
    },
    hardEvolution,
    activeBaseErrors: activeBaseErrorRows.map((r) => {
      const sk = r.syllabus_key ? String(r.syllabus_key) : null;
      return {
        id: Number(r.id),
        question_number: r.question_number !== null && r.question_number !== undefined ? Number(r.question_number) : null,
        area: r.area ? String(r.area) : null,
        topic_title: sk ? TOPIC_BY_KEY.get(sk)?.title ?? null : null,
        statement: String(r.statement ?? '').slice(0, 180),
        exam_name: r.exam_name ? String(r.exam_name) : null,
        error_id: r.error_id !== null && r.error_id !== undefined ? Number(r.error_id) : null,
      };
    }),
    baseErrorsCount: Number(aggRow?.base_errors ?? 0),
    fragileHitsCount: Number(aggRow?.fragile_hits ?? 0),
    topWeakTopics: weakTopicRows.map((w) => {
      const sk = String(w.syllabus_key);
      const tMeta = TOPIC_BY_KEY.get(sk);
      const ans = Number(w.answered ?? 0);
      const cor = Number(w.correct ?? 0);
      return {
        syllabus_key: sk,
        title: tMeta?.title ?? sk,
        area: w.area ? String(w.area) : tMeta?.area ? String(tMeta.area) : null,
        total: Number(w.total ?? 0),
        wrong: Number(w.wrong ?? 0),
        accuracyPct: ans > 0 ? Math.round((cor / ans) * 100) : null,
        easyWrong: Number(w.easy_wrong ?? 0),
      };
    }),
  };
}

function createErrorFromQuestionRow(
  db: DbLike,
  qRow: Record<string, unknown>,
  todayIso: string,
  now: number
): number {
  const existingId = qRow.error_id ? Number(qRow.error_id) : null;
  if (existingId) {
    const stillActive = db
      .prepare('SELECT id FROM errors WHERE id = ? AND deleted_at IS NULL')
      .get(existingId) as { id: number } | undefined;
    if (stillActive) return stillActive.id;
  }

  const syllabusKey = qRow.syllabus_key ? String(qRow.syllabus_key) : null;
  const topicMeta = syllabusKey ? TOPIC_BY_KEY.get(syllabusKey) : undefined;
  const area = qRow.area ? String(qRow.area) : topicMeta?.area ? String(topicMeta.area) : 'MT';
  const examId = qRow.exam_id !== null && qRow.exam_id !== undefined ? Number(qRow.exam_id) : null;
  const examRow = examId
    ? (db.prepare('SELECT name, exam_board FROM exams WHERE id = ?').get(examId) as
        | { name: string; exam_board: string | null }
        | undefined)
    : undefined;

  const origin = examRow?.name ?? (qRow.practice_file_title ? String(qRow.practice_file_title) : 'Banco de Questões');
  const difficulty = qRow.difficulty ? String(qRow.difficulty) : 'media';
  const isEasy = difficulty === 'facil' ? 1 : 0;
  const reason = isEasy ? 'desatencao' : 'lacuna';
  const topicText = topicMeta?.title ?? (qRow.question_number ? `Questão ${qRow.question_number}` : 'Questão do Banco');
  const qNum = qRow.question_number !== null && qRow.question_number !== undefined ? Number(qRow.question_number) : null;
  const alts = safeParseJsonArray<QuestionAlternative>(qRow.alternatives_json);
  const noteParts: string[] = [];
  if (qRow.my_answer || qRow.official_answer) {
    const m = [
      qRow.my_answer ? `Marcada: ${qRow.my_answer}` : null,
      qRow.official_answer ? `Gabarito: ${qRow.official_answer}` : null,
    ]
      .filter(Boolean)
      .join(' · ');
    if (m) noteParts.push(m);
  }
  if (qRow.support_text) noteParts.push(String(qRow.support_text).trim().slice(0, 600));
  if (qRow.visual_description) noteParts.push(`[Recurso visual] ${String(qRow.visual_description).trim().slice(0, 300)}`);
  noteParts.push(String(qRow.statement ?? '').trim().slice(0, 1200));
  if (alts.length > 0) noteParts.push(alts.map((a) => `${a.letter}) ${a.text}`).join('\n').slice(0, 900));
  const fullNote = noteParts.filter(Boolean).join('\n\n').slice(0, 3800) || null;
  const nextReview = addDaysISO(todayIso, 1);

  const info = db
    .prepare(
      `INSERT INTO errors
       (origin, exam_id, area, board, topic, question_number, syllabus_key, reason, question_note, error_date, is_careless_easy, next_review_date, review_interval_days, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
    )
    .run(
      origin,
      examId,
      area,
      examRow?.exam_board ?? 'ENEM',
      topicText,
      qNum,
      syllabusKey,
      reason,
      fullNote,
      todayIso,
      isEasy,
      nextReview,
      now,
      now
    );

  const errorId = Number(info.lastInsertRowid);
  db.prepare('UPDATE exam_questions SET error_id = ?, updated_at = ? WHERE id = ?').run(
    errorId,
    now,
    Number(qRow.id)
  );
  return errorId;
}

function syncQuestionUpdateToExamBlocks(
  db: DbLike,
  examId: number,
  qNum: number,
  myAnswer: GabaritoChoice | null,
  isCorrect: number | null,
  isAnnulled: number
): void {
  const exMeta = db
    .prepare('SELECT enem_year, enem_day FROM exams WHERE id = ? AND deleted_at IS NULL')
    .get(examId) as { enem_year: number | null; enem_day: number | null } | undefined;
  if (!exMeta) return;

  const rawBlocks = db
    .prepare('SELECT * FROM exam_blocks WHERE exam_id = ? ORDER BY COALESCE(start_question, id) ASC, id ASC')
    .all(examId) as ExamBlock[];

  for (let bIdx = 0; bIdx < rawBlocks.length; bIdx++) {
    const blk = rawBlocks[bIdx];
    const startQ = getExamBlockQuestionStart(rawBlocks, bIdx, exMeta.enem_year, exMeta.enem_day);
    const endQ = startQ + blk.questions - 1;
    if (qNum < startQ || qNum > endQ) continue;

    let ansMap: GabaritoMap = {};
    if (blk.answers_json) {
      try {
        const parsed = JSON.parse(blk.answers_json);
        if (parsed && typeof parsed === 'object') ansMap = { ...parsed };
      } catch {
        ansMap = {};
      }
    }

    const key = String(qNum);
    if (isAnnulled === 1) {
      ansMap[key] = { ...(myAnswer ? { choice: myAnswer } : {}), status: 'annulled' };
    } else if (isCorrect === 1) {
      const choice = myAnswer ?? ansMap[key]?.choice;
      ansMap[key] = { ...(choice ? { choice } : {}), status: 'correct' };
    } else if (isCorrect === 0) {
      const choice = myAnswer ?? ansMap[key]?.choice;
      ansMap[key] = { ...(choice ? { choice } : {}), status: 'wrong' };
    } else if (myAnswer === null && isCorrect === null) {
      delete ansMap[key];
    }

    const sum = summarizeGabarito(ansMap, blk.questions, startQ, blk.annulled ?? 0);
    const nextCorrect = Math.min(sum.correct, sum.validQuestions);
    const nextBlank = Math.min(sum.blank, Math.max(0, sum.validQuestions - nextCorrect));

    db.prepare(
      'UPDATE exam_blocks SET answers_json = ?, annulled = ?, correct = ?, blank = ? WHERE id = ? AND exam_id = ?'
    ).run(JSON.stringify(ansMap), sum.annulled, nextCorrect, nextBlank, blk.id, examId);
    break;
  }
}

export function registerQuestionBankRoutes(router: AppRouterLike, db: DbLike, platform: BackendPlatform) {
  const getRollover = () => getSettingValue<number>(db, 'rolloverHour', 5);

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

  // ==================== DISPARO, RETRY E STATUS DA TRANSCRIÇÃO GEMINI ====================

  router.post('/question-transcribe/:fileId/retry-missing', async (req, res) => {
    const fileId = Number(req.params.fileId);
    const rawKind = String(req.body?.kind || req.query.kind || 'exam_file');
    const kind = normalizeTargetKindParam(rawKind);
    if (!kind || !Number.isInteger(fileId) || fileId <= 0) {
      res.status(400).json({ error: { code: 'VALIDATION', message: 'Identificador de anexo inválido.' } });
      return;
    }

    let foreignLanguage: string | null = req.body?.foreign_language ? String(req.body.foreign_language) : null;
    if (kind === 'exam_file') {
      const fRow = db
        .prepare('SELECT ef.exam_id, e.foreign_language FROM exam_files ef JOIN exams e ON e.id = ef.exam_id WHERE ef.id = ?')
        .get(fileId) as { exam_id: number; foreign_language: string | null } | undefined;
      if (!fRow) {
        res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Arquivo de prova não encontrado.' } });
        return;
      }
      const elig = isExamSupportedForQuestionBank(db, fRow.exam_id);
      if (!elig.supported) {
        res.status(400).json({
          error: {
            code: 'UNSUPPORTED_BOARD',
            message: 'O Banco de Questões ainda não está habilitado para UniRV, UFG ou FUVEST.',
          },
        });
        return;
      }
      foreignLanguage = foreignLanguage ?? fRow.foreign_language;
    } else {
      const pRow = db.prepare('SELECT id FROM practice_files WHERE id = ? AND deleted_at IS NULL').get(fileId);
      if (!pRow) {
        res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Arquivo de prática não encontrado.' } });
        return;
      }
    }

    const jobRow = db
      .prepare('SELECT missing_numbers_json FROM exam_question_jobs WHERE target_kind = ? AND target_id = ?')
      .get(kind, fileId) as { missing_numbers_json: string | null } | undefined;

    const brokenRows = (
      kind === 'exam_file'
        ? db
            .prepare(
              `SELECT question_number FROM exam_questions
               WHERE file_id = ? AND deleted_at IS NULL AND status = 'needs_review' AND question_number IS NOT NULL`
            )
            .all(fileId)
        : db
            .prepare(
              `SELECT question_number FROM exam_questions
               WHERE practice_file_id = ? AND deleted_at IS NULL AND status = 'needs_review' AND question_number IS NOT NULL`
            )
            .all(fileId)
    ) as Array<{ question_number: number }>;

    const missingNums = new Set<number>(safeParseJsonArray<number>(jobRow?.missing_numbers_json));
    for (const br of brokenRows) {
      if (Number.isInteger(br.question_number) && br.question_number > 0) {
        missingNums.add(Number(br.question_number));
      }
    }
    if (Array.isArray(req.body?.only_numbers)) {
      for (const n of req.body.only_numbers) {
        const parsedNum = Number(n);
        if (Number.isInteger(parsedNum) && parsedNum > 0) missingNums.add(parsedNum);
      }
    }

    const onlyNumbers = Array.from(missingNums).sort((a, b) => a - b);
    if (onlyNumbers.length === 0) {
      res.json({ jobId: 0, status: 'done', skippedCache: true, only_numbers: [] });
      return;
    }

    if (!platform.startQuestionTranscription) {
      res.status(501).json({
        error: {
          code: 'WORKER_UNAVAILABLE',
          message: 'A transcrição com Gemini requer o servidor local Node em execução.',
        },
      });
      return;
    }

    try {
      const result = await platform.startQuestionTranscription({
        targetKind: kind,
        targetId: fileId,
        reprocess: true,
        foreignLanguage,
        onlyNumbers,
      });
      res.status(202).json({ ...result, only_numbers: onlyNumbers });
    } catch (err) {
      res.status(400).json({
        error: {
          code: 'TRANSCRIBE_ERROR',
          message: err instanceof Error ? err.message : 'Erro ao retranscrever questões faltantes.',
        },
      });
    }
  });

  router.post('/question-transcribe/:kind/:fileId', async (req, res) => {
    const kind = normalizeTargetKindParam(String(req.params.kind));
    const fileId = Number(req.params.fileId);
    if (!kind || !Number.isInteger(fileId) || fileId <= 0) {
      res.status(400).json({ error: { code: 'VALIDATION', message: 'Tipo de arquivo inválido para transcrição.' } });
      return;
    }

    const bodySchema = z.object({
      reprocess: z.boolean().optional(),
      force: z.boolean().optional(),
      foreign_language: z.string().max(40).nullable().optional(),
      only_numbers: z.array(z.coerce.number().int().min(1).max(300)).max(200).optional(),
      mode: z.enum(['auto', 'prova', 'gabarito']).optional(),
    });
    const parsedBody = bodySchema.safeParse(req.body ?? {});
    if (!parsedBody.success) {
      res.status(400).json({ error: { code: 'VALIDATION', message: 'Parâmetros de transcrição inválidos.' } });
      return;
    }

    if (kind === 'exam_file') {
      const fRow = db
        .prepare('SELECT exam_id FROM exam_files WHERE id = ?')
        .get(fileId) as { exam_id: number } | undefined;
      if (!fRow) {
        res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Arquivo de prova não encontrado.' } });
        return;
      }
      const elig = isExamSupportedForQuestionBank(db, fRow.exam_id);
      if (!elig.supported) {
        res.status(400).json({
          error: {
            code: 'UNSUPPORTED_BOARD',
            message: 'O Banco de Questões e transcrição com IA ainda não estão habilitados para UniRV, UFG ou FUVEST.',
          },
        });
        return;
      }
    } else {
      const pRow = db
        .prepare('SELECT id FROM practice_files WHERE id = ? AND deleted_at IS NULL')
        .get(fileId);
      if (!pRow) {
        res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Arquivo de prática não encontrado.' } });
        return;
      }
    }

    if (!platform.startQuestionTranscription) {
      res.status(501).json({
        error: {
          code: 'WORKER_UNAVAILABLE',
          message: 'A transcrição com Gemini requer o servidor local Node em execução.',
        },
      });
      return;
    }

    const d = parsedBody.data;
    const reprocess = Boolean(d.reprocess || d.force);
    const foreignLanguage = d.foreign_language ? String(d.foreign_language) : null;

    try {
      const result = await platform.startQuestionTranscription({
        targetKind: kind,
        targetId: fileId,
        reprocess,
        foreignLanguage,
        onlyNumbers: d.only_numbers ?? null,
        mode: d.mode ?? 'auto',
      });
      res.status(202).json(result);
    } catch (err) {
      res.status(400).json({
        error: {
          code: 'TRANSCRIBE_ERROR',
          message: err instanceof Error ? err.message : 'Erro ao iniciar transcrição.',
        },
      });
    }
  });

  router.put('/exams/:examId/foreign-language', async (req, res) => {
    const examId = Number(req.params.examId);
    const elig = isExamSupportedForQuestionBank(db, examId);
    if (!elig.exists) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Simulado ou prova não encontrada.' } });
      return;
    }
    if (!elig.supported) {
      res.status(400).json({
        error: {
          code: 'UNSUPPORTED_BOARD',
          message: 'O Banco de Questões ainda não está habilitado para UniRV, UFG ou FUVEST.',
        },
      });
      return;
    }

    const schema = z.object({
      foreign_language: z.enum(['Inglês', 'Espanhol']),
      reprocess_questions: z.boolean().optional().default(true),
    });
    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        error: { code: 'VALIDATION', message: 'Informe "Inglês" ou "Espanhol" como língua estrangeira.' },
      });
      return;
    }

    const chosenLang = parsed.data.foreign_language;
    const langCode: QuestionLanguage = chosenLang === 'Inglês' ? 'ingles' : 'espanhol';
    const now = Date.now();

    db.transaction(() => {
      const exRow = db
        .prepare('SELECT official_answers_json FROM exams WHERE id = ?')
        .get(examId) as { official_answers_json: string | null } | undefined;

      let updatedOfficialJson = exRow?.official_answers_json ?? null;
      const officialLangMap = new Map<number, { official_answer: string | null; is_annulled: boolean }>();

      if (exRow?.official_answers_json) {
        try {
          const parsedOff = JSON.parse(exRow.official_answers_json) as Record<
            string,
            {
              official_answer?: string | null;
              is_annulled?: boolean;
              by_language?: Record<string, { official_answer?: string | null; is_annulled?: boolean }>;
            }
          >;
          for (let q = 1; q <= 5; q++) {
            const entry = parsedOff[String(q)];
            if (entry?.by_language?.[langCode]) {
              const pick = entry.by_language[langCode];
              const ans = pick.is_annulled ? null : (pick.official_answer ?? null);
              const ann = Boolean(pick.is_annulled);
              parsedOff[String(q)] = { ...entry, official_answer: ans, is_annulled: ann };
              officialLangMap.set(q, { official_answer: ans, is_annulled: ann });
            }
          }
          updatedOfficialJson = JSON.stringify(parsedOff);
        } catch {
          // ignore malformed json
        }
      }

      db.prepare('UPDATE exams SET foreign_language = ?, official_answers_json = ?, updated_at = ? WHERE id = ?').run(
        chosenLang,
        updatedOfficialJson,
        now,
        examId
      );

      for (const [qNum, off] of officialLangMap.entries()) {
        const existingQ = db
          .prepare(
            `SELECT id, my_answer FROM exam_questions
             WHERE exam_id = ? AND question_number = ? AND deleted_at IS NULL LIMIT 1`
          )
          .get(examId, qNum) as { id: number; my_answer: string | null } | undefined;
        if (existingQ) {
          const isCorr =
            off.is_annulled || !off.official_answer || !existingQ.my_answer
              ? null
              : existingQ.my_answer === off.official_answer
                ? 1
                : 0;
          db.prepare(
            `UPDATE exam_questions
             SET official_answer = ?, is_annulled = ?, is_correct = ?, updated_at = ?
             WHERE id = ?`
          ).run(off.official_answer, off.is_annulled ? 1 : 0, isCorr, now, existingQ.id);
        }
      }

      logActivity(db, 'exam', examId, 'update', `Idioma estrangeiro alterado para ${chosenLang}`);
    })();

    let jobResult: { jobId: number; status: string; skippedCache?: boolean } | null = null;
    if (parsed.data.reprocess_questions && platform.startQuestionTranscription) {
      const provaFile = db
        .prepare(
          `SELECT id FROM exam_files
           WHERE exam_id = ? AND kind IN ('prova', 'lista')
           ORDER BY id ASC LIMIT 1`
        )
        .get(examId) as { id: number } | undefined;
      if (provaFile) {
        try {
          jobResult = await platform.startQuestionTranscription({
            targetKind: 'exam_file',
            targetId: provaFile.id,
            reprocess: true,
            foreignLanguage: chosenLang,
            onlyNumbers: [1, 2, 3, 4, 5],
          });
        } catch {
          jobResult = null;
        }
      }
    }

    res.json({ ok: true, foreign_language: chosenLang, job: jobResult });
  });

  router.get('/question-transcribe/status/:fileId', (req, res) => {
    const fileId = Number(req.params.fileId);
    const kind = normalizeTargetKindParam(String(req.query.kind || 'exam_file')) ?? 'exam_file';

    const row = db
      .prepare('SELECT * FROM exam_question_jobs WHERE target_kind = ? AND target_id = ?')
      .get(kind, fileId) as Record<string, unknown> | undefined;

    const queuePosition = platform.getQuestionTranscriptionStatus
      ? platform.getQuestionTranscriptionStatus({ targetKind: kind, targetId: fileId }).queuePosition
      : null;

    res.json({
      job: hydrateJobRow(row),
      queuePosition,
      dailyGeminiCalls: getDailyGeminiCallsCount(db),
    });
  });

  // ==================== ANEXOS DE QUESTÕES AVULSAS (PRACTICE FILES) ====================

  router.get('/practice-files', (_req, res) => {
    const rows = db
      .prepare(
        `SELECT pf.*, s.name as subject_name, s.color as subject_color
         FROM practice_files pf
         LEFT JOIN subjects s ON s.id = pf.subject_id
         WHERE pf.deleted_at IS NULL
         ORDER BY pf.date DESC, pf.id DESC`
      )
      .all() as Array<Record<string, unknown>>;

    const counts = db
      .prepare(
        `SELECT practice_file_id, COUNT(*) as c
         FROM exam_questions
         WHERE deleted_at IS NULL AND practice_file_id IS NOT NULL
         GROUP BY practice_file_id`
      )
      .all() as Array<{ practice_file_id: number; c: number }>;
    const countMap = new Map(counts.map((r) => [r.practice_file_id, Number(r.c)]));

    const jobRows = db
      .prepare("SELECT * FROM exam_question_jobs WHERE target_kind = 'practice_file'")
      .all() as Array<Record<string, unknown>>;
    const jobMap = new Map<number, ExamQuestionJob>();
    for (const jr of jobRows) {
      const hydrated = hydrateJobRow(jr);
      if (hydrated) jobMap.set(hydrated.target_id, hydrated);
    }

    const payload: PracticeFile[] = rows.map((r) => {
      const id = Number(r.id);
      const sk = r.syllabus_key ? String(r.syllabus_key) : null;
      return {
        id,
        title: String(r.title ?? r.original_name),
        date: String(r.date),
        subject_id: r.subject_id !== null && r.subject_id !== undefined ? Number(r.subject_id) : null,
        subject_name: r.subject_name ? String(r.subject_name) : null,
        subject_color: r.subject_color ? String(r.subject_color) : null,
        syllabus_key: sk,
        topic_title: sk ? TOPIC_BY_KEY.get(sk)?.title ?? null : null,
        kind: (r.kind === 'prova' || r.kind === 'gabarito' ? r.kind : 'lista') as PracticeFile['kind'],
        original_name: String(r.original_name),
        mime: String(r.mime),
        size: Number(r.size),
        path: String(r.path),
        sha256: r.sha256 ? String(r.sha256) : null,
        questions_count: countMap.get(id) ?? 0,
        job: jobMap.get(id) ?? null,
        deleted_at: null,
        created_at: Number(r.created_at),
        updated_at: Number(r.updated_at),
      };
    });

    res.json(payload);
  });

  registerUpload('/practice-files', 'files', 'array', 6, async (req, res) => {
    const files = req.files ?? (req.file ? [req.file] : []);
    if (files.length === 0) {
      res.status(400).json({ error: { code: 'VALIDATION', message: 'Nenhum arquivo enviado.' } });
      return;
    }

    const now = Date.now();
    const todayIso = computeStudyDay(now, getRollover());
    const date = /^\d{4}-\d{2}-\d{2}$/.test(String(req.body?.date || ''))
      ? String(req.body.date)
      : todayIso;
    const rawKind = String(req.body?.kind || 'lista');
    const kind = rawKind === 'prova' || rawKind === 'gabarito' ? rawKind : 'lista';
    const subjectId = req.body?.subject_id ? Number(req.body.subject_id) : null;
    const syllabusKey = req.body?.syllabus_key ? String(req.body.syllabus_key).trim() || null : null;
    const customTitle = req.body?.title ? String(req.body.title).trim() : '';

    const created: PracticeFile[] = [];
    for (const file of files) {
      const bytes = await platform.readUploadedPayloadBytes(file);
      const detectedMime = detectMagicMime(bytes);
      if (!detectedMime) {
        res.status(400).json({
          error: {
            code: 'INVALID_FILE',
            message: `Arquivo "${file.originalname}" ignorado: envie apenas PDF, PNG, JPG ou WEBP.`,
          },
        });
        return;
      }

      const saved = await platform.saveUploadedFile(file, detectedMime);
      const hash = sha256Hex(bytes);
      const title = customTitle || file.originalname.replace(/\.[^.]+$/, '');

      const info = db
        .prepare(
          `INSERT INTO practice_files
           (title, date, subject_id, syllabus_key, kind, original_name, mime, size, path, sha256, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          title,
          date,
          subjectId,
          syllabusKey,
          kind,
          file.originalname,
          saved.mime ?? detectedMime,
          saved.size,
          saved.storedName,
          hash,
          now,
          now
        );

      const newId = Number(info.lastInsertRowid);
      logActivity(db, 'practice_file', newId, 'create', `Arquivo de prática "${title}" anexado`);
      created.push({
        id: newId,
        title,
        date,
        subject_id: subjectId,
        syllabus_key: syllabusKey,
        topic_title: syllabusKey ? TOPIC_BY_KEY.get(syllabusKey)?.title ?? null : null,
        kind: kind as PracticeFile['kind'],
        original_name: file.originalname,
        mime: detectedMime,
        size: saved.size,
        path: saved.storedName,
        sha256: hash,
        questions_count: 0,
        job: null,
        deleted_at: null,
        created_at: now,
        updated_at: now,
      });
    }

    res.status(201).json(created);
  });

  router.delete('/practice-files/:id', (req, res) => {
    const id = Number(req.params.id);
    const existing = db
      .prepare('SELECT id, title FROM practice_files WHERE id = ? AND deleted_at IS NULL')
      .get(id) as { id: number; title: string } | undefined;
    if (!existing) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Arquivo de prática não encontrado.' } });
      return;
    }

    const now = Date.now();
    db.transaction(() => {
      db.prepare('UPDATE practice_files SET deleted_at = ?, updated_at = ? WHERE id = ?').run(now, now, id);
      db.prepare(
        'UPDATE exam_questions SET deleted_at = ?, updated_at = ? WHERE practice_file_id = ? AND deleted_at IS NULL'
      ).run(now, now, id);
      logActivity(db, 'practice_file', id, 'delete', `Arquivo "${existing.title}" movido para a lixeira`);
    })();

    res.json({ ok: true });
  });

  // ==================== CONSULTA & STATS DO BANCO DE QUESTÕES ====================

  router.get('/questions/stats', (_req, res) => {
    res.json(buildQuestionBankStats(db));
  });

  router.get('/exams/:examId/questions', (req, res) => {
    const examId = Number(req.params.examId);
    const elig = isExamSupportedForQuestionBank(db, examId);
    if (!elig.exists) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Simulado ou prova não encontrada.' } });
      return;
    }
    if (!elig.supported) {
      res.status(400).json({
        error: {
          code: 'UNSUPPORTED_BOARD',
          message: 'O Banco de Questões ainda não está disponível para UniRV, UFG ou FUVEST.',
        },
      });
      return;
    }

    const rows = db
      .prepare(
        `SELECT eq.*,
                e.name as exam_name, e.exam_board, es.kind as session_kind,
                ef.original_name as file_name, ef.mime as file_mime,
                sup.title as support_title, sup.text as support_text_joined, sup.source_label as support_source_label
         FROM exam_questions eq
         LEFT JOIN exams e ON e.id = eq.exam_id
         LEFT JOIN exam_sessions es ON es.id = e.session_id
         LEFT JOIN exam_files ef ON ef.id = eq.file_id
         LEFT JOIN exam_question_supports sup ON sup.id = eq.support_id AND sup.deleted_at IS NULL
         WHERE eq.deleted_at IS NULL AND eq.exam_id = ?
         ORDER BY COALESCE(eq.question_number, 9999) ASC, eq.id ASC`
      )
      .all(examId) as Array<Record<string, unknown>>;

    const rawJobs = db
      .prepare(
        `SELECT j.*
         FROM exam_question_jobs j
         WHERE j.target_kind = 'exam_file' AND j.exam_id = ?`
      )
      .all(examId) as Array<Record<string, unknown>>;

    const supports = db
      .prepare('SELECT * FROM exam_question_supports WHERE exam_id = ? AND deleted_at IS NULL ORDER BY id ASC')
      .all(examId) as ExamQuestionSupport[];

    res.json({
      questions: rows.map(hydrateQuestionRow),
      jobs: rawJobs.map((j) => hydrateJobRow(j)).filter((j): j is ExamQuestionJob => Boolean(j)),
      supports,
      stats: buildQuestionBankStats(db, { examId }),
      dailyGeminiCalls: getDailyGeminiCallsCount(db),
    });
  });

  router.get('/questions', (req, res) => {
    const examId = req.query.exam_id ? Number(req.query.exam_id) : null;
    if (examId !== null) {
      const elig = isExamSupportedForQuestionBank(db, examId);
      if (elig.exists && !elig.supported) {
        res.status(400).json({
          error: {
            code: 'UNSUPPORTED_BOARD',
            message: 'O Banco de Questões ainda não está disponível para UniRV, UFG ou FUVEST.',
          },
        });
        return;
      }
    }

    let sql = `
      SELECT eq.*,
             e.name as exam_name, e.exam_board, es.kind as session_kind,
             ef.original_name as file_name, ef.mime as file_mime,
             pf.title as practice_file_title, pf.mime as practice_file_mime,
             sup.title as support_title, sup.text as support_text_joined, sup.source_label as support_source_label
      FROM exam_questions eq
      LEFT JOIN exams e ON e.id = eq.exam_id
      LEFT JOIN exam_sessions es ON es.id = e.session_id
      LEFT JOIN exam_files ef ON ef.id = eq.file_id
      LEFT JOIN practice_files pf ON pf.id = eq.practice_file_id
      LEFT JOIN exam_question_supports sup ON sup.id = eq.support_id AND sup.deleted_at IS NULL
      WHERE eq.deleted_at IS NULL
        AND (eq.exam_id IS NULL OR (e.deleted_at IS NULL AND COALESCE(e.exam_board, 'ENEM') NOT IN ('UNIRV', 'UFG', 'FUVEST') AND COALESCE(es.kind, 'custom') NOT IN ('unirv_past', 'ufg_past', 'fuvest_past')))
        AND (eq.practice_file_id IS NULL OR pf.deleted_at IS NULL)
    `;
    const params: unknown[] = [];

    if (examId !== null && Number.isFinite(examId)) {
      sql += ' AND eq.exam_id = ?';
      params.push(examId);
    }
    if (req.query.file_id) {
      sql += ' AND eq.file_id = ?';
      params.push(Number(req.query.file_id));
    }
    if (req.query.practice_file_id) {
      sql += ' AND eq.practice_file_id = ?';
      params.push(Number(req.query.practice_file_id));
    }
    if (req.query.source_kind === 'exam' || req.query.source_kind === 'practice') {
      sql += ' AND eq.source_kind = ?';
      params.push(req.query.source_kind);
    }
    if (req.query.area) {
      sql += ' AND eq.area = ?';
      params.push(String(req.query.area));
    }
    if (req.query.language === 'ingles' || req.query.language === 'espanhol') {
      sql += ' AND eq.language = ?';
      params.push(req.query.language);
    }
    if (req.query.syllabus_key) {
      sql += ' AND eq.syllabus_key = ?';
      params.push(String(req.query.syllabus_key));
    }
    if (req.query.difficulty && ['facil', 'media', 'dificil'].includes(String(req.query.difficulty))) {
      sql += ' AND eq.difficulty = ?';
      params.push(String(req.query.difficulty));
    }
    if (req.query.status && ['pending', 'ok', 'needs_review', 'conferida'].includes(String(req.query.status))) {
      sql += ' AND eq.status = ?';
      params.push(String(req.query.status));
    }
    if (req.query.wrong_only === '1') {
      sql += ' AND eq.is_correct = 0';
    }
    if (req.query.guess_only === '1') {
      sql += ' AND eq.is_guess = 1';
    }
    if (req.query.unanswered_only === '1') {
      sql += ' AND eq.my_answer IS NULL';
    }
    if (req.query.has_visual === '1') {
      sql += ' AND eq.has_visual = 1';
    }
    if (req.query.search && String(req.query.search).trim()) {
      const term = `%${String(req.query.search).trim()}%`;
      sql +=
        " AND (eq.statement LIKE ? OR COALESCE(eq.support_text, sup.text, '') LIKE ? OR CAST(eq.question_number AS TEXT) LIKE ?)";
      params.push(term, term, term);
    }

    const limit = Math.max(1, Math.min(500, Number(req.query.limit ?? 250)));
    const offset = Math.max(0, Number(req.query.offset ?? 0) || 0);
    sql += ' ORDER BY COALESCE(eq.exam_id, 0) DESC, COALESCE(eq.question_number, 9999) ASC, eq.id DESC LIMIT ? OFFSET ?';
    params.push(limit, offset);

    const rows = db.prepare(sql).all(...params) as Array<Record<string, unknown>>;
    res.json(rows.map(hydrateQuestionRow));
  });

  // ==================== CRIAÇÃO MANUAL, EDIÇÃO & CONFERÊNCIA ====================

  router.post('/questions', (req, res) => {
    const letterEnum = z.enum(['A', 'B', 'C', 'D', 'E']);
    const schema = z.object({
      exam_id: z.number().int().positive().nullable().optional(),
      file_id: z.number().int().positive().nullable().optional(),
      practice_file_id: z.number().int().positive().nullable().optional(),
      question_number: z.number().int().min(1).max(300).nullable().optional(),
      area: z.string().max(40).nullable().optional(),
      language: z.enum(['ingles', 'espanhol']).nullable().optional(),
      syllabus_key: z.string().max(160).nullable().optional(),
      statement: z.string().trim().min(5).max(8000),
      support_text: z.string().max(8000).nullable().optional(),
      source_label: z.string().max(300).nullable().optional(),
      alternatives: z.array(z.object({ letter: letterEnum, text: z.string().max(2000) })).max(5).optional(),
      official_answer: letterEnum.nullable().optional(),
      difficulty: z.enum(['facil', 'media', 'dificil']).optional(),
      has_visual: z.union([z.boolean(), z.number().int().min(0).max(1)]).optional(),
      visual_description: z.string().max(2000).nullable().optional(),
      page_number: z.number().int().min(1).max(500).nullable().optional(),
    });
    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION', message: 'Dados inválidos para criar questão.' } });
      return;
    }

    const d = parsed.data;
    if (d.exam_id) {
      const elig = isExamSupportedForQuestionBank(db, d.exam_id);
      if (!elig.exists) {
        res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Simulado ou prova não encontrada.' } });
        return;
      }
      if (!elig.supported) {
        res.status(400).json({
          error: {
            code: 'UNSUPPORTED_BOARD',
            message: 'O Banco de Questões ainda não está habilitado para UniRV, UFG ou FUVEST.',
          },
        });
        return;
      }
    }

    const now = Date.now();
    const diff = d.difficulty ?? 'media';
    const diffScore = diff === 'facil' ? 22 : diff === 'dificil' ? 82 : 50;
    const syllabusKey = d.syllabus_key || null;
    const topicMeta = syllabusKey ? TOPIC_BY_KEY.get(syllabusKey) : undefined;
    const area = d.area ?? (topicMeta?.area ? String(topicMeta.area) : null);

    const info = db
      .prepare(
        `INSERT INTO exam_questions
         (exam_id, file_id, practice_file_id, source_kind, question_number, area, language, syllabus_key, syllabus_confidence, syllabus_source,
          statement, support_text, source_label, alternatives_json, official_answer, difficulty, difficulty_score, difficulty_source,
          difficulty_reason, difficulty_reasons_json, confidence, edited_manually, has_visual, visual_description, page_number, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'manual', ?, ?, 1, 1, ?, ?, ?, 'conferida', ?, ?)`
      )
      .run(
        d.exam_id ?? null,
        d.file_id ?? null,
        d.practice_file_id ?? null,
        d.practice_file_id && !d.exam_id ? 'practice' : 'exam',
        d.question_number ?? null,
        area,
        d.language ?? null,
        syllabusKey,
        syllabusKey ? 1 : 0,
        syllabusKey ? 'manual' : 'auto',
        d.statement,
        d.support_text ?? null,
        d.source_label ?? null,
        JSON.stringify(d.alternatives ?? []),
        d.official_answer ?? null,
        diff,
        diffScore,
        'Questão cadastrada manualmente',
        JSON.stringify(['Questão cadastrada manualmente']),
        d.has_visual ? 1 : 0,
        d.visual_description ?? null,
        d.page_number ?? null,
        now,
        now
      );

    const newId = Number(info.lastInsertRowid);
    logActivity(db, 'exam_question', newId, 'create', `Questão #${d.question_number ?? newId} cadastrada manualmente`);

    const created = db
      .prepare(
        `SELECT eq.*, e.name as exam_name, e.exam_board, es.kind as session_kind,
                ef.original_name as file_name, ef.mime as file_mime,
                pf.title as practice_file_title, pf.mime as practice_file_mime
         FROM exam_questions eq
         LEFT JOIN exams e ON e.id = eq.exam_id
         LEFT JOIN exam_sessions es ON es.id = e.session_id
         LEFT JOIN exam_files ef ON ef.id = eq.file_id
         LEFT JOIN practice_files pf ON pf.id = eq.practice_file_id
         WHERE eq.id = ?`
      )
      .get(newId) as Record<string, unknown>;

    res.status(201).json(hydrateQuestionRow(created));
  });

  router.patch('/questions/:id', (req, res) => {
    const id = Number(req.params.id);
    const existing = db
      .prepare('SELECT * FROM exam_questions WHERE id = ? AND deleted_at IS NULL')
      .get(id) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Questão não encontrada.' } });
      return;
    }

    const letterEnum = z.enum(['A', 'B', 'C', 'D', 'E']);
    const schema = z.object({
      question_number: z.number().int().min(1).max(300).nullable().optional(),
      area: z.string().max(40).nullable().optional(),
      language: z.enum(['ingles', 'espanhol']).nullable().optional(),
      syllabus_key: z.string().max(160).nullable().optional(),
      statement: z.string().trim().min(5).max(8000).optional(),
      support_text: z.string().max(8000).nullable().optional(),
      source_label: z.string().max(300).nullable().optional(),
      alternatives: z
        .array(z.object({ letter: letterEnum, text: z.string().max(2000) }))
        .max(5)
        .optional(),
      official_answer: letterEnum.nullable().optional(),
      my_answer: letterEnum.nullable().optional(),
      is_correct: z.union([z.literal(0), z.literal(1), z.null()]).optional(),
      is_guess: z.union([z.boolean(), z.number().int().min(0).max(1)]).optional(),
      sync_exam_block: z.boolean().optional(),
      is_annulled: z.union([z.boolean(), z.number().int().min(0).max(1)]).optional(),
      difficulty: z.enum(['facil', 'media', 'dificil']).optional(),
      difficulty_score: z.number().min(0).max(100).optional(),
      difficulty_reason: z.string().max(400).nullable().optional(),
      visual_description: z.string().max(2000).nullable().optional(),
      status: z.enum(['pending', 'ok', 'needs_review', 'conferida']).optional(),
    });

    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION', message: 'Dados inválidos para atualizar questão.' } });
      return;
    }

    const d = parsed.data;
    const now = Date.now();

    const nextOfficial = d.official_answer !== undefined ? d.official_answer : (existing.official_answer as string | null);
    const nextMy = d.my_answer !== undefined ? d.my_answer : (existing.my_answer as string | null);
    const nextAnnulled =
      d.is_annulled !== undefined ? (d.is_annulled ? 1 : 0) : Number(existing.is_annulled ?? 0);
    const nextIsGuess =
      d.is_guess !== undefined ? (d.is_guess ? 1 : 0) : Number(existing.is_guess ?? 0);

    const nextIsCorrect =
      d.is_correct !== undefined
        ? d.is_correct
        : nextAnnulled || !nextOfficial || !nextMy
          ? null
          : nextMy === nextOfficial
            ? 1
            : 0;

    const syllabusChanged = d.syllabus_key !== undefined;
    const nextSyllabusKey = syllabusChanged ? (d.syllabus_key || null) : (existing.syllabus_key as string | null);
    const nextSyllabusSource = syllabusChanged
      ? d.syllabus_key
        ? 'manual'
        : 'auto'
      : String(existing.syllabus_source ?? 'auto');
    const nextSyllabusConf = syllabusChanged && d.syllabus_key ? 1 : Number(existing.syllabus_confidence ?? 0);

    let nextDiff = d.difficulty ?? String(existing.difficulty ?? 'media');
    let nextDiffScore = Number(existing.difficulty_score ?? 50);
    let nextDiffSource = String(existing.difficulty_source ?? 'estimada');
    if (d.difficulty) {
      nextDiffSource = 'manual';
      nextDiffScore =
        d.difficulty_score ??
        (d.difficulty === 'facil' ? 22 : d.difficulty === 'dificil' ? 82 : 50);
    } else if (d.difficulty_score !== undefined) {
      nextDiffScore = d.difficulty_score;
      nextDiff = difficultyFromScore(nextDiffScore);
    }

    const touchedManualContent =
      d.statement !== undefined ||
      d.support_text !== undefined ||
      d.alternatives !== undefined ||
      d.official_answer !== undefined ||
      d.area !== undefined ||
      d.syllabus_key !== undefined ||
      d.question_number !== undefined ||
      d.visual_description !== undefined ||
      d.language !== undefined ||
      d.source_label !== undefined ||
      d.status === 'conferida';
    const nextEditedManually = touchedManualContent ? 1 : Number(existing.edited_manually ?? 0);
    const resolvedQNum =
      d.question_number !== undefined
        ? d.question_number
        : existing.question_number !== null && existing.question_number !== undefined
          ? Number(existing.question_number)
          : null;

    db.transaction(() => {
      db.prepare(
        `UPDATE exam_questions
         SET question_number = ?,
             area = ?,
             language = ?,
             syllabus_key = ?,
             syllabus_confidence = ?,
             syllabus_source = ?,
             statement = ?,
             support_text = ?,
             source_label = ?,
             alternatives_json = ?,
             official_answer = ?,
             my_answer = ?,
             is_annulled = ?,
             is_correct = ?,
             is_guess = ?,
             difficulty = ?,
             difficulty_score = ?,
             difficulty_source = ?,
             difficulty_reason = ?,
             visual_description = ?,
             edited_manually = ?,
             status = ?,
             updated_at = ?
         WHERE id = ?`
      ).run(
        resolvedQNum,
        d.area !== undefined ? d.area : existing.area,
        d.language !== undefined ? d.language : existing.language,
        nextSyllabusKey,
        nextSyllabusConf,
        nextSyllabusSource,
        d.statement ?? existing.statement,
        d.support_text !== undefined ? d.support_text : existing.support_text,
        d.source_label !== undefined ? d.source_label : existing.source_label,
        d.alternatives ? JSON.stringify(d.alternatives) : existing.alternatives_json,
        nextOfficial,
        nextMy,
        nextAnnulled,
        nextIsCorrect,
        nextIsGuess,
        nextDiff,
        nextDiffScore,
        nextDiffSource,
        d.difficulty_reason !== undefined ? d.difficulty_reason : existing.difficulty_reason,
        d.visual_description !== undefined ? d.visual_description : existing.visual_description,
        nextEditedManually,
        d.status ?? existing.status,
        now,
        id
      );

      if (
        existing.exam_id &&
        resolvedQNum &&
        (d.sync_exam_block || d.is_correct !== undefined || d.my_answer !== undefined)
      ) {
        syncQuestionUpdateToExamBlocks(
          db,
          Number(existing.exam_id),
          resolvedQNum,
          (nextMy as GabaritoChoice | null) ?? null,
          nextIsCorrect,
          nextAnnulled
        );
      }
    })();

    const updated = db
      .prepare(
        `SELECT eq.*, e.name as exam_name, e.exam_board, es.kind as session_kind,
                ef.original_name as file_name, ef.mime as file_mime,
                pf.title as practice_file_title, pf.mime as practice_file_mime,
                sup.title as support_title, sup.text as support_text_joined, sup.source_label as support_source_label
         FROM exam_questions eq
         LEFT JOIN exams e ON e.id = eq.exam_id
         LEFT JOIN exam_sessions es ON es.id = e.session_id
         LEFT JOIN exam_files ef ON ef.id = eq.file_id
         LEFT JOIN practice_files pf ON pf.id = eq.practice_file_id
         LEFT JOIN exam_question_supports sup ON sup.id = eq.support_id AND sup.deleted_at IS NULL
         WHERE eq.id = ?`
      )
      .get(id) as Record<string, unknown>;

    res.json(hydrateQuestionRow(updated));
  });

  // ==================== ENVIO EM LOTE DA PROVA RESPONDIDA PARA O GABARITO ====================

  router.post('/exams/:examId/submit-question-answers', (req, res) => {
    const examId = Number(req.params.examId);
    const elig = isExamSupportedForQuestionBank(db, examId);
    if (!elig.exists) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Simulado ou prova não encontrada.' } });
      return;
    }
    if (!elig.supported) {
      res.status(400).json({
        error: {
          code: 'UNSUPPORTED_BOARD',
          message: 'Este recurso está disponível apenas para ENEM e simulados compatíveis.',
        },
      });
      return;
    }

    const schema = z.object({
      answers: z
        .array(
          z.object({
            question_id: z.number().int().positive(),
            my_answer: z.enum(['A', 'B', 'C', 'D', 'E']),
            is_guess: z.boolean().optional().default(false),
            manual_result: z.enum(['correct', 'wrong']).nullable().optional(),
          })
        )
        .min(1)
        .max(200),
    });

    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        error: { code: 'VALIDATION', message: 'Envie ao menos uma resposta válida para enviar ao gabarito.' },
      });
      return;
    }

    const examRow = db
      .prepare('SELECT id, enem_year, enem_day, foreign_language, official_answers_json FROM exams WHERE id = ?')
      .get(examId) as
      | {
          id: number;
          enem_year: number | null;
          enem_day: number | null;
          foreign_language: string | null;
          official_answers_json: string | null;
        }
      | undefined;
    if (!examRow) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Prova não encontrada.' } });
      return;
    }

    const langNorm =
      examRow.foreign_language?.toLowerCase().includes('esp')
        ? 'espanhol'
        : examRow.foreign_language?.toLowerCase().includes('ing')
          ? 'ingles'
          : null;

    const officialByNum = new Map<number, { official_answer: GabaritoChoice | null; is_annulled: boolean }>();
    if (examRow.official_answers_json) {
      try {
        const parsedOff = JSON.parse(examRow.official_answers_json) as Record<
          string,
          {
            official_answer?: string | null;
            is_annulled?: boolean;
            by_language?: Record<string, { official_answer?: string | null; is_annulled?: boolean }>;
          }
        >;
        for (const [k, v] of Object.entries(parsedOff)) {
          const qNum = Number(k);
          if (!Number.isInteger(qNum) || qNum <= 0) continue;
          const langPick = langNorm && v?.by_language?.[langNorm] ? v.by_language[langNorm] : null;
          const ans = (langPick ? langPick.official_answer : v?.official_answer) ?? null;
          const ann = Boolean(langPick ? langPick.is_annulled : v?.is_annulled);
          officialByNum.set(qNum, {
            official_answer: ans && ['A', 'B', 'C', 'D', 'E'].includes(ans) ? (ans as GabaritoChoice) : null,
            is_annulled: ann,
          });
        }
      } catch {
        // ignore malformed json
      }
    }

    const now = Date.now();
    let correctCount = 0;
    let wrongCount = 0;
    let annulledCount = 0;
    let ungradedCount = 0;
    let submittedCount = 0;

    db.transaction(() => {
      const rawBlocks = db
        .prepare('SELECT * FROM exam_blocks WHERE exam_id = ? ORDER BY COALESCE(start_question, id) ASC, id ASC')
        .all(examId) as ExamBlock[];

      const blockRanges = rawBlocks.map((blk, bIdx) => {
        const startQ = getExamBlockQuestionStart(rawBlocks, bIdx, examRow.enem_year, examRow.enem_day);
        const endQ = startQ + blk.questions - 1;
        let ansMap: GabaritoMap = {};
        if (blk.answers_json) {
          try {
            const p = JSON.parse(blk.answers_json);
            if (p && typeof p === 'object') ansMap = { ...p };
          } catch {
            ansMap = {};
          }
        }
        return { blk, startQ, endQ, ansMap, touched: false };
      });

      const selectQ = db.prepare(
        'SELECT * FROM exam_questions WHERE id = ? AND exam_id = ? AND deleted_at IS NULL'
      );
      const updateQ = db.prepare(
        `UPDATE exam_questions
         SET my_answer = ?,
             official_answer = ?,
             is_annulled = ?,
             is_correct = ?,
             is_guess = ?,
             attempts_count = ?,
             wrong_count = ?,
             updated_at = ?
         WHERE id = ?`
      );

      for (const item of parsed.data.answers) {
        const qRow = selectQ.get(item.question_id, examId) as Record<string, unknown> | undefined;
        if (!qRow) continue;

        const qNum =
          qRow.question_number !== null && qRow.question_number !== undefined
            ? Number(qRow.question_number)
            : null;
        const offFromExam = qNum ? officialByNum.get(qNum) : undefined;
        const resolvedOfficial = (qRow.official_answer
          ? String(qRow.official_answer)
          : offFromExam?.official_answer ?? null) as GabaritoChoice | null;
        const resolvedAnnulled = Number(qRow.is_annulled ?? 0) === 1 || Boolean(offFromExam?.is_annulled);

        let isCorrectNum: number | null = null;
        if (resolvedAnnulled) {
          isCorrectNum = null;
          annulledCount += 1;
        } else if (resolvedOfficial) {
          isCorrectNum = item.my_answer === resolvedOfficial ? 1 : 0;
          if (isCorrectNum === 1) correctCount += 1;
          else wrongCount += 1;
        } else if (item.manual_result === 'correct') {
          isCorrectNum = 1;
          correctCount += 1;
        } else if (item.manual_result === 'wrong') {
          isCorrectNum = 0;
          wrongCount += 1;
        } else {
          ungradedCount += 1;
        }

        submittedCount += 1;
        const prevAttempts = Number(qRow.attempts_count ?? 0);
        const prevWrong = Number(qRow.wrong_count ?? 0);
        updateQ.run(
          item.my_answer,
          resolvedAnnulled ? null : resolvedOfficial,
          resolvedAnnulled ? 1 : 0,
          isCorrectNum,
          item.is_guess ? 1 : 0,
          prevAttempts + 1,
          prevWrong + (isCorrectNum === 0 ? 1 : 0),
          now,
          Number(qRow.id)
        );

        if (qNum !== null) {
          const targetRange = blockRanges.find((r) => qNum >= r.startQ && qNum <= r.endQ);
          if (targetRange) {
            if (resolvedAnnulled) {
              targetRange.ansMap[String(qNum)] = { choice: item.my_answer, status: 'annulled' };
              targetRange.touched = true;
            } else if (isCorrectNum === 1) {
              targetRange.ansMap[String(qNum)] = { choice: item.my_answer, status: 'correct' };
              targetRange.touched = true;
            } else if (isCorrectNum === 0) {
              targetRange.ansMap[String(qNum)] = { choice: item.my_answer, status: 'wrong' };
              targetRange.touched = true;
            }
          }
        }
      }

      const updBlock = db.prepare(
        'UPDATE exam_blocks SET answers_json = ?, annulled = ?, correct = ?, blank = ? WHERE id = ? AND exam_id = ?'
      );
      for (const br of blockRanges) {
        if (!br.touched) continue;
        const sum = summarizeGabarito(br.ansMap, br.blk.questions, br.startQ, br.blk.annulled ?? 0);
        const nextCorrect = Math.min(sum.correct, sum.validQuestions);
        const nextBlank = Math.min(sum.blank, Math.max(0, sum.validQuestions - nextCorrect));
        updBlock.run(JSON.stringify(br.ansMap), sum.annulled, nextCorrect, nextBlank, br.blk.id, examId);
      }

      db.prepare("UPDATE exams SET status = 'done', updated_at = ? WHERE id = ?").run(now, examId);
      db.prepare(
        "UPDATE tasks SET done = 1, done_at = ?, updated_at = ? WHERE linked_type = 'exam' AND linked_id = ?"
      ).run(now, now, examId);
      logActivity(
        db,
        'exam',
        examId,
        'submit_answers',
        `${submittedCount} questões enviadas ao gabarito (${correctCount} acertos, ${wrongCount} erros)`
      );
    })();

    const updatedRows = db
      .prepare(
        `SELECT eq.*, e.name as exam_name, e.exam_board, es.kind as session_kind,
                ef.original_name as file_name, ef.mime as file_mime,
                sup.title as support_title, sup.text as support_text_joined, sup.source_label as support_source_label
         FROM exam_questions eq
         LEFT JOIN exams e ON e.id = eq.exam_id
         LEFT JOIN exam_sessions es ON es.id = e.session_id
         LEFT JOIN exam_files ef ON ef.id = eq.file_id
         LEFT JOIN exam_question_supports sup ON sup.id = eq.support_id AND sup.deleted_at IS NULL
         WHERE eq.deleted_at IS NULL AND eq.exam_id = ?
         ORDER BY COALESCE(eq.question_number, 9999) ASC, eq.id ASC`
      )
      .all(examId) as Array<Record<string, unknown>>;

    const gradedTotal = correctCount + wrongCount;
    res.json({
      ok: true,
      questions: updatedRows.map(hydrateQuestionRow),
      stats: buildQuestionBankStats(db, { examId }),
      summary: {
        submitted: submittedCount,
        correct: correctCount,
        wrong: wrongCount,
        annulled: annulledCount,
        ungraded: ungradedCount,
        accuracyPct: gradedTotal > 0 ? Math.round((correctCount / gradedTotal) * 100) : null,
      },
    });
  });

  router.delete('/questions/:id', (req, res) => {
    const id = Number(req.params.id);
    const existing = db
      .prepare('SELECT id FROM exam_questions WHERE id = ? AND deleted_at IS NULL')
      .get(id);
    if (!existing) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Questão não encontrada.' } });
      return;
    }
    const now = Date.now();
    db.prepare('UPDATE exam_questions SET deleted_at = ?, updated_at = ? WHERE id = ?').run(now, now, id);
    logActivity(db, 'exam_question', id, 'delete', `Questão #${id} movida para a lixeira`);
    res.json({ ok: true });
  });

  // ==================== MODO TREINO: RESPOSTA INTERATIVA ====================

  router.post('/questions/:id/answer', (req, res) => {
    const id = Number(req.params.id);
    const qRow = db
      .prepare(
        `SELECT eq.*, e.name as exam_name, e.exam_board, pf.title as practice_file_title
         FROM exam_questions eq
         LEFT JOIN exams e ON e.id = eq.exam_id
         LEFT JOIN practice_files pf ON pf.id = eq.practice_file_id
         WHERE eq.id = ? AND eq.deleted_at IS NULL`
      )
      .get(id) as Record<string, unknown> | undefined;

    if (!qRow) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Questão não encontrada.' } });
      return;
    }

    const schema = z.object({
      my_answer: z.enum(['A', 'B', 'C', 'D', 'E']),
      time_sec: z.number().int().min(1).max(7200).nullable().optional(),
      is_guess: z.boolean().optional().default(false),
      perceived_difficulty: z.number().int().min(1).max(3).nullable().optional(),
      add_to_errors_on_wrong: z.boolean().optional().default(true),
      record_practice: z.boolean().optional().default(true),
    });

    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION', message: 'Dados inválidos para registrar resposta.' } });
      return;
    }

    const d = parsed.data;
    const now = Date.now();
    const todayIso = computeStudyDay(now, getRollover());

    const official = qRow.official_answer ? String(qRow.official_answer) : null;
    const isAnnulled = Number(qRow.is_annulled ?? 0) === 1;
    const isCorrectNum: number | null =
      isAnnulled || !official ? null : d.my_answer === official ? 1 : 0;

    const prevAttempts = Number(qRow.attempts_count ?? 0);
    const prevWrong = Number(qRow.wrong_count ?? 0);
    const nextAttempts = prevAttempts + 1;
    const nextWrong = prevWrong + (isCorrectNum === 0 ? 1 : 0);

    const prevAvgTime =
      qRow.avg_time_sec !== null && qRow.avg_time_sec !== undefined ? Number(qRow.avg_time_sec) : null;
    const nextAvgTime =
      d.time_sec !== null && d.time_sec !== undefined
        ? prevAvgTime !== null
          ? Number(((prevAvgTime * prevAttempts + d.time_sec) / nextAttempts).toFixed(1))
          : d.time_sec
        : prevAvgTime;

    const adaptive = recomputeAdaptiveDifficulty({
      base_score: Number(qRow.difficulty_score ?? 50),
      base_reasons: safeParseJsonArray<string>(qRow.difficulty_reasons_json),
      difficulty_source: (qRow.difficulty_source ? String(qRow.difficulty_source) : 'estimada') as QuestionDifficultySource,
      difficulty: (qRow.difficulty ? String(qRow.difficulty) : 'media') as QuestionDifficulty,
      attempts_count: nextAttempts,
      wrong_count: nextWrong,
      avg_time_sec: nextAvgTime,
      perceived_difficulty: d.perceived_difficulty ?? null,
      is_guess_count: d.is_guess ? 1 : 0,
    });

    let createdErrorId: number | null = null;
    let createdFragileHitId: number | null = null;
    let practiceLogId: number | null = null;
    let streakUpdated = false;

    db.transaction(() => {
      db.prepare(
        `UPDATE exam_questions
         SET my_answer = ?,
             is_correct = ?,
             is_guess = ?,
             perceived_difficulty = COALESCE(?, perceived_difficulty),
             attempts_count = ?,
             wrong_count = ?,
             avg_time_sec = ?,
             difficulty = ?,
             difficulty_score = ?,
             difficulty_source = ?,
             difficulty_reasons_json = ?,
             updated_at = ?
         WHERE id = ?`
      ).run(
        d.my_answer,
        isCorrectNum,
        d.is_guess ? 1 : 0,
        d.perceived_difficulty ?? null,
        nextAttempts,
        nextWrong,
        nextAvgTime,
        adaptive.difficulty,
        adaptive.difficulty_score,
        adaptive.difficulty_source,
        JSON.stringify(adaptive.reasons),
        now,
        id
      );

      if (isCorrectNum === 0 && d.add_to_errors_on_wrong) {
        const refreshedRow = {
          ...qRow,
          difficulty: adaptive.difficulty,
        };
        createdErrorId = createErrorFromQuestionRow(db, refreshedRow, todayIso, now);
      }

      if (isCorrectNum === 1 && d.is_guess) {
        const area = qRow.area ? String(qRow.area) : 'MT';
        const qNum = qRow.question_number !== null && qRow.question_number !== undefined ? Number(qRow.question_number) : null;
        const examId = qRow.exam_id !== null && qRow.exam_id !== undefined ? Number(qRow.exam_id) : null;
        const syllabusKey = qRow.syllabus_key ? String(qRow.syllabus_key) : null;
        const topicTitle = syllabusKey ? TOPIC_BY_KEY.get(syllabusKey)?.title ?? null : null;

        const existingFragile = db
          .prepare(
            `SELECT id FROM mentor_fragile_hits
             WHERE COALESCE(exam_id, 0) = COALESCE(?, 0)
               AND area = ?
               AND COALESCE(question_number, 0) = COALESCE(?, 0)
               AND deleted_at IS NULL
             LIMIT 1`
          )
          .get(examId, area, qNum) as { id: number } | undefined;

        if (!existingFragile) {
          const fInfo = db
            .prepare(
              `INSERT INTO mentor_fragile_hits
               (exam_id, area, question_number, item_label, confidence, topic, syllabus_key, note, reviewed, created_at, updated_at)
               VALUES (?, ?, ?, ?, 'chute', ?, ?, ?, 0, ?, ?)`
            )
            .run(
              examId,
              area,
              qNum,
              qNum ? `Q.${qNum}` : null,
              topicTitle,
              syllabusKey,
              'Marcada como chute/dúvida no treino do Banco de Questões',
              now,
              now
            );
          createdFragileHitId = Number(fInfo.lastInsertRowid);
        }
      }

      if (d.record_practice) {
        const syllabusKey = qRow.syllabus_key ? String(qRow.syllabus_key) : null;
        const area = qRow.area ? String(qRow.area) : syllabusKey ? TOPIC_BY_KEY.get(syllabusKey)?.area ?? null : null;
        const sourceLabel = qRow.exam_name
          ? String(qRow.exam_name)
          : qRow.practice_file_title
            ? String(qRow.practice_file_title)
            : 'Banco de Questões';
        const correctForPractice = isCorrectNum === 1 ? 1 : 0;
        const pInfo = db
          .prepare(
            `INSERT INTO practice_log
             (date, syllabus_key, area, board, source, source_label, total, correct, blank, time_sec, perceived_difficulty, note, created_at, updated_at)
             VALUES (?, ?, ?, 'ENEM', 'plataforma', ?, 1, ?, 0, ?, ?, ?, ?, ?)`
          )
          .run(
            todayIso,
            syllabusKey,
            area,
            sourceLabel.slice(0, 140),
            correctForPractice,
            d.time_sec ?? null,
            d.perceived_difficulty ? (d.perceived_difficulty === 1 ? 2 : d.perceived_difficulty === 2 ? 3 : 5) : null,
            qRow.question_number ? `Treino Q.${qRow.question_number}` : 'Treino Banco de Questões',
            now,
            now
          );
        practiceLogId = Number(pInfo.lastInsertRowid);

        db.prepare(
          `INSERT INTO question_streak_days (date, count, timer_count, note, created_at, updated_at)
           VALUES (?, 1, 0, NULL, ?, ?)
           ON CONFLICT(date) DO UPDATE SET
             count = question_streak_days.count + 1,
             updated_at = excluded.updated_at`
        ).run(todayIso, now, now);
        streakUpdated = true;
      }

      logActivity(db, 'exam_question', id, 'answer', `Questão #${qRow.question_number ?? id} respondida (${d.my_answer})`);
    })();

    const updatedRow = db
      .prepare(
        `SELECT eq.*, e.name as exam_name, e.exam_board, es.kind as session_kind, ef.original_name as file_name, pf.title as practice_file_title
         FROM exam_questions eq
         LEFT JOIN exams e ON e.id = eq.exam_id
         LEFT JOIN exam_sessions es ON es.id = e.session_id
         LEFT JOIN exam_files ef ON ef.id = eq.file_id
         LEFT JOIN practice_files pf ON pf.id = eq.practice_file_id
         WHERE eq.id = ?`
      )
      .get(id) as Record<string, unknown>;

    const hydrated = hydrateQuestionRow(updatedRow);
    res.json({
      question: hydrated,
      is_correct: isCorrectNum === null ? null : isCorrectNum === 1,
      pedagogical_label: hydrated.pedagogical_label ?? null,
      created_error_id: createdErrorId,
      created_fragile_hit_id: createdFragileHitId,
      practice_log_id: practiceLogId,
      streak_updated: streakUpdated,
    });
  });

  // ==================== ENVIO AO CADERNO DE ERROS & FLASHCARDS ====================

  router.post('/questions/:id/to-errors', (req, res) => {
    const id = Number(req.params.id);
    const qRow = db
      .prepare(
        `SELECT eq.*, pf.title as practice_file_title
         FROM exam_questions eq
         LEFT JOIN practice_files pf ON pf.id = eq.practice_file_id
         WHERE eq.id = ? AND eq.deleted_at IS NULL`
      )
      .get(id) as Record<string, unknown> | undefined;

    if (!qRow) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Questão não encontrada.' } });
      return;
    }

    const now = Date.now();
    const todayIso = computeStudyDay(now, getRollover());
    const errorId = db.transaction(() => {
      const eid = createErrorFromQuestionRow(db, qRow, todayIso, now);
      logActivity(db, 'error', eid, 'create', `Questão #${qRow.question_number ?? id} enviada ao Caderno de Erros`);
      return eid;
    })();

    res.json({ error_id: errorId });
  });

  router.post('/questions/to-errors/bulk', (req, res) => {
    const schema = z.object({
      question_ids: z.array(z.number().int().positive()).min(1).max(100),
    });
    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION', message: 'Selecione entre 1 e 100 questões válidas.' } });
      return;
    }

    const now = Date.now();
    const todayIso = computeStudyDay(now, getRollover());
    const createdIds: number[] = [];

    db.transaction(() => {
      for (const qid of parsed.data.question_ids) {
        const qRow = db
          .prepare(
            `SELECT eq.*, pf.title as practice_file_title
             FROM exam_questions eq
             LEFT JOIN practice_files pf ON pf.id = eq.practice_file_id
             WHERE eq.id = ? AND eq.deleted_at IS NULL`
          )
          .get(qid) as Record<string, unknown> | undefined;
        if (!qRow) continue;
        const eid = createErrorFromQuestionRow(db, qRow, todayIso, now);
        createdIds.push(eid);
      }
      if (createdIds.length > 0) {
        logActivity(db, 'error', null, 'bulk_create', `${createdIds.length} questão(ões) enviadas ao Caderno de Erros`);
      }
    })();

    res.json({ created_count: createdIds.length, error_ids: createdIds });
  });

  router.post('/questions/:id/to-flashcard', (req, res) => {
    const id = Number(req.params.id);
    const qRow = db
      .prepare('SELECT * FROM exam_questions WHERE id = ? AND deleted_at IS NULL')
      .get(id) as Record<string, unknown> | undefined;

    if (!qRow) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Questão não encontrada.' } });
      return;
    }

    const schema = z.object({
      deck_id: z.coerce.number().int().positive().nullable().optional(),
      front: z.string().max(4000).optional(),
      back: z.string().max(4000).optional(),
      explanation: z.string().max(4000).optional(),
    });
    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION', message: 'Dados inválidos para criar flashcard.' } });
      return;
    }

    const bodyData = parsed.data;
    const now = Date.now();
    const todayIso = computeStudyDay(now, getRollover());
    const area = String(qRow.area || 'MT');
    const areaMeta = getExamBlockMeta(area);
    const syllabusKey = qRow.syllabus_key ? String(qRow.syllabus_key) : null;

    let deckId: number | null = bodyData.deck_id ?? null;
    if (deckId) {
      const valid = db.prepare('SELECT id FROM flashcard_decks WHERE id = ? AND deleted_at IS NULL').get(deckId);
      if (!valid) deckId = null;
    }

    if (!deckId) {
      const existingDeck = db
        .prepare(
          `SELECT id FROM flashcard_decks
           WHERE deleted_at IS NULL AND area = ? AND title LIKE 'Banco de Questões%'
           ORDER BY id ASC LIMIT 1`
        )
        .get(area) as { id: number } | undefined;
      if (existingDeck) {
        deckId = existingDeck.id;
      } else {
        const dInfo = db
          .prepare(
            `INSERT INTO flashcard_decks (title, description, area, board, syllabus_key, color, created_at, updated_at)
             VALUES (?, ?, ?, 'ENEM', ?, ?, ?, ?)`
          )
          .run(
            `Banco de Questões · ${areaMeta.short}`,
            `Flashcards criados a partir de questões transcritas (${areaMeta.name}).`,
            area,
            syllabusKey,
            areaMeta.color,
            now,
            now
          );
        deckId = Number(dInfo.lastInsertRowid);
      }
    }

    const alts = safeParseJsonArray<QuestionAlternative>(qRow.alternatives_json);
    const qNumLabel = qRow.question_number ? `Q.${qRow.question_number} · ` : '';
    const front =
      String(bodyData.front || '').trim() ||
      `${qNumLabel}${String(qRow.statement || '').slice(0, 700)}`;

    const officialLetter = qRow.official_answer ? String(qRow.official_answer) : null;
    const officialAlt = officialLetter ? alts.find((a) => a.letter === officialLetter) : undefined;
    const topicTitle = syllabusKey ? TOPIC_BY_KEY.get(syllabusKey)?.title : null;
    const userExp = String(bodyData.explanation || '').trim();
    const baseAnswer = officialLetter
      ? `Gabarito: ${officialLetter}${officialAlt ? ` — ${officialAlt.text}` : ''}`
      : topicTitle
        ? `Tópico: ${topicTitle}`
        : 'Confira o raciocínio e as alternativas no Banco de Questões.';
    const defaultBack = [baseAnswer, userExp, topicTitle && officialLetter ? `Tópico: ${topicTitle}` : null]
      .filter(Boolean)
      .join('\n\n');
    const back = String(bodyData.back || '').trim() || defaultBack;

    const info = db
      .prepare(
        `INSERT INTO flashcards
         (deck_id, front, back, syllabus_key, source_error_id, ease_factor, interval_days, repetitions, lapses, next_review_date, suspended, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 2.5, 0, 0, 0, ?, 0, ?, ?)`
      )
      .run(
        deckId,
        front,
        back,
        syllabusKey,
        qRow.error_id ? Number(qRow.error_id) : null,
        todayIso,
        now,
        now
      );

    const cardId = Number(info.lastInsertRowid);
    logActivity(db, 'flashcard', cardId, 'create', `Flashcard criado da questão #${qRow.question_number ?? id}`);
    res.status(201).json({ flashcard_id: cardId, deck_id: deckId });
  });
}
