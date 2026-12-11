import { z } from 'zod';
import { logActivity } from '../schema.ts';
import { getSettingValue } from '../backup.ts';
import type { AppRouterLike, BackendPlatform, DbLike } from '../types.ts';
import {
  ALL_EXAM_AREA_CODES,
  addDaysISO,
  computeStudyDay,
  getExamBlockMeta,
} from '../../rules.ts';
import { ALL_SYLLABUS_TOPICS } from '../../syllabusData.ts';
import {
  buildCorrectionSummary,
  buildProtocol,
  computeGlobalPriorities,
  computeMentorLevel,
  computeRetestDates,
} from '../../mentor.ts';
import type {
  ErrorFile,
  ErrorNote,
  Exam,
  ExamArea,
  ExamBlock,
  ExamBoard,
  ExamCorrection,
  ExamDiscursiveItem,
  GabaritoAnswer,
  MentorCorrectionCandidateItem,
  MentorCorrectionDetailPayload,
  MentorCorrectionSummary,
  MentorFragileHit,
  MentorHitCandidateItem,
  MentorOverviewPayload,
  MentorPendingExamCard,
  MentorReason,
  MentorRetest,
  MentorRule,
  MentorTopicProtocolPayload,
} from '../../types.ts';

const TOPIC_BY_KEY = new Map(ALL_SYLLABUS_TOPICS.map((t) => [t.key, t]));

function parseJsonSafe<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function normalizeTextForRule(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

function deriveBoardFromAreaAndExam(
  area: string,
  explicitBoard?: string | null,
  examBoard?: string | null
): ExamBoard {
  if (explicitBoard === 'ENEM' || explicitBoard === 'UNIRV' || explicitBoard === 'UFG' || explicitBoard === 'FUVEST') {
    return explicitBoard;
  }
  if (examBoard === 'ENEM' || examBoard === 'UNIRV' || examBoard === 'UFG' || examBoard === 'FUVEST') {
    return examBoard;
  }
  if (area.startsWith('UNIRV_')) return 'UNIRV';
  if (area.startsWith('UFG_')) return 'UFG';
  if (area.startsWith('FUVEST_')) return 'FUVEST';
  return 'ENEM';
}

function parseAnswersSafe(raw: string | null | undefined): Record<string, GabaritoAnswer> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, GabaritoAnswer>) : {};
  } catch {
    return {};
  }
}

function formatQuestionItemLabel(qNum: number, letter?: string): string {
  const padded = String(qNum).padStart(2, '0');
  return letter ? `Q.${padded}${letter.toLowerCase()}` : `Q.${padded}`;
}

function matchesErrorToCandidate(
  err: ErrorNote,
  area: string,
  qNum: number,
  letter: string,
  subitem?: string
): boolean {
  if (err.area !== area) return false;
  if (subitem) {
    return (
      err.question_number === qNum &&
      (err.topic.includes(`(${subitem})`) || err.topic.toLowerCase().includes(`q.${String(qNum).padStart(2, '0')}(${subitem.toLowerCase()})`))
    );
  }
  if (letter) {
    const labelA = `Q.${qNum}${letter}`.toLowerCase();
    const labelB = `Q.${String(qNum).padStart(2, '0')}${letter}`.toLowerCase();
    const lowTopic = (err.topic || '').toLowerCase();
    const lowNote = (err.question_note || '').toLowerCase();
    return lowTopic.includes(labelA) || lowTopic.includes(labelB) || lowNote.includes(labelA) || lowNote.includes(labelB);
  }
  if (err.question_number === qNum) return true;
  const m = (err.topic || '').match(/Q\.?(\d+)([A-D]?)/i);
  if (m && Number(m[1]) === qNum && !m[2]) return true;
  return false;
}

