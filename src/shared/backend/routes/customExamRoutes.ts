import { z } from 'zod';
import type { AppRouterLike, BackendPlatform, DbLike } from '../types.ts';
import { getSettingValue, setSettingValue } from '../backup.ts';
import { logActivity } from '../schema.ts';
import {
  computeBlueprintStats,
  getSectionAreaKey,
  normalizeNameKey,
  validateCustomBlueprint,
  type CustomExamBlueprint,
  type CustomExamTemplate,
  type CustomPastGroup,
} from '../../customExam.ts';
import {
  computeCustomExamScore,
  decodeShareCode,
  diffPrelimVsFinal,
  type CustomAnswersMap,
  type CustomEssayGradeData,
  type CustomOfficialMap,
  type CustomQuickSectionEntry,
} from '../../customScoring.ts';

const CUSTOM_DRAFT_KEY = 'custom_exam_draft_v1';

const questionTypeSchema = z.enum(['mc4', 'mc5', 'ce', 'vf', 'sum', 'numeric', 'discursive']);
const annulledRuleSchema = z.enum(['grant_all', 'redistribute', 'discard']);

const phaseSchema = z.object({
  id: z.string().min(1).max(80),
  name: z.string().trim().min(1).max(80),
  day_index: z.number().int().min(1).max(30).default(1),
  date: z.string().nullable().optional().default(null),
  duration_min: z.number().min(0).max(2400).nullable().optional().default(null),
  cutoff_score: z.number().nullable().optional().default(null),
});

const sectionSchema = z.object({
  id: z.string().min(1).max(80),
  group_name: z.string().trim().max(80).default('Geral'),
  phase_id: z.string().min(1).max(80),
  name: z.string().trim().min(1).max(100),
  subject_id: z.number().int().nullable().optional().default(null),
  subject_name: z.string().nullable().optional().default(null),
  enem_area: z.enum(['LC', 'CH', 'CN', 'MT', 'RED', 'OUTRA']).nullable().optional().default(null),
  question_type: questionTypeSchema.default('mc5'),
  start_question: z.number().int().min(1).max(10000).default(1),
  question_count: z.number().int().min(1).max(1000),
  weight: z.number().positive().max(1000).default(1),
  points_per_correct: z.number().min(0).max(1000).nullable().optional().default(null),
  penalty_per_wrong: z.number().min(0).max(1000).nullable().optional().default(null),
  points_blank: z.number().min(-1000).max(1000).nullable().optional().default(null),
  max_points_override: z.number().min(0).max(100000).nullable().optional().default(null),
  min_score: z.number().min(0).max(100000).nullable().optional().default(null),
  vf_propositions: z.number().int().min(2).max(10).optional(),
  numeric_tolerance: z.number().min(0).max(1000).nullable().optional().default(null),
  color: z.string().nullable().optional().default(null),
});

const essayCriterionSchema = z.object({
  id: z.string().min(1).max(80),
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(400).default(''),
  max_points: z.number().min(0).max(10000),
  levels: z.array(z.number().min(0).max(10000)).max(20).default([]),
});

const essayPenaltySchema = z.object({
  id: z.string().min(1).max(80),
  label: z.string().trim().min(1).max(160),
  points: z.number().min(0).max(10000),
});

const essaySlotSchema = z.object({
  id: z.string().min(1).max(80),
  title: z.string().trim().min(1).max(120),
  phase_id: z.string().nullable().optional().default(null),
  genre: z.string().trim().max(100).default('Dissertação argumentativa'),
  min_lines: z.number().int().min(0).max(500).nullable().optional().default(null),
  max_lines: z.number().int().min(1).max(500).nullable().optional().default(null),
  max_score: z.number().positive().max(100000),
  min_score: z.number().min(0).max(100000).nullable().optional().default(null),
  criteria: z.array(essayCriterionSchema).max(20).default([]),
  penalties: z.array(essayPenaltySchema).max(20).default([]),
  zero_reasons: z.array(z.string().trim().min(1).max(160)).max(30).default([]),
});

const syllabusItemSchema = z.object({
  id: z.string().min(1).max(80),
  section_id: z.string().min(1).max(80),
  title: z.string().trim().min(1).max(240),
  group_label: z.string().trim().max(100).nullable().optional().default(null),
  linked_syllabus_key: z.string().max(160).nullable().optional().default(null),
});

const blueprintSchema = z.object({
  schema_version: z.literal(1).default(1),
  phases: z.array(phaseSchema).min(1).max(12),
  sections: z.array(sectionSchema).min(1).max(80),
  scoring: z.object({
    points_per_correct: z.number().min(0).max(1000).default(1),
    penalty_per_wrong: z.number().min(0).max(1000).default(0),
    points_blank: z.number().min(-1000).max(1000).default(0),
    annulled_rule: annulledRuleSchema.default('grant_all'),
    decimal_precision: z.number().int().min(0).max(4).default(2),
    overall_cutoff_score: z.number().min(0).max(100000).nullable().optional().default(null),
    overall_cutoff_percent: z.number().min(0).max(100).nullable().optional().default(null),
    tie_breakers: z.array(z.string().trim().min(1).max(140)).max(15).default([]),
  }),
  essay_slots: z.array(essaySlotSchema).max(6).default([]),
  syllabus_items: z.array(syllabusItemSchema).max(500).default([]),
  days_count: z.number().int().min(1).max(30).default(1),
  total_duration_min: z.number().int().min(0).max(5000).default(0),
});

