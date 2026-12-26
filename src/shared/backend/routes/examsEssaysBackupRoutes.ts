import { z } from 'zod';
import { logActivity } from '../schema.ts';
import { ensureInitialData, seedRichDemoData } from '../seed.ts';
import {
  commitBackupRestore,
  createBackupArchive,
  getBackupStatus,
  getSettingValue,
  previewBackupBytes,
} from '../backup.ts';
import { detectMagicMime, sha256Hex } from '../sha256.ts';
import type { AppRouterLike, BackendPlatform, DbLike } from '../types.ts';
import {
  ALL_EXAM_AREA_CODES,
  addDaysISO,
  buildFuvestExamBlocks,
  buildUfgExamBlocks,
  buildUniRvExamBlocks,
  classifyEssayAxisDeterministic,
  computeEnemYearAccuracy,
  computeEssayScore,
  computeExamAverages,
  computeFuvestDayScore,
  computeFuvestEssayScore,
  computeFuvestFinalScore,
  computeFuvestPhase1Score,
  computeStudyDay,
  computeUfgEssayScore,
  computeUniRvEssayScore,
  detectFuvestEliminations,
  getEnemDefaultDayComposition,
  getExamBlockMeta,
  getQuestionPedagogicalLabel,
  SUBJECT_COLOR_PALETTE,
} from '../../rules.ts';
import { computeSm2Next, DEFAULT_EASE_FACTOR, mapQualityToSrsRating } from '../../srs.ts';
import { buildExamDiagnostics } from '../../examAnalytics.ts';
import { ALL_SYLLABUS_TOPICS } from '../../syllabusData.ts';
import type {
  Axis,
  ErrorFile,
  ErrorNote,
  EssayRubricData,
  Exam,
  ExamArea,
  ExamBlock,
  ExamBoard,
  QuestionDifficulty,
  ExamDiscursiveItem,
  FuvestDay2Type,
  FuvestEssayRubric,
  FuvestExamArea,
  FuvestFormat,
  FuvestPastEdition,
  FuvestPhase,
  UfgEssayRubric,
  UfgShift,
  UniRvEssayRubric,
  UniRvModel,
} from '../../types.ts';