export function registerMentorRoutes(router: AppRouterLike, db: DbLike, _platform: BackendPlatform) {
  const hydrateErrorRow = (
    row: Record<string, unknown>,
    rolloverHour: number,
    filesMap?: Map<number, ErrorFile[]>
  ): ErrorNote => {
    const id = Number(row.id);
    const area = String(row.area || 'MT') as ExamArea;
    const board = deriveBoardFromAreaAndExam(
      area,
      row.board ? String(row.board) : null,
      row.exam_board ? String(row.exam_board) : null
    );
    const fallbackDate = computeStudyDay(Number(row.created_at || Date.now()), rolloverHour);
    const errorDate = row.error_date ? String(row.error_date) : row.exam_date ? String(row.exam_date) : fallbackDate;
    const files =
      filesMap?.get(id) ??
      (db.prepare('SELECT * FROM error_files WHERE error_id = ? ORDER BY id ASC').all(id) as ErrorFile[]);
    return {
      ...(row as unknown as ErrorNote),
      id,
      area,
      board,
      error_date: errorDate,
      resolved: Number(row.resolved ?? 0),
      triage_status: (row.triage_status
        ? String(row.triage_status)
        : Number(row.resolved ?? 0) === 1
          ? 'resolved'
          : 'pending') as ErrorNote['triage_status'],
      is_careless_easy: Number(row.is_careless_easy ?? 0),
      solve_time_sec:
        row.solve_time_sec !== null && row.solve_time_sec !== undefined ? Number(row.solve_time_sec) : null,
      question_number:
        row.question_number !== null && row.question_number !== undefined ? Number(row.question_number) : null,
      syllabus_key: row.syllabus_key ? String(row.syllabus_key) : null,
      action_plan: row.action_plan ? String(row.action_plan) : null,
      sub_reason: row.sub_reason ? String(row.sub_reason) : null,
      redo_result: (row.redo_result ? String(row.redo_result) : null) as ErrorNote['redo_result'],
      correction_id:
        row.correction_id !== null && row.correction_id !== undefined ? Number(row.correction_id) : null,
      mentor_level:
        row.mentor_level !== null && row.mentor_level !== undefined ? Number(row.mentor_level) : null,
      why_wrong: row.why_wrong ? String(row.why_wrong) : null,
      key_insight: row.key_insight ? String(row.key_insight) : null,
      files,
    };
  };

  const loadAllFilesMap = (): Map<number, ErrorFile[]> => {
    const allFiles = db.prepare('SELECT * FROM error_files ORDER BY id ASC').all() as ErrorFile[];
    const map = new Map<number, ErrorFile[]>();
    for (const f of allFiles) {
      const list = map.get(f.error_id) ?? [];
      list.push(f);
      map.set(f.error_id, list);
    }
    return map;
  };

  const loadAllErrors = (filesMap?: Map<number, ErrorFile[]>): ErrorNote[] => {
    const rollover = getSettingValue(db, 'rolloverHour', 5);
    const rows = db
      .prepare(
        `SELECT e.*, s.name as subject_name,
                ex.name as exam_name, ex.date as exam_date, ex.exam_board as exam_board,
                es.kind as session_kind
         FROM errors e
         LEFT JOIN subjects s ON s.id = e.subject_id
         LEFT JOIN exams ex ON ex.id = e.exam_id
         LEFT JOIN exam_sessions es ON es.id = ex.session_id
         WHERE e.deleted_at IS NULL
         ORDER BY e.created_at DESC, e.id DESC`
      )
      .all() as Array<Record<string, unknown>>;
    const resolvedMap = filesMap ?? loadAllFilesMap();
    return rows.map((r) => hydrateErrorRow(r, rollover, resolvedMap));
  };

  const hydrateCorrectionRow = (row: Record<string, unknown>): ExamCorrection => ({
    id: Number(row.id),
    exam_id: Number(row.exam_id),
    status: (String(row.status) === 'done' ? 'done' : 'in_progress'),
    current_step: Number(row.current_step ?? 0),
    checklist_json: row.checklist_json ? String(row.checklist_json) : null,
    summary_json: row.summary_json ? String(row.summary_json) : null,
    goals_json: row.goals_json ? String(row.goals_json) : null,
    checklist: parseJsonSafe<Record<string, boolean>>(row.checklist_json as string | null, {}),
    summary: parseJsonSafe<MentorCorrectionSummary | null>(row.summary_json as string | null, null),
    goals: parseJsonSafe<string[]>(row.goals_json as string | null, []),
    started_at: Number(row.started_at ?? 0),
    finished_at: row.finished_at !== null && row.finished_at !== undefined ? Number(row.finished_at) : null,
    deleted_at: row.deleted_at !== null && row.deleted_at !== undefined ? Number(row.deleted_at) : null,
    created_at: Number(row.created_at ?? 0),
    updated_at: Number(row.updated_at ?? 0),
  });

  const hydrateRetestRows = (
    rows: Array<Record<string, unknown>>,
    filesMap?: Map<number, ErrorFile[]>
  ): MentorRetest[] => {
    const resolvedFilesMap = filesMap ?? loadAllFilesMap();
    return rows.map((r) => {
      const errorId = Number(r.error_id);
      return {
        id: Number(r.id),
        error_id: errorId,
        step: Number(r.step),
        due_date: String(r.due_date),
        status: (String(r.status || 'pending') as MentorRetest['status']),
        result: (r.result ? String(r.result) : null) as MentorRetest['result'],
        time_sec: r.time_sec !== null && r.time_sec !== undefined ? Number(r.time_sec) : null,
        note: r.note ? String(r.note) : null,
        done_at: r.done_at !== null && r.done_at !== undefined ? Number(r.done_at) : null,
        created_at: Number(r.created_at ?? 0),
        updated_at: Number(r.updated_at ?? 0),
        error_topic: r.error_topic ? String(r.error_topic) : undefined,
        error_origin: r.error_origin ? String(r.error_origin) : (r.exam_name ? String(r.exam_name) : undefined),
        error_area: r.error_area ? (String(r.error_area) as ExamArea) : undefined,
        error_board: r.error_board ? (String(r.error_board) as ExamBoard) : undefined,
        error_reason: r.error_reason ? (String(r.error_reason) as MentorReason) : undefined,
        error_sub_reason: r.error_sub_reason ? String(r.error_sub_reason) : null,
        error_question_number:
          r.error_question_number !== null && r.error_question_number !== undefined
            ? Number(r.error_question_number)
            : null,
        error_syllabus_key: r.error_syllabus_key ? String(r.error_syllabus_key) : null,
        error_mentor_level:
          r.error_mentor_level !== null && r.error_mentor_level !== undefined
            ? Number(r.error_mentor_level)
            : null,
        error_why_wrong: r.error_why_wrong ? String(r.error_why_wrong) : null,
        error_key_insight: r.error_key_insight ? String(r.error_key_insight) : null,
        error_resolved: r.error_resolved !== null && r.error_resolved !== undefined ? Number(r.error_resolved) : 0,
        error_files: resolvedFilesMap.get(errorId) ?? [],
      };
    });
  };

  const hydrateHydratedRetestList = (whereClause = '', params: unknown[] = []): MentorRetest[] => {
    const rows = db
      .prepare(
        `SELECT mr.*,
                e.topic as error_topic,
                e.origin as error_origin,
                e.area as error_area,
                e.board as error_board,
                e.reason as error_reason,
                e.sub_reason as error_sub_reason,
                e.question_number as error_question_number,
                e.syllabus_key as error_syllabus_key,
                e.mentor_level as error_mentor_level,
                e.why_wrong as error_why_wrong,
                e.key_insight as error_key_insight,
                e.resolved as error_resolved,
                ex.name as exam_name
         FROM mentor_retests mr
         JOIN errors e ON e.id = mr.error_id AND e.deleted_at IS NULL
         LEFT JOIN exams ex ON ex.id = e.exam_id
         ${whereClause}
         ORDER BY mr.due_date ASC, mr.step ASC, mr.id ASC`
      )
      .all(...params) as Array<Record<string, unknown>>;
    return hydrateRetestRows(rows);
  };

  const hydrateExamForMentor = (examId: number): Exam | null => {
    const row = db
      .prepare(
        `SELECT e.*, es.name as session_name, es.kind as session_kind
         FROM exams e
         JOIN exam_sessions es ON es.id = e.session_id
         WHERE e.id = ? AND e.deleted_at IS NULL`
      )
      .get(examId) as Record<string, unknown> | undefined;
    if (!row) return null;

    const rawBlocks = db
      .prepare('SELECT * FROM exam_blocks WHERE exam_id = ? ORDER BY COALESCE(start_question, id) ASC, id ASC')
      .all(examId) as ExamBlock[];
    const blocks = rawBlocks.map((b) => ({
      ...b,
      annulled: b.annulled ?? 0,
      answers: parseAnswersSafe(b.answers_json),
    }));
    const discursiveItems = db
      .prepare(
        "SELECT * FROM exam_discursive_items WHERE exam_id = ? ORDER BY area ASC, question_number ASC, COALESCE(subitem, '') ASC, id ASC"
      )
      .all(examId) as ExamDiscursiveItem[];
    const splits = db.prepare('SELECT * FROM exam_splits WHERE exam_id = ? ORDER BY at_sec ASC').all(examId);
    const files = db.prepare('SELECT * FROM exam_files WHERE exam_id = ? ORDER BY id ASC').all(examId);

    const totalCorrect = blocks.reduce((a, b) => a + b.correct, 0);
    const totalQuestions = blocks.reduce((a, b) => a + b.questions, 0);
    const totalAnnulled = blocks.reduce((a, b) => a + (b.annulled ?? 0), 0);
    const effectiveQuestions = Math.max(0, totalQuestions - totalAnnulled);
    const percent = effectiveQuestions > 0 ? Math.round((totalCorrect / effectiveQuestions) * 100) : 0;

    return {
      ...(row as unknown as Exam),
      blocks,
      discursive_items: discursiveItems,
      splits: splits as Exam['splits'],
      files: files as Exam['files'],
      total_correct: totalCorrect,
      total_questions: totalQuestions,
      total_annulled: totalAnnulled,
      effective_questions: effectiveQuestions,
      percent,
    };
  };

  const buildCandidatesForExam = (
    exam: Exam,
    examErrors: ErrorNote[],
    fragileHits: MentorFragileHit[]
  ): {
    wrongItems: MentorCorrectionCandidateItem[];
    correctHits: MentorHitCandidateItem[];
  } => {
    const matchedErrorIds = new Set<number>();
    const wrongItems: MentorCorrectionCandidateItem[] = [];
    const correctHits: MentorHitCandidateItem[] = [];

    for (const blk of exam.blocks || []) {
      const answers = blk.answers ?? parseAnswersSafe(blk.answers_json);
      const sortedEntries = Object.entries(answers).sort(([a], [b]) => {
        const ma = a.match(/^(\d+)([A-D]?)$/i);
        const mb = b.match(/^(\d+)([A-D]?)$/i);
        const na = ma ? Number(ma[1]) : 9999;
        const nb = mb ? Number(mb[1]) : 9999;
        if (na !== nb) return na - nb;
        return a.localeCompare(b);
      });

      for (const [rawKey, entry] of sortedEntries) {
        if (!entry) continue;
        const m = rawKey.match(/^(\d+)([A-D]?)$/i);
        if (!m) continue;
        const qNum = Number(m[1]);
        const letter = m[2] ? m[2].toUpperCase() : '';
        const itemLabel = formatQuestionItemLabel(qNum, letter);

        if (entry.status === 'wrong') {
          const match = examErrors.find(
            (er) => !matchedErrorIds.has(er.id) && matchesErrorToCandidate(er, blk.area, qNum, letter)
          );
          if (match) matchedErrorIds.add(match.id);
          wrongItems.push({
            key: `gabarito:${blk.area}:${qNum}${letter}`,
            kind: 'gabarito',
            area: blk.area,
            question_number: qNum,
            item_label: itemLabel,
            choice: entry.choice,
            error: match ?? null,
          });
        } else if (entry.status === 'correct') {
          const hit = fragileHits.find(
            (fh) =>
              !fh.deleted_at &&
              fh.area === blk.area &&
              fh.question_number === qNum &&
              (!letter || (fh.item_label || '').toLowerCase() === itemLabel.toLowerCase())
          );
          const confidence: MentorHitCandidateItem['confidence'] = hit
            ? hit.confidence
            : entry.confidence === 'duvida' || entry.confidence === 'chute'
              ? entry.confidence
              : 'certeza';
          correctHits.push({
            key: `hit:${blk.area}:${qNum}${letter}`,
            area: blk.area,
            question_number: qNum,
            item_label: itemLabel,
            choice: entry.choice,
            confidence,
            fragileHit: hit ?? null,
          });
        }
      }
    }

    for (const item of exam.discursive_items || []) {
      if (item.points === null || item.points === undefined) continue;
      const maxPts = Number(item.max_points ?? 5);
      if (Number(item.points) >= maxPts - 1e-6) continue;
      const sub = item.subitem ? String(item.subitem).trim() : '';
      const itemLabel = sub
        ? `Q.${String(item.question_number).padStart(2, '0')}(${sub})`
        : `Q.${String(item.question_number).padStart(2, '0')}`;
      const match = examErrors.find(
        (er) => !matchedErrorIds.has(er.id) && matchesErrorToCandidate(er, item.area, item.question_number, '', sub)
      );
      if (match) matchedErrorIds.add(match.id);
      wrongItems.push({
        key: `discursive:${item.area}:${item.question_number}:${sub}`,
        kind: 'discursive',
        area: item.area as ExamArea,
        question_number: item.question_number,
        item_label: itemLabel,
        points: Number(item.points),
        max_points: maxPts,
        discount_reason: item.discount_reason ?? null,
        error: match ?? null,
      });
    }

    for (const er of examErrors) {
      if (matchedErrorIds.has(er.id)) continue;
      wrongItems.push({
        key: `error:${er.id}`,
        kind: 'error_only',
        area: er.area,
        question_number: er.question_number ?? 0,
        item_label: er.question_number ? formatQuestionItemLabel(er.question_number) : er.topic,
        error: er,
      });
    }

    return { wrongItems, correctHits };
  };

  // ==================== GET /mentor/overview ====================
  router.get('/mentor/overview', (_req, res) => {
    const now = Date.now();
    const rollover = getSettingValue(db, 'rolloverHour', 5);
    const todayIso = computeStudyDay(now, rollover);

    const filesMap = loadAllFilesMap();
    const allErrors = loadAllErrors(filesMap);
    const allRetestRows = db
      .prepare(
        `SELECT mr.*,
                e.topic as error_topic,
                e.origin as error_origin,
                e.area as error_area,
                e.board as error_board,
                e.reason as error_reason,
                e.sub_reason as error_sub_reason,
                e.question_number as error_question_number,
                e.syllabus_key as error_syllabus_key,
                e.mentor_level as error_mentor_level,
                e.why_wrong as error_why_wrong,
                e.key_insight as error_key_insight,
                e.resolved as error_resolved,
                ex.name as exam_name
         FROM mentor_retests mr
         JOIN errors e ON e.id = mr.error_id AND e.deleted_at IS NULL
         LEFT JOIN exams ex ON ex.id = e.exam_id
         ORDER BY mr.due_date ASC, mr.step ASC, mr.id ASC`
      )
      .all() as Array<Record<string, unknown>>;
    const allRetests = hydrateRetestRows(allRetestRows, filesMap);

    const pendingRetests = allRetests.filter((rt) => rt.status === 'pending');
    const retestsOverdue = pendingRetests.filter((rt) => rt.due_date < todayIso);
    const retestsToday = pendingRetests.filter((rt) => rt.due_date === todayIso);
    const retestsUpcoming = pendingRetests.filter((rt) => rt.due_date > todayIso).slice(0, 20);

    const activeRules = db
      .prepare('SELECT * FROM mentor_rules WHERE deleted_at IS NULL AND active = 1 ORDER BY times_reinforced DESC, updated_at DESC')
      .all() as MentorRule[];
    const unreviewedFragileRow = db
      .prepare('SELECT COUNT(*) as cnt FROM mentor_fragile_hits WHERE deleted_at IS NULL AND reviewed = 0')
      .get() as { cnt: number };

    // Build pending corrections in memory cleanly (zero N+1)
    const doneExams = db
      .prepare(
        `SELECT ex.id, ex.name, ex.date, ex.exam_board, es.kind as session_kind
         FROM exams ex
         JOIN exam_sessions es ON es.id = ex.session_id AND es.deleted_at IS NULL
         WHERE ex.deleted_at IS NULL AND ex.status = 'done'
         ORDER BY ex.date DESC, ex.id DESC`
      )
      .all() as Array<{
      id: number;
      name: string;
      date: string;
      exam_board: ExamBoard;
      session_kind: string;
    }>;

    const allBlocks = db
      .prepare('SELECT exam_id, area, answers_json FROM exam_blocks')
      .all() as Array<{ exam_id: number; area: ExamArea; answers_json: string | null }>;
    const blocksByExam = new Map<number, Array<{ exam_id: number; area: ExamArea; answers_json: string | null }>>();
    for (const blk of allBlocks) {
      const list = blocksByExam.get(blk.exam_id) ?? [];
      list.push(blk);
      blocksByExam.set(blk.exam_id, list);
    }

    const allDiscursive = db
      .prepare('SELECT exam_id, area, question_number, subitem, points, max_points FROM exam_discursive_items')
      .all() as Array<{
      exam_id: number;
      area: ExamArea;
      question_number: number;
      subitem: string | null;
      points: number | null;
      max_points: number | null;
    }>;
    const discByExam = new Map<number, typeof allDiscursive>();
    for (const item of allDiscursive) {
      const list = discByExam.get(item.exam_id) ?? [];
      list.push(item);
      discByExam.set(item.exam_id, list);
    }

    const correctionRows = db
      .prepare('SELECT * FROM exam_corrections WHERE deleted_at IS NULL')
      .all() as Array<Record<string, unknown>>;
    const corrByExam = new Map<number, ExamCorrection>();
    for (const cr of correctionRows) {
      corrByExam.set(Number(cr.exam_id), hydrateCorrectionRow(cr));
    }

    const errorsByExam = new Map<number, ErrorNote[]>();
    for (const err of allErrors) {
      if (!err.exam_id) continue;
      const list = errorsByExam.get(err.exam_id) ?? [];
      list.push(err);
      errorsByExam.set(err.exam_id, list);
    }

    const pendingCorrections: MentorPendingExamCard[] = [];
    for (const ex of doneExams) {
      const corr = corrByExam.get(ex.id) ?? null;
      if (corr && corr.status === 'done') continue;

      const exErrors = errorsByExam.get(ex.id) ?? [];
      const exBlocks = blocksByExam.get(ex.id) ?? [];
      const exDisc = discByExam.get(ex.id) ?? [];
      const matchedIds = new Set<number>();
      let wrongCount = 0;
      let diagnosedCount = 0;

      for (const blk of exBlocks) {
        const answers = parseAnswersSafe(blk.answers_json);
        for (const [rawKey, entry] of Object.entries(answers)) {
          if (!entry || entry.status !== 'wrong') continue;
          const m = rawKey.match(/^(\d+)([A-D]?)$/i);
          if (!m) continue;
          const qNum = Number(m[1]);
          const letter = m[2] ? m[2].toUpperCase() : '';
          wrongCount += 1;
          const match = exErrors.find(
            (er) => !matchedIds.has(er.id) && matchesErrorToCandidate(er, blk.area, qNum, letter)
          );
          if (match) {
            matchedIds.add(match.id);
            if (match.sub_reason || (corr && match.correction_id === corr.id)) {
              diagnosedCount += 1;
            }
          }
        }
      }

      for (const item of exDisc) {
        if (item.points === null || item.points === undefined) continue;
        const maxPts = Number(item.max_points ?? 5);
        if (Number(item.points) >= maxPts - 1e-6) continue;
        wrongCount += 1;
        const sub = item.subitem ? String(item.subitem).trim() : '';
        const match = exErrors.find(
          (er) => !matchedIds.has(er.id) && matchesErrorToCandidate(er, item.area, item.question_number, '', sub)
        );
        if (match) {
          matchedIds.add(match.id);
          if (match.sub_reason || (corr && match.correction_id === corr.id)) {
            diagnosedCount += 1;
          }
        }
      }

      for (const er of exErrors) {
        if (matchedIds.has(er.id)) continue;
        wrongCount += 1;
        if (er.sub_reason || (corr && er.correction_id === corr.id)) {
          diagnosedCount += 1;
        }
      }

      if (wrongCount === 0) continue;

      pendingCorrections.push({
        exam_id: ex.id,
        exam_name: ex.name,
        exam_date: ex.date,
        exam_board: ex.exam_board,
        session_kind: ex.session_kind,
        wrong_count: wrongCount,
        diagnosed_count: diagnosedCount,
        correction_id: corr?.id ?? null,
        correction_status: corr ? 'in_progress' : 'not_started',
        current_step: corr?.current_step ?? 0,
      });
    }

    const globalPriorities = computeGlobalPriorities(allErrors, allRetests, ALL_SYLLABUS_TOPICS, 5);
    const activeErrorsCount = allErrors.filter((e) => Number(e.resolved ?? 0) === 0).length;

    const payload: MentorOverviewPayload = {
      todayIso,
      pendingCorrections,
      retestsToday,
      retestsOverdue,
      retestsUpcoming,
      activeRulesCount: activeRules.length,
      topRule: activeRules[0] ?? null,
      unreviewedFragileCount: Number(unreviewedFragileRow?.cnt ?? 0),
      globalPriorities,
      activeErrorsCount,
    };
    res.json(payload);
  });

  // ==================== GET /mentor/corrections/:examId ====================
  router.get('/mentor/corrections/:examId', (req, res) => {
    const examId = Number(req.params.examId);
    const exam = hydrateExamForMentor(examId);
    if (!exam) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Prova ou simulado não encontrado.' } });
      return;
    }

    let corrRow = db
      .prepare('SELECT * FROM exam_corrections WHERE exam_id = ? AND deleted_at IS NULL')
      .get(examId) as Record<string, unknown> | undefined;

    if (!corrRow) {
      const now = Date.now();
      const info = db
        .prepare(
          `INSERT INTO exam_corrections (
            exam_id, status, current_step, checklist_json, summary_json, goals_json,
            started_at, finished_at, deleted_at, created_at, updated_at
          ) VALUES (?, 'in_progress', 0, '{}', NULL, '[]', ?, NULL, NULL, ?, ?)`
        )
        .run(examId, now, now, now);
      corrRow = db.prepare('SELECT * FROM exam_corrections WHERE id = ?').get(Number(info.lastInsertRowid)) as Record<
        string,
        unknown
      >;
    }

    const correction = hydrateCorrectionRow(corrRow);
    const rollover = getSettingValue(db, 'rolloverHour', 5);
    const filesMap = loadAllFilesMap();
    const examErrorRows = db
      .prepare(
        `SELECT e.*, s.name as subject_name,
                ex.name as exam_name, ex.date as exam_date, ex.exam_board as exam_board,
                es.kind as session_kind
         FROM errors e
         LEFT JOIN subjects s ON s.id = e.subject_id
         LEFT JOIN exams ex ON ex.id = e.exam_id
         LEFT JOIN exam_sessions es ON es.id = ex.session_id
         WHERE e.deleted_at IS NULL AND e.exam_id = ?
         ORDER BY e.area ASC, COALESCE(e.question_number, 9999) ASC, e.id ASC`
      )
      .all(examId) as Array<Record<string, unknown>>;
    const examErrors = examErrorRows.map((r) => hydrateErrorRow(r, rollover, filesMap));

    const fragileHits = db
      .prepare('SELECT * FROM mentor_fragile_hits WHERE exam_id = ? AND deleted_at IS NULL ORDER BY area ASC, COALESCE(question_number, 9999) ASC, id ASC')
      .all(examId) as MentorFragileHit[];

    const { wrongItems, correctHits } = buildCandidatesForExam(exam, examErrors, fragileHits);
    const errorIds = examErrors.map((e) => e.id);
    const retests =
      errorIds.length > 0
        ? hydrateHydratedRetestList(`WHERE mr.error_id IN (${errorIds.map(() => '?').join(',')})`, errorIds)
        : [];
    const rulesCreated =
      errorIds.length > 0
        ? (db
            .prepare(
              `SELECT * FROM mentor_rules WHERE deleted_at IS NULL AND source_error_id IN (${errorIds.map(() => '?').join(',')}) ORDER BY times_reinforced DESC, id DESC`
            )
            .all(...errorIds) as MentorRule[])
        : [];

    const diagnosedCount = wrongItems.filter((w) => Boolean(w.error && (w.error.sub_reason || w.error.correction_id === correction.id))).length;
    const payload: MentorCorrectionDetailPayload = {
      exam,
      correction,
      wrongItems,
      correctHits,
      fragileHits,
      retests,
      rulesCreated,
      totalWrongCount: wrongItems.length,
      diagnosedCount,
      estimatedMinutes: Math.max(5, wrongItems.length * 3),
    };
    res.json(payload);
  });

  // ==================== PATCH /mentor/corrections/:id ====================
  router.patch('/mentor/corrections/:id', (req, res) => {
    const id = Number(req.params.id);
    const existing = db
      .prepare('SELECT * FROM exam_corrections WHERE id = ? AND deleted_at IS NULL')
      .get(id) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Sessão de correção não encontrada.' } });
      return;
    }

    const schema = z.object({
      current_step: z.coerce.number().int().min(0).max(5).optional(),
      checklist: z.record(z.string(), z.boolean()).optional(),
      checklist_json: z.string().max(4000).nullable().optional(),
      goals: z.array(z.string().trim().max(300)).max(10).optional(),
      goals_json: z.string().max(4000).nullable().optional(),
    });
    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION', message: 'Dados da correção inválidos.' } });
      return;
    }

    const d = parsed.data;
    const now = Date.now();
    const nextChecklistJson =
      d.checklist !== undefined ? JSON.stringify(d.checklist) : d.checklist_json !== undefined ? d.checklist_json : null;
    const nextGoalsJson =
      d.goals !== undefined ? JSON.stringify(d.goals) : d.goals_json !== undefined ? d.goals_json : null;

    db.prepare(
      `UPDATE exam_corrections SET
        current_step = COALESCE(?, current_step),
        checklist_json = CASE WHEN ? = 1 THEN ? ELSE checklist_json END,
        goals_json = CASE WHEN ? = 1 THEN ? ELSE goals_json END,
        updated_at = ?
       WHERE id = ?`
    ).run(
      d.current_step ?? null,
      d.checklist !== undefined || d.checklist_json !== undefined ? 1 : 0,
      nextChecklistJson,
      d.goals !== undefined || d.goals_json !== undefined ? 1 : 0,
      nextGoalsJson,
      now,
      id
    );

    const updated = db.prepare('SELECT * FROM exam_corrections WHERE id = ?').get(id) as Record<string, unknown>;
    res.json(hydrateCorrectionRow(updated));
  });

  // ==================== POST /mentor/corrections/:id/items ====================
  router.post('/mentor/corrections/:id/items', (req, res) => {
    const corrId = Number(req.params.id);
    const corr = db
      .prepare('SELECT * FROM exam_corrections WHERE id = ? AND deleted_at IS NULL')
      .get(corrId) as { id: number; exam_id: number } | undefined;
    if (!corr) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Sessão de correção não encontrada.' } });
      return;
    }

    const examRow = db
      .prepare('SELECT id, name, date, exam_board FROM exams WHERE id = ? AND deleted_at IS NULL')
      .get(corr.exam_id) as { id: number; name: string; date: string; exam_board: ExamBoard } | undefined;
    if (!examRow) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Prova vinculada não encontrada.' } });
      return;
    }

    const areaEnum = z.enum(ALL_EXAM_AREA_CODES as [ExamArea, ...ExamArea[]]);
    const itemSchema = z.object({
      error_id: z.coerce.number().int().positive().nullable().optional(),
      area: areaEnum,
      question_number: z.coerce.number().int().min(0).max(300).nullable().optional(),
      item_label: z.string().max(40).nullable().optional(),
      topic: z.string().trim().min(1).max(200),
      syllabus_key: z.string().max(160).nullable().optional(),
      reason: z.enum(['desatencao', 'lacuna', 'interpretacao', 'tempo']),
      sub_reason: z.string().max(80).nullable().optional(),
      redo_result: z.enum(['acertei_sozinho', 'acertei_com_dica', 'nao_consegui']).nullable().optional(),
      why_wrong: z.string().max(2000).nullable().optional(),
      key_insight: z.string().max(2000).nullable().optional(),
      question_note: z.string().max(2000).nullable().optional(),
      action_plan: z.string().max(2000).nullable().optional(),
      solve_time_sec: z.coerce.number().int().min(0).max(7200).nullable().optional(),
      is_careless_easy: z.union([z.boolean(), z.number().int().min(0).max(1)]).optional(),
    });
    const schema = z.object({
      items: z.array(itemSchema).min(1).max(180),
    });
    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        error: { code: 'VALIDATION', message: parsed.error.issues[0]?.message || 'Itens de diagnóstico inválidos.' },
      });
      return;
    }

    const now = Date.now();
    const rollover = getSettingValue(db, 'rolloverHour', 5);
    const todayIso = computeStudyDay(now, rollover);
    const filesMap = loadAllFilesMap();
    const allErrorsSnapshot = loadAllErrors(filesMap);
    const allRetests = hydrateHydratedRetestList();
    const examErrors = allErrorsSnapshot.filter((e) => e.exam_id === examRow.id);

    const savedIds: number[] = [];

    const tx = db.transaction(() => {
      const insertStmt = db.prepare(
        `INSERT INTO errors (
          origin, exam_id, board, area, subject_id, topic, question_number, syllabus_key,
          reason, sub_reason, redo_result, correction_id, mentor_level, why_wrong, key_insight,
          question_note, action_plan, resolution, error_date, resolved,
          triage_status, is_careless_easy, solve_time_sec,
          reviewed, next_review_date, review_interval_days, created_at, updated_at
        ) VALUES (?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, 0, 'actionable', ?, ?, 0, ?, 1, ?, ?)`
      );
      const updateStmt = db.prepare(
        `UPDATE errors SET
          area = ?,
          board = ?,
          topic = ?,
          question_number = ?,
          syllabus_key = ?,
          reason = ?,
          sub_reason = ?,
          redo_result = ?,
          correction_id = ?,
          mentor_level = ?,
          why_wrong = ?,
          key_insight = ?,
          question_note = COALESCE(?, question_note),
          action_plan = ?,
          triage_status = 'actionable',
          is_careless_easy = ?,
          solve_time_sec = COALESCE(?, solve_time_sec),
          updated_at = ?
         WHERE id = ? AND deleted_at IS NULL`
      );

      for (const item of parsed.data.items) {
        const sylKey = item.syllabus_key?.trim() || null;
        const board = deriveBoardFromAreaAndExam(item.area, null, examRow.exam_board);
        const qNum = item.question_number && item.question_number > 0 ? item.question_number : null;

        let targetExisting: ErrorNote | undefined;
        if (item.error_id) {
          targetExisting = examErrors.find((e) => e.id === item.error_id);
        } else if (item.item_label) {
          const m = item.item_label.match(/^Q\.?(\d+)([a-d])?(?:\(([^)]+)\))?/i);
          const letter = m?.[2] ? m[2].toUpperCase() : '';
          const sub = m?.[3] ? m[3].trim() : undefined;
          if (qNum) {
            targetExisting = examErrors.find((e) => matchesErrorToCandidate(e, item.area, qNum, letter, sub));
          }
        } else if (qNum) {
          targetExisting = examErrors.find((e) => e.area === item.area && e.question_number === qNum);
        }

        const otherHistory = allErrorsSnapshot.filter((e) => !targetExisting || e.id !== targetExisting.id);
        const levelInfo = computeMentorLevel(
          sylKey || item.topic,
          otherHistory,
          allRetests,
          item.reason,
          item.sub_reason ?? null,
          now
        );
        const protocol = buildProtocol(
          {
            area: item.area,
            topic: item.topic,
            syllabus_key: sylKey,
            reason: item.reason,
            sub_reason: item.sub_reason ?? null,
          },
          otherHistory,
          allRetests,
          ALL_SYLLABUS_TOPICS,
          now
        );
        const actionPlan =
          item.action_plan?.trim() || protocol.steps.map((s, idx) => `${idx + 1}) ${s.label}`).join('\n');
        const careless =
          item.is_careless_easy !== undefined
            ? item.is_careless_easy
              ? 1
              : 0
            : item.reason === 'desatencao' && item.sub_reason === 'pressa'
              ? 1
              : 0;

        let topicText = item.topic.trim();
        if (item.item_label && !topicText.includes(item.item_label) && !/Q\.\d+/i.test(topicText)) {
          topicText = `${topicText} (${item.item_label})`;
        }

        if (targetExisting) {
          updateStmt.run(
            item.area,
            board,
            topicText,
            qNum,
            sylKey,
            item.reason,
            item.sub_reason ?? null,
            item.redo_result ?? null,
            corr.id,
            levelInfo.level,
            item.why_wrong?.trim() || null,
            item.key_insight?.trim() || null,
            item.question_note?.trim() || null,
            actionPlan,
            careless,
            item.solve_time_sec ?? null,
            now,
            targetExisting.id
          );
          targetExisting.reason = item.reason;
          targetExisting.sub_reason = item.sub_reason ?? null;
          targetExisting.syllabus_key = sylKey;
          targetExisting.topic = topicText;
          targetExisting.mentor_level = levelInfo.level;
          savedIds.push(targetExisting.id);
        } else {
          const info = insertStmt.run(
            examRow.name,
            examRow.id,
            board,
            item.area,
            topicText,
            qNum,
            sylKey,
            item.reason,
            item.sub_reason ?? null,
            item.redo_result ?? null,
            corr.id,
            levelInfo.level,
            item.why_wrong?.trim() || null,
            item.key_insight?.trim() || null,
            item.question_note?.trim() || null,
            actionPlan,
            examRow.date || todayIso,
            careless,
            item.solve_time_sec ?? null,
            addDaysISO(todayIso, 3),
            now,
            now
          );
          const newId = Number(info.lastInsertRowid);
          const createdNote: ErrorNote = {
            id: newId,
            origin: examRow.name,
            exam_id: examRow.id,
            board,
            area: item.area,
            subject_id: null,
            topic: topicText,
            question_number: qNum,
            syllabus_key: sylKey,
            reason: item.reason,
            sub_reason: item.sub_reason ?? null,
            redo_result: item.redo_result ?? null,
            correction_id: corr.id,
            mentor_level: levelInfo.level,
            why_wrong: item.why_wrong?.trim() || null,
            key_insight: item.key_insight?.trim() || null,
            question_note: item.question_note?.trim() || null,
            action_plan: actionPlan,
            resolution: null,
            error_date: examRow.date || todayIso,
            resolved: 0,
            triage_status: 'actionable',
            is_careless_easy: careless,
            solve_time_sec: item.solve_time_sec ?? null,
            reviewed: 0,
            last_reviewed_at: null,
            next_review_date: addDaysISO(todayIso, 3),
            review_interval_days: 1,
            ease_factor: 2.5,
            repetitions: 0,
            lapses: 0,
            deleted_at: null,
            created_at: now,
            updated_at: now,
          };
          allErrorsSnapshot.push(createdNote);
          examErrors.push(createdNote);
          savedIds.push(newId);
        }
      }

      db.prepare('UPDATE exam_corrections SET updated_at = ? WHERE id = ?').run(now, corrId);
      logActivity(db, 'error', corr.exam_id, 'update', `${savedIds.length} diagnóstico(s) salvo(s) pelo Mentor`);
    });
    tx();

    const refreshedMap = loadAllFilesMap();
    const updatedRows =
      savedIds.length > 0
        ? (db
            .prepare(
              `SELECT e.*, s.name as subject_name,
                      ex.name as exam_name, ex.date as exam_date, ex.exam_board as exam_board,
                      es.kind as session_kind
               FROM errors e
               LEFT JOIN subjects s ON s.id = e.subject_id
               LEFT JOIN exams ex ON ex.id = e.exam_id
               LEFT JOIN exam_sessions es ON es.id = ex.session_id
               WHERE e.id IN (${savedIds.map(() => '?').join(',')})`
            )
            .all(...savedIds) as Array<Record<string, unknown>>).map((r) => hydrateErrorRow(r, rollover, refreshedMap))
        : [];

    res.json({ ok: true, items: updatedRows });
  });

  // ==================== POST /mentor/corrections/:id/fragile-hits ====================
  router.post('/mentor/corrections/:id/fragile-hits', (req, res) => {
    const corrId = Number(req.params.id);
    const corr = db
      .prepare('SELECT * FROM exam_corrections WHERE id = ? AND deleted_at IS NULL')
      .get(corrId) as { id: number; exam_id: number } | undefined;
    if (!corr) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Sessão de correção não encontrada.' } });
      return;
    }

    const areaEnum = z.enum(ALL_EXAM_AREA_CODES as [ExamArea, ...ExamArea[]]);
    const schema = z.object({
      items: z.array(
        z.object({
          area: areaEnum,
          question_number: z.coerce.number().int().min(1).max(300),
          item_label: z.string().max(40).nullable().optional(),
          confidence: z.enum(['certeza', 'duvida', 'chute']),
          topic: z.string().max(200).nullable().optional(),
          syllabus_key: z.string().max(160).nullable().optional(),
          note: z.string().max(1000).nullable().optional(),
        })
      ),
    });
    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION', message: 'Dados de acertos frágeis inválidos.' } });
      return;
    }

    const now = Date.now();
    const tx = db.transaction(() => {
      const blocks = db
        .prepare('SELECT id, area, answers_json FROM exam_blocks WHERE exam_id = ?')
        .all(corr.exam_id) as Array<{ id: number; area: ExamArea; answers_json: string | null }>;
      const parsedBlocks = blocks.map((b) => ({
        ...b,
        answers: parseAnswersSafe(b.answers_json),
        dirty: false,
      }));

      for (const item of parsed.data.items) {
        const label = item.item_label?.trim() || formatQuestionItemLabel(item.question_number);
        const letterMatch = label.match(/^Q\.?\d+([a-d])$/i);
        const answerKey = letterMatch ? `${item.question_number}${letterMatch[1].toUpperCase()}` : String(item.question_number);

        const targetBlk = parsedBlocks.find((b) => b.area === item.area && b.answers[answerKey]);
        if (targetBlk && targetBlk.answers[answerKey]) {
          targetBlk.answers[answerKey] = {
            ...targetBlk.answers[answerKey],
            confidence: item.confidence,
          };
          targetBlk.dirty = true;
        }

        const existingHit = db
          .prepare(
            `SELECT id FROM mentor_fragile_hits
             WHERE exam_id = ? AND area = ? AND question_number = ? AND COALESCE(item_label, '') = ? AND deleted_at IS NULL`
          )
          .get(corr.exam_id, item.area, item.question_number, label) as { id: number } | undefined;

        if (item.confidence === 'certeza') {
          if (existingHit) {
            db.prepare('UPDATE mentor_fragile_hits SET deleted_at = ?, updated_at = ? WHERE id = ?').run(
              now,
              now,
              existingHit.id
            );
          }
        } else if (existingHit) {
          db.prepare(
            `UPDATE mentor_fragile_hits
             SET correction_id = ?, confidence = ?, topic = COALESCE(?, topic), syllabus_key = COALESCE(?, syllabus_key), note = COALESCE(?, note), updated_at = ?
             WHERE id = ?`
          ).run(
            corr.id,
            item.confidence,
            item.topic?.trim() || null,
            item.syllabus_key?.trim() || null,
            item.note?.trim() || null,
            now,
            existingHit.id
          );
        } else {
          db.prepare(
            `INSERT INTO mentor_fragile_hits (
              exam_id, correction_id, area, question_number, item_label, confidence, topic, syllabus_key, note, reviewed, deleted_at, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, NULL, ?, ?)`
          ).run(
            corr.exam_id,
            corr.id,
            item.area,
            item.question_number,
            label,
            item.confidence,
            item.topic?.trim() || null,
            item.syllabus_key?.trim() || null,
            item.note?.trim() || null,
            now,
            now
          );
        }
      }

      for (const blk of parsedBlocks) {
        if (blk.dirty) {
          db.prepare('UPDATE exam_blocks SET answers_json = ? WHERE id = ?').run(JSON.stringify(blk.answers), blk.id);
        }
      }

      db.prepare('UPDATE exam_corrections SET updated_at = ? WHERE id = ?').run(now, corrId);
    });
    tx();

    const fragileHits = db
      .prepare('SELECT * FROM mentor_fragile_hits WHERE exam_id = ? AND deleted_at IS NULL ORDER BY area ASC, COALESCE(question_number, 9999) ASC, id ASC')
      .all(corr.exam_id) as MentorFragileHit[];
    res.json({ ok: true, fragileHits });
  });

  // ==================== GET & PATCH /mentor/fragile-hits ====================
  router.get('/mentor/fragile-hits', (_req, res) => {
    const rows = db
      .prepare(
        `SELECT fh.*, ex.name as exam_name, ex.date as exam_date
         FROM mentor_fragile_hits fh
         LEFT JOIN exams ex ON ex.id = fh.exam_id
         WHERE fh.deleted_at IS NULL
         ORDER BY fh.reviewed ASC, fh.created_at DESC`
      )
      .all() as Array<MentorFragileHit & { exam_name?: string | null; exam_date?: string | null }>;
    res.json(rows);
  });

  router.patch('/mentor/fragile-hits/:id', (req, res) => {
    const id = Number(req.params.id);
    const existing = db
      .prepare('SELECT * FROM mentor_fragile_hits WHERE id = ? AND deleted_at IS NULL')
      .get(id) as MentorFragileHit | undefined;
    if (!existing) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Acerto frágil não encontrado.' } });
      return;
    }
    const reviewedVal =
      req.body?.reviewed !== undefined ? (req.body.reviewed ? 1 : 0) : (existing.reviewed ? 0 : 1);
    const now = Date.now();
    db.prepare('UPDATE mentor_fragile_hits SET reviewed = ?, updated_at = ? WHERE id = ?').run(reviewedVal, now, id);
    res.json(db.prepare('SELECT * FROM mentor_fragile_hits WHERE id = ?').get(id));
  });

  // ==================== POST /mentor/corrections/:id/finish ====================
  router.post('/mentor/corrections/:id/finish', (req, res) => {
    const corrId = Number(req.params.id);
    const corr = db
      .prepare('SELECT * FROM exam_corrections WHERE id = ? AND deleted_at IS NULL')
      .get(corrId) as Record<string, unknown> | undefined;
    if (!corr) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Sessão de correção não encontrada.' } });
      return;
    }
    const examId = Number(corr.exam_id);
    const exam = hydrateExamForMentor(examId);
    if (!exam) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Prova vinculada não encontrada.' } });
      return;
    }

    const schema = z.object({
      goals: z.array(z.string().trim().max(300)).max(10).optional(),
      newRulesCount: z.coerce.number().int().min(0).optional(),
      reinforcedRulesCount: z.coerce.number().int().min(0).optional(),
    });
    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION', message: 'Dados de fechamento inválidos.' } });
      return;
    }

    const now = Date.now();
    const rollover = getSettingValue(db, 'rolloverHour', 5);
    const todayIso = computeStudyDay(now, rollover);
    const filesMap = loadAllFilesMap();
    const allErrors = loadAllErrors(filesMap);
    const examErrors = allErrors.filter((e) => e.exam_id === examId);
    const fragileHits = db
      .prepare('SELECT * FROM mentor_fragile_hits WHERE exam_id = ? AND deleted_at IS NULL')
      .all(examId) as MentorFragileHit[];
    const allRetests = hydrateHydratedRetestList();

    const prevExamRow = db
      .prepare(
        `SELECT id, name, date FROM exams
         WHERE deleted_at IS NULL AND status = 'done' AND exam_board = ? AND id != ?
           AND (date < ? OR (date = ? AND id < ?))
         ORDER BY date DESC, id DESC LIMIT 1`
      )
      .get(exam.exam_board, examId, exam.date, exam.date, examId) as
      | { id: number; name: string; date: string }
      | undefined;
    const prevExamErrors = prevExamRow ? allErrors.filter((e) => e.exam_id === prevExamRow.id) : [];

    let retestsScheduledCount = 0;

    const tx = db.transaction(() => {
      const errorIds = examErrors.map((e) => e.id);
      const existingStepsByError = new Map<number, Set<number>>();
      if (errorIds.length > 0) {
        const existingRetests = db
          .prepare(`SELECT error_id, step FROM mentor_retests WHERE error_id IN (${errorIds.map(() => '?').join(',')})`)
          .all(...errorIds) as Array<{ error_id: number; step: number }>;
        for (const rt of existingRetests) {
          const set = existingStepsByError.get(rt.error_id) ?? new Set<number>();
          set.add(Number(rt.step));
          existingStepsByError.set(rt.error_id, set);
        }
      }

      const retestDates = computeRetestDates(todayIso);
      const insertRetestStmt = db.prepare(
        `INSERT INTO mentor_retests (error_id, step, due_date, status, result, time_sec, note, done_at, created_at, updated_at)
         VALUES (?, ?, ?, 'pending', NULL, NULL, NULL, NULL, ?, ?)`
      );

      for (const err of examErrors) {
        if (err.reason === 'desatencao' && err.sub_reason === 'marcacao') {
          continue;
        }
        const existingSteps = existingStepsByError.get(err.id) ?? new Set<number>();
        for (const rd of retestDates) {
          if (existingSteps.has(rd.step)) continue;
          insertRetestStmt.run(err.id, rd.step, rd.due_date, now, now);
          retestsScheduledCount += 1;
        }
      }

      const rulesForExam =
        errorIds.length > 0
          ? (db
              .prepare(
                `SELECT * FROM mentor_rules WHERE deleted_at IS NULL AND source_error_id IN (${errorIds.map(() => '?').join(',')})`
              )
              .all(...errorIds) as MentorRule[])
          : [];
      const newRulesCount = parsed.data.newRulesCount ?? rulesForExam.filter((r) => r.times_reinforced <= 1).length;
      const reinforcedRulesCount =
        parsed.data.reinforcedRulesCount ?? rulesForExam.filter((r) => r.times_reinforced > 1).length;

      const summary = buildCorrectionSummary(exam, examErrors, fragileHits, allErrors, ALL_SYLLABUS_TOPICS, {
        newRulesCount,
        reinforcedRulesCount,
        retestsScheduledCount,
        previousExam: prevExamRow ? { ...prevExamRow, errors: prevExamErrors } : null,
        retests: allRetests,
      });

      const finalGoals =
        parsed.data.goals && parsed.data.goals.filter(Boolean).length > 0
          ? parsed.data.goals.filter(Boolean)
          : summary.suggestedGoals;

      db.prepare(
        `UPDATE exam_corrections
         SET status = 'done',
             current_step = 5,
             summary_json = ?,
             goals_json = ?,
             finished_at = ?,
             updated_at = ?
         WHERE id = ?`
      ).run(JSON.stringify(summary), JSON.stringify(finalGoals), now, now, corrId);

      logActivity(
        db,
        'exam',
        examId,
        'update',
        `Correção guiada concluída para "${exam.name}" (${examErrors.length} erros, ${retestsScheduledCount} retestes)`
      );
    });
    tx();

    const updatedCorr = hydrateCorrectionRow(
      db.prepare('SELECT * FROM exam_corrections WHERE id = ?').get(corrId) as Record<string, unknown>
    );
    res.json({ correction: updatedCorr, retestsScheduledCount });
  });

  // ==================== POST /mentor/quick-error ====================
  router.post('/mentor/quick-error', (req, res) => {
    const areaEnum = z.enum(ALL_EXAM_AREA_CODES as [ExamArea, ...ExamArea[]]);
    const schema = z.object({
      origin: z.string().trim().min(1).max(160).default('Lista avulsa'),
      exam_id: z.coerce.number().int().positive().nullable().optional(),
      board: z.enum(['ENEM', 'UNIRV', 'UFG', 'FUVEST']).nullable().optional(),
      area: areaEnum,
      topic: z.string().trim().min(1).max(200),
      syllabus_key: z.string().max(160).nullable().optional(),
      question_number: z.coerce.number().int().min(1).max(300).nullable().optional(),
      reason: z.enum(['desatencao', 'lacuna', 'interpretacao', 'tempo']),
      sub_reason: z.string().max(80).nullable().optional(),
      redo_result: z.enum(['acertei_sozinho', 'acertei_com_dica', 'nao_consegui']).nullable().optional(),
      why_wrong: z.string().max(2000).nullable().optional(),
      key_insight: z.string().max(2000).nullable().optional(),
      question_note: z.string().max(2000).nullable().optional(),
      solve_time_sec: z.coerce.number().int().min(0).max(7200).nullable().optional(),
      schedule_retests: z.boolean().default(true),
    });

    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        error: { code: 'VALIDATION', message: parsed.error.issues[0]?.message || 'Dados inválidos.' },
      });
      return;
    }

    const d = parsed.data;
    const now = Date.now();
    const rollover = getSettingValue(db, 'rolloverHour', 5);
    const todayIso = computeStudyDay(now, rollover);
    const allErrors = loadAllErrors();
    const allRetests = hydrateHydratedRetestList();
    const sylKey = d.syllabus_key?.trim() || null;

    const levelInfo = computeMentorLevel(sylKey || d.topic, allErrors, allRetests, d.reason, d.sub_reason ?? null, now);
    const protocol = buildProtocol(
      {
        area: d.area,
        topic: d.topic,
        syllabus_key: sylKey,
        reason: d.reason,
        sub_reason: d.sub_reason ?? null,
      },
      allErrors,
      allRetests,
      ALL_SYLLABUS_TOPICS,
      now
    );

    const actionPlan = protocol.steps.map((s, i) => `${i + 1}) ${s.label}`).join('\n');
    const board = deriveBoardFromAreaAndExam(d.area, d.board ?? null, null);
    const careless = d.reason === 'desatencao' && d.sub_reason === 'pressa' ? 1 : 0;

    let createdErrorId = 0;
    const createdRetestIds: number[] = [];

    const tx = db.transaction(() => {
      const info = db
        .prepare(
          `INSERT INTO errors (
            origin, exam_id, board, area, subject_id, topic, question_number, syllabus_key,
            reason, sub_reason, redo_result, correction_id, mentor_level, why_wrong, key_insight,
            question_note, action_plan, resolution, error_date, resolved,
            triage_status, is_careless_easy, solve_time_sec,
            reviewed, next_review_date, review_interval_days, created_at, updated_at
          ) VALUES (?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, NULL, ?, 0, 'actionable', ?, ?, 0, ?, 1, ?, ?)`
        )
        .run(
          d.origin,
          d.exam_id ?? null,
          board,
          d.area,
          d.topic,
          d.question_number ?? null,
          sylKey,
          d.reason,
          d.sub_reason ?? null,
          d.redo_result ?? null,
          levelInfo.level,
          d.why_wrong?.trim() || null,
          d.key_insight?.trim() || null,
          d.question_note?.trim() || null,
          actionPlan,
          todayIso,
          careless,
          d.solve_time_sec ?? null,
          addDaysISO(todayIso, 3),
          now,
          now
        );
      createdErrorId = Number(info.lastInsertRowid);

      if (d.schedule_retests && !(d.reason === 'desatencao' && d.sub_reason === 'marcacao')) {
        const retestStmt = db.prepare(
          `INSERT INTO mentor_retests (error_id, step, due_date, status, result, time_sec, note, done_at, created_at, updated_at)
           VALUES (?, ?, ?, 'pending', NULL, NULL, NULL, NULL, ?, ?)`
        );
        for (const rd of computeRetestDates(todayIso)) {
          const ri = retestStmt.run(createdErrorId, rd.step, rd.due_date, now, now);
          createdRetestIds.push(Number(ri.lastInsertRowid));
        }
      }

      logActivity(db, 'error', createdErrorId, 'create', `Diagnóstico rápido do Mentor: "${d.topic}"`);
    });
    tx();

    const errRow = db
      .prepare(
        `SELECT e.*, s.name as subject_name,
                ex.name as exam_name, ex.date as exam_date, ex.exam_board as exam_board,
                es.kind as session_kind
         FROM errors e
         LEFT JOIN subjects s ON s.id = e.subject_id
         LEFT JOIN exams ex ON ex.id = e.exam_id
         LEFT JOIN exam_sessions es ON es.id = ex.session_id
         WHERE e.id = ?`
      )
      .get(createdErrorId) as Record<string, unknown>;
    const hydratedError = hydrateErrorRow(errRow, rollover);
    const retests =
      createdRetestIds.length > 0
        ? hydrateHydratedRetestList(`WHERE mr.id IN (${createdRetestIds.map(() => '?').join(',')})`, createdRetestIds)
        : [];

    res.status(201).json({ error: hydratedError, protocol, retests });
  });

  // ==================== GET /mentor/protocol/error/:errorId ====================
  router.get('/mentor/protocol/error/:errorId', (req, res) => {
    const errorId = Number(req.params.errorId);
    const rollover = getSettingValue(db, 'rolloverHour', 5);
    const row = db
      .prepare(
        `SELECT e.*, s.name as subject_name,
                ex.name as exam_name, ex.date as exam_date, ex.exam_board as exam_board,
                es.kind as session_kind
         FROM errors e
         LEFT JOIN subjects s ON s.id = e.subject_id
         LEFT JOIN exams ex ON ex.id = e.exam_id
         LEFT JOIN exam_sessions es ON es.id = ex.session_id
         WHERE e.id = ? AND e.deleted_at IS NULL`
      )
      .get(errorId) as Record<string, unknown> | undefined;
    if (!row) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Erro não encontrado.' } });
      return;
    }

    const error = hydrateErrorRow(row, rollover);
    const allErrors = loadAllErrors();
    const allRetests = hydrateHydratedRetestList();
    const protocol = buildProtocol(
      {
        id: error.id,
        area: error.area,
        topic: error.topic,
        syllabus_key: error.syllabus_key,
        reason: error.reason,
        sub_reason: error.sub_reason ?? null,
      },
      allErrors,
      allRetests
    );
    res.json({ error, protocol });
  });

  // ==================== GET /mentor/protocol/topic/:key ====================
  router.get('/mentor/protocol/topic/:key', (req, res) => {
    let key = String(req.params.key || '');
    try {
      key = decodeURIComponent(key);
    } catch {
      // keep raw
    }
    const topic = TOPIC_BY_KEY.get(key);
    if (!topic) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Tópico do edital não encontrado.' } });
      return;
    }

    const filesMap = loadAllFilesMap();
    const allErrors = loadAllErrors(filesMap);
    const allRetests = hydrateHydratedRetestList();
    const topicErrors = allErrors.filter((e) => e.syllabus_key === key);
    const activeErrors = topicErrors.filter((e) => Number(e.resolved ?? 0) === 0);
    const primaryError = activeErrors[0] ?? topicErrors[0] ?? null;

    const protocol = buildProtocol(
      {
        area: topic.area,
        topic: topic.title,
        syllabus_key: topic.key,
        disciplineId: topic.disciplineId,
        reason: primaryError?.reason ?? 'lacuna',
        sub_reason: primaryError?.sub_reason ?? 'nao_estudado',
      },
      allErrors,
      allRetests
    );

    const topicErrorIds = new Set(topicErrors.map((e) => e.id));
    const pendingRetests = allRetests.filter((rt) => rt.status === 'pending' && topicErrorIds.has(rt.error_id));

    const payload: MentorTopicProtocolPayload = {
      topicKey: key,
      protocol,
      activeErrors,
      pendingRetests,
      isPreventive: activeErrors.length === 0,
    };
    res.json(payload);
  });

  // ==================== GET /mentor/retests & POST /mentor/retests/:id/complete ====================
  router.get('/mentor/retests', (req, res) => {
    const scope = String(req.query.scope || 'all');
    const rollover = getSettingValue(db, 'rolloverHour', 5);
    const todayIso = computeStudyDay(Date.now(), rollover);
    const all = hydrateHydratedRetestList();

    let filtered = all;
    if (scope === 'today') {
      filtered = all.filter((r) => r.status === 'pending' && r.due_date <= todayIso);
    } else if (scope === 'upcoming') {
      filtered = all.filter((r) => r.status === 'pending' && r.due_date > todayIso);
    } else if (scope === 'pending') {
      filtered = all.filter((r) => r.status === 'pending');
    }

    res.json({ todayIso, retests: filtered });
  });

  router.post('/mentor/retests/:id/complete', (req, res) => {
    const id = Number(req.params.id);
    const row = db.prepare('SELECT * FROM mentor_retests WHERE id = ?').get(id) as
      | { id: number; error_id: number; step: number; due_date: string; status: string }
      | undefined;
    if (!row) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Reteste não encontrado.' } });
      return;
    }

    const schema = z.object({
      result: z.enum(['acertei', 'acertei_com_dificuldade', 'errei']),
      time_sec: z.coerce.number().int().min(0).max(7200).nullable().optional(),
      note: z.string().max(1000).nullable().optional(),
    });
    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION', message: 'Resultado do reteste inválido.' } });
      return;
    }

    const d = parsed.data;
    const now = Date.now();
    const rollover = getSettingValue(db, 'rolloverHour', 5);
    const todayIso = computeStudyDay(now, rollover);

    let newRetestId: number | null = null;
    let suggestResolve = false;
    let celebrationMessage: string | null = null;
    let relapsed = false;

    const tx = db.transaction(() => {
      db.prepare(
        `UPDATE mentor_retests
         SET status = 'done', result = ?, time_sec = ?, note = ?, done_at = ?, updated_at = ?
         WHERE id = ?`
      ).run(d.result, d.time_sec ?? null, d.note?.trim() || null, now, now, id);

      const errRow = db
        .prepare('SELECT * FROM errors WHERE id = ? AND deleted_at IS NULL')
        .get(row.error_id) as Record<string, unknown> | undefined;

      if (!errRow) return;

      const allErrors = loadAllErrors();
      const allRetests = hydrateHydratedRetestList();
      const errObj = hydrateErrorRow(errRow, rollover);
      const errRetests = allRetests.filter((rt) => rt.error_id === row.error_id);

      if (d.result === 'errei') {
        relapsed = true;
        const levelInfo = computeMentorLevel(
          errObj.syllabus_key || errObj.topic,
          allErrors,
          allRetests,
          errObj.reason,
          errObj.sub_reason ?? null,
          now
        );
        const bumpedLevel = Math.max(2, levelInfo.level) as 2 | 3;

        db.prepare(
          `UPDATE errors
           SET resolved = 0,
               triage_status = 'actionable',
               mentor_level = ?,
               lapses = COALESCE(lapses, 0) + 1,
               updated_at = ?
           WHERE id = ?`
        ).run(bumpedLevel, now, row.error_id);

        const nextDue = addDaysISO(todayIso, 3);
        const ins = db
          .prepare(
            `INSERT INTO mentor_retests (error_id, step, due_date, status, result, time_sec, note, done_at, created_at, updated_at)
             VALUES (?, 1, ?, 'pending', NULL, NULL, NULL, NULL, ?, ?)`
          )
          .run(row.error_id, nextDue, now, now);
        newRetestId = Number(ins.lastInsertRowid);
        logActivity(db, 'error', row.error_id, 'update', `Reteste falhou — erro voltou para D+3 (Nível ${bumpedLevel})`);
      } else {
        const step2Passed = errRetests.some(
          (rt) => rt.step === 2 && rt.status === 'done' && rt.result === 'acertei'
        );
        const step3Passed = errRetests.some(
          (rt) => rt.step === 3 && rt.status === 'done' && rt.result === 'acertei'
        );
        if (step2Passed && step3Passed && Number(errObj.resolved ?? 0) === 0) {
          suggestResolve = true;
          celebrationMessage =
            'Você provou no D+10 e no D+30 que domina essa questão sem consultar. Quer marcar o erro como superado?';
        }
        logActivity(db, 'error', row.error_id, 'update', `Reteste D+${row.step === 1 ? 3 : row.step === 2 ? 10 : 30} concluído (${d.result})`);
      }
    });
    tx();

    const updatedRetest = hydrateHydratedRetestList('WHERE mr.id = ?', [id])[0] ?? null;
    const newRetest = newRetestId ? hydrateHydratedRetestList('WHERE mr.id = ?', [newRetestId])[0] ?? null : null;
    const errAfter = db
      .prepare(
        `SELECT e.*, s.name as subject_name,
                ex.name as exam_name, ex.date as exam_date, ex.exam_board as exam_board,
                es.kind as session_kind
         FROM errors e
         LEFT JOIN subjects s ON s.id = e.subject_id
         LEFT JOIN exams ex ON ex.id = e.exam_id
         LEFT JOIN exam_sessions es ON es.id = ex.session_id
         WHERE e.id = ?`
      )
      .get(row.error_id) as Record<string, unknown> | undefined;

    res.json({
      retest: updatedRetest,
      error: errAfter ? hydrateErrorRow(errAfter, rollover) : null,
      suggestResolve,
      celebrationMessage,
      relapsed,
      newRetest,
    });
  });

  // ==================== /mentor/rules ====================
  router.get('/mentor/rules', (_req, res) => {
    const rows = db
      .prepare(
        `SELECT * FROM mentor_rules
         WHERE deleted_at IS NULL
         ORDER BY active DESC, times_reinforced DESC, updated_at DESC, id DESC`
      )
      .all() as MentorRule[];
    res.json(rows);
  });

  router.post('/mentor/rules', (req, res) => {
    const areaEnum = z.enum(ALL_EXAM_AREA_CODES as [ExamArea, ...ExamArea[]]);
    const schema = z.object({
      text: z.string().trim().min(3, 'Escreva uma regra com pelo menos 3 caracteres.').max(400),
      reason: z.enum(['desatencao', 'lacuna', 'interpretacao', 'tempo']).nullable().optional(),
      sub_reason: z.string().max(80).nullable().optional(),
      area: areaEnum.nullable().optional(),
      source_error_id: z.coerce.number().int().positive().nullable().optional(),
    });
    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        error: { code: 'VALIDATION', message: parsed.error.issues[0]?.message || 'Regra inválida.' },
      });
      return;
    }

    const d = parsed.data;
    const now = Date.now();
    const normNew = normalizeTextForRule(d.text);
    const activeRules = db
      .prepare('SELECT * FROM mentor_rules WHERE deleted_at IS NULL AND active = 1')
      .all() as MentorRule[];

    const match = activeRules.find((r) => {
      if (d.reason && d.sub_reason && r.reason === d.reason && r.sub_reason === d.sub_reason) {
        return true;
      }
      return normalizeTextForRule(r.text) === normNew;
    });

    if (match) {
      db.prepare(
        `UPDATE mentor_rules
         SET times_reinforced = times_reinforced + 1,
             reason = COALESCE(reason, ?),
             sub_reason = COALESCE(sub_reason, ?),
             updated_at = ?
         WHERE id = ?`
      ).run(d.reason ?? null, d.sub_reason ?? null, now, match.id);
      const updated = db.prepare('SELECT * FROM mentor_rules WHERE id = ?').get(match.id) as MentorRule;
      logActivity(db, 'mentor_rule', match.id, 'update', `Regra de prova reforçada (${updated.times_reinforced}x)`);
      res.json({ ...updated, reinforced: true });
      return;
    }

    const info = db
      .prepare(
        `INSERT INTO mentor_rules (text, reason, sub_reason, area, source_error_id, active, times_reinforced, deleted_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 1, 1, NULL, ?, ?)`
      )
      .run(d.text.trim(), d.reason ?? null, d.sub_reason ?? null, d.area ?? null, d.source_error_id ?? null, now, now);
    const createdId = Number(info.lastInsertRowid);
    const created = db.prepare('SELECT * FROM mentor_rules WHERE id = ?').get(createdId) as MentorRule;
    logActivity(db, 'mentor_rule', createdId, 'create', `Regra anti-erro criada: "${d.text.trim().slice(0, 60)}"`);
    res.status(201).json({ ...created, reinforced: false });
  });

  router.patch('/mentor/rules/:id', (req, res) => {
    const id = Number(req.params.id);
    const existing = db
      .prepare('SELECT * FROM mentor_rules WHERE id = ? AND deleted_at IS NULL')
      .get(id) as MentorRule | undefined;
    if (!existing) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Regra de prova não encontrada.' } });
      return;
    }

    const schema = z.object({
      text: z.string().trim().min(3).max(400).optional(),
      active: z.union([z.boolean(), z.number().int().min(0).max(1)]).optional(),
      reason: z.enum(['desatencao', 'lacuna', 'interpretacao', 'tempo']).nullable().optional(),
      sub_reason: z.string().max(80).nullable().optional(),
      area: z.enum(ALL_EXAM_AREA_CODES as [ExamArea, ...ExamArea[]]).nullable().optional(),
    });
    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION', message: 'Dados inválidos para regra.' } });
      return;
    }
    const d = parsed.data;
    const now = Date.now();
    const activeVal = d.active !== undefined ? (d.active ? 1 : 0) : null;

    db.prepare(
      `UPDATE mentor_rules
       SET text = COALESCE(?, text),
           active = COALESCE(?, active),
           reason = CASE WHEN ? = 1 THEN ? ELSE reason END,
           sub_reason = CASE WHEN ? = 1 THEN ? ELSE sub_reason END,
           area = CASE WHEN ? = 1 THEN ? ELSE area END,
           updated_at = ?
       WHERE id = ?`
    ).run(
      d.text?.trim() ?? null,
      activeVal,
      d.reason !== undefined ? 1 : 0,
      d.reason ?? null,
      d.sub_reason !== undefined ? 1 : 0,
      d.sub_reason ?? null,
      d.area !== undefined ? 1 : 0,
      d.area ?? null,
      now,
      id
    );

    res.json(db.prepare('SELECT * FROM mentor_rules WHERE id = ?').get(id));
  });

  router.delete('/mentor/rules/:id', (req, res) => {
    const id = Number(req.params.id);
    const existing = db
      .prepare('SELECT * FROM mentor_rules WHERE id = ? AND deleted_at IS NULL')
      .get(id) as MentorRule | undefined;
    if (!existing) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Regra de prova não encontrada.' } });
      return;
    }
    const now = Date.now();
    db.prepare('UPDATE mentor_rules SET deleted_at = ?, updated_at = ? WHERE id = ?').run(now, now, id);
    logActivity(db, 'mentor_rule', id, 'delete', 'Regra anti-erro removida');
    res.json({ ok: true });
  });
}