const templateCreateSchema = z.object({
  name: z.string().trim().min(2, 'Informe um nome com ao menos 2 caracteres').max(100),
  board_name: z.string().trim().max(80).nullable().optional().default(null),
  institution: z.string().trim().max(120).nullable().optional().default(null),
  role_or_course: z.string().trim().max(120).nullable().optional().default(null),
  color: z.string().regex(/^#[0-9A-Fa-f]{6}$/).default('#8B5CF6'),
  icon: z.string().trim().min(1).max(40).default('graduation-cap'),
  favorite: z.boolean().optional().default(false),
  primary_date: z.string().trim().max(20).nullable().optional().default(null),
  version_note: z.string().trim().max(200).nullable().optional().default(null),
  auto_create_subjects: z.boolean().optional().default(false),
  blueprint: blueprintSchema,
});

function parseBlueprintSafe(raw: string | null | undefined): CustomExamBlueprint {
  if (!raw) {
    return {
      schema_version: 1,
      phases: [],
      sections: [],
      scoring: {
        points_per_correct: 1,
        penalty_per_wrong: 0,
        points_blank: 0,
        annulled_rule: 'grant_all',
        decimal_precision: 2,
        overall_cutoff_score: null,
        overall_cutoff_percent: null,
        tie_breakers: [],
      },
      essay_slots: [],
      syllabus_items: [],
      days_count: 1,
      total_duration_min: 0,
    };
  }
  try {
    return JSON.parse(raw) as CustomExamBlueprint;
  } catch {
    return parseBlueprintSafe(null);
  }
}

function ensureSystemCustomSession(db: DbLike, kind: 'custom_exams' | 'custom_past'): number {
  const existing = db
    .prepare('SELECT id FROM exam_sessions WHERE kind = ? AND deleted_at IS NULL LIMIT 1')
    .get(kind) as { id: number } | undefined;
  if (existing) return existing.id;
  const now = Date.now();
  const label = kind === 'custom_past' ? 'Provas Antigas (Personalizado)' : 'Simulados Personalizados';
  const res = db
    .prepare(
      `INSERT INTO exam_sessions (name, color, icon, position, kind, is_system, archived, created_at, updated_at)
       VALUES (?, '#8B5CF6', 'sparkles', 90, ?, 1, 0, ?, ?)`
    )
    .run(label, kind, now, now);
  return Number(res.lastInsertRowid);
}

function resolveOrCreateSubjects(
  db: DbLike,
  blueprint: CustomExamBlueprint,
  fallbackColor: string
): CustomExamBlueprint {
  const subjects = db
    .prepare('SELECT id, name, area FROM subjects WHERE deleted_at IS NULL')
    .all() as Array<{ id: number; name: string; area: string }>;
  const byNormName = new Map<string, { id: number; name: string }>();
  for (const s of subjects) {
    byNormName.set(normalizeNameKey(s.name), { id: s.id, name: s.name });
  }
  const now = Date.now();
  const nextSections = blueprint.sections.map((sec) => {
    if (sec.subject_id) return sec;
    const key = normalizeNameKey(sec.name);
    if (!key) return sec;
    const found = byNormName.get(key);
    if (found) {
      return { ...sec, subject_id: found.id, subject_name: found.name };
    }
    const maxPosRow = db
      .prepare('SELECT COALESCE(MAX(position), 0) as mp FROM subjects')
      .get() as { mp: number };
    const area = sec.enem_area && ['LC', 'CH', 'CN', 'MT', 'RED', 'OUTRA'].includes(sec.enem_area)
      ? sec.enem_area
      : 'OUTRA';
    const created = db
      .prepare(
        `INSERT INTO subjects (name, color, icon, area, daily_goal_min, weekly_goal_min, position, archived, created_at, updated_at)
         VALUES (?, ?, NULL, ?, 0, 120, ?, 0, ?, ?)`
      )
      .run(sec.name.trim().slice(0, 60), sec.color || fallbackColor, area, Number(maxPosRow.mp) + 1, now, now);
    const newId = Number(created.lastInsertRowid);
    byNormName.set(key, { id: newId, name: sec.name.trim().slice(0, 60) });
    return { ...sec, subject_id: newId, subject_name: sec.name.trim().slice(0, 60) };
  });
  return { ...blueprint, sections: nextSections };
}

function hydrateTemplateRow(db: DbLike, row: Record<string, unknown>): CustomExamTemplate {
  const id = Number(row.id);
  const currentVersion = Number(row.current_version ?? 1);
  const vRow = db
    .prepare(
      `SELECT blueprint_json FROM custom_exam_template_versions
       WHERE template_id = ? AND version = ? LIMIT 1`
    )
    .get(id, currentVersion) as { blueprint_json: string } | undefined;
  const fallbackRow = !vRow
    ? (db
        .prepare(
          `SELECT blueprint_json FROM custom_exam_template_versions
           WHERE template_id = ? ORDER BY version DESC LIMIT 1`
        )
        .get(id) as { blueprint_json: string } | undefined)
    : undefined;
  const blueprint = parseBlueprintSafe(vRow?.blueprint_json ?? fallbackRow?.blueprint_json);
  const stats = computeBlueprintStats(blueprint);

  const examStats = db
    .prepare(
      `SELECT COUNT(*) as cnt, MAX(date) as last_date
       FROM exams WHERE custom_template_id = ? AND deleted_at IS NULL`
    )
    .get(id) as { cnt: number; last_date: string | null };

  const lastExam = db
    .prepare(
      `SELECT custom_score_json, date FROM exams
       WHERE custom_template_id = ? AND deleted_at IS NULL AND status = 'done'
       ORDER BY date DESC, id DESC LIMIT 1`
    )
    .get(id) as { custom_score_json: string | null; date: string } | undefined;

  let lastScoreObtained: number | null = null;
  let lastScoreMax: number | null = null;
  let lastPercent: number | null = null;
  if (lastExam?.custom_score_json) {
    try {
      const parsed = JSON.parse(lastExam.custom_score_json) as {
        obtained?: number;
        max?: number;
        percent?: number;
      };
      if (typeof parsed.obtained === 'number') lastScoreObtained = parsed.obtained;
      if (typeof parsed.max === 'number') lastScoreMax = parsed.max;
      if (typeof parsed.percent === 'number') lastPercent = parsed.percent;
    } catch {
      // ignore malformed cached score
    }
  }

  const syllabusTotal = blueprint.syllabus_items.length;
  let studied = 0;
  let reviewed = 0;
  if (syllabusTotal > 0) {
    const progressRows = db
      .prepare(
        `SELECT studied, reviewed FROM custom_syllabus_progress WHERE template_id = ?`
      )
      .all(id) as Array<{ studied: number; reviewed: number }>;
    for (const pr of progressRows) {
      if (pr.studied) studied++;
      if (pr.reviewed) reviewed++;
    }
  }

  return {
    id,
    name: String(row.name),
    board_name: row.board_name ? String(row.board_name) : null,
    institution: row.institution ? String(row.institution) : null,
    role_or_course: row.role_or_course ? String(row.role_or_course) : null,
    color: String(row.color || '#8B5CF6'),
    icon: String(row.icon || 'graduation-cap'),
    favorite: Number(row.favorite ?? 0),
    archived: Number(row.archived ?? 0),
    current_version: currentVersion,
    primary_date: row.primary_date ? String(row.primary_date) : null,
    total_questions: stats.totalQuestions,
    total_duration_min: stats.totalDurationMin,
    total_max_score: stats.totalMaxScore,
    blueprint,
    exam_count: Number(examStats.cnt ?? 0),
    last_score_obtained: lastScoreObtained,
    last_score_max: lastScoreMax,
    last_percent: lastPercent,
    last_exam_date: lastExam?.date ?? examStats.last_date ?? null,
    syllabus_stats: {
      total: syllabusTotal,
      studied,
      reviewed,
      studied_pct: syllabusTotal > 0 ? Math.round((studied / syllabusTotal) * 100) : 0,
      reviewed_pct: syllabusTotal > 0 ? Math.round((reviewed / syllabusTotal) * 100) : 0,
    },
    deleted_at: row.deleted_at !== null && row.deleted_at !== undefined ? Number(row.deleted_at) : null,
    created_at: Number(row.created_at),
    updated_at: Number(row.updated_at),
  };
}

export function registerCustomExamRoutes(
  router: AppRouterLike,
  db: DbLike,
  _platform: BackendPlatform
) {
  // List templates
  router.get('/custom-exams/templates', (req, res) => {
    const includeArchived = req.query.archived === '1';
    const onlyFavorites = req.query.favorites === '1';
    const q = normalizeNameKey(String(req.query.q ?? ''));

    const rows = db
      .prepare(
        `SELECT * FROM custom_exam_templates
         WHERE deleted_at IS NULL ${includeArchived ? '' : 'AND archived = 0'}
         ORDER BY favorite DESC, updated_at DESC, id DESC`
      )
      .all() as Array<Record<string, unknown>>;

    let hydrated = rows.map((r) => hydrateTemplateRow(db, r));
    if (onlyFavorites) {
      hydrated = hydrated.filter((t) => t.favorite === 1);
    }
    if (q) {
      hydrated = hydrated.filter((t) =>
        [t.name, t.board_name ?? '', t.institution ?? '', t.role_or_course ?? '']
          .map(normalizeNameKey)
          .some((field) => field.includes(q))
      );
    }
    res.json(hydrated);
  });

  // Get single template + versions + syllabus progress
  router.get('/custom-exams/templates/:id', (req, res) => {
    const id = Number(req.params.id);
    const row = db
      .prepare('SELECT * FROM custom_exam_templates WHERE id = ? AND deleted_at IS NULL')
      .get(id) as Record<string, unknown> | undefined;
    if (!row) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Modelo não encontrado.' } });
      return;
    }
    const template = hydrateTemplateRow(db, row);
    const versions = (
      db
        .prepare(
          `SELECT id, template_id, version, blueprint_json, note, created_at
           FROM custom_exam_template_versions
           WHERE template_id = ?
           ORDER BY version DESC`
        )
        .all(id) as Array<Record<string, unknown>>
    ).map((vr) => ({
      id: Number(vr.id),
      template_id: Number(vr.template_id),
      version: Number(vr.version),
      blueprint: parseBlueprintSafe(String(vr.blueprint_json)),
      note: vr.note ? String(vr.note) : null,
      created_at: Number(vr.created_at),
    }));
    const syllabusProgress = db
      .prepare(
        `SELECT topic_id, studied, reviewed, notes, updated_at
         FROM custom_syllabus_progress WHERE template_id = ?`
      )
      .all(id);
    const attempts = db
      .prepare(
        `SELECT id, name, date, status, exam_edition, custom_phase_key, custom_template_version, custom_score_json, duration_sec
         FROM exams
         WHERE custom_template_id = ? AND deleted_at IS NULL
         ORDER BY date DESC, id DESC`
      )
      .all(id);

    res.json({ template, versions, syllabus_progress: syllabusProgress, attempts });
  });

  // Create template (+ version 1 immutable snapshot)
  router.post('/custom-exams/templates', (req, res) => {
    const parsed = templateCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: {
          code: 'VALIDATION_ERROR',
          message: parsed.error.issues[0]?.message || 'Dados inválidos do modelo.',
          issues: parsed.error.issues,
        },
      });
      return;
    }
    const d = parsed.data;
    const blueprintIssues = validateCustomBlueprint({ name: d.name }, d.blueprint as CustomExamBlueprint);
    const blocking = blueprintIssues.filter((i) => i.level === 'error');
    if (blocking.length > 0) {
      res.status(400).json({
        error: { code: 'BLUEPRINT_INVALID', message: blocking[0].message, issues: blocking },
      });
      return;
    }

    const now = Date.now();
    let createdId = 0;
    const tx = db.transaction(() => {
      const bp = d.auto_create_subjects
        ? resolveOrCreateSubjects(db, d.blueprint as CustomExamBlueprint, d.color)
        : (d.blueprint as CustomExamBlueprint);
      const stats = computeBlueprintStats(bp);

      const ins = db
        .prepare(
          `INSERT INTO custom_exam_templates
            (name, board_name, institution, role_or_course, color, icon, favorite, archived, current_version, primary_date, total_questions, total_duration_min, total_max_score, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, 0, 1, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          d.name,
          d.board_name,
          d.institution,
          d.role_or_course,
          d.color,
          d.icon,
          d.favorite ? 1 : 0,
          d.primary_date,
          stats.totalQuestions,
          stats.totalDurationMin,
          stats.totalMaxScore,
          now,
          now
        );
      createdId = Number(ins.lastInsertRowid);

      db.prepare(
        `INSERT INTO custom_exam_template_versions (template_id, version, blueprint_json, note, created_at)
         VALUES (?, 1, ?, ?, ?)`
      ).run(createdId, JSON.stringify(bp), d.version_note ?? 'Versão inicial', now);
    });
    tx();

    logActivity(db, 'custom_exam_templates', createdId, 'create', `Modelo personalizado "${d.name}" criado`);
    const createdRow = db
      .prepare('SELECT * FROM custom_exam_templates WHERE id = ?')
      .get(createdId) as Record<string, unknown>;
    res.status(201).json(hydrateTemplateRow(db, createdRow));
  });

  // Update template — creates a NEW immutable version when blueprint changed
  router.put('/custom-exams/templates/:id', (req, res) => {
    const id = Number(req.params.id);
    const existing = db
      .prepare('SELECT * FROM custom_exam_templates WHERE id = ? AND deleted_at IS NULL')
      .get(id) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Modelo não encontrado.' } });
      return;
    }
    const parsed = templateCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: {
          code: 'VALIDATION_ERROR',
          message: parsed.error.issues[0]?.message || 'Dados inválidos do modelo.',
        },
      });
      return;
    }
    const d = parsed.data;
    const issues = validateCustomBlueprint({ name: d.name }, d.blueprint as CustomExamBlueprint);
    const blocking = issues.filter((i) => i.level === 'error');
    if (blocking.length > 0) {
      res.status(400).json({
        error: { code: 'BLUEPRINT_INVALID', message: blocking[0].message, issues: blocking },
      });
      return;
    }

    const now = Date.now();
    const curVer = Number(existing.current_version ?? 1);
    const curBpRow = db
      .prepare(
        'SELECT blueprint_json FROM custom_exam_template_versions WHERE template_id = ? AND version = ?'
      )
      .get(id, curVer) as { blueprint_json: string } | undefined;

    const tx = db.transaction(() => {
      const bp = d.auto_create_subjects
        ? resolveOrCreateSubjects(db, d.blueprint as CustomExamBlueprint, d.color)
        : (d.blueprint as CustomExamBlueprint);
      const nextBpJson = JSON.stringify(bp);
      const changed = !curBpRow || curBpRow.blueprint_json !== nextBpJson;
      const nextVersion = changed ? curVer + 1 : curVer;
      const stats = computeBlueprintStats(bp);

      if (changed) {
        db.prepare(
          `INSERT INTO custom_exam_template_versions (template_id, version, blueprint_json, note, created_at)
           VALUES (?, ?, ?, ?, ?)`
        ).run(id, nextVersion, nextBpJson, d.version_note ?? `Edição v${nextVersion}`, now);
      }

      db.prepare(
        `UPDATE custom_exam_templates
         SET name = ?, board_name = ?, institution = ?, role_or_course = ?,
             color = ?, icon = ?, favorite = ?, primary_date = ?,
             current_version = ?, total_questions = ?, total_duration_min = ?, total_max_score = ?,
             updated_at = ?
         WHERE id = ?`
      ).run(
        d.name,
        d.board_name,
        d.institution,
        d.role_or_course,
        d.color,
        d.icon,
        d.favorite !== undefined ? (d.favorite ? 1 : 0) : Number(existing.favorite ?? 0),
        d.primary_date,
        nextVersion,
        stats.totalQuestions,
        stats.totalDurationMin,
        stats.totalMaxScore,
        now,
        id
      );
    });
    tx();

    logActivity(db, 'custom_exam_templates', id, 'update', `Modelo "${d.name}" atualizado`);
    const updatedRow = db
      .prepare('SELECT * FROM custom_exam_templates WHERE id = ?')
      .get(id) as Record<string, unknown>;
    res.json(hydrateTemplateRow(db, updatedRow));
  });

  // Favorite toggle
  router.patch('/custom-exams/templates/:id/favorite', (req, res) => {
    const id = Number(req.params.id);
    const row = db
      .prepare('SELECT favorite FROM custom_exam_templates WHERE id = ? AND deleted_at IS NULL')
      .get(id) as { favorite: number } | undefined;
    if (!row) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Modelo não encontrado.' } });
      return;
    }
    const next = req.body && typeof req.body.favorite === 'boolean' ? (req.body.favorite ? 1 : 0) : row.favorite ? 0 : 1;
    db.prepare('UPDATE custom_exam_templates SET favorite = ?, updated_at = ? WHERE id = ?').run(next, Date.now(), id);
    res.json({ ok: true, favorite: next });
  });

  // Archive toggle
  router.patch('/custom-exams/templates/:id/archive', (req, res) => {
    const id = Number(req.params.id);
    const row = db
      .prepare('SELECT archived FROM custom_exam_templates WHERE id = ? AND deleted_at IS NULL')
      .get(id) as { archived: number } | undefined;
    if (!row) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Modelo não encontrado.' } });
      return;
    }
    const next = req.body && typeof req.body.archived === 'boolean' ? (req.body.archived ? 1 : 0) : row.archived ? 0 : 1;
    db.prepare('UPDATE custom_exam_templates SET archived = ?, updated_at = ? WHERE id = ?').run(next, Date.now(), id);
    res.json({ ok: true, archived: next });
  });

  // Duplicate template
  router.post('/custom-exams/templates/:id/duplicate', (req, res) => {
    const id = Number(req.params.id);
    const row = db
      .prepare('SELECT * FROM custom_exam_templates WHERE id = ? AND deleted_at IS NULL')
      .get(id) as Record<string, unknown> | undefined;
    if (!row) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Modelo não encontrado.' } });
      return;
    }
    const src = hydrateTemplateRow(db, row);
    const now = Date.now();
    const copyName = `${src.name} (cópia)`.slice(0, 100);
    let newId = 0;
    const tx = db.transaction(() => {
      const ins = db
        .prepare(
          `INSERT INTO custom_exam_templates
            (name, board_name, institution, role_or_course, color, icon, favorite, archived, current_version, primary_date, total_questions, total_duration_min, total_max_score, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, 0, 0, 1, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          copyName,
          src.board_name,
          src.institution,
          src.role_or_course,
          src.color,
          src.icon,
          src.primary_date,
          src.total_questions,
          src.total_duration_min,
          src.total_max_score,
          now,
          now
        );
      newId = Number(ins.lastInsertRowid);
      db.prepare(
        `INSERT INTO custom_exam_template_versions (template_id, version, blueprint_json, note, created_at)
         VALUES (?, 1, ?, ?, ?)`
      ).run(newId, JSON.stringify(src.blueprint), `Cópia de "${src.name}"`, now);
    });
    tx();
    logActivity(db, 'custom_exam_templates', newId, 'create', `Modelo duplicado: "${copyName}"`);
    const createdRow = db
      .prepare('SELECT * FROM custom_exam_templates WHERE id = ?')
      .get(newId) as Record<string, unknown>;
    res.status(201).json(hydrateTemplateRow(db, createdRow));
  });

  // Soft delete (Trash recoverable)
  router.delete('/custom-exams/templates/:id', (req, res) => {
    const id = Number(req.params.id);
    const existing = db
      .prepare('SELECT name FROM custom_exam_templates WHERE id = ? AND deleted_at IS NULL')
      .get(id) as { name: string } | undefined;
    if (!existing) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Modelo não encontrado.' } });
      return;
    }
    const now = Date.now();
    db.prepare('UPDATE custom_exam_templates SET deleted_at = ?, updated_at = ? WHERE id = ?').run(now, now, id);
    logActivity(db, 'custom_exam_templates', id, 'delete', `Modelo "${existing.name}" movido para a lixeira`);
    res.json({ ok: true });
  });

  // Autosaved Creator Draft
  router.get('/custom-exams/draft', (_req, res) => {
    const draft = getSettingValue<Record<string, unknown> | null>(db, CUSTOM_DRAFT_KEY, null);
    res.json(draft);
  });

  router.put('/custom-exams/draft', (req, res) => {
    const payload = req.body && typeof req.body === 'object' ? { ...req.body, updated_at: Date.now() } : null;
    setSettingValue(db, CUSTOM_DRAFT_KEY, payload);
    res.json({ ok: true });
  });

  router.delete('/custom-exams/draft', (_req, res) => {
    setSettingValue(db, CUSTOM_DRAFT_KEY, null);
    res.json({ ok: true });
  });

  // Syllabus checklist progress
  router.put('/custom-exams/templates/:id/syllabus/:topicId', (req, res) => {
    const templateId = Number(req.params.id);
    const topicId = String(req.params.topicId).slice(0, 80);
    const schema = z.object({
      studied: z.boolean().optional(),
      reviewed: z.boolean().optional(),
      notes: z.string().max(1000).nullable().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Dados inválidos.' } });
      return;
    }
    const cur = db
      .prepare('SELECT studied, reviewed, notes FROM custom_syllabus_progress WHERE template_id = ? AND topic_id = ?')
      .get(templateId, topicId) as { studied: number; reviewed: number; notes: string | null } | undefined;
    const nextStudied = parsed.data.studied !== undefined ? (parsed.data.studied ? 1 : 0) : cur?.studied ?? 0;
    const nextReviewed = parsed.data.reviewed !== undefined ? (parsed.data.reviewed ? 1 : 0) : cur?.reviewed ?? 0;
    const nextNotes = parsed.data.notes !== undefined ? parsed.data.notes : cur?.notes ?? null;
    const now = Date.now();
    db.prepare(
      `INSERT INTO custom_syllabus_progress (template_id, topic_id, studied, reviewed, notes, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(template_id, topic_id) DO UPDATE SET
         studied = excluded.studied,
         reviewed = excluded.reviewed,
         notes = excluded.notes,
         updated_at = excluded.updated_at`
    ).run(templateId, topicId, nextStudied, nextReviewed, nextNotes, now);
    res.json({ ok: true, template_id: templateId, topic_id: topicId, studied: nextStudied, reviewed: nextReviewed, notes: nextNotes });
  });

  // Create an exam attempt frozen to the template's current version snapshot
  router.post('/custom-exams/templates/:id/create-exam', (req, res) => {
    const id = Number(req.params.id);
    const row = db
      .prepare('SELECT * FROM custom_exam_templates WHERE id = ? AND deleted_at IS NULL')
      .get(id) as Record<string, unknown> | undefined;
    if (!row) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Modelo não encontrado.' } });
      return;
    }
    const schema = z.object({
      kind: z.enum(['simulado', 'past']).default('simulado'),
      name: z.string().trim().max(120).optional(),
      date: z.string().trim().max(20).optional(),
      exam_edition: z.string().trim().max(40).nullable().optional(),
      phase_key: z.string().trim().max(80).nullable().optional(),
    });
    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Parâmetros inválidos.' } });
      return;
    }
    const tpl = hydrateTemplateRow(db, row);
    const now = Date.now();
    const todayIso = new Date().toISOString().slice(0, 10);
    const sessionKind = parsed.data.kind === 'past' ? 'custom_past' : 'custom_exams';
    const phaseSections = parsed.data.phase_key
      ? tpl.blueprint.sections.filter((s) => s.phase_id === parsed.data.phase_key)
      : tpl.blueprint.sections;
    const sectionsToCreate = phaseSections.length > 0 ? phaseSections : tpl.blueprint.sections;

    let examId = 0;
    const tx = db.transaction(() => {
      const sessionId = ensureSystemCustomSession(db, sessionKind);
      const examName =
        parsed.data.name ||
        (parsed.data.kind === 'past' && parsed.data.exam_edition
          ? `${tpl.name} ${parsed.data.exam_edition}`
          : `${tpl.name} — Tentativa`);
      const targetDurationMin = parsed.data.phase_key
        ? tpl.blueprint.phases.find((p) => p.id === parsed.data.phase_key)?.duration_min ?? tpl.total_duration_min
        : tpl.total_duration_min;

      const ins = db
        .prepare(
          `INSERT INTO exams
            (session_id, name, date, status, color, split_mode, exam_board, exam_edition, target_duration_sec,
             custom_template_id, custom_template_version, custom_snapshot_json, custom_phase_key, custom_official_stage,
             created_at, updated_at)
           VALUES (?, ?, ?, 'scheduled', ?, 'area', 'CUSTOM', ?, ?, ?, ?, ?, ?, 'prelim', ?, ?)`
        )
        .run(
          sessionId,
          examName,
          parsed.data.date || todayIso,
          tpl.color,
          parsed.data.exam_edition ?? null,
          targetDurationMin > 0 ? Math.round(targetDurationMin * 60) : null,
          tpl.id,
          tpl.current_version,
          JSON.stringify(tpl.blueprint),
          parsed.data.phase_key ?? null,
          now,
          now
        );
      examId = Number(ins.lastInsertRowid);

      const blockStmt = db.prepare(
        `INSERT INTO exam_blocks
          (exam_id, area, questions, start_question, correct, blank, annulled, wrong_count, tri_score, time_sec, custom_section_id)
         VALUES (?, ?, ?, ?, 0, 0, 0, 0, NULL, 0, ?)`
      );
      for (const sec of sectionsToCreate) {
        blockStmt.run(examId, getSectionAreaKey(sec.id), sec.question_count, sec.start_question, sec.id);
      }
    });
    tx();

    logActivity(
      db,
      'exams',
      examId,
      'create',
      `Prova personalizada criada a partir de "${tpl.name}" (v${tpl.current_version})`
    );
    res.status(201).json({ id: examId, template_id: tpl.id, version: tpl.current_version });
  });

  // List past custom exam attempts grouped by banca + year/edition
  router.get('/custom-exams/past', (_req, res) => {
    const rows = db
      .prepare(
        `SELECT e.id, e.name, e.date, e.status, e.exam_edition, e.custom_phase_key, e.custom_score_json,
                e.custom_template_id, t.name as template_name, t.board_name, t.color as template_color, t.icon as template_icon
         FROM exams e
         LEFT JOIN custom_exam_templates t ON t.id = e.custom_template_id
         WHERE e.deleted_at IS NULL AND e.exam_board = 'CUSTOM' AND e.custom_template_id IS NOT NULL
         ORDER BY e.date DESC, e.id DESC`
      )
      .all() as Array<Record<string, unknown>>;

    const groups = new Map<string, CustomPastGroup>();
    for (const r of rows) {
      const boardName = String(r.board_name || 'Sem banca');
      const edition = r.exam_edition ? String(r.exam_edition) : null;
      const yearLabel = edition || String(r.date || '').slice(0, 4) || 'Sem ano';
      const tplId = Number(r.custom_template_id);
      const key = `${boardName}::${yearLabel}::${tplId}`;
      let scoreObtained: number | null = null;
      let scoreMax: number | null = null;
      let percent: number | null = null;
      if (r.custom_score_json) {
        try {
          const parsed = JSON.parse(String(r.custom_score_json)) as {
            obtained?: number;
            max?: number;
            percent?: number;
          };
          if (typeof parsed.obtained === 'number') scoreObtained = parsed.obtained;
          if (typeof parsed.max === 'number') scoreMax = parsed.max;
          if (typeof parsed.percent === 'number') percent = parsed.percent;
        } catch {
          // ignore
        }
      }
      if (!groups.has(key)) {
        groups.set(key, {
          board_name: boardName,
          year_label: yearLabel,
          template_id: tplId,
          template_name: String(r.template_name || 'Modelo personalizado'),
          template_color: String(r.template_color || '#8B5CF6'),
          template_icon: String(r.template_icon || 'graduation-cap'),
          exams: [],
        });
      }
      groups.get(key)!.exams.push({
        id: Number(r.id),
        name: String(r.name),
        date: String(r.date),
        status: String(r.status),
        exam_edition: edition,
        custom_phase_key: r.custom_phase_key ? String(r.custom_phase_key) : null,
        percent,
        score_obtained: scoreObtained,
        score_max: scoreMax,
      });
    }
    res.json(Array.from(groups.values()));
  });

  // Helper to hydrate full custom exam attempt state
  function buildCustomExamPayload(examId: number) {
    const examRow = db
      .prepare('SELECT * FROM exams WHERE id = ? AND deleted_at IS NULL AND exam_board = ?')
      .get(examId, 'CUSTOM') as Record<string, unknown> | undefined;
    if (!examRow) return null;

    const templateId = examRow.custom_template_id ? Number(examRow.custom_template_id) : null;
    const tplRow = templateId
      ? (db
          .prepare('SELECT * FROM custom_exam_templates WHERE id = ? AND deleted_at IS NULL')
          .get(templateId) as Record<string, unknown> | undefined)
      : undefined;

    const fullBlueprint = parseBlueprintSafe(
      examRow.custom_snapshot_json ? String(examRow.custom_snapshot_json) : null
    );
    const phaseKey = examRow.custom_phase_key ? String(examRow.custom_phase_key) : null;
    const effectiveBlueprint: CustomExamBlueprint = phaseKey
      ? {
          ...fullBlueprint,
          sections: fullBlueprint.sections.filter((s) => s.phase_id === phaseKey),
          essay_slots: fullBlueprint.essay_slots.filter((es) => !es.phase_id || es.phase_id === phaseKey),
          phases: fullBlueprint.phases.filter((p) => p.id === phaseKey),
        }
      : fullBlueprint;

    const blockRows = db
      .prepare('SELECT * FROM exam_blocks WHERE exam_id = ? ORDER BY id ASC')
      .all(examId) as Array<Record<string, unknown>>;

    const answers: CustomAnswersMap = {};
    const quickSections: Record<string, CustomQuickSectionEntry> = {};
    const sectionTimesSec: Record<string, number> = {};
    let mode: 'sheet' | 'quick' = 'sheet';

    for (const br of blockRows) {
      const secId = br.custom_section_id
        ? String(br.custom_section_id)
        : String(br.area || '').replace(/^CUSTOM:/, '');
      if (!secId) continue;
      sectionTimesSec[secId] = Math.max(0, Number(br.time_sec ?? 0));
      if (br.answers_json) {
        try {
          const parsed = JSON.parse(String(br.answers_json)) as CustomAnswersMap;
          if (parsed && typeof parsed === 'object') {
            for (const [k, v] of Object.entries(parsed)) {
              answers[k] = v;
            }
          }
        } catch {
          // ignore malformed answers_json
        }
      }
      if (br.section_meta_json) {
        try {
          const meta = JSON.parse(String(br.section_meta_json)) as {
            entry_mode?: 'sheet' | 'quick';
            quick?: CustomQuickSectionEntry;
          };
          if (meta.entry_mode === 'quick') mode = 'quick';
          if (meta.quick && typeof meta.quick === 'object') {
            quickSections[secId] = meta.quick;
          }
        } catch {
          // ignore
        }
      }
    }

    let finalKey: CustomOfficialMap = {};
    if (examRow.official_answers_json) {
      try {
        finalKey = JSON.parse(String(examRow.official_answers_json)) as CustomOfficialMap;
      } catch {
        finalKey = {};
      }
    }
    let prelimKey: CustomOfficialMap = {};
    if (examRow.custom_prelim_answers_json) {
      try {
        prelimKey = JSON.parse(String(examRow.custom_prelim_answers_json)) as CustomOfficialMap;
      } catch {
        prelimKey = {};
      }
    }
    const officialStage: 'prelim' | 'final' =
      examRow.custom_official_stage === 'final' ? 'final' : 'prelim';
    const activeOfficial = officialStage === 'final' && Object.keys(finalKey).length > 0 ? finalKey : prelimKey;

    let goals: Record<string, number | null> = {};
    if (examRow.custom_goal_json) {
      try {
        goals = JSON.parse(String(examRow.custom_goal_json)) as Record<string, number | null>;
      } catch {
        goals = {};
      }
    }

    const essayRows = db
      .prepare('SELECT * FROM essays WHERE exam_id = ? AND deleted_at IS NULL ORDER BY id ASC')
      .all(examId) as Array<Record<string, unknown>>;

    const essaysBySlot: Record<string, CustomEssayGradeData & { essay_id: number; text?: string | null; status: string }> = {};
    const essayScoreInputs: Record<string, CustomEssayGradeData> = {};
    for (const er of essayRows) {
      const slotId = er.custom_essay_slot_id ? String(er.custom_essay_slot_id) : '';
      if (!slotId) continue;
      let rubricParsed: {
        criteria_scores?: Record<string, { score: number; comment?: string }>;
        penalties_applied?: string[];
        text?: string;
      } = {};
      if (er.rubric_data) {
        try {
          rubricParsed = JSON.parse(String(er.rubric_data)) as typeof rubricParsed;
        } catch {
          rubricParsed = {};
        }
      }
      const data: CustomEssayGradeData = {
        slot_id: slotId,
        theme: er.theme ? String(er.theme) : '',
        score: er.total !== null && er.total !== undefined ? Number(er.total) : null,
        zero_reason: er.zero_reason ? String(er.zero_reason) : null,
        is_ai_estimate: Boolean(Number(er.is_ai_estimate ?? 0)),
        criteria_scores: rubricParsed.criteria_scores ?? {},
        penalties_applied: rubricParsed.penalties_applied ?? [],
        line_count: er.line_count !== null && er.line_count !== undefined ? Number(er.line_count) : null,
        comment: er.comment ? String(er.comment) : null,
        graded_at: er.updated_at ? Number(er.updated_at) : null,
      };
      essayScoreInputs[slotId] = data;
      essaysBySlot[slotId] = {
        ...data,
        essay_id: Number(er.id),
        text: rubricParsed.text ?? null,
        status: String(er.status || 'draft'),
      };
    }

    const score = computeCustomExamScore(effectiveBlueprint, {
      mode,
      answers,
      official: activeOfficial,
      quickSections,
      essays: essayScoreInputs,
      sectionTimesSec,
    });

    const prelimScore =
      Object.keys(prelimKey).length > 0 && officialStage === 'final'
        ? computeCustomExamScore(effectiveBlueprint, {
            mode,
            answers,
            official: prelimKey,
            quickSections,
            essays: essayScoreInputs,
            sectionTimesSec,
          })
        : null;

    const keyDiff = diffPrelimVsFinal(prelimKey, finalKey);

    const files = db
      .prepare('SELECT id, exam_id, kind, path, original_name, mime, size, created_at FROM exam_files WHERE exam_id = ? ORDER BY created_at DESC')
      .all(examId);

    const syllabusProgress = templateId
      ? db
          .prepare('SELECT topic_id, studied, reviewed, notes, updated_at FROM custom_syllabus_progress WHERE template_id = ?')
          .all(templateId)
      : [];

    const existingErrors = db
      .prepare('SELECT id, custom_section_id, question_number, topic, reviewed FROM errors WHERE exam_id = ? AND deleted_at IS NULL')
      .all(examId);

    const attemptsRaw = templateId
      ? (db
          .prepare(
            `SELECT id, name, date, status, exam_edition, custom_phase_key, custom_template_version, custom_score_json, duration_sec
             FROM exams
             WHERE custom_template_id = ? AND deleted_at IS NULL
             ORDER BY date ASC, id ASC`
          )
          .all(templateId) as Array<Record<string, unknown>>)
      : [];

    const attempts = attemptsRaw.map((ar) => {
      let sObt: number | null = null;
      let sMax: number | null = null;
      let pct: number | null = null;
      let passed: boolean | null = null;
      if (ar.custom_score_json) {
        try {
          const ps = JSON.parse(String(ar.custom_score_json)) as {
            obtained?: number;
            max?: number;
            percent?: number;
            passed_overall?: boolean | null;
          };
          if (typeof ps.obtained === 'number') sObt = ps.obtained;
          if (typeof ps.max === 'number') sMax = ps.max;
          if (typeof ps.percent === 'number') pct = ps.percent;
          if (typeof ps.passed_overall === 'boolean' || ps.passed_overall === null) passed = ps.passed_overall;
        } catch {
          // ignore
        }
      }
      return {
        id: Number(ar.id),
        name: String(ar.name),
        date: String(ar.date),
        status: String(ar.status),
        exam_edition: ar.exam_edition ? String(ar.exam_edition) : null,
        custom_phase_key: ar.custom_phase_key ? String(ar.custom_phase_key) : null,
        template_version: Number(ar.custom_template_version ?? 1),
        duration_sec: Number(ar.duration_sec ?? 0),
        score_obtained: sObt,
        score_max: sMax,
        percent: pct,
        passed_overall: passed,
      };
    });

    const sessionRow = db
      .prepare('SELECT kind FROM exam_sessions WHERE id = ?')
      .get(Number(examRow.session_id)) as { kind?: string } | undefined;

    return {
      exam: {
        id: Number(examRow.id),
        session_id: Number(examRow.session_id),
        session_kind: sessionRow?.kind ?? 'custom_exams',
        name: String(examRow.name),
        date: String(examRow.date),
        status: String(examRow.status),
        color: String(examRow.color || '#8B5CF6'),
        exam_edition: examRow.exam_edition ? String(examRow.exam_edition) : null,
        notes: examRow.notes ? String(examRow.notes) : '',
        duration_sec: Number(examRow.duration_sec ?? 0),
        target_duration_sec: examRow.target_duration_sec ? Number(examRow.target_duration_sec) : null,
        custom_template_id: templateId,
        custom_template_version: Number(examRow.custom_template_version ?? 1),
        custom_phase_key: phaseKey,
      },
      template_meta: tplRow
        ? {
            id: Number(tplRow.id),
            name: String(tplRow.name),
            board_name: tplRow.board_name ? String(tplRow.board_name) : null,
            institution: tplRow.institution ? String(tplRow.institution) : null,
            role_or_course: tplRow.role_or_course ? String(tplRow.role_or_course) : null,
            color: String(tplRow.color || '#8B5CF6'),
            icon: String(tplRow.icon || 'graduation-cap'),
            current_version: Number(tplRow.current_version ?? 1),
            primary_date: tplRow.primary_date ? String(tplRow.primary_date) : null,
          }
        : null,
      blueprint: effectiveBlueprint,
      full_blueprint: fullBlueprint,
      mode,
      official_stage: officialStage,
      answers,
      quick_sections: quickSections,
      prelim_key: prelimKey,
      final_key: finalKey,
      section_times_sec: sectionTimesSec,
      goals,
      essays: essaysBySlot,
      files,
      syllabus_progress: syllabusProgress,
      existing_errors: existingErrors,
      score,
      prelim_score: prelimScore,
      key_diff: keyDiff,
      attempts,
    };
  }

  // Full attempt workspace fetch
  router.get('/custom-exams/exams/:examId', (req, res) => {
    const examId = Number(req.params.examId);
    const payload = buildCustomExamPayload(examId);
    if (!payload) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Prova personalizada não encontrada.' } });
      return;
    }
    res.json(payload);
  });

  // Autosave attempt state (answers, quick entries, prelim/final key, timers, goals) + recompute score
  router.put('/custom-exams/exams/:examId/state', (req, res) => {
    const examId = Number(req.params.examId);
    const examRow = db
      .prepare('SELECT * FROM exams WHERE id = ? AND deleted_at IS NULL AND exam_board = ?')
      .get(examId, 'CUSTOM') as Record<string, unknown> | undefined;
    if (!examRow) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Prova personalizada não encontrada.' } });
      return;
    }

    const stateSchema = z.object({
      mode: z.enum(['sheet', 'quick']).optional(),
      name: z.string().trim().min(1).max(120).optional(),
      date: z.string().trim().max(20).optional(),
      exam_edition: z.string().trim().max(40).nullable().optional(),
      notes: z.string().max(4000).nullable().optional(),
      status: z.enum(['scheduled', 'in_progress', 'done']).optional(),
      duration_sec: z.number().min(0).max(60 * 60 * 48).optional(),
      official_stage: z.enum(['prelim', 'final']).optional(),
      answers: z.record(z.string(), z.any()).optional(),
      quick_sections: z.record(z.string(), z.any()).optional(),
      prelim_key: z.record(z.string(), z.any()).optional(),
      final_key: z.record(z.string(), z.any()).optional(),
      section_times_sec: z.record(z.string(), z.number().min(0)).optional(),
      goals: z.record(z.string(), z.number().nullable()).optional(),
    });
    const parsed = stateSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Dados inválidos para salvar prova.' } });
      return;
    }
    const d = parsed.data;
    const current = buildCustomExamPayload(examId)!;
    const nextMode = d.mode ?? current.mode;
    const nextOfficialStage = d.official_stage ?? current.official_stage;
    const nextAnswers = (d.answers ?? current.answers) as CustomAnswersMap;
    const nextQuick = (d.quick_sections ?? current.quick_sections) as Record<string, CustomQuickSectionEntry>;
    const nextPrelim = (d.prelim_key ?? current.prelim_key) as CustomOfficialMap;
    const nextFinal = (d.final_key ?? current.final_key) as CustomOfficialMap;
    const nextTimes = d.section_times_sec ?? current.section_times_sec;
    const nextGoals = d.goals ?? current.goals;
    const activeOfficial =
      nextOfficialStage === 'final' && Object.keys(nextFinal).length > 0 ? nextFinal : nextPrelim;

    const score = computeCustomExamScore(current.blueprint, {
      mode: nextMode,
      answers: nextAnswers,
      official: activeOfficial,
      quickSections: nextQuick,
      essays: current.essays,
      sectionTimesSec: nextTimes,
    });

    const now = Date.now();
    const tx = db.transaction(() => {
      db.prepare(
        `UPDATE exams
         SET name = ?, date = ?, exam_edition = ?, notes = ?, status = ?, duration_sec = ?,
             custom_official_stage = ?, custom_prelim_answers_json = ?, official_answers_json = ?,
             custom_score_json = ?, custom_goal_json = ?, updated_at = ?
         WHERE id = ?`
      ).run(
        d.name ?? current.exam.name,
        d.date ?? current.exam.date,
        d.exam_edition !== undefined ? d.exam_edition : current.exam.exam_edition,
        d.notes !== undefined ? d.notes : current.exam.notes,
        d.status ?? current.exam.status,
        d.duration_sec !== undefined ? Math.round(d.duration_sec) : current.exam.duration_sec,
        nextOfficialStage,
        JSON.stringify(nextPrelim),
        JSON.stringify(nextFinal),
        JSON.stringify(score),
        JSON.stringify(nextGoals),
        now,
        examId
      );

      for (const secScore of score.sections) {
        const secId = secScore.section_id;
        const secAnswers: CustomAnswersMap = {};
        const prefix = `${secId}:`;
        for (const [k, v] of Object.entries(nextAnswers)) {
          if (k.startsWith(prefix)) secAnswers[k] = v;
        }
        const meta = {
          entry_mode: nextMode,
          quick: nextQuick[secId] ?? null,
        };
        const exists = db
          .prepare('SELECT id FROM exam_blocks WHERE exam_id = ? AND custom_section_id = ? LIMIT 1')
          .get(examId, secId) as { id: number } | undefined;
        if (exists) {
          db.prepare(
            `UPDATE exam_blocks
             SET correct = ?, wrong_count = ?, blank = ?, annulled = ?,
                 score_obtained = ?, score_max = ?, time_sec = ?,
                 answers_json = ?, section_meta_json = ?
             WHERE id = ?`
          ).run(
            secScore.correct,
            secScore.wrong,
            secScore.blank,
            secScore.annulled,
            secScore.obtained,
            secScore.max,
            Math.round(nextTimes[secId] ?? secScore.time_sec ?? 0),
            JSON.stringify(secAnswers),
            JSON.stringify(meta),
            exists.id
          );
        } else {
          const secDef = current.blueprint.sections.find((s) => s.id === secId);
          db.prepare(
            `INSERT INTO exam_blocks
              (exam_id, area, questions, start_question, correct, wrong_count, blank, annulled,
               score_obtained, score_max, tri_score, time_sec, answers_json, section_meta_json, custom_section_id)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?)`
          ).run(
            examId,
            getSectionAreaKey(secId),
            secDef?.question_count ?? secScore.total_units,
            secDef?.start_question ?? 1,
            secScore.correct,
            secScore.wrong,
            secScore.blank,
            secScore.annulled,
            secScore.obtained,
            secScore.max,
            Math.round(nextTimes[secId] ?? secScore.time_sec ?? 0),
            JSON.stringify(secAnswers),
            JSON.stringify(meta),
            secId
          );
        }
      }
    });
    tx();

    res.json(buildCustomExamPayload(examId));
  });

  // Save/update custom essay slot linked to this attempt
  router.post('/custom-exams/exams/:examId/essays/:slotId', (req, res) => {
    const examId = Number(req.params.examId);
    const slotId = String(req.params.slotId).slice(0, 80);
    const current = buildCustomExamPayload(examId);
    if (!current) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Prova personalizada não encontrada.' } });
      return;
    }
    const slot = current.blueprint.essay_slots.find((s) => s.id === slotId);
    if (!slot) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Slot de redação não encontrado no modelo.' } });
      return;
    }

    const schema = z.object({
      theme: z.string().trim().max(300).optional(),
      text: z.string().max(40000).nullable().optional(),
      line_count: z.number().int().min(0).max(500).nullable().optional(),
      score: z.number().min(0).max(100000).nullable().optional(),
      zero_reason: z.string().trim().max(200).nullable().optional(),
      comment: z.string().max(4000).nullable().optional(),
      is_ai_estimate: z.boolean().optional().default(false),
      criteria_scores: z
        .record(z.string(), z.object({ score: z.number().min(0).max(10000), comment: z.string().max(1000).optional() }))
        .optional()
        .default({}),
      penalties_applied: z.array(z.string()).optional().default([]),
    });
    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Dados de redação inválidos.' } });
      return;
    }
    const d = parsed.data;
    const rubricData = {
      criteria_scores: d.criteria_scores,
      penalties_applied: d.penalties_applied,
      text: d.text ?? null,
    };

    const existing = db
      .prepare('SELECT id FROM essays WHERE exam_id = ? AND custom_essay_slot_id = ? AND deleted_at IS NULL LIMIT 1')
      .get(examId, slotId) as { id: number } | undefined;

    let computedTotal: number | null = d.score ?? null;
    if (d.zero_reason) {
      computedTotal = 0;
    } else if (slot.criteria.length > 0 && Object.keys(d.criteria_scores).length > 0) {
      let sum = 0;
      for (const c of slot.criteria) {
        const val = Number(d.criteria_scores[c.id]?.score ?? 0);
        sum += Math.max(0, Math.min(c.max_points, Number.isFinite(val) ? val : 0));
      }
      for (const p of slot.penalties) {
        if (d.penalties_applied.includes(p.id)) sum = Math.max(0, sum - p.points);
      }
      computedTotal = Math.round(Math.max(0, Math.min(slot.max_score, sum)) * 100) / 100;
    }

    const origin = current.exam.session_kind === 'custom_past' ? 'custom_past' : 'custom_exam';
    const status = d.zero_reason || computedTotal !== null ? 'graded' : 'draft';
    const now = Date.now();

    if (existing) {
      db.prepare(
        `UPDATE essays
         SET theme = ?, total = ?, max_score = ?, line_count = ?, zero_reason = ?,
             comment = ?, rubric_data = ?, is_ai_estimate = ?, status = ?, graded_date = ?, updated_at = ?
         WHERE id = ?`
      ).run(
        d.theme || slot.title,
        computedTotal,
        slot.max_score,
        d.line_count ?? null,
        d.zero_reason ?? null,
        d.comment ?? null,
        JSON.stringify(rubricData),
        d.is_ai_estimate ? 1 : 0,
        status,
        status === 'graded' ? new Date().toISOString().slice(0, 10) : null,
        now,
        existing.id
      );
    } else {
      db.prepare(
        `INSERT INTO essays
          (theme, done_date, graded_date, total, max_score, line_count, status, zero_reason, comment,
           origin, exam_id, exam_board, rubric_data, custom_template_id, custom_essay_slot_id, is_ai_estimate,
           created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'CUSTOM', ?, ?, ?, ?, ?, ?)`
      ).run(
        d.theme || slot.title,
        current.exam.date,
        status === 'graded' ? new Date().toISOString().slice(0, 10) : null,
        computedTotal,
        slot.max_score,
        d.line_count ?? null,
        status,
        d.zero_reason ?? null,
        d.comment ?? null,
        origin,
        examId,
        JSON.stringify(rubricData),
        current.exam.custom_template_id,
        slotId,
        d.is_ai_estimate ? 1 : 0,
        now,
        now
      );
    }

    const updated = buildCustomExamPayload(examId)!;
    db.prepare('UPDATE exams SET custom_score_json = ?, updated_at = ? WHERE id = ?').run(
      JSON.stringify(updated.score),
      now,
      examId
    );
    logActivity(db, 'essays', examId, 'update', `Redação "${slot.title}" salva`);
    res.json(updated);
  });

  // Push selected questions to Central de Erros (deduped by exam_id + section_id + question_number)
  router.post('/custom-exams/exams/:examId/push-errors', (req, res) => {
    const examId = Number(req.params.examId);
    const current = buildCustomExamPayload(examId);
    if (!current) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Prova personalizada não encontrada.' } });
      return;
    }

    const schema = z.object({
      items: z
        .array(
          z.object({
            section_id: z.string().min(1),
            question_number: z.number().int().min(1),
            topic_id: z.string().nullable().optional(),
            topic: z.string().trim().min(1).max(200).optional(),
            reason: z.string().trim().min(1).max(80).default('lacuna'),
            note: z.string().max(1000).nullable().optional(),
          })
        )
        .max(200),
    });
    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Lista de erros inválida.' } });
      return;
    }

    const now = Date.now();
    const tomorrow = new Date(now + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    let inserted = 0;
    let skipped = 0;

    const tx = db.transaction(() => {
      for (const item of parsed.data.items) {
        const dup = db
          .prepare(
            `SELECT id FROM errors
             WHERE exam_id = ? AND custom_section_id = ? AND question_number = ? AND deleted_at IS NULL LIMIT 1`
          )
          .get(examId, item.section_id, item.question_number);
        if (dup) {
          skipped++;
          continue;
        }
        const sec = current.blueprint.sections.find((s) => s.id === item.section_id);
        const topicDef = item.topic_id
          ? current.blueprint.syllabus_items.find((t) => t.id === item.topic_id)
          : undefined;
        const topicLabel = item.topic || topicDef?.title || sec?.name || `Questão ${item.question_number}`;
        db.prepare(
          `INSERT INTO errors
            (origin, exam_id, board, area, subject_id, topic, reason, question_note, error_date,
             next_review_date, review_interval_days, custom_template_id, custom_section_id, custom_topic_id,
             question_number, created_at, updated_at)
           VALUES (?, ?, 'CUSTOM', ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?)`
        ).run(
          current.exam.name,
          examId,
          sec?.enem_area || 'OUTRA',
          sec?.subject_id ?? null,
          topicLabel,
          item.reason,
          item.note ?? null,
          current.exam.date,
          tomorrow,
          current.exam.custom_template_id,
          item.section_id,
          item.topic_id ?? null,
          item.question_number,
          now,
          now
        );
        inserted++;
      }
    });
    tx();

    if (inserted > 0) {
      logActivity(db, 'errors', examId, 'create', `${inserted} questão(ões) enviada(s) para a Central de Erros`);
    }
    res.json({ ok: true, inserted, skipped });
  });

  // Read-only schedule suggestions from where_to_gain + unstudied syllabus items
  router.post('/custom-exams/exams/:examId/suggest-schedule', (req, res) => {
    const examId = Number(req.params.examId);
    const current = buildCustomExamPayload(examId);
    if (!current) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Prova personalizada não encontrada.' } });
      return;
    }

    const studiedSet = new Set(
      (current.syllabus_progress as Array<{ topic_id: string; studied: number }>)
        .filter((p) => p.studied === 1)
        .map((p) => p.topic_id)
    );

    const baseDate = new Date();
    const suggestions: Array<{
      id: string;
      section_id: string;
      section_name: string;
      subject_id: number | null;
      title: string;
      date: string;
      duration_min: number;
      reason: string;
    }> = [];

    const topWeak = current.score.where_to_gain.slice(0, 5);
    topWeak.forEach((w, idx) => {
      const sec = current.blueprint.sections.find((s) => s.id === w.section_id);
      const nextUnstudied = current.blueprint.syllabus_items.find(
        (t) => t.section_id === w.section_id && !studiedSet.has(t.id)
      );
      const targetDate = new Date(baseDate.getTime() + (idx + 1) * 24 * 60 * 60 * 1000)
        .toISOString()
        .slice(0, 10);
      suggestions.push({
        id: `sug_${w.section_id}_${idx}`,
        section_id: w.section_id,
        section_name: w.section_name,
        subject_id: sec?.subject_id ?? null,
        title: nextUnstudied
          ? `Revisar ${w.section_name}: ${nextUnstudied.title}`.slice(0, 120)
          : `Reforço ${w.section_name} (${current.exam.name})`.slice(0, 120),
        date: targetDate,
        duration_min: w.weight > 1 ? 60 : 45,
        reason: w.reason,
      });
    });

    res.json({ suggestions });
  });

  // Explicit user confirmation before creating tasks in the schedule
  router.post('/custom-exams/exams/:examId/confirm-schedule', (req, res) => {
    const examId = Number(req.params.examId);
    const schema = z.object({
      blocks: z
        .array(
          z.object({
            title: z.string().trim().min(2).max(160),
            date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
            duration_min: z.number().int().min(10).max(480).default(45),
            subject_id: z.number().int().nullable().optional(),
            reason: z.string().max(300).optional(),
          })
        )
        .min(1)
        .max(20),
    });
    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Selecione ao menos um bloco válido.' } });
      return;
    }

    const fallbackSubject = db
      .prepare('SELECT id FROM subjects WHERE deleted_at IS NULL ORDER BY position ASC, id ASC LIMIT 1')
      .get() as { id: number } | undefined;
    if (!fallbackSubject) {
      res.status(400).json({
        error: { code: 'NO_SUBJECT', message: 'Crie pelo menos uma matéria antes de agendar blocos.' },
      });
      return;
    }

    const now = Date.now();
    let createdCount = 0;
    const tx = db.transaction(() => {
      for (const b of parsed.data.blocks) {
        let subjectId = fallbackSubject.id;
        if (b.subject_id) {
          const valid = db
            .prepare('SELECT id FROM subjects WHERE id = ? AND deleted_at IS NULL')
            .get(b.subject_id) as { id: number } | undefined;
          if (valid) subjectId = valid.id;
        }
        db.prepare(
          `INSERT INTO tasks (subject_id, title, date, duration_min, priority, notes, linked_type, linked_id, created_at, updated_at)
           VALUES (?, ?, ?, ?, 'high', ?, 'custom_exam', ?, ?, ?)`
        ).run(
          subjectId,
          b.title,
          b.date,
          b.duration_min,
          b.reason || 'Sugerido a partir do desempenho em simulado personalizado',
          examId,
          now,
          now
        );
        createdCount++;
      }
    });
    tx();
    logActivity(db, 'tasks', examId, 'create', `${createdCount} bloco(s) confirmado(s) no cronograma`);
    res.status(201).json({ ok: true, created: createdCount });
  });

  // Sync template primary date / phase dates to Calendário & Contagem regressiva
  router.post('/custom-exams/templates/:id/sync-calendar', (req, res) => {
    const templateId = Number(req.params.id);
    const row = db
      .prepare('SELECT * FROM custom_exam_templates WHERE id = ? AND deleted_at IS NULL')
      .get(templateId) as Record<string, unknown> | undefined;
    if (!row) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Modelo não encontrado.' } });
      return;
    }
    const tpl = hydrateTemplateRow(db, row);
    const now = Date.now();
    let createdEvents = 0;
    let createdDday = false;

    const tx = db.transaction(() => {
      const datesToSync: Array<{ title: string; date: string }> = [];
      if (tpl.primary_date && /^\d{4}-\d{2}-\d{2}$/.test(tpl.primary_date)) {
        datesToSync.push({ title: tpl.name, date: tpl.primary_date });
      }
      for (const ph of tpl.blueprint.phases) {
        if (ph.date && /^\d{4}-\d{2}-\d{2}$/.test(ph.date)) {
          datesToSync.push({ title: `${tpl.name} — ${ph.name}`, date: ph.date });
        }
      }
      for (const item of datesToSync) {
        const exists = db
          .prepare(
            `SELECT id FROM events WHERE linked_type = 'custom_exam_template' AND linked_id = ? AND start_date = ? AND title = ? AND deleted_at IS NULL LIMIT 1`
          )
          .get(templateId, item.date, item.title);
        if (!exists) {
          db.prepare(
            `INSERT INTO events (title, start_date, end_date, all_day, color, category, linked_type, linked_id, created_at, updated_at)
             VALUES (?, ?, ?, 1, ?, 'prova', 'custom_exam_template', ?, ?, ?)`
          ).run(item.title, item.date, item.date, tpl.color, templateId, now, now);
          createdEvents++;
        }
      }
      const ddayDate = tpl.primary_date || tpl.blueprint.phases.find((p) => p.date)?.date || null;
      if (ddayDate && /^\d{4}-\d{2}-\d{2}$/.test(ddayDate)) {
        const ddayExists = db
          .prepare('SELECT id FROM ddays WHERE title = ? AND date = ? AND deleted_at IS NULL LIMIT 1')
          .get(tpl.name, ddayDate);
        if (!ddayExists) {
          db.prepare(
            'INSERT INTO ddays (title, date, color, pinned, archived, created_at, updated_at) VALUES (?, ?, ?, 0, 0, ?, ?)'
          ).run(tpl.name, ddayDate, tpl.color, now, now);
          createdDday = true;
        }
      }
    });
    tx();
    res.json({ ok: true, created_events: createdEvents, created_dday: createdDday });
  });

  // Attempts evolution list for comparison across versions/scales (percent-based)
  router.get('/custom-exams/templates/:id/attempts', (req, res) => {
    const id = Number(req.params.id);
    const rows = db
      .prepare(
        `SELECT id, name, date, status, exam_edition, custom_phase_key, custom_template_version, custom_score_json, duration_sec
         FROM exams
         WHERE custom_template_id = ? AND deleted_at IS NULL
         ORDER BY date ASC, id ASC`
      )
      .all(id) as Array<Record<string, unknown>>;

    const attempts = rows.map((r) => {
      let score: Record<string, unknown> | null = null;
      if (r.custom_score_json) {
        try {
          score = JSON.parse(String(r.custom_score_json)) as Record<string, unknown>;
        } catch {
          score = null;
        }
      }
      return {
        id: Number(r.id),
        name: String(r.name),
        date: String(r.date),
        status: String(r.status),
        exam_edition: r.exam_edition ? String(r.exam_edition) : null,
        custom_phase_key: r.custom_phase_key ? String(r.custom_phase_key) : null,
        template_version: Number(r.custom_template_version ?? 1),
        duration_sec: Number(r.duration_sec ?? 0),
        score_obtained: typeof score?.obtained === 'number' ? score.obtained : null,
        score_max: typeof score?.max === 'number' ? score.max : null,
        percent: typeof score?.percent === 'number' ? score.percent : null,
        passed_overall: typeof score?.passed_overall === 'boolean' ? score.passed_overall : null,
      };
    });
    res.json(attempts);
  });

  // Import structure-only template via compact NEXO-EX1:... code or exported JSON
  router.post('/custom-exams/import', (req, res) => {
    const raw = req.body?.payload ?? req.body?.code ?? req.body;
    let decoded: unknown = raw;
    if (typeof raw === 'string') {
      try {
        decoded = decodeShareCode(raw);
      } catch (err) {
        res.status(400).json({
          error: {
            code: 'INVALID_SHARE_CODE',
            message: err instanceof Error ? err.message : 'Código de compartilhamento inválido.',
          },
        });
        return;
      }
    }
    const envelope = decoded as { format?: string; template?: Record<string, unknown> };
    const candidate = envelope?.format === 'nexo-custom-exam-v1' && envelope.template ? envelope.template : decoded;
    const parsed = templateCreateSchema.safeParse(candidate);
    if (!parsed.success) {
      res.status(400).json({
        error: {
          code: 'INVALID_TEMPLATE',
          message: parsed.error.issues[0]?.message || 'Estrutura do modelo inválida.',
        },
      });
      return;
    }
    const d = parsed.data;
    // Always strip foreign subject_id values on import
    const sanitizedBp: CustomExamBlueprint = {
      ...(d.blueprint as CustomExamBlueprint),
      sections: d.blueprint.sections.map((s) => ({ ...s, subject_id: null })),
    };
    const issues = validateCustomBlueprint({ name: d.name }, sanitizedBp).filter((i) => i.level === 'error');
    if (issues.length > 0) {
      res.status(400).json({ error: { code: 'BLUEPRINT_INVALID', message: issues[0].message, issues } });
      return;
    }

    const now = Date.now();
    let createdId = 0;
    const tx = db.transaction(() => {
      const stats = computeBlueprintStats(sanitizedBp);
      const ins = db
        .prepare(
          `INSERT INTO custom_exam_templates
            (name, board_name, institution, role_or_course, color, icon, favorite, archived, current_version, primary_date, total_questions, total_duration_min, total_max_score, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, 0, 0, 1, NULL, ?, ?, ?, ?, ?)`
        )
        .run(
          d.name,
          d.board_name,
          d.institution,
          d.role_or_course,
          d.color,
          d.icon,
          stats.totalQuestions,
          stats.totalDurationMin,
          stats.totalMaxScore,
          now,
          now
        );
      createdId = Number(ins.lastInsertRowid);
      db.prepare(
        `INSERT INTO custom_exam_template_versions (template_id, version, blueprint_json, note, created_at)
         VALUES (?, 1, ?, ?, ?)`
      ).run(createdId, JSON.stringify(sanitizedBp), 'Importado por código/arquivo', now);
    });
    tx();

    logActivity(db, 'custom_exam_templates', createdId, 'create', `Modelo importado: "${d.name}"`);
    const createdRow = db
      .prepare('SELECT * FROM custom_exam_templates WHERE id = ?')
      .get(createdId) as Record<string, unknown>;
    res.status(201).json(hydrateTemplateRow(db, createdRow));
  });
}