export function registerExamsEssaysBackupRoutes(router: AppRouterLike, db: DbLike, platform: BackendPlatform) {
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

  // Safe file download / inline preview
  router.get('/files/:kind/:id', async (req, res) => {
    const kind = String(req.params.kind);
    const id = Number(req.params.id);
    const row =
      kind === 'exam'
        ? (db.prepare('SELECT path, original_name, mime FROM exam_files WHERE id = ?').get(id) as
            | { path: string; original_name: string; mime: string }
            | undefined)
        : kind === 'error'
          ? (db.prepare('SELECT path, original_name, mime FROM error_files WHERE id = ?').get(id) as
              | { path: string; original_name: string; mime: string }
              | undefined)
          : kind === 'content_review'
            ? (db.prepare('SELECT path, original_name, mime FROM content_review_files WHERE id = ?').get(id) as
                | { path: string; original_name: string; mime: string }
                | undefined)
            : kind === 'practice'
              ? (db.prepare('SELECT path, original_name, mime FROM practice_files WHERE id = ? AND deleted_at IS NULL').get(id) as
                  | { path: string; original_name: string; mime: string }
                  | undefined)
              : (db.prepare('SELECT path, original_name, mime FROM essay_files WHERE id = ?').get(id) as
                  | { path: string; original_name: string; mime: string }
                  | undefined);

    if (!row) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Arquivo não encontrado' } });
      return;
    }
    const storedName = row.path.split(/[\\/]/).pop() || row.path;
    const bytes = await platform.readStoredFile(storedName);
    if (!bytes) {
      res.status(404).json({ error: { code: 'MISSING_FILE', message: 'Arquivo ausente no armazenamento local' } });
      return;
    }
    const download = req.query.download === '1';
    platform.sendBinary(res, bytes, row.mime, row.original_name, download);
  });

  // ---------------- GRADERS ----------------
  router.get('/graders', (req, res) => {
    const includeArchived = req.query.archived === '1';
    const rows = db
      .prepare(
        `SELECT g.*,
          (SELECT COUNT(*) FROM essays e WHERE e.grader_id = g.id AND e.deleted_at IS NULL) as essay_count,
          (SELECT AVG(CASE WHEN COALESCE(e.exam_board, 'ENEM') = 'ENEM' THEN e.total END) FROM essays e WHERE e.grader_id = g.id AND e.deleted_at IS NULL AND e.status IN ('graded','zero')) as avg_total,
          (SELECT AVG(CASE WHEN COALESCE(e.max_score, 1000) > 0 THEN (e.total * 100.0 / COALESCE(e.max_score, 1000)) END) FROM essays e WHERE e.grader_id = g.id AND e.deleted_at IS NULL AND e.status IN ('graded','zero')) as avg_percent,
          (SELECT MAX(e.done_date) FROM essays e WHERE e.grader_id = g.id AND e.deleted_at IS NULL) as last_graded_date
         FROM essay_graders g
         WHERE g.deleted_at IS NULL ${includeArchived ? '' : 'AND g.archived = 0'}
         ORDER BY COALESCE(last_graded_date, '0000-00-00') DESC, g.id DESC`
      )
      .all();
    res.json(rows);
  });

  router.post('/graders', (req, res) => {
    const schema = z.object({
      name: z.string().trim().min(2, 'Informe o nome do corretor').max(60),
      type: z.enum(['professor', 'plataforma', 'cursinho', 'colega', 'autocorrecao', 'ia', 'outro']).default('professor'),
      notes: z.string().max(300).nullable().optional(),
      color: z.string().regex(/^#[0-9A-Fa-f]{6}$/).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION', message: parsed.error.issues[0]?.message || 'Informe o nome do corretor' } });
      return;
    }
    const d = parsed.data;
    const dup = db
      .prepare('SELECT id FROM essay_graders WHERE deleted_at IS NULL AND archived = 0 AND LOWER(name) = LOWER(?)')
      .get(d.name);
    if (dup) {
      res.status(409).json({ error: { code: 'DUPLICATE', message: 'Já existe um corretor com esse nome' } });
      return;
    }
    const color = d.color ?? SUBJECT_COLOR_PALETTE[Math.floor(Math.random() * SUBJECT_COLOR_PALETTE.length)];
    const now = Date.now();
    const info = db
      .prepare('INSERT INTO essay_graders (name, type, notes, color, archived, created_at, updated_at) VALUES (?, ?, ?, ?, 0, ?, ?)')
      .run(d.name, d.type, d.notes ?? null, color, now, now);
    const id = Number(info.lastInsertRowid);
    logActivity(db, 'essay_grader', id, 'create', `Corretor "${d.name}" adicionado`);
    res.status(201).json(db.prepare('SELECT * FROM essay_graders WHERE id = ?').get(id));
  });

  router.patch('/graders/:id', (req, res) => {
    const id = Number(req.params.id);
    const { name, type, notes, color } = req.body;
    if (name) {
      const dup = db
        .prepare('SELECT id FROM essay_graders WHERE deleted_at IS NULL AND archived = 0 AND LOWER(name) = LOWER(?) AND id != ?')
        .get(String(name).trim(), id);
      if (dup) {
        res.status(409).json({ error: { code: 'DUPLICATE', message: 'Já existe um corretor com esse nome' } });
        return;
      }
    }
    db.prepare(
      'UPDATE essay_graders SET name = COALESCE(?, name), type = COALESCE(?, type), notes = COALESCE(?, notes), color = COALESCE(?, color), updated_at = ? WHERE id = ?'
    ).run(name ? String(name).trim() : null, type ?? null, notes ?? null, color ?? null, Date.now(), id);
    logActivity(db, 'essay_grader', id, 'update', `Corretor #${id} atualizado`);
    res.json(db.prepare('SELECT * FROM essay_graders WHERE id = ?').get(id));
  });

  router.post('/graders/:id/archive', (req, res) => {
    const id = Number(req.params.id);
    const archived = req.body?.archived === false ? 0 : 1;
    db.prepare('UPDATE essay_graders SET archived = ?, updated_at = ? WHERE id = ?').run(archived, Date.now(), id);
    res.json({ ok: true });
  });

  router.delete('/graders/:id', (req, res) => {
    const id = Number(req.params.id);
    const mode = String(req.query.mode || 'check');
    const reassignTo = req.query.reassignTo ? Number(req.query.reassignTo) : null;
    const count = Number((db.prepare('SELECT COUNT(*) as c FROM essays WHERE grader_id = ? AND deleted_at IS NULL').get(id) as { c: number }).c);

    if (mode === 'check' && count > 0) {
      res.status(409).json({
        error: { code: 'HAS_ESSAYS', message: 'Este corretor possui redações vinculadas.' },
        impact: { essayCount: count },
      });
      return;
    }

    const now = Date.now();
    const tx = db.transaction(() => {
      if (mode === 'archive') {
        db.prepare('UPDATE essay_graders SET archived = 1, updated_at = ? WHERE id = ?').run(now, id);
        return;
      }
      if (mode === 'reassign' && reassignTo) {
        db.prepare('UPDATE essays SET grader_id = ?, updated_at = ? WHERE grader_id = ?').run(reassignTo, now, id);
      } else {
        db.prepare('UPDATE essays SET grader_id = NULL, updated_at = ? WHERE grader_id = ?').run(now, id);
      }
      db.prepare('UPDATE essay_graders SET deleted_at = ?, updated_at = ? WHERE id = ?').run(now, now, id);
      logActivity(db, 'essay_grader', id, 'delete', `Corretor #${id} removido`);
    });
    tx();
    res.json({ ok: true });
  });

  // ---------------- ESSAYS ----------------
  function parseRubricSafe(raw: unknown): EssayRubricData {
    if (!raw) return null;
    if (typeof raw === 'object') return raw as EssayRubricData;
    try {
      const parsed = JSON.parse(String(raw));
      return parsed && typeof parsed === 'object' ? (parsed as EssayRubricData) : null;
    } catch {
      return null;
    }
  }

  function hydrateEssay(row: Record<string, unknown>) {
    const id = Number(row.id);
    const files = db.prepare('SELECT * FROM essay_files WHERE essay_id = ? ORDER BY position ASC, id ASC').all(id);
    const linkedRepertoires = db
      .prepare(
        `SELECT er.rowid as id, er.essay_id, er.repertoire_id, er.role, er.created_at,
                r.title, r.author_or_source as author_source, r.category, r.axis_id,
                ax.name as axis_name
         FROM essay_repertoires er
         JOIN repertoires r ON r.id = er.repertoire_id AND r.deleted_at IS NULL
         LEFT JOIN axes ax ON ax.id = r.axis_id
         WHERE er.essay_id = ?
         ORDER BY er.rowid ASC`
      )
      .all(id);
    let tags: string[] = [];
    try {
      tags = JSON.parse(String(row.tags || '[]'));
    } catch {
      tags = [];
    }
    const board = (String(row.exam_board || 'ENEM') as ExamBoard);
    const maxScore = Number(
      row.max_score || (board === 'UNIRV' ? 8 : board === 'UFG' ? 24 : board === 'FUVEST' ? 50 : 1000)
    );
    return {
      ...row,
      exam_board: board,
      max_score: maxScore,
      line_count: row.line_count !== null && row.line_count !== undefined ? Number(row.line_count) : null,
      essay_title: row.essay_title ? String(row.essay_title) : null,
      theme_option: row.theme_option ? String(row.theme_option) : null,
      axis_id: row.axis_id !== null && row.axis_id !== undefined ? Number(row.axis_id) : null,
      axis_topic_id: row.axis_topic_id !== null && row.axis_topic_id !== undefined ? Number(row.axis_topic_id) : null,
      axis_name: row.axis_name ? String(row.axis_name) : null,
      axis_color: row.axis_color ? String(row.axis_color) : null,
      rubric_data: parseRubricSafe(row.rubric_data),
      tags,
      repertoires: linkedRepertoires,
      files,
    };
  }

  router.get('/essays', (req, res) => {
    const q = req.query.q ? String(req.query.q).trim() : '';
    const graderId = req.query.graderId ? Number(req.query.graderId) : null;
    const status = req.query.status ? String(req.query.status) : null;
    const board = req.query.board ? String(req.query.board) : null;
    const axisId = req.query.axisId ? Number(req.query.axisId) : null;

    let sql = `SELECT e.*, g.name as grader_name, g.color as grader_color, ex.name as exam_name,
                      ax.name as axis_name, ax.color as axis_color
               FROM essays e
               LEFT JOIN essay_graders g ON g.id = e.grader_id
               LEFT JOIN exams ex ON ex.id = e.exam_id
               LEFT JOIN axes ax ON ax.id = e.axis_id
               WHERE e.deleted_at IS NULL`;
    const params: unknown[] = [];
    if (q) {
      sql += ' AND e.theme LIKE ?';
      params.push(`%${q}%`);
    }
    if (graderId) {
      sql += ' AND e.grader_id = ?';
      params.push(graderId);
    }
    if (status) {
      sql += ' AND e.status = ?';
      params.push(status);
    }
    if (board && ['ENEM', 'UNIRV', 'UFG', 'FUVEST'].includes(board)) {
      sql += " AND COALESCE(e.exam_board, 'ENEM') = ?";
      params.push(board);
    }
    if (axisId) {
      sql += ' AND e.axis_id = ?';
      params.push(axisId);
    }
    sql += ' ORDER BY e.done_date DESC, e.id DESC';
    const rows = db.prepare(sql).all(...params) as Array<Record<string, unknown>>;
    res.json(rows.map(hydrateEssay));
  });

  router.get('/essays/:id', (req, res) => {
    const id = Number(req.params.id);
    const row = db
      .prepare(
        `SELECT e.*, g.name as grader_name, g.color as grader_color, ex.name as exam_name,
                ax.name as axis_name, ax.color as axis_color
         FROM essays e
         LEFT JOIN essay_graders g ON g.id = e.grader_id
         LEFT JOIN exams ex ON ex.id = e.exam_id
         LEFT JOIN axes ax ON ax.id = e.axis_id
         WHERE e.id = ? AND e.deleted_at IS NULL`
      )
      .get(id) as Record<string, unknown> | undefined;
    if (!row) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Redação não encontrada' } });
      return;
    }

    const board = String(row.exam_board || 'ENEM');
    const prev = db
      .prepare(
        `SELECT id, theme, exam_board, max_score, done_date, c1, c2, c3, c4, c5, total
         FROM essays
         WHERE deleted_at IS NULL AND status IN ('graded','zero')
           AND COALESCE(exam_board, 'ENEM') = ?
           AND id != ? AND (done_date < ? OR (done_date = ? AND id < ?))
         ORDER BY done_date DESC, id DESC LIMIT 1`
      )
      .get(board, id, row.done_date, row.done_date, id);

    res.json({ ...hydrateEssay(row), previous: prev ?? null });
  });

  const compVal = z.number().int().refine((v) => v >= 0 && v <= 200 && v % 40 === 0, 'Nota deve ser 0, 40, 80, 120, 160 ou 200').nullable().optional();

  function evaluateEssayScoring(input: {
    exam_board: ExamBoard;
    c1?: number | null;
    c2?: number | null;
    c3?: number | null;
    c4?: number | null;
    c5?: number | null;
    status?: string;
    zero_reason?: string | null;
    grader_id?: number | null;
    line_count?: number | null;
    rubric_data?: unknown;
  }) {
    const board = input.exam_board || 'ENEM';
    if (board === 'UNIRV') {
      const rubric = parseRubricSafe(input.rubric_data) as Partial<UniRvEssayRubric> | null;
      const computed = computeUniRvEssayScore(rubric, input.line_count, input.status);
      const status =
        input.status === 'draft' || input.status === 'waiting'
          ? input.status
          : computed.isEliminated
            ? 'zero'
            : input.status ?? 'graded';
      const total = status === 'draft' || status === 'waiting' ? null : status === 'zero' ? 0 : computed.total;
      const zeroReason = status === 'zero' ? (input.zero_reason || computed.eliminationReason || 'Eliminada (UniRV)') : null;
      return {
        maxScore: 8,
        status: status as 'draft' | 'waiting' | 'graded' | 'zero',
        total,
        c1: null,
        c2: null,
        c3: null,
        c4: null,
        c5: null,
        zeroReason,
        rubricJson: rubric ? JSON.stringify({ ...rubric, board: 'UNIRV' }) : null,
      };
    }

    if (board === 'UFG') {
      const rubric = parseRubricSafe(input.rubric_data) as Partial<UfgEssayRubric> | null;
      const computed = computeUfgEssayScore(rubric, input.status);
      const status =
        input.status === 'draft' || input.status === 'waiting'
          ? input.status
          : computed.isEliminated
            ? 'zero'
            : input.status ?? 'graded';
      const total = status === 'draft' || status === 'waiting' ? null : status === 'zero' ? 0 : computed.total;
      const zeroReason = status === 'zero' ? (input.zero_reason || rubric?.elimination_reason || 'Eliminada (UFG)') : null;
      return {
        maxScore: 24,
        status: status as 'draft' | 'waiting' | 'graded' | 'zero',
        total,
        c1: null,
        c2: null,
        c3: null,
        c4: null,
        c5: null,
        zeroReason,
        rubricJson: rubric ? JSON.stringify({ ...rubric, board: 'UFG' }) : null,
      };
    }

    if (board === 'FUVEST') {
      const rubric = parseRubricSafe(input.rubric_data) as Partial<FuvestEssayRubric> | null;
      const computed = computeFuvestEssayScore(rubric, input.status);
      const status =
        input.status === 'draft' || input.status === 'waiting'
          ? input.status
          : computed.isEliminated
            ? 'zero'
            : input.status ?? 'graded';
      const total = status === 'draft' || status === 'waiting' ? null : status === 'zero' ? 0 : computed.total50;
      const zeroReason = status === 'zero' ? (input.zero_reason || computed.zeroReason || 'Zerada (FUVEST)') : null;
      return {
        maxScore: 50,
        status: status as 'draft' | 'waiting' | 'graded' | 'zero',
        total,
        c1: computed.perCriterion.tema_coletanea_autoria.level,
        c2: computed.perCriterion.tipo_genero.level,
        c3: computed.perCriterion.coesao_coerencia.level,
        c4: computed.perCriterion.norma_vocabulario.level,
        c5: null,
        zeroReason,
        rubricJson: rubric
          ? JSON.stringify({ ...rubric, board: 'FUVEST', rubric_version: computed.rubricVersion })
          : null,
      };
    }

    const score = computeEssayScore(input);
    const status = (input.status ?? (score.isComplete && input.grader_id ? 'graded' : 'waiting')) as 'draft' | 'waiting' | 'graded' | 'zero';
    if (status === 'zero') {
      return {
        maxScore: 1000,
        status: 'zero' as const,
        total: 0,
        c1: 0,
        c2: 0,
        c3: 0,
        c4: 0,
        c5: 0,
        zeroReason: input.zero_reason ?? null,
        rubricJson: null,
      };
    }
    return {
      maxScore: 1000,
      status,
      total: score.isComplete ? score.total : null,
      c1: input.c1 ?? null,
      c2: input.c2 ?? null,
      c3: input.c3 ?? null,
      c4: input.c4 ?? null,
      c5: input.c5 ?? null,
      zeroReason: input.zero_reason ?? null,
      rubricJson: null,
    };
  }

  router.post('/essays', (req, res) => {
    const schema = z.object({
      exam_board: z.enum(['ENEM', 'UNIRV', 'UFG', 'FUVEST']).default('ENEM'),
      line_count: z.number().int().min(0).max(60).nullable().optional(),
      essay_title: z.string().max(200).nullable().optional(),
      theme_option: z.string().max(16).nullable().optional(),
      rubric_data: z.any().nullable().optional(),
      theme: z.string().trim().min(3, 'Tema deve ter ao menos 3 caracteres').max(200),
      done_date: z.string(),
      graded_date: z.string().nullable().optional(),
      grader_id: z.number().int().nullable().optional(),
      c1: compVal,
      c2: compVal,
      c3: compVal,
      c4: compVal,
      c5: compVal,
      c1_comment: z.string().nullable().optional(),
      c2_comment: z.string().nullable().optional(),
      c3_comment: z.string().nullable().optional(),
      c4_comment: z.string().nullable().optional(),
      c5_comment: z.string().nullable().optional(),
      status: z.enum(['draft', 'waiting', 'graded', 'zero']).optional(),
      zero_reason: z.string().nullable().optional(),
      comment: z.string().nullable().optional(),
      tags: z.array(z.string()).default([]),
      time_spent_sec: z.number().int().nullable().optional(),
      origin: z.enum(['free', 'exam', 'enem_past', 'unirv_past', 'ufg_past', 'fuvest_past', 'course']).default('free'),
      exam_id: z.number().int().nullable().optional(),
      axis_id: z.number().int().nullable().optional(),
      axis_topic_id: z.number().int().nullable().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION', message: parsed.error.issues[0]?.message || 'Dados inválidos' } });
      return;
    }
    const d = parsed.data;
    if (d.graded_date && d.graded_date < d.done_date) {
      res.status(400).json({ error: { code: 'INVALID_DATES', message: 'A data de correção não pode ser anterior à data de realização.' } });
      return;
    }

    const evaluated = evaluateEssayScoring({
      exam_board: d.exam_board,
      c1: d.c1,
      c2: d.c2,
      c3: d.c3,
      c4: d.c4,
      c5: d.c5,
      status: d.status,
      zero_reason: d.zero_reason,
      grader_id: d.grader_id,
      line_count: d.line_count,
      rubric_data: d.rubric_data,
    });

    if (d.exam_board === 'ENEM' && evaluated.status === 'zero' && !evaluated.zeroReason) {
      res.status(400).json({ error: { code: 'ZERO_REASON', message: 'Informe o motivo da redação zerada.' } });
      return;
    }

    let resolvedAxisId: number | null = d.axis_id ?? null;
    if (!resolvedAxisId) {
      const axesRaw = db
        .prepare('SELECT id, name, slug, keywords_json FROM axes WHERE deleted_at IS NULL AND archived = 0')
        .all() as Array<{ id: number; name: string; slug: string; keywords_json: string | null }>;
      const axesForClassifier: Array<Pick<Axis, 'id' | 'name' | 'slug' | 'keywords'>> = axesRaw.map((ax) => {
        let keywords: string[] = [];
        try {
          const parsedKw = ax.keywords_json ? JSON.parse(ax.keywords_json) : [];
          if (Array.isArray(parsedKw)) keywords = parsedKw.map(String);
        } catch {
          keywords = [];
        }
        return { id: ax.id, name: ax.name, slug: ax.slug, keywords };
      });
      resolvedAxisId = classifyEssayAxisDeterministic(d.theme, d.tags, axesForClassifier).axisId;
    }

    const now = Date.now();
    const tx = db.transaction(() => {
      const info = db
        .prepare(
          `INSERT INTO essays (
            exam_board, max_score, line_count, essay_title, theme_option, rubric_data,
            theme, done_date, graded_date, grader_id, c1, c2, c3, c4, c5,
            c1_comment, c2_comment, c3_comment, c4_comment, c5_comment,
            total, status, zero_reason, comment, tags, time_spent_sec, origin, exam_id, axis_id, axis_topic_id, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          d.exam_board, evaluated.maxScore, d.line_count ?? null, d.essay_title ?? null, d.theme_option ?? null, evaluated.rubricJson,
          d.theme, d.done_date, d.graded_date ?? null, d.grader_id ?? null,
          evaluated.c1, evaluated.c2, evaluated.c3, evaluated.c4, evaluated.c5,
          d.c1_comment ?? null, d.c2_comment ?? null, d.c3_comment ?? null, d.c4_comment ?? null, d.c5_comment ?? null,
          evaluated.total, evaluated.status, evaluated.zeroReason, d.comment ?? null,
          JSON.stringify(d.tags), d.time_spent_sec ?? null, d.origin, d.exam_id ?? null, resolvedAxisId, d.axis_topic_id ?? null, now, now
        );
      const id = Number(info.lastInsertRowid);
      if (d.exam_id) {
        db.prepare('UPDATE exams SET essay_id = ?, essay_max_score = COALESCE(essay_max_score, ?), updated_at = ? WHERE id = ?').run(
          id,
          evaluated.maxScore,
          now,
          d.exam_id
        );
      }
      logActivity(db, 'essay', id, 'create', `Redação ${d.exam_board} "${d.theme}" adicionada (${evaluated.total ?? 'em aberto'}/${evaluated.maxScore})`);
      return id;
    });
    const id = tx();
    const row = db.prepare('SELECT e.*, g.name as grader_name, g.color as grader_color, ax.name as axis_name, ax.color as axis_color FROM essays e LEFT JOIN essay_graders g ON g.id = e.grader_id LEFT JOIN axes ax ON ax.id = e.axis_id WHERE e.id = ?').get(id) as Record<string, unknown>;
    res.status(201).json(hydrateEssay(row));
  });

  router.patch('/essays/:id', (req, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM essays WHERE id = ? AND deleted_at IS NULL').get(id) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Redação não encontrada' } });
      return;
    }

    const merged = { ...existing, ...req.body };
    if (merged.graded_date && merged.done_date && String(merged.graded_date) < String(merged.done_date)) {
      res.status(400).json({ error: { code: 'INVALID_DATES', message: 'A data de correção não pode ser anterior à de realização.' } });
      return;
    }
    const board = String(merged.exam_board || 'ENEM') as ExamBoard;
    const evaluated = evaluateEssayScoring({
      exam_board: board,
      c1: merged.c1 as number | null | undefined,
      c2: merged.c2 as number | null | undefined,
      c3: merged.c3 as number | null | undefined,
      c4: merged.c4 as number | null | undefined,
      c5: merged.c5 as number | null | undefined,
      status: req.body.status !== undefined ? String(req.body.status) : String(merged.status),
      zero_reason: merged.zero_reason as string | null | undefined,
      grader_id: merged.grader_id as number | null | undefined,
      line_count: merged.line_count !== undefined && merged.line_count !== null ? Number(merged.line_count) : null,
      rubric_data: merged.rubric_data,
    });
    const now = Date.now();

    db.prepare(
      `UPDATE essays SET
        exam_board = ?, max_score = ?, line_count = ?, essay_title = ?, theme_option = ?, rubric_data = ?,
        theme = ?, done_date = ?, graded_date = ?, grader_id = ?,
        c1 = ?, c2 = ?, c3 = ?, c4 = ?, c5 = ?,
        c1_comment = ?, c2_comment = ?, c3_comment = ?, c4_comment = ?, c5_comment = ?,
        total = ?, status = ?, zero_reason = ?, comment = ?, tags = ?, time_spent_sec = ?, origin = ?,
        axis_id = ?, axis_topic_id = ?, updated_at = ?
       WHERE id = ?`
    ).run(
      board, evaluated.maxScore, merged.line_count ?? null, merged.essay_title ?? null, merged.theme_option ?? null, evaluated.rubricJson,
      merged.theme, merged.done_date, merged.graded_date ?? null, merged.grader_id ?? null,
      evaluated.c1, evaluated.c2, evaluated.c3, evaluated.c4, evaluated.c5,
      merged.c1_comment ?? null, merged.c2_comment ?? null, merged.c3_comment ?? null, merged.c4_comment ?? null, merged.c5_comment ?? null,
      evaluated.total, evaluated.status, evaluated.zeroReason, merged.comment ?? null,
      Array.isArray(merged.tags) ? JSON.stringify(merged.tags) : String(merged.tags || '[]'),
      merged.time_spent_sec ?? null, merged.origin ?? 'free',
      merged.axis_id ?? null, merged.axis_topic_id ?? null, now, id
    );
    logActivity(db, 'essay', id, 'update', `Redação "${merged.theme}" atualizada`);
    const row = db.prepare('SELECT e.*, g.name as grader_name, g.color as grader_color, ax.name as axis_name, ax.color as axis_color FROM essays e LEFT JOIN essay_graders g ON g.id = e.grader_id LEFT JOIN axes ax ON ax.id = e.axis_id WHERE e.id = ?').get(id) as Record<string, unknown>;
    res.json(hydrateEssay(row));
  });

  router.post('/essays/:id/duplicate', (req, res) => {
    const id = Number(req.params.id);
    const e = db.prepare('SELECT * FROM essays WHERE id = ? AND deleted_at IS NULL').get(id) as Record<string, unknown> | undefined;
    if (!e) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Redação não encontrada' } });
      return;
    }
    const now = Date.now();
    const info = db
      .prepare(
        `INSERT INTO essays (
          exam_board, max_score, line_count, essay_title, theme_option, rubric_data,
          theme, done_date, graded_date, grader_id, c1, c2, c3, c4, c5,
          c1_comment, c2_comment, c3_comment, c4_comment, c5_comment,
          total, status, zero_reason, comment, tags, time_spent_sec, origin, axis_id, axis_topic_id, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        e.exam_board ?? 'ENEM', e.max_score ?? 1000, e.line_count ?? null, e.essay_title ?? null, e.theme_option ?? null, e.rubric_data ?? null,
        `${e.theme} (cópia)`, e.done_date, e.graded_date, e.grader_id, e.c1, e.c2, e.c3, e.c4, e.c5,
        e.c1_comment ?? null, e.c2_comment ?? null, e.c3_comment ?? null, e.c4_comment ?? null, e.c5_comment ?? null,
        e.total, e.status, e.zero_reason, e.comment, e.tags, e.time_spent_sec, e.origin, e.axis_id ?? null, e.axis_topic_id ?? null, now, now
      );
    const inserted = db.prepare('SELECT e.*, ax.name as axis_name, ax.color as axis_color FROM essays e LEFT JOIN axes ax ON ax.id = e.axis_id WHERE e.id = ?').get(Number(info.lastInsertRowid)) as Record<string, unknown>;
    res.status(201).json(hydrateEssay(inserted));
  });

  router.delete('/essays/:id', (req, res) => {
    const id = Number(req.params.id);
    const now = Date.now();
    const tx = db.transaction(() => {
      db.prepare('UPDATE essays SET deleted_at = ?, updated_at = ? WHERE id = ?').run(now, now, id);
      db.prepare('UPDATE exams SET essay_id = NULL, updated_at = ? WHERE essay_id = ?').run(now, id);
      logActivity(db, 'essay', id, 'delete', `Redação #${id} movida para a lixeira`);
    });
    tx();
    res.json({ ok: true });
  });

  registerUpload('/essays/:id/files', 'files', 'array', 20, async (req, res) => {
    const essayId = Number(req.params.id);
    const kind = req.body?.kind === 'feedback' ? 'feedback' : 'essay';
    const files = req.files || [];

    const validated: Array<{ file: (typeof files)[number]; mime: 'image/jpeg' | 'image/png' | 'image/webp' | 'application/pdf' }> = [];
    for (const f of files) {
      const bytes = await platform.readUploadedPayloadBytes(f);
      const detected = detectMagicMime(bytes);
      if (!detected) {
        for (const x of files) {
          if (x.filename) await platform.deleteStoredFile(x.filename);
        }
        res.status(400).json({ error: { code: 'INVALID_FILE_TYPE', message: 'Converta para JPG, PNG, WebP ou PDF' } });
        return;
      }
      validated.push({ file: f, mime: detected });
    }

    const maxPos = Number((db.prepare('SELECT COALESCE(MAX(position), -1) as m FROM essay_files WHERE essay_id = ?').get(essayId) as { m: number }).m);
    const now = Date.now();
    const stmt = db.prepare(
      'INSERT INTO essay_files (essay_id, kind, path, original_name, mime, size, position, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    );
    const inserted = [];
    for (let i = 0; i < validated.length; i++) {
      const { file, mime } = validated[i];
      const saved = await platform.saveUploadedFile(file, mime);
      const info = stmt.run(essayId, kind, saved.storedName, file.originalname, saved.mime ?? mime, saved.size, maxPos + 1 + i, now);
      inserted.push(db.prepare('SELECT * FROM essay_files WHERE id = ?').get(Number(info.lastInsertRowid)));
    }
    res.status(201).json(inserted);
  });

  router.put('/essays/:id/files/reorder', (req, res) => {
    const ids = z.array(z.number().int()).parse(req.body.fileIds);
    const stmt = db.prepare('UPDATE essay_files SET position = ? WHERE id = ? AND essay_id = ?');
    const essayId = Number(req.params.id);
    const tx = db.transaction(() => {
      ids.forEach((fid, idx) => stmt.run(idx, fid, essayId));
    });
    tx();
    res.json({ ok: true });
  });

  router.delete('/essays/:id/files/:fileId', async (req, res) => {
    const fileId = Number(req.params.fileId);
    const row = db.prepare('SELECT path FROM essay_files WHERE id = ?').get(fileId) as { path: string } | undefined;
    db.prepare('DELETE FROM essay_files WHERE id = ?').run(fileId);
    if (row) {
      await platform.deleteStoredFile(row.path.split(/[\\/]/).pop() || row.path);
    }
    res.json({ ok: true });
  });

  // ---------------- EXAM SESSIONS & SIMULADOS ----------------
  router.get('/exam-sessions', (req, res) => {
    const includeArchived = req.query.archived === '1';
    const rows = db
      .prepare(
        `SELECT es.*,
          (SELECT COUNT(*) FROM exams e WHERE e.session_id = es.id AND e.deleted_at IS NULL) as exam_count,
          (SELECT MAX(e.date) FROM exams e WHERE e.session_id = es.id AND e.deleted_at IS NULL AND e.status = 'done') as last_exam_date
         FROM exam_sessions es
         WHERE es.deleted_at IS NULL ${includeArchived ? '' : 'AND es.archived = 0'}
         ORDER BY es.is_system DESC, es.position ASC, es.id ASC`
      )
      .all() as Array<Record<string, unknown>>;

    const enriched = rows.map((s) => {
      const totals = db
        .prepare(
          `SELECT COALESCE(SUM(b.correct),0) as c, COALESCE(SUM(MAX(0, b.questions - COALESCE(b.annulled, 0))),0) as q
           FROM exams e JOIN exam_blocks b ON b.exam_id = e.id
           WHERE e.session_id = ? AND e.deleted_at IS NULL AND e.status = 'done'`
        )
        .get(s.id) as { c: number; q: number };
      return {
        ...s,
        avg_percent: totals.q > 0 ? Math.round((totals.c / totals.q) * 100) : null,
      };
    });
    res.json(enriched);
  });

  router.post('/exam-sessions', (req, res) => {
    const schema = z.object({
      name: z.string().trim().min(2).max(100),
      color: z.string().default('#FF7A1F'),
      icon: z.string().nullable().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION', message: 'Nome da sessão inválido' } });
      return;
    }
    const d = parsed.data;
    const now = Date.now();
    const pos = Number((db.prepare('SELECT COALESCE(MAX(position), 0) as m FROM exam_sessions').get() as { m: number }).m) + 1;
    const info = db
      .prepare("INSERT INTO exam_sessions (name, color, icon, position, kind, is_system, archived, created_at, updated_at) VALUES (?, ?, ?, ?, 'custom', 0, 0, ?, ?)")
      .run(d.name, d.color, d.icon ?? 'layers', pos, now, now);
    const id = Number(info.lastInsertRowid);
    logActivity(db, 'exam_session', id, 'create', `Sessão de simulados "${d.name}" criada`);
    res.status(201).json(db.prepare('SELECT * FROM exam_sessions WHERE id = ?').get(id));
  });

  router.patch('/exam-sessions/:id', (req, res) => {
    const id = Number(req.params.id);
    const { name, color, icon, archived } = req.body;
    db.prepare(
      'UPDATE exam_sessions SET name = COALESCE(?, name), color = COALESCE(?, color), icon = COALESCE(?, icon), archived = COALESCE(?, archived), updated_at = ? WHERE id = ?'
    ).run(name ?? null, color ?? null, icon ?? null, archived ?? null, Date.now(), id);
    res.json(db.prepare('SELECT * FROM exam_sessions WHERE id = ?').get(id));
  });

  router.delete('/exam-sessions/:id', async (req, res) => {
    const id = Number(req.params.id);
    const sess = db.prepare('SELECT is_system, name FROM exam_sessions WHERE id = ?').get(id) as { is_system: number; name: string } | undefined;
    if (!sess) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Sessão não encontrada' } });
      return;
    }
    if (Number(sess.is_system) === 1) {
      res.status(400).json({ error: { code: 'SYSTEM_SESSION', message: 'Esta sessão de provas anteriores do sistema não pode ser excluída.' } });
      return;
    }
    const now = Date.now();
    await createBackupArchive(db, platform, { kind: 'pre_action', includeUploads: false });
    const tx = db.transaction(() => {
      db.prepare('UPDATE exams SET deleted_at = ?, updated_at = ? WHERE session_id = ? AND deleted_at IS NULL').run(now, now, id);
      db.prepare('UPDATE exam_sessions SET deleted_at = ?, updated_at = ? WHERE id = ?').run(now, now, id);
      logActivity(db, 'exam_session', id, 'delete', `Sessão "${sess.name}" movida para a lixeira`);
    });
    tx();
    res.json({ ok: true });
  });

  function parseAnswersSafe(raw: string | null | undefined) {
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : null;
    } catch {
      return null;
    }
  }

  function hydrateExam<T extends Record<string, unknown>>(exam: T) {
    const id = Number(exam.id);
    const rawBlocks = db
      .prepare('SELECT * FROM exam_blocks WHERE exam_id = ? ORDER BY COALESCE(start_question, id) ASC, id ASC')
      .all(id) as ExamBlock[];
    const blocks = rawBlocks.map((b) => ({
      ...b,
      answers: parseAnswersSafe(b.answers_json),
    }));
    const files = db.prepare('SELECT * FROM exam_files WHERE exam_id = ? ORDER BY id ASC').all(id);
    const splits = db.prepare('SELECT * FROM exam_splits WHERE exam_id = ? ORDER BY at_sec ASC').all(id);
    const discursiveItems = db
      .prepare(
        "SELECT * FROM exam_discursive_items WHERE exam_id = ? ORDER BY area ASC, question_number ASC, COALESCE(subitem, '') ASC, id ASC"
      )
      .all(id) as ExamDiscursiveItem[];
    let essayTotal: number | null = null;
    let hydratedEssay: ReturnType<typeof hydrateEssay> | null = null;
    if (exam.essay_id) {
      const ess = db
        .prepare(
          `SELECT e.*, g.name as grader_name, g.color as grader_color, ax.name as axis_name, ax.color as axis_color
           FROM essays e
           LEFT JOIN essay_graders g ON g.id = e.grader_id
           LEFT JOIN axes ax ON ax.id = e.axis_id
           WHERE e.id = ? AND e.deleted_at IS NULL`
        )
        .get(exam.essay_id) as Record<string, unknown> | undefined;
      if (ess) {
        hydratedEssay = hydrateEssay(ess);
        essayTotal = (ess.total as number | null) ?? null;
      }
    }
    const totalCorrect = blocks.reduce((a, b) => a + b.correct, 0);
    const totalQuestions = blocks.reduce((a, b) => a + b.questions, 0);
    const totalAnnulled = blocks.reduce((a, b) => a + (b.annulled ?? 0), 0);
    const effectiveQuestions = Math.max(0, totalQuestions - totalAnnulled);
    const board = (String(exam.exam_board || 'ENEM') as ExamBoard);
    const fuvestPhase = exam.fuvest_phase ? (String(exam.fuvest_phase) as FuvestPhase) : null;
    const fuvestFormat = exam.fuvest_format ? (String(exam.fuvest_format) as FuvestFormat) : null;
    const fuvestDay2Type =
      exam.fuvest_day2_type !== null && exam.fuvest_day2_type !== undefined
        ? (Number(exam.fuvest_day2_type) as FuvestDay2Type)
        : null;

    let percent = effectiveQuestions > 0 ? Math.round((totalCorrect / effectiveQuestions) * 100) : 0;
    if (board === 'FUVEST' && fuvestPhase && fuvestPhase !== 'fase1') {
      const dayScore = computeFuvestDayScore({
        phase: fuvestPhase,
        blocks,
        discursiveItems,
        essayTotal,
      });
      if (dayScore.dayTotal100 !== null) {
        percent = Math.round(dayScore.dayTotal100);
      }
    }

    return {
      ...exam,
      name: String(exam.name || ''),
      exam_board: board,
      exam_edition: exam.exam_edition ? String(exam.exam_edition) : null,
      shift_kind: exam.shift_kind ? String(exam.shift_kind) : null,
      foreign_language: exam.foreign_language ? String(exam.foreign_language) : null,
      fuvest_phase: fuvestPhase,
      fuvest_format: fuvestFormat,
      fuvest_booklet: exam.fuvest_booklet ? String(exam.fuvest_booklet) : null,
      fuvest_day2_type: fuvestDay2Type,
      fuvest_career: exam.fuvest_career ? String(exam.fuvest_career) : null,
      fuvest_is_simulado: Number(exam.fuvest_is_simulado ?? 0),
      essay_max_score:
        exam.essay_max_score !== null && exam.essay_max_score !== undefined
          ? Number(exam.essay_max_score)
          : board === 'UNIRV'
            ? 8
            : board === 'UFG' && exam.shift_kind !== 'vespertino'
              ? 24
              : board === 'FUVEST' && fuvestPhase === 'fase2_dia1'
                ? 50
                : board === 'ENEM'
                  ? 1000
                  : null,
      delivery_mode: (exam.delivery_mode as string) || 'digital',
      booklet_color: (exam.booklet_color as string | null) ?? null,
      unirv_model: ((exam.unirv_model as UniRvModel) || 'multiple_choice'),
      predicted_score:
        exam.predicted_score !== null && exam.predicted_score !== undefined ? Number(exam.predicted_score) : null,
      predicted_percent:
        exam.predicted_percent !== null && exam.predicted_percent !== undefined ? Number(exam.predicted_percent) : null,
      perceived_fatigue:
        exam.perceived_fatigue !== null && exam.perceived_fatigue !== undefined ? Number(exam.perceived_fatigue) : null,
      calibration_note: exam.calibration_note ? String(exam.calibration_note) : null,
      target_duration_sec:
        exam.target_duration_sec !== null && exam.target_duration_sec !== undefined ? Number(exam.target_duration_sec) : null,
      essay_duration_sec:
        exam.essay_duration_sec !== null && exam.essay_duration_sec !== undefined ? Number(exam.essay_duration_sec) : null,
      blocks: blocks.map((b) => ({ ...b, annulled: b.annulled ?? 0 })),
      discursive_items: discursiveItems,
      files,
      splits,
      official_answers: (() => {
        if (!exam.official_answers_json || typeof exam.official_answers_json !== 'string') return null;
        try {
          const parsed = JSON.parse(exam.official_answers_json);
          return parsed && typeof parsed === 'object' ? parsed : null;
        } catch {
          return null;
        }
      })(),
      essay_total: essayTotal,
      essay: hydratedEssay,
      total_correct: totalCorrect,
      total_questions: totalQuestions,
      total_annulled: totalAnnulled,
      effective_questions: effectiveQuestions,
      percent,
    };
  }

  router.get('/exams/diagnostics', (_req, res) => {
    const examRows = db
      .prepare(
        `SELECT e.*, es.name as session_name, es.kind as session_kind
         FROM exams e JOIN exam_sessions es ON es.id = e.session_id
         WHERE e.deleted_at IS NULL
         ORDER BY e.date DESC, e.id DESC`
      )
      .all() as Array<Record<string, unknown>>;
    const exams = examRows.map(hydrateExam) as unknown as Exam[];
    const errorRows = db
      .prepare('SELECT * FROM errors WHERE deleted_at IS NULL')
      .all() as unknown as ErrorNote[];
    res.json(buildExamDiagnostics(exams, errorRows));
  });

  router.get('/exams', (req, res) => {
    const sessionId = req.query.sessionId ? Number(req.query.sessionId) : null;
    const kind = req.query.kind ? String(req.query.kind) : null;
    let sql = `SELECT e.*, es.name as session_name, es.kind as session_kind
               FROM exams e JOIN exam_sessions es ON es.id = e.session_id
               WHERE e.deleted_at IS NULL`;
    const params: unknown[] = [];
    if (sessionId) {
      sql += ' AND e.session_id = ?';
      params.push(sessionId);
    }
    if (kind && ['custom', 'enem_past', 'unirv_past', 'ufg_past', 'fuvest_past'].includes(kind)) {
      sql += ' AND es.kind = ?';
      params.push(kind);
    }
    sql += ' ORDER BY e.date DESC, e.id DESC';
    const rows = db.prepare(sql).all(...params) as Array<Record<string, unknown>>;
    res.json(rows.map(hydrateExam));
  });

  router.get('/exams/:id', (req, res) => {
    const id = Number(req.params.id);
    const row = db
      .prepare(
        `SELECT e.*, es.name as session_name, es.kind as session_kind
         FROM exams e JOIN exam_sessions es ON es.id = e.session_id
         WHERE e.id = ? AND e.deleted_at IS NULL`
      )
      .get(id) as Record<string, unknown> | undefined;
    if (!row) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Simulado não encontrado' } });
      return;
    }
    res.json(hydrateExam(row));
  });

  router.post('/exams', (req, res) => {
    const areaEnum = z.enum(ALL_EXAM_AREA_CODES as [ExamArea, ...ExamArea[]]);
    const schema = z.object({
      session_id: z.coerce.number().int().positive(),
      name: z.string().trim().min(2, 'O nome do simulado deve ter pelo menos 2 caracteres').max(160),
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Informe uma data válida para o simulado'),
      color: z.string().default('#FF7A1F'),
      exam_board: z.enum(['ENEM', 'UNIRV', 'UFG', 'FUVEST']).default('ENEM'),
      exam_edition: z.string().max(40).nullable().optional(),
      unirv_model: z.enum(['multiple_choice', 'true_false']).optional(),
      shift_kind: z.enum(['completo', 'matutino', 'vespertino']).nullable().optional(),
      foreign_language: z.string().max(40).nullable().optional(),
      fuvest_phase: z.enum(['fase1', 'fase2_dia1', 'fase2_dia2', 'competencias_especificas']).nullable().optional(),
      fuvest_format: z.enum(['v2027', 'v2028']).nullable().optional(),
      fuvest_booklet: z.string().max(40).nullable().optional(),
      fuvest_day2_type: z.coerce.number().int().min(1).max(6).nullable().optional(),
      fuvest_career: z.string().max(120).nullable().optional(),
      fuvest_is_simulado: z.union([z.boolean(), z.number().int().min(0).max(1)]).optional(),
      fuvest_question_count: z.coerce.number().int().min(10).max(120).optional(),
      day2_disciplines: z
        .array(
          z.object({
            area: areaEnum,
            questions: z.coerce.number().int().min(1).max(12).optional(),
          })
        )
        .optional(),
      split_mode: z.enum(['day', 'area']).default('day'),
      day_choice: z.enum(['1', '2', 'both']).optional(),
      areas: z.array(areaEnum).optional(),
      questions_per_area: z.record(z.string(), z.coerce.number().int().min(0).max(180)).optional(),
      delivery_mode: z.enum(['printed', 'digital']).default('digital'),
      booklet_color: z.string().nullable().optional(),
      notes: z.string().nullable().optional(),
      predicted_score: z.coerce.number().min(0).max(1100).nullable().optional(),
      predicted_percent: z.coerce.number().min(0).max(100).nullable().optional(),
      perceived_fatigue: z.coerce.number().int().min(1).max(5).nullable().optional(),
      calibration_note: z.string().max(1000).nullable().optional(),
      create_todo_and_event: z.boolean().optional(),
    });

    const rawBody = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const normalizedBody: Record<string, unknown> = { ...rawBody };
    const requestedBoard =
      rawBody.exam_board === 'UNIRV' || rawBody.exam_board === 'UFG' || rawBody.exam_board === 'FUVEST'
        ? rawBody.exam_board
        : 'ENEM';

    if (rawBody.questions_per_area && typeof rawBody.questions_per_area === 'object' && requestedBoard === 'ENEM') {
      const splitMode = rawBody.split_mode === 'area' ? 'area' : 'day';
      const dayChoice = rawBody.day_choice;
      const activeAreas: string[] =
        splitMode === 'day'
          ? dayChoice === '1'
            ? ['LC', 'CH']
            : dayChoice === '2'
              ? ['CN', 'MT']
              : ['LC', 'CH', 'CN', 'MT']
          : Array.isArray(rawBody.areas) && rawBody.areas.length > 0
            ? rawBody.areas.map(String)
            : ['MT'];
      const filteredQ: Record<string, unknown> = {};
      for (const area of activeAreas) {
        const val = (rawBody.questions_per_area as Record<string, unknown>)[area];
        if (val !== undefined && val !== null && val !== '') {
          filteredQ[area] = val;
        }
      }
      normalizedBody.questions_per_area = filteredQ;
    }

    const parsed = schema.safeParse(normalizedBody);
    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0];
      const detail = firstIssue?.message && !firstIssue.message.startsWith('Invalid')
        ? firstIssue.message
        : firstIssue?.path?.length
          ? `campo "${firstIssue.path.join('.')}" inválido`
          : '';
      res.status(400).json({
        error: {
          code: 'VALIDATION',
          message: detail ? `Dados do simulado inválidos: ${detail}` : 'Dados do simulado inválidos',
        },
      });
      return;
    }
    const d = parsed.data;
    const sessionExists = db
      .prepare('SELECT id FROM exam_sessions WHERE id = ? AND deleted_at IS NULL')
      .get(d.session_id) as { id: number } | undefined;
    if (!sessionExists) {
      res.status(400).json({
        error: {
          code: 'VALIDATION',
          message: 'Dados do simulado inválidos: selecione ou crie uma sessão válida.',
        },
      });
      return;
    }

    const todayIso = computeStudyDay(Date.now(), getSettingValue(db, 'rolloverHour', 5));
    const isFuture = d.date > todayIso;
    const status = isFuture ? 'scheduled' : 'in_progress';

    let blocksToInsert: Array<{ area: ExamArea; questions: number; start_question: number }> = [];
    let essayMaxScore: number | null = 1000;
    let effectiveShiftKind: string | null = d.shift_kind ?? null;
    let fuvestPhase: FuvestPhase | null = d.exam_board === 'FUVEST' ? (d.fuvest_phase ?? 'fase1') : null;
    let fuvestFormat: FuvestFormat | null = null;
    let fuvestDay2Type: FuvestDay2Type | null = null;
    const fuvestIsSimulado = d.exam_board === 'FUVEST' ? (d.fuvest_is_simulado ? 1 : 0) : 0;

    const uniRvModel: UniRvModel = d.exam_board === 'UNIRV' ? (d.unirv_model ?? 'multiple_choice') : 'multiple_choice';

    if (d.exam_board === 'UNIRV') {
      essayMaxScore = 8;
      effectiveShiftKind = d.shift_kind ?? 'completo';
      if (d.areas && d.areas.length > 0 && uniRvModel === 'multiple_choice') {
        blocksToInsert = d.areas.map((area) => {
          const meta = getExamBlockMeta(area);
          return {
            area,
            questions: Math.max(1, d.questions_per_area?.[area] ?? meta.defaultQuestions),
            start_question: meta.canonicalStart,
          };
        });
      } else {
        blocksToInsert = buildUniRvExamBlocks(uniRvModel).map((b) => ({
          ...b,
          questions: uniRvModel === 'true_false' ? b.questions : Math.max(1, d.questions_per_area?.[b.area] ?? b.questions),
        }));
      }
    } else if (d.exam_board === 'UFG') {
      const shift: UfgShift = d.shift_kind ?? 'completo';
      effectiveShiftKind = shift;
      essayMaxScore = shift === 'vespertino' ? null : 24;
      if (d.split_mode === 'area' && d.areas && d.areas.length > 0) {
        blocksToInsert = d.areas.map((area) => {
          const meta = getExamBlockMeta(area);
          return {
            area,
            questions: Math.max(1, d.questions_per_area?.[area] ?? meta.defaultQuestions),
            start_question: meta.canonicalStart,
          };
        });
      } else {
        blocksToInsert = buildUfgExamBlocks(shift).map((b) => ({
          ...b,
          questions: Math.max(1, d.questions_per_area?.[b.area] ?? b.questions),
        }));
      }
    } else if (d.exam_board === 'FUVEST') {
      fuvestPhase = d.fuvest_phase ?? 'fase1';
      const editionYearMatch = (d.exam_edition || d.name).match(/\b(20\d{2})\b/);
      const editionYear = editionYearMatch ? Number(editionYearMatch[1]) : null;
      fuvestFormat = d.fuvest_format ?? (editionYear && editionYear >= 2028 ? 'v2028' : 'v2027');
      fuvestDay2Type = fuvestPhase === 'fase2_dia2' && fuvestFormat === 'v2028'
        ? ((d.fuvest_day2_type ?? 1) as FuvestDay2Type)
        : null;
      essayMaxScore = fuvestPhase === 'fase2_dia1' ? 50 : null;

      const day2DiscsFromAreas =
        d.day2_disciplines && d.day2_disciplines.length > 0
          ? d.day2_disciplines.map((item) => ({
              area: item.area as FuvestExamArea,
              questions: item.questions ?? d.questions_per_area?.[item.area],
            }))
          : d.areas && d.areas.length > 0
            ? d.areas
                .filter((a) => a.startsWith('FUVEST_D2_') && !a.startsWith('FUVEST_D2_AREA_'))
                .map((a) => ({
                  area: a as FuvestExamArea,
                  questions: d.questions_per_area?.[a],
                }))
            : undefined;

      blocksToInsert = buildFuvestExamBlocks({
        phase: fuvestPhase,
        format: fuvestFormat,
        editionYear,
        questionCount: d.fuvest_question_count ?? d.questions_per_area?.['FUVEST_CG'] ?? null,
        day2Disciplines: day2DiscsFromAreas,
        day2Type: fuvestDay2Type,
      });
    } else {
      let selectedAreas: ExamArea[] = d.areas && d.areas.length > 0 ? d.areas : [];
      if (d.split_mode === 'day') {
        if (d.day_choice === '1') selectedAreas = ['LC', 'CH'];
        else if (d.day_choice === '2') selectedAreas = ['CN', 'MT'];
        else selectedAreas = ['LC', 'CH', 'CN', 'MT'];
      } else if (selectedAreas.length === 0) {
        selectedAreas = ['MT'];
      }
      let cursor = d.split_mode === 'day' && d.day_choice === '2' ? 91 : 1;
      blocksToInsert = selectedAreas.map((area) => {
        const q = Math.max(1, d.questions_per_area?.[area] ?? 45);
        const start = cursor;
        cursor += q;
        return { area, questions: q, start_question: start };
      });
    }

    const now = Date.now();
    const tx = db.transaction(() => {
      const info = db
        .prepare(
          `INSERT INTO exams (
            session_id, name, date, status, color, split_mode, exam_board, unirv_model, exam_edition, shift_kind, foreign_language, essay_max_score,
            delivery_mode, booklet_color, fuvest_phase, fuvest_format, fuvest_booklet, fuvest_day2_type, fuvest_career, fuvest_is_simulado,
            notes, predicted_score, predicted_percent, perceived_fatigue, calibration_note, duration_sec, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`
        )
        .run(
          d.session_id,
          d.name,
          d.date,
          status,
          d.color,
          d.split_mode,
          d.exam_board,
          uniRvModel,
          d.exam_edition ?? null,
          effectiveShiftKind,
          d.foreign_language ?? (d.exam_board === 'UNIRV' || d.exam_board === 'UFG' ? 'Inglês' : null),
          essayMaxScore,
          d.delivery_mode,
          d.booklet_color ?? (d.exam_board === 'UFG' ? 'Tipo A' : null),
          fuvestPhase,
          fuvestFormat,
          d.fuvest_booklet?.trim() || null,
          fuvestDay2Type,
          d.fuvest_career?.trim() || null,
          fuvestIsSimulado,
          d.notes ?? null,
          d.predicted_score ?? null,
          d.predicted_percent ?? null,
          d.perceived_fatigue ?? null,
          d.calibration_note ?? null,
          now,
          now
        );
      const examId = Number(info.lastInsertRowid);

      const blockStmt = db.prepare(
        'INSERT INTO exam_blocks (exam_id, area, questions, start_question, correct, blank, tri_score, time_sec) VALUES (?, ?, ?, ?, 0, 0, NULL, 0)'
      );
      for (const blk of blocksToInsert) {
        blockStmt.run(examId, blk.area, blk.questions, blk.start_question);
      }

      if (isFuture || d.create_todo_and_event) {
        db.prepare(
          "INSERT INTO events (title, start_date, end_date, all_day, start_time, color, category, linked_type, linked_id, created_at, updated_at) VALUES (?, ?, ?, 0, '08:00', ?, 'simulados', 'exam', ?, ?, ?)"
        ).run(d.name, d.date, d.date, d.color, examId, now, now);

        const simSubject = db.prepare("SELECT id FROM subjects WHERE name = 'Simulados' AND deleted_at IS NULL LIMIT 1").get() as { id: number } | undefined;
        if (simSubject) {
          db.prepare(
            "INSERT INTO tasks (subject_id, title, date, start_time, duration_min, done, priority, linked_type, linked_id, created_at, updated_at) VALUES (?, ?, ?, '08:00', 300, 0, 'high', 'exam', ?, ?, ?)"
          ).run(simSubject.id, d.name, d.date, examId, now, now);
        }
      }

      logActivity(db, 'exam', examId, 'create', `Simulado ${d.exam_board} "${d.name}" criado`);
      return examId;
    });

    const examId = tx();
    const row = db.prepare('SELECT * FROM exams WHERE id = ?').get(examId) as Record<string, unknown>;
    res.status(201).json(hydrateExam(row));
  });

  router.patch('/exams/:id', (req, res) => {
    const id = Number(req.params.id);
    const {
      name,
      date,
      color,
      status,
      application_type,
      delivery_mode,
      booklet_color,
      foreign_language,
      shift_kind,
      unirv_model,
      exam_edition,
      fuvest_phase,
      fuvest_format,
      fuvest_booklet,
      fuvest_day2_type,
      fuvest_career,
      fuvest_is_simulado,
      notes,
      predicted_score,
      predicted_percent,
      perceived_fatigue,
      calibration_note,
    } = req.body;
    const now = Date.now();
    const existing = db.prepare('SELECT exam_board, unirv_model FROM exams WHERE id = ?').get(id) as { exam_board?: string; unirv_model?: string } | undefined;
    const nextModel = unirv_model === 'true_false' || unirv_model === 'multiple_choice' ? (unirv_model as UniRvModel) : null;

    const tx = db.transaction(() => {
      db.prepare(
        `UPDATE exams SET
          name = COALESCE(?, name),
          date = COALESCE(?, date),
          color = COALESCE(?, color),
          status = COALESCE(?, status),
          application_type = COALESCE(?, application_type),
          delivery_mode = COALESCE(?, delivery_mode),
          booklet_color = CASE WHEN ? = 1 THEN ? ELSE booklet_color END,
          foreign_language = CASE WHEN ? = 1 THEN ? ELSE foreign_language END,
          shift_kind = COALESCE(?, shift_kind),
          unirv_model = COALESCE(?, unirv_model),
          exam_edition = CASE WHEN ? = 1 THEN ? ELSE exam_edition END,
          fuvest_phase = CASE WHEN ? = 1 THEN ? ELSE fuvest_phase END,
          fuvest_format = CASE WHEN ? = 1 THEN ? ELSE fuvest_format END,
          fuvest_booklet = CASE WHEN ? = 1 THEN ? ELSE fuvest_booklet END,
          fuvest_day2_type = CASE WHEN ? = 1 THEN ? ELSE fuvest_day2_type END,
          fuvest_career = CASE WHEN ? = 1 THEN ? ELSE fuvest_career END,
          fuvest_is_simulado = CASE WHEN ? = 1 THEN ? ELSE fuvest_is_simulado END,
          notes = COALESCE(?, notes),
          predicted_score = CASE WHEN ? = 1 THEN ? ELSE predicted_score END,
          predicted_percent = CASE WHEN ? = 1 THEN ? ELSE predicted_percent END,
          perceived_fatigue = CASE WHEN ? = 1 THEN ? ELSE perceived_fatigue END,
          calibration_note = CASE WHEN ? = 1 THEN ? ELSE calibration_note END,
          updated_at = ?
         WHERE id = ?`
      ).run(
        name ?? null,
        date ?? null,
        color ?? null,
        status ?? null,
        application_type ?? null,
        delivery_mode ?? null,
        booklet_color !== undefined ? 1 : 0,
        booklet_color ?? null,
        foreign_language !== undefined ? 1 : 0,
        foreign_language ?? null,
        shift_kind ?? null,
        nextModel,
        exam_edition !== undefined ? 1 : 0,
        exam_edition ?? null,
        fuvest_phase !== undefined ? 1 : 0,
        fuvest_phase ?? null,
        fuvest_format !== undefined ? 1 : 0,
        fuvest_format ?? null,
        fuvest_booklet !== undefined ? 1 : 0,
        fuvest_booklet ?? null,
        fuvest_day2_type !== undefined ? 1 : 0,
        fuvest_day2_type === null || fuvest_day2_type === '' ? null : Number(fuvest_day2_type),
        fuvest_career !== undefined ? 1 : 0,
        fuvest_career ?? null,
        fuvest_is_simulado !== undefined ? 1 : 0,
        fuvest_is_simulado ? 1 : 0,
        notes ?? null,
        predicted_score !== undefined ? 1 : 0,
        predicted_score === null || predicted_score === '' ? null : Number(predicted_score),
        predicted_percent !== undefined ? 1 : 0,
        predicted_percent === null || predicted_percent === '' ? null : Number(predicted_percent),
        perceived_fatigue !== undefined ? 1 : 0,
        perceived_fatigue === null || perceived_fatigue === '' ? null : Number(perceived_fatigue),
        calibration_note !== undefined ? 1 : 0,
        calibration_note ?? null,
        now,
        id
      );

      if (nextModel && existing?.exam_board === 'UNIRV' && existing.unirv_model !== nextModel) {
        const blocks = db.prepare('SELECT correct, blank, annulled, answers_json FROM exam_blocks WHERE exam_id = ?').all(id) as Array<{
          correct: number;
          blank: number;
          annulled: number;
          answers_json: string | null;
        }>;
        const hasActivity = blocks.some(
          (b) => (b.correct ?? 0) > 0 || (b.blank ?? 0) > 0 || (b.annulled ?? 0) > 0 || Boolean(b.answers_json && b.answers_json !== '{}')
        );
        if (!hasActivity) {
          db.prepare('DELETE FROM exam_blocks WHERE exam_id = ?').run(id);
          const insBlk = db.prepare(
            'INSERT INTO exam_blocks (exam_id, area, questions, start_question, correct, blank, tri_score, time_sec) VALUES (?, ?, ?, ?, 0, 0, NULL, 0)'
          );
          for (const blk of buildUniRvExamBlocks(nextModel)) {
            insBlk.run(id, blk.area, blk.questions, blk.start_question);
          }
        }
      }
    });
    tx();
    res.json(hydrateExam(db.prepare('SELECT * FROM exams WHERE id = ?').get(id) as Record<string, unknown>));
  });

  router.put('/exams/:id/blocks', (req, res) => {
    const examId = Number(req.params.id);
    const examMeta = db.prepare('SELECT exam_board, fuvest_phase FROM exams WHERE id = ? AND deleted_at IS NULL').get(examId) as
      | { exam_board?: string; fuvest_phase?: string | null }
      | undefined;
    const isFuvestCe = examMeta?.exam_board === 'FUVEST' && examMeta?.fuvest_phase === 'competencias_especificas';
    const areaEnum = z.enum(ALL_EXAM_AREA_CODES as [ExamArea, ...ExamArea[]]);
    const schema = z.array(
      z.object({
        id: z.number().int().optional(),
        area: areaEnum,
        questions: z.number().int().min(isFuvestCe ? 0 : 1).max(180),
        correct: z.number().int().min(0),
        blank: z.number().int().min(0).default(0),
        annulled: z.number().int().min(0).default(0),
        tri_score: z.number().min(0).max(1100).nullable().optional(),
        time_sec: z.number().int().min(0).default(0),
        answers_json: z.string().nullable().optional(),
      })
    );
    const parsed = schema.safeParse(req.body.blocks);
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION', message: 'Blocos inválidos' } });
      return;
    }

    for (const b of parsed.data) {
      if (isFuvestCe && b.questions === 0) {
        if (b.tri_score !== null && b.tri_score !== undefined && (b.tri_score < 0 || b.tri_score > 100)) {
          res.status(400).json({ error: { code: 'INVALID_COUNTS', message: 'Nota de Competências Específicas deve ficar entre 0 e 100.' } });
          return;
        }
        continue;
      }
      const validQ = Math.max(0, b.questions - b.annulled);
      if (b.annulled > b.questions || b.correct > validQ || b.blank > validQ - b.correct) {
        res.status(400).json({ error: { code: 'INVALID_COUNTS', message: `Valores inválidos na área ${getExamBlockMeta(b.area).short}` } });
        return;
      }
    }

    const now = Date.now();
    const tx = db.transaction(() => {
      for (const b of parsed.data) {
        const hasAnswers = b.answers_json !== undefined;
        if (b.id) {
          db.prepare(
            `UPDATE exam_blocks SET
              questions = ?, correct = ?, blank = ?, annulled = ?, tri_score = ?, time_sec = ?,
              answers_json = CASE WHEN ? = 1 THEN ? ELSE answers_json END
             WHERE id = ? AND exam_id = ?`
          ).run(
            b.questions,
            b.correct,
            b.blank,
            b.annulled,
            b.tri_score ?? null,
            b.time_sec,
            hasAnswers ? 1 : 0,
            b.answers_json ?? null,
            b.id,
            examId
          );
        } else {
          db.prepare(
            `UPDATE exam_blocks SET
              questions = ?, correct = ?, blank = ?, annulled = ?, tri_score = ?, time_sec = ?,
              answers_json = CASE WHEN ? = 1 THEN ? ELSE answers_json END
             WHERE exam_id = ? AND area = ?`
          ).run(
            b.questions,
            b.correct,
            b.blank,
            b.annulled,
            b.tri_score ?? null,
            b.time_sec,
            hasAnswers ? 1 : 0,
            b.answers_json ?? null,
            examId,
            b.area
          );
        }
      }
      const nextStatus = req.body.status ?? 'done';
      db.prepare('UPDATE exams SET status = ?, updated_at = ? WHERE id = ?').run(nextStatus, now, examId);
      if (nextStatus === 'done') {
        db.prepare("UPDATE tasks SET done = 1, done_at = ?, updated_at = ? WHERE linked_type = 'exam' AND linked_id = ?").run(now, now, examId);
      }
      logActivity(db, 'exam', examId, 'update', `Acertos/desempenho da prova #${examId} atualizados`);
    });
    tx();
    res.json(hydrateExam(db.prepare('SELECT * FROM exams WHERE id = ?').get(examId) as Record<string, unknown>));
  });

  router.put('/exams/:id/discursive-items', (req, res) => {
    const examId = Number(req.params.id);
    const examRow = db
      .prepare('SELECT id, exam_board, fuvest_phase FROM exams WHERE id = ? AND deleted_at IS NULL')
      .get(examId) as { id: number; exam_board?: string; fuvest_phase?: string | null } | undefined;
    if (!examRow) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Prova não encontrada.' } });
      return;
    }

    const areaEnum = z.enum(ALL_EXAM_AREA_CODES as [ExamArea, ...ExamArea[]]);
    const itemSchema = z.object({
      area: areaEnum,
      question_number: z.coerce.number().int().min(1).max(30),
      subitem: z.string().trim().max(8).nullable().optional(),
      points: z.coerce.number().min(0).max(5).nullable().optional(),
      max_points: z.coerce.number().min(0.5).max(5).default(5),
      self_assessed: z.union([z.boolean(), z.number().int().min(0).max(1)]).default(1),
      my_answer: z.string().max(4000).nullable().optional(),
      expected_answer: z.string().max(4000).nullable().optional(),
      discount_reason: z.string().max(120).nullable().optional(),
      notes: z.string().max(2000).nullable().optional(),
    });
    const schema = z.object({
      items: z.array(itemSchema).max(120),
      status: z.enum(['scheduled', 'in_progress', 'done']).optional(),
    });
    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        error: {
          code: 'VALIDATION',
          message: parsed.error.issues[0]?.message || 'Itens discursivos inválidos (nota deve ficar entre 0 e 5).',
        },
      });
      return;
    }

    for (const item of parsed.data.items) {
      if (item.points !== null && item.points !== undefined && item.points > item.max_points + 1e-6) {
        res.status(400).json({
          error: {
            code: 'INVALID_POINTS',
            message: `Nota da Q.${item.question_number}${item.subitem ? `(${item.subitem})` : ''} não pode ultrapassar ${item.max_points} pts.`,
          },
        });
        return;
      }
    }

    const now = Date.now();
    const tx = db.transaction(() => {
      db.prepare('DELETE FROM exam_discursive_items WHERE exam_id = ?').run(examId);
      const ins = db.prepare(
        `INSERT INTO exam_discursive_items (
          exam_id, area, question_number, subitem, points, max_points, self_assessed,
          my_answer, expected_answer, discount_reason, notes, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );

      const perAreaQuestionSum = new Map<string, Map<number, number>>();
      for (const item of parsed.data.items) {
        const sub = item.subitem?.trim() || null;
        const pts =
          item.points !== null && item.points !== undefined
            ? Math.round(Math.max(0, Math.min(item.max_points, item.points)) * 100) / 100
            : null;
        const selfFlag = typeof item.self_assessed === 'boolean' ? (item.self_assessed ? 1 : 0) : Number(item.self_assessed ?? 1);
        ins.run(
          examId,
          item.area,
          item.question_number,
          sub,
          pts,
          item.max_points,
          selfFlag,
          item.my_answer?.trim() || null,
          item.expected_answer?.trim() || null,
          item.discount_reason?.trim() || null,
          item.notes?.trim() || null,
          now,
          now
        );

        if (pts !== null) {
          const qMap = perAreaQuestionSum.get(item.area) ?? new Map<number, number>();
          qMap.set(item.question_number, Math.min(5, (qMap.get(item.question_number) ?? 0) + pts));
          perAreaQuestionSum.set(item.area, qMap);
        }
      }

      // Sync total points per block area into exam_blocks.tri_score
      const existingBlocks = db.prepare('SELECT id, area FROM exam_blocks WHERE exam_id = ?').all(examId) as Array<{
        id: number;
        area: string;
      }>;
      const updBlk = db.prepare('UPDATE exam_blocks SET tri_score = ? WHERE id = ?');
      for (const blk of existingBlocks) {
        const qMap = perAreaQuestionSum.get(blk.area);
        if (qMap && qMap.size > 0) {
          const areaSum = Number(Array.from(qMap.values()).reduce((a, b) => a + b, 0).toFixed(2));
          updBlk.run(areaSum, blk.id);
        }
      }

      const nextStatus = parsed.data.status ?? (parsed.data.items.some((i) => i.points !== null && i.points !== undefined) ? 'done' : 'in_progress');
      db.prepare('UPDATE exams SET status = ?, updated_at = ? WHERE id = ?').run(nextStatus, now, examId);
      if (nextStatus === 'done') {
        db.prepare("UPDATE tasks SET done = 1, done_at = ?, updated_at = ? WHERE linked_type = 'exam' AND linked_id = ?").run(now, now, examId);
      }
      logActivity(db, 'exam', examId, 'update', `Notas discursivas da prova #${examId} atualizadas`);
    });
    tx();
    res.json(hydrateExam(db.prepare('SELECT * FROM exams WHERE id = ?').get(examId) as Record<string, unknown>));
  });

  registerUpload('/exams/:id/files', 'files', 'array', 10, async (req, res) => {
    const examId = Number(req.params.id);
    const allowedKinds = ['prova', 'gabarito', 'grade_resposta', 'resolucao', 'comentarios_banca', 'caderno'];
    const kind = allowedKinds.includes(String(req.body?.kind)) ? String(req.body.kind) : 'prova';
    const files = req.files || [];

    const validated: Array<{ file: (typeof files)[number]; mime: 'image/jpeg' | 'image/png' | 'image/webp' | 'application/pdf' }> = [];
    for (const f of files) {
      const bytes = await platform.readUploadedPayloadBytes(f);
      const detected = detectMagicMime(bytes);
      if (!detected) {
        for (const x of files) {
          if (x.filename) await platform.deleteStoredFile(x.filename);
        }
        res.status(400).json({ error: { code: 'INVALID_FILE', message: 'Envie apenas PDF ou imagem JPG/PNG/WebP.' } });
        return;
      }
      validated.push({ file: f, mime: detected });
    }

    const now = Date.now();
    const inserted = [];
    for (const { file, mime } of validated) {
      const saved = await platform.saveUploadedFile(file, mime);
      const info = db
        .prepare('INSERT INTO exam_files (exam_id, kind, path, original_name, mime, size, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(examId, kind, saved.storedName, file.originalname, saved.mime ?? mime, saved.size, now);
      inserted.push(db.prepare('SELECT * FROM exam_files WHERE id = ?').get(Number(info.lastInsertRowid)));
    }
    res.status(201).json(inserted);
  });

  router.delete('/exams/:id/files/:fileId', async (req, res) => {
    const fileId = Number(req.params.fileId);
    const row = db.prepare('SELECT path FROM exam_files WHERE id = ?').get(fileId) as { path: string } | undefined;
    db.prepare('DELETE FROM exam_files WHERE id = ?').run(fileId);
    if (row) {
      await platform.deleteStoredFile(row.path.split(/[\\/]/).pop() || row.path);
    }
    res.json({ ok: true });
  });

  router.post('/exams/:id/timer/finish', (req, res) => {
    const examId = Number(req.params.id);
    const durationSec = Math.max(5, Number(req.body?.duration_sec || 0));
    const targetDurationRaw = req.body?.target_duration_sec;
    const essayDurationRaw = req.body?.essay_duration_sec;
    const targetDurationSec =
      targetDurationRaw !== null && targetDurationRaw !== undefined && Number(targetDurationRaw) > 0
        ? Math.round(Number(targetDurationRaw))
        : null;
    const essayDurationSec =
      essayDurationRaw !== null && essayDurationRaw !== undefined && Number(essayDurationRaw) > 0
        ? Math.round(Number(essayDurationRaw))
        : null;
    const splits = Array.isArray(req.body?.splits) ? (req.body.splits as Array<{ label: string; at_sec: number }>) : [];
    const exam = db.prepare('SELECT name, essay_id FROM exams WHERE id = ?').get(examId) as
      | { name: string; essay_id: number | null }
      | undefined;
    if (!exam) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Simulado não encontrado' } });
      return;
    }

    const now = Date.now();
    const startedAt = now - durationSec * 1000;
    const rollover = getSettingValue(db, 'rolloverHour', 5);
    const studyDay = computeStudyDay(startedAt, rollover);

    const tx = db.transaction(() => {
      db.prepare(
        `UPDATE exams SET
          duration_sec = ?,
          target_duration_sec = COALESCE(?, target_duration_sec),
          essay_duration_sec = COALESCE(?, essay_duration_sec),
          updated_at = ?
         WHERE id = ?`
      ).run(durationSec, targetDurationSec, essayDurationSec, now, examId);
      if (essayDurationSec && exam.essay_id) {
        db.prepare(
          'UPDATE essays SET time_spent_sec = COALESCE(NULLIF(time_spent_sec, 0), ?), updated_at = ? WHERE id = ?'
        ).run(essayDurationSec, now, exam.essay_id);
      }
      db.prepare('DELETE FROM exam_splits WHERE exam_id = ?').run(examId);
      for (const s of splits) {
        db.prepare('INSERT INTO exam_splits (exam_id, label, at_sec) VALUES (?, ?, ?)').run(examId, s.label, s.at_sec);
      }

      const simSubject =
        (db.prepare("SELECT id FROM subjects WHERE name = 'Simulados' AND deleted_at IS NULL LIMIT 1").get() as { id: number } | undefined) ??
        (db.prepare('SELECT id FROM subjects WHERE deleted_at IS NULL LIMIT 1').get() as { id: number } | undefined);

      if (simSubject) {
        db.prepare(
          "INSERT INTO study_sessions (subject_id, started_at, ended_at, duration_sec, study_day, note, source, exam_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 'exam', ?, ?, ?)"
        ).run(simSubject.id, startedAt, now, durationSec, studyDay, `Cronômetro: ${exam.name}`, examId, now, now);
      }
      logActivity(db, 'exam', examId, 'update', `Cronômetro do simulado "${exam.name}" finalizado (${Math.round(durationSec / 60)} min)`);
    });
    tx();
    res.json(hydrateExam(db.prepare('SELECT * FROM exams WHERE id = ?').get(examId) as Record<string, unknown>));
  });

  router.post('/exams/:id/essay', (req, res) => {
    const examId = Number(req.params.id);
    const essayId = Number(req.body?.essay_id);
    const now = Date.now();
    const tx = db.transaction(() => {
      db.prepare('UPDATE exams SET essay_id = ?, updated_at = ? WHERE id = ?').run(essayId, now, examId);
      db.prepare('UPDATE essays SET exam_id = ?, updated_at = ? WHERE id = ?').run(examId, now, essayId);
    });
    tx();
    res.json({ ok: true });
  });

  router.delete('/exams/:id', (req, res) => {
    const id = Number(req.params.id);
    db.prepare('UPDATE exams SET deleted_at = ?, updated_at = ? WHERE id = ?').run(Date.now(), Date.now(), id);
    logActivity(db, 'exam', id, 'delete', `Simulado #${id} movido para a lixeira`);
    res.json({ ok: true });
  });

  // ---------------- ENEM PROVAS ANTERIORES ----------------
  router.get('/enem/years', (_req, res) => {
    const yearsCfg = db.prepare('SELECT * FROM enem_years_config ORDER BY year DESC').all() as Array<{
      year: number;
      color: string;
      day1_areas: string;
      day2_areas: string;
    }>;
    const cfgByYear = new Map(yearsCfg.map((c) => [c.year, c]));

    const exams = db
      .prepare(
        `SELECT e.*, es.name as session_name, es.kind as session_kind
         FROM exams e JOIN exam_sessions es ON es.id = e.session_id
         WHERE e.deleted_at IS NULL AND es.kind = 'enem_past'
         ORDER BY e.enem_year DESC, e.enem_day ASC`
      )
      .all() as Array<Record<string, unknown>>;

    const hydrated = exams.map(hydrateExam);
    const byEdition = new Map<
      string,
      {
        year: number;
        application_type: string;
        color: string;
        d1: ReturnType<typeof hydrateExam> | null;
        d2: ReturnType<typeof hydrateExam> | null;
      }
    >();

    for (const cfg of yearsCfg) {
      const key = `${cfg.year}::Regular`;
      byEdition.set(key, {
        year: cfg.year,
        application_type: 'Regular',
        color: cfg.color,
        d1: null,
        d2: null,
      });
    }

    for (const ex of hydrated) {
      const yr = Number(ex.enem_year);
      if (!Number.isFinite(yr)) continue;
      const appType = String(ex.application_type || 'Regular').trim() || 'Regular';
      const edKey = `${yr}::${appType}`;
      const existingCfg = cfgByYear.get(yr);
      const entry = byEdition.get(edKey) ?? {
        year: yr,
        application_type: appType,
        color: String(ex.color || existingCfg?.color || SUBJECT_COLOR_PALETTE[yr % SUBJECT_COLOR_PALETTE.length]),
        d1: null,
        d2: null,
      };
      if (ex.color) entry.color = String(ex.color);
      if (Number(ex.enem_day) === 1) entry.d1 = ex;
      if (Number(ex.enem_day) === 2) entry.d2 = ex;
      byEdition.set(edKey, entry);
    }

    const editionOrderWeight = (app: string) =>
      app === 'Regular' ? 0 : app === 'PPL' ? 1 : app === 'Reaplicação' ? 2 : 3;

    const sortedEntries = Array.from(byEdition.entries()).sort(([, a], [, b]) => {
      if (b.year !== a.year) return b.year - a.year;
      const wa = editionOrderWeight(a.application_type);
      const wb = editionOrderWeight(b.application_type);
      if (wa !== wb) return wa - wb;
      return a.application_type.localeCompare(b.application_type, 'pt-BR');
    });

    const result = sortedEntries.map(([editionKey, pair]) => {
      const cfg = cfgByYear.get(pair.year);
      const comp = getEnemDefaultDayComposition(pair.year);
      const allBlocks = [...(pair.d1?.blocks ?? []), ...(pair.d2?.blocks ?? [])];
      const essayTotal = pair.d1?.essay_total ?? pair.d2?.essay_total ?? null;
      const avg = computeExamAverages(allBlocks, essayTotal);
      const triByArea: Partial<Record<ExamArea, number | null>> = {};
      for (const b of allBlocks) {
        triByArea[b.area] = b.tri_score;
      }
      const d1Done = pair.d1?.status === 'done';
      const d2Done = pair.d2?.status === 'done';
      const d1Active = d1Done || Boolean((pair.d1?.blocks ?? []).some((b) => (b.correct ?? 0) > 0 || (b.annulled ?? 0) > 0 || b.tri_score !== null));
      const d2Active = d2Done || Boolean((pair.d2?.blocks ?? []).some((b) => (b.correct ?? 0) > 0 || (b.annulled ?? 0) > 0 || b.tri_score !== null));
      const accuracy = computeEnemYearAccuracy(pair.d1?.blocks ?? [], pair.d2?.blocks ?? [], d1Active, d2Active);
      const status = d1Done && d2Done ? 'complete' : d1Done || d2Done || avg.areasWithScore > 0 || accuracy.accuracyPercent !== null ? 'partial' : 'not_done';

      return {
        year: pair.year,
        edition_key: editionKey,
        application_type: pair.application_type,
        color: pair.color,
        day1_areas: cfg ? JSON.parse(cfg.day1_areas) : comp.day1,
        day2_areas: cfg ? JSON.parse(cfg.day2_areas) : comp.day2,
        day1: pair.d1,
        day2: pair.d2,
        status,
        media_sem_redacao: avg.mediaSemRedacao,
        media_com_redacao: avg.mediaComRedacao,
        partial: avg.partial,
        essay_total: essayTotal,
        tri_by_area: triByArea,
        day1_correct: accuracy.day1Correct,
        day1_questions: accuracy.day1Questions,
        day2_correct: accuracy.day2Correct,
        day2_questions: accuracy.day2Questions,
        total_correct: accuracy.totalCorrect,
        total_questions: accuracy.totalQuestions,
        total_annulled: accuracy.totalAnnulled,
        accuracy_percent: accuracy.accuracyPercent,
      };
    });

    res.json(result);
  });

  router.post('/enem/years', (req, res) => {
    const year = Number(req.body?.year);
    if (!Number.isInteger(year) || year < 1998 || year > 2100) {
      res.status(400).json({ error: { code: 'VALIDATION', message: 'Ano inválido' } });
      return;
    }

    const rawAppType = String(req.body?.application_type || 'Regular').trim() || 'Regular';
    const customType = String(req.body?.custom_type || '')
      .replace(/::/g, '-')
      .trim()
      .slice(0, 48);

    let appType = rawAppType;
    if (rawAppType === 'Outros') {
      if (customType.length < 2) {
        res.status(400).json({
          error: { code: 'VALIDATION', message: 'Digite o nome/tipo da edição em "Outros" (mín. 2 caracteres).' },
        });
        return;
      }
      appType = customType;
    }

    const sys = db.prepare("SELECT id FROM exam_sessions WHERE kind = 'enem_past' LIMIT 1").get() as { id: number };
    const duplicate = db
      .prepare(
        `SELECT id FROM exams
         WHERE session_id = ? AND enem_year = ?
           AND COALESCE(NULLIF(TRIM(application_type), ''), 'Regular') = ?
           AND deleted_at IS NULL
         LIMIT 1`
      )
      .get(sys.id, year, appType);

    if (duplicate) {
      res.status(409).json({
        error: { code: 'DUPLICATE', message: `A edição ENEM ${year} (${appType}) já existe.` },
      });
      return;
    }

    const comp = getEnemDefaultDayComposition(year);
    const color = String(req.body?.color || SUBJECT_COLOR_PALETTE[year % SUBJECT_COLOR_PALETTE.length]);
    const now = Date.now();
    const editionKey = `${year}::${appType}`;
    const d1Name = appType === 'Regular' ? `ENEM ${year} — 1º Dia` : `ENEM ${year} (${appType}) — 1º Dia`;
    const d2Name = appType === 'Regular' ? `ENEM ${year} — 2º Dia` : `ENEM ${year} (${appType}) — 2º Dia`;

    const tx = db.transaction(() => {
      if (appType === 'Regular') {
        db.prepare(
          'INSERT OR REPLACE INTO enem_years_config (year, color, day1_areas, day2_areas, updated_at) VALUES (?, ?, ?, ?, ?)'
        ).run(year, color, JSON.stringify(comp.day1), JSON.stringify(comp.day2), now);
      }
      const insExam = db.prepare(
        "INSERT INTO exams (session_id, name, date, status, color, split_mode, enem_year, enem_day, application_type, exam_edition, duration_sec, created_at, updated_at) VALUES (?, ?, ?, 'scheduled', ?, 'day', ?, ?, ?, ?, 0, ?, ?)"
      );
      const insBlk = db.prepare(
        'INSERT INTO exam_blocks (exam_id, area, questions, correct, blank, tri_score, time_sec) VALUES (?, ?, 45, 0, 0, NULL, 0)'
      );
      const d1 = Number(insExam.run(sys.id, d1Name, `${year}-11-05`, color, year, 1, appType, editionKey, now, now).lastInsertRowid);
      comp.day1.forEach((a) => insBlk.run(d1, a));
      const d2 = Number(insExam.run(sys.id, d2Name, `${year}-11-12`, color, year, 2, appType, editionKey, now, now).lastInsertRowid);
      comp.day2.forEach((a) => insBlk.run(d2, a));
      logActivity(db, 'exam', d1, 'create', `Edição ENEM ${year} (${appType}) adicionada`);
    });
    tx();
    res.status(201).json({ ok: true, year, application_type: appType, edition_key: editionKey });
  });

  router.patch('/enem/years/:year', (req, res) => {
    const year = Number(req.params.year);
    const { color, day1_areas, day2_areas, application_type } = req.body;
    const appType = String(application_type || 'Regular').trim() || 'Regular';
    const now = Date.now();
    const tx = db.transaction(() => {
      if (color) {
        if (appType === 'Regular') {
          db.prepare('UPDATE enem_years_config SET color = ?, updated_at = ? WHERE year = ?').run(color, now, year);
        }
        db.prepare(
          `UPDATE exams SET color = ?, updated_at = ?
           WHERE enem_year = ?
             AND COALESCE(NULLIF(TRIM(application_type), ''), 'Regular') = ?
             AND session_id IN (SELECT id FROM exam_sessions WHERE kind = 'enem_past')`
        ).run(color, now, year, appType);
      }
      if (Array.isArray(day1_areas) && Array.isArray(day2_areas) && appType === 'Regular') {
        db.prepare('UPDATE enem_years_config SET day1_areas = ?, day2_areas = ?, updated_at = ? WHERE year = ?').run(
          JSON.stringify(day1_areas), JSON.stringify(day2_areas), now, year
        );
      }
    });
    tx();
    res.json({ ok: true });
  });

  // ---------------- UNIRV, UFG & FUVEST PROVAS ANTERIORES ----------------
  router.get('/vestibular/past', (req, res) => {
    const board = String(req.query.board || 'UNIRV').toUpperCase();
    if (board !== 'UNIRV' && board !== 'UFG' && board !== 'FUVEST') {
      res.status(400).json({ error: { code: 'VALIDATION', message: 'Banca inválida' } });
      return;
    }

    const kind = board === 'UNIRV' ? 'unirv_past' : board === 'UFG' ? 'ufg_past' : 'fuvest_past';
    const rows = db
      .prepare(
        `SELECT e.*, es.name as session_name, es.kind as session_kind
         FROM exams e JOIN exam_sessions es ON es.id = e.session_id
         WHERE e.deleted_at IS NULL AND es.kind = ?
         ORDER BY COALESCE(e.exam_edition, e.date) DESC, e.id ASC`
      )
      .all(kind) as Array<Record<string, unknown>>;

    const hydrated = rows.map(hydrateExam);

    if (board === 'UNIRV') {
      const grouped = new Map<string, ReturnType<typeof hydrateExam>>();
      for (const ex of hydrated) {
        const edition = String(ex.exam_edition || ex.name);
        if (!grouped.has(edition)) grouped.set(edition, ex);
      }
      const list = Array.from(grouped.entries())
        .sort(([a], [b]) => b.localeCompare(a))
        .map(([edition, ex]) => {
          const hasActivity =
            ex.status === 'done' ||
            (ex.blocks ?? []).some((b) => (b.correct ?? 0) > 0 || (b.annulled ?? 0) > 0) ||
            ex.essay_total !== null;
          const status = ex.status === 'done' ? 'complete' : hasActivity ? 'partial' : 'not_done';
          const effectiveQ = ex.effective_questions ?? ex.total_questions ?? 50;
          const accuracyPercent =
            hasActivity && effectiveQ > 0 ? Math.round(((ex.total_correct ?? 0) / effectiveQ) * 100) : null;
          return {
            edition,
            color: ex.color,
            exam: ex,
            status,
            total_correct: ex.total_correct ?? 0,
            total_questions: effectiveQ,
            total_annulled: ex.total_annulled ?? 0,
            accuracy_percent: accuracyPercent,
            essay_total: ex.essay_total ?? null,
          };
        });
      res.json(list);
      return;
    }

    if (board === 'FUVEST') {
      const pastOnly = hydrated.filter((ex) => Number(ex.fuvest_is_simulado ?? 0) === 0);
      const byEdition = new Map<
        string,
        {
          color: string;
          fase1: ReturnType<typeof hydrateExam> | null;
          fase2_dia1: ReturnType<typeof hydrateExam> | null;
          fase2_dia2: ReturnType<typeof hydrateExam> | null;
          competencias: ReturnType<typeof hydrateExam> | null;
        }
      >();
      for (const ex of pastOnly) {
        const edition = String(ex.exam_edition || ex.name.match(/\b(20\d{2})\b/)?.[1] || ex.name);
        const entry = byEdition.get(edition) ?? {
          color: String(ex.color || '#F59E0B'),
          fase1: null,
          fase2_dia1: null,
          fase2_dia2: null,
          competencias: null,
        };
        const ph = (ex.fuvest_phase || 'fase1') as FuvestPhase;
        if (ph === 'fase1') entry.fase1 = ex;
        else if (ph === 'fase2_dia1') entry.fase2_dia1 = ex;
        else if (ph === 'fase2_dia2') entry.fase2_dia2 = ex;
        else if (ph === 'competencias_especificas') entry.competencias = ex;
        byEdition.set(edition, entry);
      }

      const list: FuvestPastEdition[] = Array.from(byEdition.entries())
        .sort(([a], [b]) => b.localeCompare(a))
        .map(([edition, g]) => {
          const f1Active =
            g.fase1?.status === 'done' ||
            Boolean((g.fase1?.blocks ?? []).some((b) => (b.correct ?? 0) > 0 || (b.annulled ?? 0) > 0));
          const f1Calc = g.fase1 && f1Active ? computeFuvestPhase1Score(g.fase1.blocks ?? []) : null;

          const d1Active =
            g.fase2_dia1?.status === 'done' ||
            Boolean((g.fase2_dia1?.discursive_items ?? []).some((it) => it.points !== null)) ||
            Boolean((g.fase2_dia1?.blocks ?? []).some((b) => b.tri_score !== null)) ||
            g.fase2_dia1?.essay_total !== null;
          const d1Calc =
            g.fase2_dia1 && d1Active
              ? computeFuvestDayScore({
                  phase: 'fase2_dia1',
                  blocks: g.fase2_dia1.blocks,
                  discursiveItems: g.fase2_dia1.discursive_items,
                  essayTotal: g.fase2_dia1.essay_total,
                })
              : null;

          const d2Active =
            g.fase2_dia2?.status === 'done' ||
            Boolean((g.fase2_dia2?.discursive_items ?? []).some((it) => it.points !== null)) ||
            Boolean((g.fase2_dia2?.blocks ?? []).some((b) => b.tri_score !== null));
          const d2Calc =
            g.fase2_dia2 && d2Active
              ? computeFuvestDayScore({
                  phase: 'fase2_dia2',
                  blocks: g.fase2_dia2.blocks,
                  discursiveItems: g.fase2_dia2.discursive_items,
                })
              : null;

          const ceActive =
            g.competencias?.status === 'done' ||
            Boolean((g.competencias?.blocks ?? []).some((b) => b.tri_score !== null));
          const ceCalc =
            g.competencias && ceActive
              ? computeFuvestDayScore({
                  phase: 'competencias_especificas',
                  blocks: g.competencias.blocks,
                })
              : null;

          const nf = computeFuvestFinalScore({
            f1: f1Calc?.normalized100 ?? null,
            d1: d1Calc?.dayTotal100 ?? null,
            d2: d2Calc?.dayTotal100 ?? null,
            ce: ceCalc?.dayTotal100 ?? null,
          });

          const eliminations = detectFuvestEliminations({
            f1Correct: f1Calc?.correct ?? null,
            f1TotalQuestions: f1Calc?.validQuestions ?? null,
            essayTotal: g.fase2_dia1?.essay_total ?? null,
            essayZero: (g.fase2_dia1?.essay as { status?: string } | null)?.status === 'zero',
            d1QuestionsRaw: d1Calc?.rawPoints ?? null,
            d2QuestionsRaw: d2Calc?.rawPoints ?? null,
            ceScore: ceCalc?.dayTotal100 ?? null,
          });

          const f1Done = g.fase1?.status === 'done';
          const d1Done = g.fase2_dia1?.status === 'done';
          const d2Done = g.fase2_dia2?.status === 'done';
          const status =
            f1Done && d1Done && d2Done
              ? 'complete'
              : f1Active || d1Active || d2Active || ceActive
                ? 'partial'
                : 'not_done';

          return {
            edition,
            color: g.color,
            fase1: g.fase1 as Exam | null,
            fase2_dia1: g.fase2_dia1 as Exam | null,
            fase2_dia2: g.fase2_dia2 as Exam | null,
            competencias: g.competencias as Exam | null,
            status,
            fase1_correct: f1Calc?.correct ?? 0,
            fase1_questions: f1Calc?.validQuestions ?? g.fase1?.effective_questions ?? g.fase1?.total_questions ?? 80,
            fase1_percent: f1Calc?.percent ?? null,
            d1_questions_score: d1Calc?.questionsNormalized50 ?? null,
            d1_essay_score: d1Calc?.essayScore50 ?? g.fase2_dia1?.essay_total ?? null,
            d1_total: d1Calc?.dayTotal100 ?? null,
            d2_raw_points: d2Calc?.rawPoints ?? null,
            d2_max_points: d2Calc?.maxRawPoints ?? null,
            d2_total: d2Calc?.dayTotal100 ?? null,
            ce_score: ceCalc?.dayTotal100 ?? null,
            nota_final_estimada: nf.scale1000,
            eliminations,
          };
        });
      res.json(list);
      return;
    }

    const byEdition = new Map<string, { color: string; matutino: ReturnType<typeof hydrateExam> | null; vespertino: ReturnType<typeof hydrateExam> | null }>();
    for (const ex of hydrated) {
      const edition = String(ex.exam_edition || ex.name);
      const entry = byEdition.get(edition) ?? { color: String(ex.color || '#0EA5E9'), matutino: null, vespertino: null };
      if (ex.shift_kind === 'vespertino') entry.vespertino = ex;
      else entry.matutino = ex;
      byEdition.set(edition, entry);
    }

    const list = Array.from(byEdition.entries())
      .sort(([a], [b]) => b.localeCompare(a))
      .map(([edition, pair]) => {
        const mDone = pair.matutino?.status === 'done';
        const vDone = pair.vespertino?.status === 'done';
        const mActive = mDone || Boolean((pair.matutino?.blocks ?? []).some((b) => b.correct > 0 || (b.annulled ?? 0) > 0) || pair.matutino?.essay_total !== null);
        const vActive = vDone || Boolean((pair.vespertino?.blocks ?? []).some((b) => b.correct > 0 || (b.annulled ?? 0) > 0));
        const totalCorrect = (mActive ? (pair.matutino?.total_correct ?? 0) : 0) + (vActive ? (pair.vespertino?.total_correct ?? 0) : 0);
        const activeQuestions =
          (mActive ? (pair.matutino?.effective_questions ?? 24) : 0) +
          (vActive ? (pair.vespertino?.effective_questions ?? 72) : 0);
        const totalQuestions =
          activeQuestions > 0
            ? activeQuestions
            : (pair.matutino?.effective_questions ?? 24) + (pair.vespertino?.effective_questions ?? 72);
        const totalAnnulled = (pair.matutino?.total_annulled ?? 0) + (pair.vespertino?.total_annulled ?? 0);
        const accuracyPercent = activeQuestions > 0 ? Math.round((totalCorrect / activeQuestions) * 100) : null;
        const status = mDone && vDone ? 'complete' : mActive || vActive ? 'partial' : 'not_done';
        return {
          edition,
          color: pair.color,
          matutino: pair.matutino,
          vespertino: pair.vespertino,
          status,
          total_correct: totalCorrect,
          total_questions: totalQuestions,
          total_annulled: totalAnnulled,
          accuracy_percent: accuracyPercent,
          essay_total: pair.matutino?.essay_total ?? pair.vespertino?.essay_total ?? null,
        };
      });
    res.json(list);
  });

  router.post('/vestibular/past', (req, res) => {
    const areaEnum = z.enum(ALL_EXAM_AREA_CODES as [ExamArea, ...ExamArea[]]);
    const schema = z.object({
      board: z.enum(['UNIRV', 'UFG', 'FUVEST']),
      edition: z.string().trim().min(2, 'Informe a edição ou ano').max(32),
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      color: z.string().optional(),
      foreign_language: z.string().optional(),
      booklet_color: z.string().optional(),
      unirv_model: z.enum(['multiple_choice', 'true_false']).optional(),
      fuvest_phase: z.enum(['fase1', 'fase2_dia1', 'fase2_dia2', 'competencias_especificas']).optional(),
      fuvest_format: z.enum(['v2027', 'v2028']).optional(),
      fuvest_booklet: z.string().max(40).optional(),
      fuvest_day2_type: z.coerce.number().int().min(1).max(6).optional(),
      fuvest_career: z.string().max(120).optional(),
      question_count: z.coerce.number().int().min(10).max(120).optional(),
      day2_disciplines: z
        .array(z.object({ area: areaEnum, questions: z.coerce.number().int().min(1).max(12).optional() }))
        .optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION', message: parsed.error.issues[0]?.message || 'Dados inválidos' } });
      return;
    }
    const d = parsed.data;
    const kind = d.board === 'UNIRV' ? 'unirv_past' : d.board === 'UFG' ? 'ufg_past' : 'fuvest_past';
    let sys = db.prepare('SELECT id FROM exam_sessions WHERE kind = ? AND is_system = 1 LIMIT 1').get(kind) as { id: number } | undefined;
    const now = Date.now();
    if (!sys) {
      const resSess = db
        .prepare(
          'INSERT INTO exam_sessions (name, color, icon, position, kind, is_system, archived, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 1, 0, ?, ?)'
        )
        .run(
          d.board === 'UNIRV'
            ? 'UniRV — Provas Anteriores'
            : d.board === 'UFG'
              ? 'UFG — Provas Anteriores'
              : 'FUVEST — Provas Anteriores',
          d.board === 'UNIRV' ? '#10B981' : d.board === 'UFG' ? '#0EA5E9' : '#F59E0B',
          'graduation-cap',
          d.board === 'UNIRV' ? 1 : d.board === 'UFG' ? 2 : 3,
          kind,
          now,
          now
        );
      sys = { id: Number(resSess.lastInsertRowid) };
    }

    if (d.board === 'FUVEST') {
      const requestedPhases: FuvestPhase[] = d.fuvest_phase
        ? [d.fuvest_phase]
        : ['fase1', 'fase2_dia1', 'fase2_dia2'];
      const existingRows = db
        .prepare(
          'SELECT id, fuvest_phase FROM exams WHERE session_id = ? AND exam_edition = ? AND COALESCE(fuvest_is_simulado, 0) = 0 AND deleted_at IS NULL'
        )
        .all(sys.id, d.edition) as Array<{ id: number; fuvest_phase: string | null }>;
      const existingPhases = new Set(existingRows.map((r) => r.fuvest_phase || 'fase1'));
      const phasesToCreate = requestedPhases.filter((ph) => !existingPhases.has(ph));
      if (phasesToCreate.length === 0) {
        res.status(200).json({ ok: true, edition: d.edition, alreadyExists: true });
        return;
      }

      const editionYearMatch = d.edition.match(/\b(20\d{2})\b/);
      const editionYear = editionYearMatch ? Number(editionYearMatch[1]) : null;
      const defaultAppYear = editionYear ? editionYear - 1 : new Date().getFullYear();
      const format: FuvestFormat = d.fuvest_format ?? (editionYear && editionYear >= 2028 ? 'v2028' : 'v2027');
      const color = d.color || '#F59E0B';
      const booklet = d.fuvest_booklet?.trim() || null;

      const phaseDefaultDate = (ph: FuvestPhase) => {
        if (d.date) return d.date;
        if (editionYear === 2027) {
          if (ph === 'fase1') return '2026-11-01';
          if (ph === 'fase2_dia1') return '2026-12-06';
          if (ph === 'fase2_dia2') return '2026-12-07';
          return '2026-12-08';
        }
        if (ph === 'fase1') return `${defaultAppYear}-11-15`;
        if (ph === 'fase2_dia1') return `${defaultAppYear}-12-14`;
        if (ph === 'fase2_dia2') return `${defaultAppYear}-12-15`;
        return `${defaultAppYear}-12-16`;
      };

      const phaseLabel = (ph: FuvestPhase) => {
        if (ph === 'fase1') return `FUVEST ${d.edition} — 1ª Fase`;
        if (ph === 'fase2_dia1') return `FUVEST ${d.edition} — 2ª Fase (Dia 1)`;
        if (ph === 'fase2_dia2') return `FUVEST ${d.edition} — 2ª Fase (Dia 2)`;
        return `FUVEST ${d.edition} — Competências Específicas`;
      };

      let firstCreatedId: number | null = null;
      const tx = db.transaction(() => {
        const insExam = db.prepare(
          `INSERT INTO exams (
            session_id, name, date, status, color, split_mode, exam_board, exam_edition, essay_max_score,
            delivery_mode, fuvest_phase, fuvest_format, fuvest_booklet, fuvest_day2_type, fuvest_career, fuvest_is_simulado,
            notes, duration_sec, created_at, updated_at
          ) VALUES (?, ?, ?, 'scheduled', ?, 'area', 'FUVEST', ?, ?, 'digital', ?, ?, ?, ?, ?, 0, ?, 0, ?, ?)`
        );
        const insBlk = db.prepare(
          'INSERT INTO exam_blocks (exam_id, area, questions, start_question, correct, blank, tri_score, time_sec) VALUES (?, ?, ?, ?, 0, 0, NULL, 0)'
        );

        for (const ph of phasesToCreate) {
          const day2Type = ph === 'fase2_dia2' && format === 'v2028' ? ((d.fuvest_day2_type ?? 1) as FuvestDay2Type) : null;
          const note =
            ph === 'fase1'
              ? 'Conhecimentos Gerais (até 5h)'
              : ph === 'fase2_dia1'
                ? `${format === 'v2028' ? 'Linguagens (8 q.)' : 'Português (10 q.)'} + Redação (até 4h)`
                : ph === 'fase2_dia2'
                  ? format === 'v2028'
                    ? '10 questões discursivas por grande área (pressuposto até o guia 2028)'
                    : '12 questões discursivas de 2 a 4 disciplinas (até 4h)'
                  : 'Prova prática/específica (nota 0–100 · mínimo 50)';
          const exId = Number(
            insExam.run(
              sys!.id,
              phaseLabel(ph),
              phaseDefaultDate(ph),
              color,
              d.edition,
              ph === 'fase2_dia1' ? 50 : null,
              ph,
              format,
              booklet,
              day2Type,
              d.fuvest_career?.trim() || null,
              note,
              now,
              now
            ).lastInsertRowid
          );
          if (firstCreatedId === null) firstCreatedId = exId;
          const blocks = buildFuvestExamBlocks({
            phase: ph,
            format,
            editionYear,
            questionCount: d.question_count ?? null,
            day2Disciplines: d.day2_disciplines as Array<{ area: FuvestExamArea; questions?: number }> | undefined,
            day2Type,
          });
          for (const blk of blocks) {
            insBlk.run(exId, blk.area, blk.questions, blk.start_question);
          }
        }
        logActivity(db, 'exam', firstCreatedId, 'create', `Prova anterior FUVEST ${d.edition} adicionada`);
      });
      tx();
      res.status(201).json({ ok: true, edition: d.edition, exam_id: firstCreatedId });
      return;
    }

    const existing = db
      .prepare('SELECT id FROM exams WHERE session_id = ? AND exam_edition = ? AND deleted_at IS NULL LIMIT 1')
      .get(sys.id, d.edition);
    if (existing) {
      res.status(200).json({ ok: true, edition: d.edition, alreadyExists: true });
      return;
    }

    const fallbackYear = d.edition.match(/\d{4}/)?.[0] || String(new Date().getFullYear());
    const defaultDate = d.date || `${fallbackYear}-11-15`;
    const color = d.color || (d.board === 'UNIRV' ? '#10B981' : '#0EA5E9');
    const foreignLang = d.foreign_language || 'Inglês';
    const uniRvModel: UniRvModel = d.unirv_model ?? 'multiple_choice';

    const tx = db.transaction(() => {
      const insExam = db.prepare(
        `INSERT INTO exams (
          session_id, name, date, status, color, split_mode, exam_board, unirv_model, exam_edition, shift_kind,
          booklet_color, foreign_language, essay_max_score, notes, duration_sec, created_at, updated_at
        ) VALUES (?, ?, ?, 'scheduled', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`
      );
      const insBlk = db.prepare(
        'INSERT INTO exam_blocks (exam_id, area, questions, start_question, correct, blank, tri_score, time_sec) VALUES (?, ?, ?, ?, 0, 0, NULL, 0)'
      );

      if (d.board === 'UNIRV') {
        const objLabel =
          uniRvModel === 'true_false'
            ? 'Prova V ou F (18 questões × 4 itens = 72 proposições) + Redação (0–8,0 pts)'
            : 'Prova objetiva (50 questões) + Redação (0–8,0 pts)';
        const exId = Number(
          insExam.run(
            sys!.id,
            `UniRV Medicina ${d.edition}`,
            defaultDate,
            color,
            'area',
            'UNIRV',
            uniRvModel,
            d.edition,
            'completo',
            null,
            foreignLang,
            8,
            objLabel,
            now,
            now
          ).lastInsertRowid
        );
        for (const blk of buildUniRvExamBlocks(uniRvModel)) {
          insBlk.run(exId, blk.area, blk.questions, blk.start_question);
        }
      } else {
        const booklet = d.booklet_color || 'Tipo A';
        const matId = Number(
          insExam.run(
            sys!.id,
            `UFG ${d.edition} — Matutino`,
            defaultDate,
            color,
            'day',
            'UFG',
            'multiple_choice',
            d.edition,
            'matutino',
            booklet,
            foreignLang,
            24,
            'Linguagens (Q01–Q24) + Redação (0–24,0 pts)',
            now,
            now
          ).lastInsertRowid
        );
        for (const blk of buildUfgExamBlocks('matutino')) {
          insBlk.run(matId, blk.area, blk.questions, blk.start_question);
        }

        const vespId = Number(
          insExam.run(
            sys!.id,
            `UFG ${d.edition} — Vespertino`,
            defaultDate,
            color,
            'day',
            'UFG',
            'multiple_choice',
            d.edition,
            'vespertino',
            booklet,
            foreignLang,
            null,
            'Matemática (Q25–Q48), Natureza (Q49–Q72) e Humanas (Q73–Q96)',
            now,
            now
          ).lastInsertRowid
        );
        for (const blk of buildUfgExamBlocks('vespertino')) {
          insBlk.run(vespId, blk.area, blk.questions, blk.start_question);
        }
      }
      logActivity(db, 'exam', null, 'create', `Prova anterior ${d.board} ${d.edition} adicionada`);
    });
    tx();
    res.status(201).json({ ok: true, edition: d.edition });
  });

  // ---------------- CONTEÚDOS (SYLLABUS PROGRESS) ----------------
  router.get('/syllabus/progress', (_req, res) => {
    const rows = db.prepare('SELECT * FROM syllabus_progress ORDER BY topic_key ASC').all();
    res.json(rows);
  });

  router.put('/syllabus/progress', (req, res) => {
    const schema = z.object({
      topic_key: z.string().trim().min(2).max(160),
      exam_board: z.enum(['ENEM', 'UNIRV', 'UFG', 'FUVEST']),
      seen: z.boolean().optional(),
      mastery: z.enum(['nao_visto', 'revisar', 'em_andamento', 'dominado']).optional(),
      starred: z.boolean().nullable().optional(),
      notes: z.string().max(4000).nullable().optional(),
    });
    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION', message: 'Dados de conteúdo inválidos.' } });
      return;
    }
    const d = parsed.data;
    const now = Date.now();
    const existing = db.prepare('SELECT * FROM syllabus_progress WHERE topic_key = ?').get(d.topic_key) as
      | { topic_key: string; exam_board: string; seen: number; mastery: string; starred: number | null; notes: string | null }
      | undefined;

    const nextMastery = d.mastery ?? (existing?.mastery || 'nao_visto');
    const nextSeen =
      d.seen !== undefined
        ? (d.seen ? 1 : 0)
        : d.mastery !== undefined
          ? (d.mastery === 'nao_visto' ? 0 : 1)
          : (existing?.seen ?? 0);
    const nextStarred =
      d.starred !== undefined
        ? (d.starred === null ? null : d.starred ? 1 : 0)
        : (existing?.starred ?? null);
    const nextNotes = d.notes !== undefined ? (d.notes?.trim() ? d.notes : null) : (existing?.notes ?? null);

    db.prepare(
      `INSERT INTO syllabus_progress (topic_key, exam_board, seen, mastery, starred, notes, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(topic_key) DO UPDATE SET
         exam_board = excluded.exam_board,
         seen = excluded.seen,
         mastery = excluded.mastery,
         starred = excluded.starred,
         notes = excluded.notes,
         updated_at = excluded.updated_at`
    ).run(d.topic_key, d.exam_board, nextSeen, nextMastery, nextStarred, nextNotes, now);

    db.prepare('UPDATE change_counter SET since_backup = since_backup + 1 WHERE id = 1').run();
    res.json(db.prepare('SELECT * FROM syllabus_progress WHERE topic_key = ?').get(d.topic_key));
  });

  // ---------------- CENTRAL DE ERROS & DIAGNÓSTICO ----------------
  const deriveBoardFromAreaAndExam = (area: string, explicitBoard?: string | null, examBoard?: string | null): ExamBoard => {
    if (explicitBoard === 'ENEM' || explicitBoard === 'UNIRV' || explicitBoard === 'UFG' || explicitBoard === 'FUVEST') return explicitBoard;
    if (examBoard === 'ENEM' || examBoard === 'UNIRV' || examBoard === 'UFG' || examBoard === 'FUVEST') return examBoard;
    if (area.startsWith('UNIRV_')) return 'UNIRV';
    if (area.startsWith('UFG_')) return 'UFG';
    if (area.startsWith('FUVEST_')) return 'FUVEST';
    return 'ENEM';
  };

  const hydrateErrorRow = (
    row: Record<string, unknown>,
    rolloverHour: number,
    filesMap?: Map<number, ErrorFile[]>,
    linkedQuestionMap?: Map<
      number,
      { id: number; difficulty: QuestionDifficulty; difficulty_score: number; is_correct: number | null; is_guess: number }
    >
  ) => {
    const id = Number(row.id);
    const area = String(row.area || 'MT');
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
    const linkedQ = linkedQuestionMap?.get(id) ?? null;
    const ped = linkedQ
      ? getQuestionPedagogicalLabel({
          difficulty: linkedQ.difficulty,
          isCorrect: linkedQ.is_correct,
          isGuess: linkedQ.is_guess,
        })
      : null;
    return {
      ...row,
      board,
      error_date: errorDate,
      resolved: Number(row.resolved ?? 0),
      triage_status: String(row.triage_status || (Number(row.resolved ?? 0) === 1 ? 'resolved' : 'pending')),
      is_careless_easy: Number(row.is_careless_easy ?? 0),
      solve_time_sec:
        row.solve_time_sec !== null && row.solve_time_sec !== undefined ? Number(row.solve_time_sec) : null,
      question_number: row.question_number !== null && row.question_number !== undefined ? Number(row.question_number) : null,
      syllabus_key: row.syllabus_key ? String(row.syllabus_key) : null,
      action_plan: row.action_plan ? String(row.action_plan) : null,
      sub_reason: row.sub_reason ? String(row.sub_reason) : null,
      redo_result: row.redo_result ? String(row.redo_result) : null,
      correction_id:
        row.correction_id !== null && row.correction_id !== undefined ? Number(row.correction_id) : null,
      mentor_level:
        row.mentor_level !== null && row.mentor_level !== undefined ? Number(row.mentor_level) : null,
      why_wrong: row.why_wrong ? String(row.why_wrong) : null,
      key_insight: row.key_insight ? String(row.key_insight) : null,
      question_id: linkedQ ? linkedQ.id : null,
      question_difficulty: linkedQ ? linkedQ.difficulty : null,
      question_difficulty_score: linkedQ ? linkedQ.difficulty_score : null,
      pedagogical_label: ped?.label ?? null,
      files,
    };
  };

  const getHydratedErrorById = (id: number) => {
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
         WHERE e.id = ?`
      )
      .get(id) as Record<string, unknown> | undefined;
    if (!row) return null;
    const qRow = db
      .prepare(
        `SELECT id, error_id, difficulty, difficulty_score, is_correct, is_guess
         FROM exam_questions
         WHERE error_id = ? AND deleted_at IS NULL
         ORDER BY id DESC LIMIT 1`
      )
      .get(id) as
      | { id: number; error_id: number; difficulty: QuestionDifficulty; difficulty_score: number; is_correct: number | null; is_guess: number }
      | undefined;
    const qMap = new Map<
      number,
      { id: number; difficulty: QuestionDifficulty; difficulty_score: number; is_correct: number | null; is_guess: number }
    >();
    if (qRow) qMap.set(id, qRow);
    return hydrateErrorRow(row, rollover, undefined, qMap);
  };

  router.get('/errors', (_req, res) => {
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
         ORDER BY COALESCE(e.resolved, 0) ASC, COALESCE(e.error_date, ex.date) DESC, e.created_at DESC`
      )
      .all() as Array<Record<string, unknown>>;
    const allFiles = db.prepare('SELECT * FROM error_files ORDER BY id ASC').all() as ErrorFile[];
    const filesMap = new Map<number, ErrorFile[]>();
    for (const f of allFiles) {
      const list = filesMap.get(f.error_id) ?? [];
      list.push(f);
      filesMap.set(f.error_id, list);
    }
    const qRows = db
      .prepare(
        `SELECT id, error_id, difficulty, difficulty_score, is_correct, is_guess
         FROM exam_questions
         WHERE deleted_at IS NULL AND error_id IS NOT NULL
         ORDER BY id ASC`
      )
      .all() as Array<{
      id: number;
      error_id: number;
      difficulty: QuestionDifficulty;
      difficulty_score: number;
      is_correct: number | null;
      is_guess: number;
    }>;
    const qMap = new Map<
      number,
      { id: number; difficulty: QuestionDifficulty; difficulty_score: number; is_correct: number | null; is_guess: number }
    >();
    for (const qr of qRows) {
      qMap.set(Number(qr.error_id), qr);
    }
    res.json(rows.map((r) => hydrateErrorRow(r, rollover, filesMap, qMap)));
  });

  router.get('/errors/pending-from-exams', (_req, res) => {
    const blocks = db
      .prepare(
        `SELECT eb.exam_id, eb.area, eb.answers_json,
                ex.name as exam_name, ex.date as exam_date, ex.exam_board as exam_board,
                es.kind as session_kind
         FROM exam_blocks eb
         JOIN exams ex ON ex.id = eb.exam_id AND ex.deleted_at IS NULL
         JOIN exam_sessions es ON es.id = ex.session_id AND es.deleted_at IS NULL
         WHERE eb.answers_json IS NOT NULL AND eb.answers_json != ''
         ORDER BY ex.date DESC, ex.id DESC, eb.id ASC`
      )
      .all() as Array<{
      exam_id: number;
      area: ExamArea;
      answers_json: string;
      exam_name: string;
      exam_date: string;
      exam_board: ExamBoard | null;
      session_kind: string;
    }>;

    const existingErrors = db
      .prepare('SELECT exam_id, area, question_number, topic FROM errors WHERE deleted_at IS NULL AND exam_id IS NOT NULL')
      .all() as Array<{ exam_id: number; area: string; question_number: number | null; topic: string }>;

    const catalogedSet = new Set<string>();
    for (const er of existingErrors) {
      if (er.question_number !== null && er.question_number !== undefined) {
        catalogedSet.add(`${er.exam_id}:${er.area}:${er.question_number}`);
      }
      const match = er.topic.match(/Q\.?(\d+)([A-D]?)/i);
      if (match) {
        const qn = Number(match[1]);
        const letter = match[2] ? match[2].toUpperCase() : '';
        catalogedSet.add(`${er.exam_id}:${er.area}:${qn}${letter}`);
        if (!letter) catalogedSet.add(`${er.exam_id}:${er.area}:${qn}`);
      }
    }

    const pending: Array<{
      exam_id: number;
      exam_name: string;
      exam_date: string;
      exam_board: ExamBoard;
      session_kind: string;
      area: ExamArea;
      question_number: number;
      item_label?: string;
      choice?: string;
    }> = [];

    for (const blk of blocks) {
      let answers: Record<string, { choice?: string; status?: string }> | null = null;
      try {
        answers = JSON.parse(blk.answers_json);
      } catch {
        answers = null;
      }
      if (!answers || typeof answers !== 'object') continue;

      const board = deriveBoardFromAreaAndExam(blk.area, null, blk.exam_board);
      const entries = Object.entries(answers);
      for (const [key, entry] of entries) {
        if (!entry || entry.status !== 'wrong') continue;
        const m = key.match(/^(\d+)([A-D]?)$/i);
        if (!m) continue;
        const qNum = Number(m[1]);
        const letter = m[2] ? m[2].toUpperCase() : '';
        const itemLabel = letter ? `Q.${String(qNum).padStart(2, '0')}${letter.toLowerCase()}` : `Q.${String(qNum).padStart(2, '0')}`;
        const keyFull = `${blk.exam_id}:${blk.area}:${qNum}${letter}`;
        const keySimple = `${blk.exam_id}:${blk.area}:${qNum}`;
        if (catalogedSet.has(keyFull) || (!letter && catalogedSet.has(keySimple))) {
          continue;
        }
        pending.push({
          exam_id: blk.exam_id,
          exam_name: blk.exam_name,
          exam_date: blk.exam_date,
          exam_board: board,
          session_kind: blk.session_kind,
          area: blk.area,
          question_number: qNum,
          item_label: letter ? itemLabel : undefined,
          choice: entry.choice,
        });
      }
    }

    pending.sort((a, b) => {
      if (a.exam_date !== b.exam_date) return b.exam_date.localeCompare(a.exam_date);
      if (a.exam_id !== b.exam_id) return b.exam_id - a.exam_id;
      if (a.area !== b.area) return a.area.localeCompare(b.area);
      return a.question_number - b.question_number;
    });

    res.json(pending);
  });

  router.post('/errors', (req, res) => {
    const areaEnum = z.enum(ALL_EXAM_AREA_CODES as [ExamArea, ...ExamArea[]]);
    const schema = z.object({
      origin: z.string().trim().min(1).max(160).default('Lista de exercícios'),
      exam_id: z.coerce.number().int().positive().nullable().optional(),
      board: z.enum(['ENEM', 'UNIRV', 'UFG', 'FUVEST']).optional(),
      area: areaEnum.default('MT'),
      subject_id: z.coerce.number().int().positive().nullable().optional(),
      topic: z.string().trim().min(1, 'Informe o assunto ou questão').max(200),
      question_number: z.coerce.number().int().min(1).max(300).nullable().optional(),
      syllabus_key: z.string().max(160).nullable().optional(),
      reason: z.enum(['desatencao', 'lacuna', 'tempo', 'interpretacao']).default('lacuna'),
      question_note: z.string().max(2000).nullable().optional(),
      action_plan: z.string().max(2000).nullable().optional(),
      resolution: z.string().max(2000).nullable().optional(),
      error_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
      next_review_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
      resolved: z.union([z.boolean(), z.number().int().min(0).max(1)]).optional(),
      triage_status: z.enum(['pending', 'triaged', 'actionable', 'resolved']).optional(),
      is_careless_easy: z.union([z.boolean(), z.number().int().min(0).max(1)]).optional(),
      solve_time_sec: z.coerce.number().int().min(0).max(7200).nullable().optional(),
      sub_reason: z.string().max(80).nullable().optional(),
      redo_result: z.enum(['acertei_sozinho', 'acertei_com_dica', 'nao_consegui']).nullable().optional(),
      correction_id: z.coerce.number().int().positive().nullable().optional(),
      mentor_level: z.coerce.number().int().min(1).max(3).nullable().optional(),
      why_wrong: z.string().max(2000).nullable().optional(),
      key_insight: z.string().max(2000).nullable().optional(),
    });
    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION', message: parsed.error.issues[0]?.message || 'Dados do erro inválidos.' } });
      return;
    }
    const d = parsed.data;
    const now = Date.now();
    const today = computeStudyDay(now, getSettingValue(db, 'rolloverHour', 5));

    let linkedExamDate: string | null = null;
    let linkedExamBoard: string | null = null;
    if (d.exam_id) {
      const exRow = db.prepare('SELECT date, exam_board FROM exams WHERE id = ?').get(d.exam_id) as
        | { date: string; exam_board: string | null }
        | undefined;
      if (exRow) {
        linkedExamDate = exRow.date;
        linkedExamBoard = exRow.exam_board;
      }
    }

    const resolvedBoard = deriveBoardFromAreaAndExam(d.area, d.board ?? null, linkedExamBoard);
    const resolvedDate = d.error_date ?? linkedExamDate ?? today;
    const resolvedFlag = typeof d.resolved === 'boolean' ? (d.resolved ? 1 : 0) : Number(d.resolved ?? 0);
    const carelessFlag = typeof d.is_careless_easy === 'boolean' ? (d.is_careless_easy ? 1 : 0) : Number(d.is_careless_easy ?? 0);
    const triageStatus =
      d.triage_status ??
      (resolvedFlag === 1 ? 'resolved' : d.action_plan?.trim() ? 'actionable' : 'pending');

    const info = db
      .prepare(
        `INSERT INTO errors (
          origin, exam_id, board, area, subject_id, topic, question_number, syllabus_key,
          reason, sub_reason, redo_result, correction_id, mentor_level, why_wrong, key_insight,
          question_note, action_plan, resolution, error_date, resolved,
          triage_status, is_careless_easy, solve_time_sec,
          reviewed, next_review_date, review_interval_days, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 1, ?, ?)`
      )
      .run(
        d.origin,
        d.exam_id ?? null,
        resolvedBoard,
        d.area,
        d.subject_id ?? null,
        d.topic,
        d.question_number ?? null,
        d.syllabus_key ?? null,
        d.reason,
        d.sub_reason ?? null,
        d.redo_result ?? null,
        d.correction_id ?? null,
        d.mentor_level ?? null,
        d.why_wrong?.trim() || null,
        d.key_insight?.trim() || null,
        d.question_note?.trim() || null,
        d.action_plan?.trim() || null,
        d.resolution?.trim() || null,
        resolvedDate,
        resolvedFlag,
        triageStatus,
        carelessFlag,
        d.solve_time_sec ?? null,
        d.next_review_date || addDaysISO(today, 1),
        now,
        now
      );
    const id = Number(info.lastInsertRowid);
    logActivity(db, 'error', id, 'create', `Erro registrado em ${getExamBlockMeta(d.area).short}: "${d.topic}"`);
    res.status(201).json(getHydratedErrorById(id));
  });

  router.post('/errors/batch', (req, res) => {
    const areaEnum = z.enum(ALL_EXAM_AREA_CODES as [ExamArea, ...ExamArea[]]);
    const schema = z.object({
      origin: z.string().trim().min(1).max(160),
      exam_id: z.coerce.number().int().positive().nullable().optional(),
      board: z.enum(['ENEM', 'UNIRV', 'UFG', 'FUVEST']).optional(),
      area: areaEnum,
      error_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
      defaultReason: z.enum(['desatencao', 'lacuna', 'tempo', 'interpretacao']).optional(),
      defaultActionPlan: z.string().max(2000).nullable().optional(),
      items: z
        .array(
          z.object({
            questionNumber: z.coerce.number().int().min(1).max(300),
            itemLabel: z.string().max(20).optional(),
            choice: z.string().optional(),
            question_id: z.coerce.number().int().positive().nullable().optional(),
            topic: z.string().max(200).optional(),
            syllabus_key: z.string().max(160).nullable().optional(),
            reason: z.enum(['desatencao', 'lacuna', 'tempo', 'interpretacao']).optional(),
            question_note: z.string().max(4000).nullable().optional(),
            action_plan: z.string().max(2000).nullable().optional(),
          })
        )
        .min(1)
        .max(90),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION', message: 'Lista de erros inválida.' } });
      return;
    }
    const d = parsed.data;
    const now = Date.now();
    const today = computeStudyDay(now, getSettingValue(db, 'rolloverHour', 5));
    const nextReview = addDaysISO(today, 1);

    let linkedExamDate: string | null = null;
    let linkedExamBoard: string | null = null;
    if (d.exam_id) {
      const exRow = db.prepare('SELECT date, exam_board FROM exams WHERE id = ?').get(d.exam_id) as
        | { date: string; exam_board: string | null }
        | undefined;
      if (exRow) {
        linkedExamDate = exRow.date;
        linkedExamBoard = exRow.exam_board;
      }
    }

    const resolvedBoard = deriveBoardFromAreaAndExam(d.area, d.board ?? null, linkedExamBoard);
    const resolvedDate = d.error_date ?? linkedExamDate ?? today;

    const topicLookup = new Map(ALL_SYLLABUS_TOPICS.map((t) => [t.key, t]));

    const tx = db.transaction(() => {
      const ins = db.prepare(
        `INSERT INTO errors (
          origin, exam_id, board, area, subject_id, topic, question_number, syllabus_key,
          reason, question_note, action_plan, resolution, error_date, resolved,
          is_careless_easy, reviewed, next_review_date, review_interval_days, created_at, updated_at
        ) VALUES (?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, NULL, ?, 0, ?, 0, ?, 1, ?, ?)`
      );
      const findQuestionById = db.prepare(
        'SELECT id, syllabus_key, statement, support_text, alternatives_json, official_answer, difficulty, visual_description, error_id FROM exam_questions WHERE id = ? AND deleted_at IS NULL LIMIT 1'
      );
      const findQuestionByExamNum = db.prepare(
        'SELECT id, syllabus_key, statement, support_text, alternatives_json, official_answer, difficulty, visual_description, error_id FROM exam_questions WHERE exam_id = ? AND question_number = ? AND deleted_at IS NULL LIMIT 1'
      );
      const linkQuestionStmt = db.prepare(
        `UPDATE exam_questions
         SET error_id = ?,
             my_answer = COALESCE(my_answer, ?),
             is_correct = CASE WHEN COALESCE(my_answer, ?) IS NOT NULL AND official_answer IS NOT NULL AND is_annulled = 0
               THEN CASE WHEN COALESCE(my_answer, ?) = official_answer THEN 1 ELSE 0 END
               ELSE COALESCE(is_correct, 0) END,
             updated_at = ?
         WHERE id = ?`
      );

      for (const item of d.items) {
        const matchedQ = (
          item.question_id
            ? findQuestionById.get(item.question_id)
            : d.exam_id
              ? findQuestionByExamNum.get(d.exam_id, item.questionNumber)
              : undefined
        ) as
          | {
              id: number;
              syllabus_key: string | null;
              statement: string;
              support_text: string | null;
              alternatives_json: string | null;
              official_answer: string | null;
              difficulty: string | null;
              visual_description: string | null;
              error_id: number | null;
            }
          | undefined;

        const qLabel = item.itemLabel?.trim() || `Q.${String(item.questionNumber).padStart(2, '0')}`;
        const resolvedSyllabusKey = item.syllabus_key ?? matchedQ?.syllabus_key ?? null;
        const resolvedTopicMeta = resolvedSyllabusKey ? topicLookup.get(resolvedSyllabusKey) : undefined;
        const baseTopic = item.topic?.trim() || resolvedTopicMeta?.title || '';
        const topic = baseTopic
          ? baseTopic.includes('Q.')
            ? baseTopic
            : `${baseTopic} (${qLabel})`
          : `Questão ${qLabel.replace(/^Q\./, '')} (${getExamBlockMeta(d.area).short})`;

        let autoNote = '';
        if (matchedQ?.statement) {
          const parts: string[] = [];
          if (item.choice || matchedQ.official_answer) {
            const metaLine = [
              item.choice ? `Marcada: ${item.choice}` : null,
              matchedQ.official_answer ? `Gabarito: ${matchedQ.official_answer}` : null,
            ]
              .filter(Boolean)
              .join(' · ');
            if (metaLine) parts.push(metaLine);
          }
          if (matchedQ.support_text) {
            parts.push(matchedQ.support_text.trim().slice(0, 600));
          }
          if (matchedQ.visual_description) {
            parts.push(`[Recurso visual] ${matchedQ.visual_description.trim().slice(0, 300)}`);
          }
          parts.push(matchedQ.statement.trim().slice(0, 1200));
          if (matchedQ.alternatives_json) {
            try {
              const alts = JSON.parse(matchedQ.alternatives_json) as Array<{ letter: string; text: string }>;
              if (Array.isArray(alts) && alts.length > 0) {
                parts.push(alts.map((a) => `${a.letter}) ${a.text}`).join('\n').slice(0, 900));
              }
            } catch {
              // ignore
            }
          }
          autoNote = parts.join('\n\n').slice(0, 3800);
        }

        const note =
          item.question_note?.trim() ||
          autoNote ||
          (item.choice ? `Alternativa marcada no gabarito: ${item.choice}` : null);
        const actionPlan = item.action_plan?.trim() || d.defaultActionPlan?.trim() || null;
        const isCarelessEasy = matchedQ?.difficulty === 'facil' ? 1 : 0;

        const errInfo = ins.run(
          d.origin,
          d.exam_id ?? null,
          resolvedBoard,
          d.area,
          topic,
          item.questionNumber,
          resolvedSyllabusKey,
          item.reason || d.defaultReason || 'lacuna',
          note,
          actionPlan,
          resolvedDate,
          isCarelessEasy,
          nextReview,
          now,
          now
        );

        const newErrorId = Number(errInfo.lastInsertRowid);
        if (matchedQ) {
          const choiceUpper = item.choice ? String(item.choice).toUpperCase() : null;
          const validChoice =
            choiceUpper && ['A', 'B', 'C', 'D', 'E'].includes(choiceUpper) ? choiceUpper : null;
          linkQuestionStmt.run(newErrorId, validChoice, validChoice, validChoice, now, matchedQ.id);
        }
      }
      logActivity(db, 'error', d.exam_id ?? null, 'create', `${d.items.length} erro(s) enviados do gabarito (${getExamBlockMeta(d.area).short})`);
    });
    tx();
    res.status(201).json({ ok: true, inserted: d.items.length });
  });

  router.post('/errors/:id/review', (req, res) => {
    const id = Number(req.params.id);
    const row = db
      .prepare('SELECT review_interval_days, ease_factor, repetitions, lapses FROM errors WHERE id = ? AND deleted_at IS NULL')
      .get(id) as
      | {
          review_interval_days: number;
          ease_factor: number | null;
          repetitions: number | null;
          lapses: number | null;
        }
      | undefined;
    if (!row) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Erro não encontrado' } });
      return;
    }
    const rating = mapQualityToSrsRating(req.body?.rating ?? req.body?.quality ?? 3);
    const now = Date.now();
    const today = computeStudyDay(now, getSettingValue(db, 'rolloverHour', 5));
    const next = computeSm2Next(
      {
        easeFactor: Number(row.ease_factor ?? DEFAULT_EASE_FACTOR),
        intervalDays: Number(row.review_interval_days ?? 0),
        repetitions: Number(row.repetitions ?? 0),
        lapses: Number(row.lapses ?? 0),
      },
      rating,
      today
    );
    db.prepare(
      `UPDATE errors
       SET reviewed = reviewed + 1,
           ease_factor = ?,
           repetitions = ?,
           lapses = ?,
           review_interval_days = ?,
           next_review_date = ?,
           last_reviewed_at = ?,
           updated_at = ?
       WHERE id = ?`
    ).run(
      next.easeFactor,
      next.repetitions,
      next.lapses,
      next.intervalDays,
      next.nextReviewDate,
      now,
      now,
      id
    );
    res.json(getHydratedErrorById(id));
  });

  router.post('/errors/:id/resolve', (req, res) => {
    const id = Number(req.params.id);
    const row = db.prepare('SELECT resolved FROM errors WHERE id = ? AND deleted_at IS NULL').get(id) as { resolved: number } | undefined;
    if (!row) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Erro não encontrado' } });
      return;
    }
    const nextResolved = req.body?.resolved !== undefined ? (req.body.resolved ? 1 : 0) : (Number(row.resolved) === 1 ? 0 : 1);
    const nextTriage = nextResolved === 1 ? 'resolved' : 'triaged';
    db.prepare('UPDATE errors SET resolved = ?, triage_status = ?, updated_at = ? WHERE id = ?').run(nextResolved, nextTriage, Date.now(), id);
    res.json(getHydratedErrorById(id));
  });

  router.post('/errors/triage/batch', (req, res) => {
    const schema = z.object({
      ids: z.array(z.coerce.number().int().positive()).min(1).max(200),
      triage_status: z.enum(['pending', 'triaged', 'actionable', 'resolved']).optional(),
      reason: z.enum(['desatencao', 'lacuna', 'tempo', 'interpretacao']).optional(),
      is_careless_easy: z.union([z.boolean(), z.number().int().min(0).max(1)]).optional(),
      action_plan: z.string().max(2000).nullable().optional(),
      resolved: z.union([z.boolean(), z.number().int().min(0).max(1)]).optional(),
    });
    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION', message: 'Dados de triagem inválidos.' } });
      return;
    }
    const d = parsed.data;
    const now = Date.now();
    const resolvedVal = d.resolved !== undefined ? (d.resolved ? 1 : 0) : undefined;
    const carelessVal = d.is_careless_easy !== undefined ? (d.is_careless_easy ? 1 : 0) : undefined;
    const nextTriage =
      d.triage_status ?? (resolvedVal === 1 ? 'resolved' : d.action_plan?.trim() ? 'actionable' : 'triaged');

    const tx = db.transaction(() => {
      const stmt = db.prepare(
        `UPDATE errors SET
          triage_status = ?,
          reason = COALESCE(?, reason),
          is_careless_easy = COALESCE(?, is_careless_easy),
          action_plan = CASE WHEN ? = 1 THEN ? ELSE action_plan END,
          resolved = COALESCE(?, resolved),
          updated_at = ?
         WHERE id = ? AND deleted_at IS NULL`
      );
      for (const id of d.ids) {
        stmt.run(
          nextTriage,
          d.reason ?? null,
          carelessVal ?? null,
          d.action_plan !== undefined ? 1 : 0,
          d.action_plan?.trim() || null,
          resolvedVal ?? null,
          now,
          id
        );
      }
      logActivity(db, 'error', null, 'update', `Triagem aplicada a ${d.ids.length} erro(s)`);
    });
    tx();
    res.json({ ok: true, updated: d.ids.length });
  });

  router.patch('/errors/:id', (req, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM errors WHERE id = ? AND deleted_at IS NULL').get(id) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Erro não encontrado' } });
      return;
    }
    const patchSchema = z
      .object({
        origin: z.string().max(160).optional(),
        exam_id: z.coerce.number().int().positive().nullable().optional(),
        board: z.enum(['ENEM', 'UNIRV', 'UFG', 'FUVEST']).nullable().optional(),
        area: z.string().max(40).optional(),
        subject_id: z.coerce.number().int().positive().nullable().optional(),
        topic: z.string().max(200).optional(),
        question_number: z.coerce.number().int().min(1).max(300).nullable().optional(),
        syllabus_key: z.string().max(160).nullable().optional(),
        reason: z.enum(['desatencao', 'lacuna', 'tempo', 'interpretacao']).optional(),
        sub_reason: z.string().max(80).nullable().optional(),
        redo_result: z.enum(['acertei_sozinho', 'acertei_com_dica', 'nao_consegui']).nullable().optional(),
        correction_id: z.coerce.number().int().positive().nullable().optional(),
        mentor_level: z.coerce.number().int().min(1).max(3).nullable().optional(),
        why_wrong: z.string().max(2000).nullable().optional(),
        key_insight: z.string().max(2000).nullable().optional(),
        question_note: z.string().max(2000).nullable().optional(),
        action_plan: z.string().max(2000).nullable().optional(),
        resolution: z.string().max(2000).nullable().optional(),
        error_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
        resolved: z.union([z.boolean(), z.number().int().min(0).max(1)]).optional(),
        triage_status: z.enum(['pending', 'triaged', 'actionable', 'resolved']).optional(),
        is_careless_easy: z.union([z.boolean(), z.number().int().min(0).max(1)]).optional(),
        solve_time_sec: z.union([z.coerce.number().int().min(0).max(7200), z.literal('')]).nullable().optional(),
      })
      .passthrough();
    const parsedPatch = patchSchema.safeParse(req.body ?? {});
    if (!parsedPatch.success) {
      res.status(400).json({ error: { code: 'VALIDATION', message: parsedPatch.error.issues[0]?.message || 'Dados inválidos.' } });
      return;
    }
    const d = parsedPatch.data;
    const nextArea = d.area ? String(d.area) : String(existing.area);
    const nextBoard =
      d.board !== undefined || d.area !== undefined
        ? deriveBoardFromAreaAndExam(nextArea, d.board ?? null, null)
        : (existing.board ? String(existing.board) : null);

    db.prepare(
      `UPDATE errors SET
        origin = COALESCE(?, origin),
        exam_id = CASE WHEN ? = 1 THEN ? ELSE exam_id END,
        board = COALESCE(?, board),
        area = COALESCE(?, area),
        subject_id = CASE WHEN ? = 1 THEN ? ELSE subject_id END,
        topic = COALESCE(?, topic),
        question_number = CASE WHEN ? = 1 THEN ? ELSE question_number END,
        syllabus_key = CASE WHEN ? = 1 THEN ? ELSE syllabus_key END,
        reason = COALESCE(?, reason),
        sub_reason = CASE WHEN ? = 1 THEN ? ELSE sub_reason END,
        redo_result = CASE WHEN ? = 1 THEN ? ELSE redo_result END,
        correction_id = CASE WHEN ? = 1 THEN ? ELSE correction_id END,
        mentor_level = CASE WHEN ? = 1 THEN ? ELSE mentor_level END,
        why_wrong = CASE WHEN ? = 1 THEN ? ELSE why_wrong END,
        key_insight = CASE WHEN ? = 1 THEN ? ELSE key_insight END,
        question_note = CASE WHEN ? = 1 THEN ? ELSE question_note END,
        action_plan = CASE WHEN ? = 1 THEN ? ELSE action_plan END,
        resolution = CASE WHEN ? = 1 THEN ? ELSE resolution END,
        error_date = CASE WHEN ? = 1 THEN ? ELSE error_date END,
        resolved = CASE WHEN ? = 1 THEN ? ELSE resolved END,
        triage_status = CASE WHEN ? = 1 THEN ? ELSE triage_status END,
        is_careless_easy = CASE WHEN ? = 1 THEN ? ELSE is_careless_easy END,
        solve_time_sec = CASE WHEN ? = 1 THEN ? ELSE solve_time_sec END,
        updated_at = ?
       WHERE id = ?`
    ).run(
      d.origin ?? null,
      d.exam_id !== undefined ? 1 : 0,
      d.exam_id ?? null,
      nextBoard,
      d.area ?? null,
      d.subject_id !== undefined ? 1 : 0,
      d.subject_id ?? null,
      d.topic ?? null,
      d.question_number !== undefined ? 1 : 0,
      d.question_number ?? null,
      d.syllabus_key !== undefined ? 1 : 0,
      d.syllabus_key ?? null,
      d.reason ?? null,
      d.sub_reason !== undefined ? 1 : 0,
      d.sub_reason ?? null,
      d.redo_result !== undefined ? 1 : 0,
      d.redo_result ?? null,
      d.correction_id !== undefined ? 1 : 0,
      d.correction_id ?? null,
      d.mentor_level !== undefined ? 1 : 0,
      d.mentor_level ?? null,
      d.why_wrong !== undefined ? 1 : 0,
      d.why_wrong ?? null,
      d.key_insight !== undefined ? 1 : 0,
      d.key_insight ?? null,
      d.question_note !== undefined ? 1 : 0,
      d.question_note ?? null,
      d.action_plan !== undefined ? 1 : 0,
      d.action_plan ?? null,
      d.resolution !== undefined ? 1 : 0,
      d.resolution ?? null,
      d.error_date !== undefined ? 1 : 0,
      d.error_date ?? null,
      d.resolved !== undefined ? 1 : 0,
      d.resolved ? 1 : 0,
      d.triage_status !== undefined ? 1 : 0,
      d.triage_status ?? 'pending',
      d.is_careless_easy !== undefined ? 1 : 0,
      d.is_careless_easy ? 1 : 0,
      d.solve_time_sec !== undefined ? 1 : 0,
      d.solve_time_sec === null || d.solve_time_sec === '' ? null : Number(d.solve_time_sec),
      Date.now(),
      id
    );
    res.json(getHydratedErrorById(id));
  });

  registerUpload('/errors/:id/files', 'files', 'array', 10, async (req, res) => {
    const errorId = Number(req.params.id);
    const exists = db.prepare('SELECT id FROM errors WHERE id = ? AND deleted_at IS NULL').get(errorId) as { id: number } | undefined;
    if (!exists) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Erro não encontrado' } });
      return;
    }
    const files = req.files || [];
    const validated: Array<{ file: (typeof files)[number]; mime: 'image/jpeg' | 'image/png' | 'image/webp' | 'application/pdf' }> = [];
    for (const f of files) {
      const bytes = await platform.readUploadedPayloadBytes(f);
      const detected = detectMagicMime(bytes);
      if (!detected) {
        for (const x of files) {
          if (x.filename) await platform.deleteStoredFile(x.filename);
        }
        res.status(400).json({ error: { code: 'INVALID_FILE', message: 'Envie apenas PDF ou imagem JPG/PNG/WebP.' } });
        return;
      }
      validated.push({ file: f, mime: detected });
    }

    const now = Date.now();
    const inserted: ErrorFile[] = [];
    for (const { file, mime } of validated) {
      const saved = await platform.saveUploadedFile(file, mime);
      const info = db
        .prepare('INSERT INTO error_files (error_id, path, original_name, mime, size, created_at) VALUES (?, ?, ?, ?, ?, ?)')
        .run(errorId, saved.storedName, file.originalname, saved.mime ?? mime, saved.size, now);
      inserted.push(db.prepare('SELECT * FROM error_files WHERE id = ?').get(Number(info.lastInsertRowid)) as ErrorFile);
    }
    logActivity(db, 'error', errorId, 'update', `${inserted.length} anexo(s) adicionado(s) ao erro #${errorId}`);
    res.status(201).json(inserted);
  });

  router.delete('/errors/:id/files/:fileId', async (req, res) => {
    const errorId = Number(req.params.id);
    const fileId = Number(req.params.fileId);
    const row = db
      .prepare('SELECT path FROM error_files WHERE id = ? AND error_id = ?')
      .get(fileId, errorId) as { path: string } | undefined;
    db.prepare('DELETE FROM error_files WHERE id = ? AND error_id = ?').run(fileId, errorId);
    if (row) {
      await platform.deleteStoredFile(row.path.split(/[\\/]/).pop() || row.path);
    }
    res.json({ ok: true });
  });

  router.delete('/errors/:id', (req, res) => {
    const id = Number(req.params.id);
    db.prepare('UPDATE errors SET deleted_at = ?, updated_at = ? WHERE id = ?').run(Date.now(), Date.now(), id);
    res.json({ ok: true });
  });

  router.get('/library', (_req, res) => {
    res.json(
      db
        .prepare(
          'SELECT l.*, s.name as subject_name, s.color as subject_color FROM library_items l LEFT JOIN subjects s ON s.id = l.subject_id WHERE l.deleted_at IS NULL ORDER BY l.updated_at DESC'
        )
        .all()
    );
  });

  router.post('/library', (req, res) => {
    const d = req.body;
    const now = Date.now();
    const info = db
      .prepare('INSERT INTO library_items (title, subject_id, kind, url_or_path, content, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(String(d.title), d.subject_id ?? null, d.kind || 'nota', d.url_or_path ?? null, d.content ?? null, now, now);
    res.status(201).json(db.prepare('SELECT * FROM library_items WHERE id = ?').get(Number(info.lastInsertRowid)));
  });

  router.delete('/library/:id', (req, res) => {
    const id = Number(req.params.id);
    db.prepare('UPDATE library_items SET deleted_at = ?, updated_at = ? WHERE id = ?').run(Date.now(), Date.now(), id);
    res.json({ ok: true });
  });

  // ---------------- BACKUPS & RESTORE ----------------
  router.get('/backups/status', (_req, res) => {
    res.json(getBackupStatus(db, platform.defaultBackupDir));
  });

  router.patch('/backups/destination', (req, res) => {
    const schema = z.object({
      serverSubpath: z.string().max(160).optional(),
      localFolderName: z.string().max(120).nullable().optional(),
      localSubpath: z.string().max(160).optional(),
      autoDownloadLocal: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION', message: 'Configuração de pasta de backup inválida.' } });
      return;
    }

    const sanitizeSubpath = (raw: string) =>
      raw
        .split(/[\\/]+/)
        .map((s) => s.trim())
        .filter((s) => s.length > 0 && s !== '.' && s !== '..' && !/^[A-Za-z]:$/.test(s))
        .map((s) => s.replace(/[<>:"|?*\x00-\x1f]/g, '').trim())
        .filter((s) => s.length > 0)
        .slice(0, 8);

    const now = Date.now();
    const upsert = db.prepare(
      'INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at'
    );

    const d = parsed.data;
    const tx = db.transaction(() => {
      if (d.serverSubpath !== undefined) {
        const segs = sanitizeSubpath(d.serverSubpath);
        const cleanSub = segs.join('/');
        const base = platform.defaultBackupDir.replace(/[\\/]+$/, '');
        const resolvedDir = cleanSub ? `${base}/${cleanSub}` : platform.defaultBackupDir;
        upsert.run('backupSubpath', JSON.stringify(cleanSub), now);
        upsert.run('backupDir', JSON.stringify(resolvedDir), now);
      }
      if (d.localFolderName !== undefined) {
        const cleanFolder = d.localFolderName ? d.localFolderName.trim().slice(0, 120) : null;
        upsert.run('backupLocalFolderName', JSON.stringify(cleanFolder), now);
      }
      if (d.localSubpath !== undefined) {
        const cleanLocalSub = sanitizeSubpath(d.localSubpath).join('/');
        upsert.run('backupLocalSubpath', JSON.stringify(cleanLocalSub), now);
      }
      if (d.autoDownloadLocal !== undefined) {
        upsert.run('backupAutoDownloadLocal', JSON.stringify(d.autoDownloadLocal), now);
      }
    });
    tx();

    res.json(getBackupStatus(db, platform.defaultBackupDir));
  });

  router.get('/backups', (_req, res) => {
    const rows = db.prepare('SELECT * FROM backups ORDER BY created_at DESC').all() as Array<{
      id: number;
      filename: string;
      kind: string;
      size: number;
      sha256: string;
      manifest: string;
      created_at: number;
    }>;
    res.json(rows.map((r) => ({ ...r, manifest: JSON.parse(r.manifest) })));
  });

  router.post('/backups', async (req, res) => {
    const { name, includeUploads, kind } = req.body || {};
    const created = await createBackupArchive(db, platform, {
      kind: kind || 'manual',
      customName: name,
      includeUploads: includeUploads !== false,
    });
    res.status(201).json(created);
  });

  router.get('/backups/:id/download', async (req, res) => {
    const id = Number(req.params.id);
    const row = db.prepare('SELECT filename FROM backups WHERE id = ?').get(id) as { filename: string } | undefined;
    if (!row) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Backup não encontrado' } });
      return;
    }
    const backupDir = getSettingValue<string>(db, 'backupDir', platform.defaultBackupDir);
    const bytes = await platform.readBackupArchive(backupDir, row.filename);
    if (!bytes) {
      res.status(404).json({ error: { code: 'MISSING_FILE', message: 'Arquivo não encontrado na pasta de backups' } });
      return;
    }
    platform.sendBinary(res, bytes, 'application/zip', row.filename, true);
  });

  router.post('/backups/:id/verify', async (req, res) => {
    const id = Number(req.params.id);
    const row = db.prepare('SELECT filename, sha256 FROM backups WHERE id = ?').get(id) as { filename: string; sha256: string } | undefined;
    if (!row) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Backup não encontrado' } });
      return;
    }
    const backupDir = getSettingValue<string>(db, 'backupDir', platform.defaultBackupDir);
    const bytes = await platform.readBackupArchive(backupDir, row.filename);
    if (!bytes) {
      res.status(404).json({ error: { code: 'MISSING_FILE', message: 'Arquivo ausente na pasta de backups' } });
      return;
    }
    const hash = sha256Hex(bytes);
    if (hash !== row.sha256) {
      res.status(400).json({ ok: false, message: 'Hash SHA-256 diferente do registrado.' });
      return;
    }
    try {
      previewBackupBytes(db, bytes);
      res.json({ ok: true, message: 'Integridade verificada (100% íntegro).' });
    } catch (err) {
      res.status(400).json({ ok: false, message: (err as Error).message });
    }
  });

  registerUpload('/backups/import/preview', 'file', 'single', 1, async (req, res) => {
    try {
      let bytes: Uint8Array | null = req.file ? await platform.readUploadedPayloadBytes(req.file) : null;
      if (!bytes && req.body?.backupId) {
        const row = db.prepare('SELECT filename FROM backups WHERE id = ?').get(Number(req.body.backupId)) as { filename: string } | undefined;
        if (row) {
          const backupDir = getSettingValue<string>(db, 'backupDir', platform.defaultBackupDir);
          bytes = await platform.readBackupArchive(backupDir, row.filename);
        }
      }
      if (!bytes) {
        res.status(400).json({ error: { code: 'NO_FILE', message: 'Nenhum arquivo de backup enviado.' } });
        return;
      }
      const preview = previewBackupBytes(db, bytes);
      res.json(preview);
    } catch (err) {
      res.status(400).json({ error: { code: 'INVALID_BACKUP', message: (err as Error).message } });
    }
  });

  registerUpload('/backups/import/commit', 'file', 'single', 1, async (req, res) => {
    try {
      const mode = req.body?.mode === 'merge' ? 'merge' : 'replace';
      const confirmText = String(req.body?.confirmText || '');
      let bytes: Uint8Array | null = req.file ? await platform.readUploadedPayloadBytes(req.file) : null;
      if (!bytes && req.body?.backupId) {
        const row = db.prepare('SELECT filename FROM backups WHERE id = ?').get(Number(req.body.backupId)) as { filename: string } | undefined;
        if (row) {
          const backupDir = getSettingValue<string>(db, 'backupDir', platform.defaultBackupDir);
          bytes = await platform.readBackupArchive(backupDir, row.filename);
        }
      }
      if (!bytes) {
        res.status(400).json({ error: { code: 'NO_FILE', message: 'Nenhum arquivo de backup enviado.' } });
        return;
      }
      const result = await commitBackupRestore(db, platform, bytes, mode, confirmText);
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: { code: 'RESTORE_FAILED', message: (err as Error).message } });
    }
  });

  router.post('/backups/restore/undo', async (_req, res) => {
    const sevenDaysAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
    const pre = db
      .prepare("SELECT * FROM backups WHERE kind = 'pre_action' AND created_at >= ? ORDER BY created_at DESC LIMIT 1")
      .get(sevenDaysAgo) as { filename: string } | undefined;
    if (!pre) {
      res.status(404).json({ error: { code: 'NO_PRE_BACKUP', message: 'Nenhum backup pré-restauração recente encontrado.' } });
      return;
    }
    const backupDir = getSettingValue<string>(db, 'backupDir', platform.defaultBackupDir);
    const bytes = await platform.readBackupArchive(backupDir, pre.filename);
    if (!bytes) {
      res.status(404).json({ error: { code: 'MISSING_FILE', message: 'Arquivo de restauração ausente.' } });
      return;
    }
    const result = await commitBackupRestore(db, platform, bytes, 'replace', 'RESTAURAR');
    res.json(result);
  });

  router.delete('/backups/:id', async (req, res) => {
    const id = Number(req.params.id);
    const row = db.prepare('SELECT filename FROM backups WHERE id = ?').get(id) as { filename: string } | undefined;
    db.prepare('DELETE FROM backups WHERE id = ?').run(id);
    if (row) {
      const backupDir = getSettingValue<string>(db, 'backupDir', platform.defaultBackupDir);
      await platform.deleteBackupArchive(backupDir, row.filename);
    }
    res.json({ ok: true });
  });

  // Demo seed / reset helpers
  router.post('/demo/seed', (_req, res) => {
    const now = Date.now();
    const todayIso = computeStudyDay(now, getSettingValue(db, 'rolloverHour', 5));
    seedRichDemoData(db, todayIso, now);
    res.json({ ok: true });
  });

  router.post('/demo/reset', async (_req, res) => {
    await createBackupArchive(db, platform, { kind: 'pre_action', includeUploads: true });
    const tables = [
      'study_sessions', 'reading_session_details', 'running_timer', 'tasks', 'task_occurrences', 'events', 'day_offs', 'study_checkins',
      'essay_repertoires', 'repertoire_reviews', 'repertoires', 'essays', 'essay_files', 'essay_graders',
      'exam_question_jobs', 'exam_questions', 'exam_question_supports', 'practice_files',
      'exam_discursive_items', 'exams', 'exam_blocks', 'exam_files', 'exam_splits', 'exam_sessions',
      'book_highlights', 'book_progress_events', 'books', 'reading_purposes', 'axis_topics', 'axes',
      'errors', 'syllabus_progress', 'practice_log', 'weekly_schedule_entries', 'weekly_schedule_templates', 'question_streak_days', 'question_streak_goals', 'goals', 'library_items', 'activity_log', 'enem_years_config',
    ];
    const tx = db.transaction(() => {
      db.pragma('foreign_keys = OFF');
      for (const t of tables) db.prepare(`DELETE FROM ${t}`).run();
      db.prepare('UPDATE change_counter SET since_backup = 0 WHERE id = 1').run();
      db.pragma('foreign_keys = ON');
    });
    tx();
    ensureInitialData(db, platform.defaultBackupDir);
    res.json({ ok: true });
  });

  // Wipe ALL registered data WITHOUT deleting backups
  router.post('/data/wipe', async (req, res) => {
    const confirmation = String(req.body?.confirmation || '').trim();
    if (confirmation !== 'APAGAR DADOS') {
      res.status(400).json({
        error: {
          code: 'INVALID_CONFIRMATION',
          message: 'Confirmação inválida. Digite exatamente APAGAR DADOS para confirmar.',
        },
      });
      return;
    }

    const userTables = [
      'study_sessions',
      'reading_session_details',
      'running_timer',
      'tasks',
      'task_occurrences',
      'events',
      'day_offs',
      'study_checkins',
      'essay_repertoires',
      'repertoire_reviews',
      'repertoires',
      'essays',
      'essay_files',
      'essay_graders',
      'exam_question_jobs',
      'exam_questions',
      'exam_question_supports',
      'practice_files',
      'exam_discursive_items',
      'exams',
      'exam_blocks',
      'exam_files',
      'exam_splits',
      'exam_sessions',
      'book_highlights',
      'book_progress_events',
      'books',
      'reading_purposes',
      'axis_topics',
      'axes',
      'errors',
      'syllabus_progress',
      'practice_log',
      'content_review_files',
      'content_review_logs',
      'content_reviews',
      'weekly_schedule_entries',
      'weekly_schedule_templates',
      'question_streak_days',
      'question_streak_goals',
      'goals',
      'library_items',
      'activity_log',
      'ddays',
      'cycles',
      'enem_years_config',
      'subjects',
    ];

    const tx = db.transaction(() => {
      db.pragma('foreign_keys = OFF');
      for (const t of userTables) {
        db.prepare(`DELETE FROM ${t}`).run();
      }
      db.prepare('UPDATE change_counter SET since_backup = 0 WHERE id = 1').run();
      db.pragma('foreign_keys = ON');
    });
    tx();

    await platform.clearStoredFiles();

    ensureInitialData(db, platform.defaultBackupDir);
    const preservedBackups = Number((db.prepare('SELECT COUNT(*) as c FROM backups').get() as { c: number }).c);
    logActivity(db, 'system', null, 'wipe', `Todos os dados registrados foram apagados (${preservedBackups} backup(s) preservados)`, false);

    res.json({ ok: true, preservedBackups });
  });
}
