import { z } from 'zod';
import { addDaysISO, computeStudyDay } from '../../rules.ts';
import {
  getMondayOfWeekISO,
  sortTempoItems,
  summarizeWeeklyTempo,
  tempoTemplatesToComparableEntries,
} from '../../weeklySchedule.ts';
import type {
  WeeklyBlockPriority,
  WeeklyBlockType,
  WeeklyCustomBlockType,
  WeeklyEntryStatus,
  WeeklyTempoEntry,
  WeeklyTempoKind,
  WeeklyTempoTemplate,
} from '../../types.ts';
import { getSettingValue } from '../backup.ts';
import { logActivity } from '../schema.ts';
import type { AppRouterLike, BackendPlatform, DbLike } from '../types.ts';

const BLOCK_TYPE_SCHEMA = z.string().trim().min(1).max(60);
const TEMPO_KIND_ENUM = z.enum(['tempo', 'intervalo']);
const ENTRY_STATUS_ENUM = z.enum(['pending', 'done', 'partial', 'missed']);
const PRIORITY_ENUM = z.enum(['low', 'normal', 'high']);

function getCustomBlockTypes(db: DbLike): WeeklyCustomBlockType[] {
  const storedTypes = getSettingValue<WeeklyCustomBlockType[] | null>(db, 'weeklyScheduleCustomTypes', null);
  return Array.isArray(storedTypes)
    ? storedTypes.filter((c) => c && typeof c.key === 'string' && typeof c.label === 'string')
    : [];
}

function hydrateTempoTemplate(row: Record<string, unknown>): WeeklyTempoTemplate {
  return {
    id: Number(row.id),
    day_of_week: Number(row.day_of_week ?? 1),
    position: Number(row.position ?? 0),
    kind: (row.kind === 'intervalo' ? 'intervalo' : 'tempo') as WeeklyTempoKind,
    title: String(row.title ?? ''),
    duration_min: Math.max(5, Number(row.duration_min ?? 60)),
    block_type: String(row.block_type || 'study') as WeeklyBlockType,
    subject_id: row.subject_id !== null && row.subject_id !== undefined ? Number(row.subject_id) : null,
    subject_name: row.subject_name ? String(row.subject_name) : null,
    subject_color: row.subject_color ? String(row.subject_color) : null,
    front_id: row.front_id !== null && row.front_id !== undefined ? Number(row.front_id) : null,
    front_code: row.front_code ? String(row.front_code) : null,
    front_name: row.front_name ? String(row.front_name) : null,
    syllabus_key: row.syllabus_key ? String(row.syllabus_key) : null,
    color: String(row.color || row.subject_color || '#3B82F6'),
    notes: row.notes ? String(row.notes) : null,
    priority: (String(row.priority || 'normal') as WeeklyBlockPriority),
    active: Number(row.active ?? 1),
    deleted_at: row.deleted_at !== null && row.deleted_at !== undefined ? Number(row.deleted_at) : null,
    created_at: Number(row.created_at ?? 0),
    updated_at: Number(row.updated_at ?? 0),
  };
}

function hydrateTempoEntry(row: Record<string, unknown>): WeeklyTempoEntry {
  return {
    id: Number(row.id),
    week_start: String(row.week_start ?? ''),
    entry_date: String(row.entry_date ?? ''),
    template_id: row.template_id !== null && row.template_id !== undefined ? Number(row.template_id) : null,
    day_of_week: Number(row.day_of_week ?? 1),
    position: Number(row.position ?? 0),
    kind: (row.kind === 'intervalo' ? 'intervalo' : 'tempo') as WeeklyTempoKind,
    title: String(row.title ?? ''),
    duration_min: Math.max(5, Number(row.duration_min ?? 60)),
    block_type: String(row.block_type || 'study') as WeeklyBlockType,
    subject_id: row.subject_id !== null && row.subject_id !== undefined ? Number(row.subject_id) : null,
    subject_name: row.subject_name ? String(row.subject_name) : null,
    subject_color: row.subject_color ? String(row.subject_color) : null,
    front_id: row.front_id !== null && row.front_id !== undefined ? Number(row.front_id) : null,
    front_code: row.front_code ? String(row.front_code) : null,
    front_name: row.front_name ? String(row.front_name) : null,
    syllabus_key: row.syllabus_key ? String(row.syllabus_key) : null,
    color: String(row.color || row.subject_color || '#3B82F6'),
    notes: row.notes ? String(row.notes) : null,
    priority: (String(row.priority || 'normal') as WeeklyBlockPriority),
    status: (String(row.status || 'pending') as WeeklyEntryStatus),
    rescheduled_from_id:
      row.rescheduled_from_id !== null && row.rescheduled_from_id !== undefined ? Number(row.rescheduled_from_id) : null,
    rescheduled_from_day:
      row.rescheduled_from_day !== null && row.rescheduled_from_day !== undefined ? Number(row.rescheduled_from_day) : null,
    rescheduled_to_entry_id:
      row.rescheduled_to_entry_id !== null && row.rescheduled_to_entry_id !== undefined
        ? Number(row.rescheduled_to_entry_id)
        : null,
    feedback_focus:
      row.feedback_focus !== null && row.feedback_focus !== undefined ? Number(row.feedback_focus) : null,
    feedback_fatigue:
      row.feedback_fatigue !== null && row.feedback_fatigue !== undefined ? Number(row.feedback_fatigue) : null,
    feedback_note: row.feedback_note ? String(row.feedback_note) : null,
    actual_minutes:
      row.actual_minutes !== null && row.actual_minutes !== undefined ? Number(row.actual_minutes) : null,
    deleted_at: row.deleted_at !== null && row.deleted_at !== undefined ? Number(row.deleted_at) : null,
    created_at: Number(row.created_at ?? 0),
    updated_at: Number(row.updated_at ?? 0),
  };
}

function getTempoTemplatesList(db: DbLike): WeeklyTempoTemplate[] {
  const rows = db
    .prepare(
      `SELECT t.*, s.name as subject_name, s.color as subject_color,
              sf.code as front_code, sf.name as front_name
       FROM weekly_tempo_templates t
       LEFT JOIN subjects s ON s.id = t.subject_id
       LEFT JOIN study_fronts sf ON sf.id = t.front_id AND sf.deleted_at IS NULL
       WHERE t.deleted_at IS NULL
       ORDER BY t.day_of_week ASC, t.position ASC, t.id ASC`
    )
    .all() as Array<Record<string, unknown>>;
  return sortTempoItems(rows.map(hydrateTempoTemplate));
}

function getTempoEntriesForWeek(db: DbLike, weekStart: string): WeeklyTempoEntry[] {
  const rows = db
    .prepare(
      `SELECT e.*, s.name as subject_name, s.color as subject_color,
              sf.code as front_code, sf.name as front_name
       FROM weekly_tempo_entries e
       LEFT JOIN subjects s ON s.id = e.subject_id
       LEFT JOIN study_fronts sf ON sf.id = e.front_id AND sf.deleted_at IS NULL
       WHERE e.week_start = ? AND e.deleted_at IS NULL
       ORDER BY e.day_of_week ASC, e.position ASC, e.id ASC`
    )
    .all(weekStart) as Array<Record<string, unknown>>;
  return sortTempoItems(rows.map(hydrateTempoEntry));
}

export function ensureTempoWeekMaterialized(db: DbLike, weekStart: string): {
  templates: WeeklyTempoTemplate[];
  entries: WeeklyTempoEntry[];
} {
  const templates = getTempoTemplatesList(db);
  const existingRows = db
    .prepare('SELECT template_id FROM weekly_tempo_entries WHERE week_start = ? AND template_id IS NOT NULL')
    .all(weekStart) as Array<{ template_id: number }>;
  const existingTemplateIds = new Set(existingRows.map((r) => Number(r.template_id)));

  const toCreate = templates.filter((t) => Number(t.active) === 1 && !existingTemplateIds.has(t.id));
  if (toCreate.length > 0) {
    const now = Date.now();
    const stmt = db.prepare(
      `INSERT INTO weekly_tempo_entries (
        week_start, entry_date, template_id, day_of_week, position, kind, title,
        duration_min, block_type, subject_id, front_id, syllabus_key, color, notes,
        priority, status, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)`
    );
    const tx = db.transaction(() => {
      for (const tpl of toCreate) {
        stmt.run(
          weekStart,
          addDaysISO(weekStart, tpl.day_of_week - 1),
          tpl.id,
          tpl.day_of_week,
          tpl.position,
          tpl.kind,
          tpl.title,
          tpl.duration_min,
          tpl.block_type,
          tpl.subject_id ?? null,
          tpl.front_id ?? null,
          tpl.syllabus_key ?? null,
          tpl.color,
          tpl.notes ?? null,
          tpl.priority,
          now,
          now
        );
      }
    });
    tx();
  }

  return {
    templates,
    entries: getTempoEntriesForWeek(db, weekStart),
  };
}

function getNextTemplatePosition(db: DbLike, dayOfWeek: number): number {
  const row = db
    .prepare(
      'SELECT COALESCE(MAX(position), -1) as max_pos FROM weekly_tempo_templates WHERE day_of_week = ? AND deleted_at IS NULL'
    )
    .get(dayOfWeek) as { max_pos: number } | undefined;
  return Number(row?.max_pos ?? -1) + 1;
}

function getNextEntryPosition(db: DbLike, weekStart: string, dayOfWeek: number): number {
  const row = db
    .prepare(
      'SELECT COALESCE(MAX(position), -1) as max_pos FROM weekly_tempo_entries WHERE week_start = ? AND day_of_week = ? AND deleted_at IS NULL'
    )
    .get(weekStart, dayOfWeek) as { max_pos: number } | undefined;
  return Number(row?.max_pos ?? -1) + 1;
}

function resolveTempoColorsAndSubject(
  db: DbLike,
  opts: {
    kind: WeeklyTempoKind;
    subject_id?: number | null;
    front_id?: number | null;
    color?: string;
  }
): { subjectId: number | null; color: string } {
  if (opts.kind === 'intervalo') {
    return {
      subjectId: null,
      color: opts.color || '#64748B',
    };
  }
  let resolvedSubjectId = opts.subject_id ?? null;
  let resolvedColor = opts.color;
  if (opts.front_id) {
    const fRow = db
      .prepare('SELECT subject_id, color FROM study_fronts WHERE id = ? AND deleted_at IS NULL')
      .get(opts.front_id) as { subject_id: number | null; color: string } | undefined;
    if (fRow) {
      if (!resolvedSubjectId && fRow.subject_id) resolvedSubjectId = Number(fRow.subject_id);
      if (!resolvedColor && fRow.color) resolvedColor = fRow.color;
    }
  }
  if (!resolvedColor && resolvedSubjectId) {
    const sub = db
      .prepare('SELECT color FROM subjects WHERE id = ?')
      .get(resolvedSubjectId) as { color: string } | undefined;
    if (sub?.color) resolvedColor = sub.color;
  }
  return {
    subjectId: resolvedSubjectId,
    color: resolvedColor || '#3B82F6',
  };
}

export function registerWeeklyTempoRoutes(
  router: AppRouterLike,
  db: DbLike,
  _platform: BackendPlatform
) {
  router.get('/weekly-schedule/tempo', (req, res) => {
    const rolloverHour = getSettingValue<number>(db, 'rolloverHour', 5);
    const todayIso = computeStudyDay(Date.now(), rolloverHour);
    const rawWeek =
      typeof req.query.weekStart === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.weekStart)
        ? req.query.weekStart
        : todayIso;
    const weekStart = getMondayOfWeekISO(rawWeek);
    const weekEnd = addDaysISO(weekStart, 6);
    const currentWeekStart = getMondayOfWeekISO(todayIso);

    const customBlockTypes = getCustomBlockTypes(db);
    const { templates, entries } = ensureTempoWeekMaterialized(db, weekStart);
    const summary = summarizeWeeklyTempo(entries, weekStart, customBlockTypes);
    const templateSummary = summarizeWeeklyTempo(
      tempoTemplatesToComparableEntries(templates, weekStart),
      weekStart,
      customBlockTypes
    );

    res.json({
      weekStart,
      weekEnd,
      todayIso,
      isCurrentWeek: weekStart === currentWeekStart,
      templates,
      entries,
      summary,
      templateSummary,
      customBlockTypes,
    });
  });

  // Create block(s) in standard Tempo schedule (Semana Padrão por Tempo)
  router.post('/weekly-schedule/tempo/templates', (req, res) => {
    const schema = z.object({
      kind: TEMPO_KIND_ENUM.default('tempo'),
      title: z.string().trim().min(1, 'Informe o nome do tempo ou intervalo').max(120),
      duration_min: z.number().int().min(5, 'Duração mínima de 5 min').max(720),
      block_type: BLOCK_TYPE_SCHEMA.default('study'),
      day_of_week: z.number().int().min(1).max(7).optional(),
      days_of_week: z.array(z.number().int().min(1).max(7)).min(1).max(7).optional(),
      subject_id: z.number().int().nullable().optional(),
      front_id: z.number().int().nullable().optional(),
      syllabus_key: z.string().max(160).nullable().optional(),
      color: z.string().regex(/^#[0-9A-Fa-f]{6}$/).optional(),
      notes: z.string().max(600).nullable().optional(),
      priority: PRIORITY_ENUM.default('normal'),
    });

    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: { code: 'VALIDATION', message: parsed.error.issues[0]?.message || 'Dados inválidos.' },
      });
      return;
    }

    const d = parsed.data;
    const days =
      d.days_of_week && d.days_of_week.length > 0
        ? Array.from(new Set(d.days_of_week))
        : [d.day_of_week ?? 1];

    const resolved = resolveTempoColorsAndSubject(db, {
      kind: d.kind,
      subject_id: d.subject_id,
      front_id: d.front_id,
      color: d.color,
    });
    const now = Date.now();
    const createdIds: number[] = [];

    const tx = db.transaction(() => {
      const stmt = db.prepare(
        `INSERT INTO weekly_tempo_templates (
          day_of_week, position, kind, title, duration_min, block_type,
          subject_id, front_id, syllabus_key, color, notes, priority, active, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
      );
      for (const day of days) {
        const pos = getNextTemplatePosition(db, day);
        const info = stmt.run(
          day,
          pos,
          d.kind,
          d.title,
          d.duration_min,
          d.kind === 'intervalo' ? 'other' : d.block_type,
          resolved.subjectId,
          d.kind === 'intervalo' ? null : (d.front_id ?? null),
          d.kind === 'intervalo' ? null : (d.syllabus_key ?? null),
          resolved.color,
          d.notes?.trim() || null,
          d.priority,
          now,
          now
        );
        const tplId = Number(info.lastInsertRowid);
        createdIds.push(tplId);
        logActivity(db, 'weekly_tempo_template', tplId, 'create', `Tempo padrão "${d.title}" adicionado (${d.duration_min}min)`);
      }
    });
    tx();

    const created = createdIds.map((id) =>
      hydrateTempoTemplate(
        db
          .prepare(
            `SELECT t.*, s.name as subject_name, s.color as subject_color,
                    sf.code as front_code, sf.name as front_name
             FROM weekly_tempo_templates t
             LEFT JOIN subjects s ON s.id = t.subject_id
             LEFT JOIN study_fronts sf ON sf.id = t.front_id AND sf.deleted_at IS NULL
             WHERE t.id = ?`
          )
          .get(id) as Record<string, unknown>
      )
    );
    res.status(201).json(created);
  });

  // Update a standard Tempo template
  router.patch('/weekly-schedule/tempo/templates/:id', (req, res) => {
    const id = Number(req.params.id);
    const existing = db
      .prepare('SELECT * FROM weekly_tempo_templates WHERE id = ? AND deleted_at IS NULL')
      .get(id) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Bloco não encontrado.' } });
      return;
    }

    const schema = z.object({
      kind: TEMPO_KIND_ENUM.optional(),
      title: z.string().trim().min(1).max(120).optional(),
      duration_min: z.number().int().min(5).max(720).optional(),
      block_type: BLOCK_TYPE_SCHEMA.optional(),
      day_of_week: z.number().int().min(1).max(7).optional(),
      subject_id: z.number().int().nullable().optional(),
      front_id: z.number().int().nullable().optional(),
      syllabus_key: z.string().max(160).nullable().optional(),
      color: z.string().regex(/^#[0-9A-Fa-f]{6}$/).optional(),
      notes: z.string().max(600).nullable().optional(),
      priority: PRIORITY_ENUM.optional(),
      active: z.number().int().min(0).max(1).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION', message: 'Dados inválidos.' } });
      return;
    }

    const d = parsed.data;
    const nextKind = (d.kind ?? existing.kind) as WeeklyTempoKind;
    const nextDay = d.day_of_week ?? Number(existing.day_of_week);
    const nextPos =
      d.day_of_week !== undefined && d.day_of_week !== Number(existing.day_of_week)
        ? getNextTemplatePosition(db, d.day_of_week)
        : Number(existing.position);
    const nextTitle = d.title ?? String(existing.title);
    const nextDuration = d.duration_min ?? Number(existing.duration_min);
    const nextType = nextKind === 'intervalo' ? 'other' : (d.block_type ?? String(existing.block_type));
    const nextSubject = nextKind === 'intervalo' ? null : (d.subject_id !== undefined ? d.subject_id : (existing.subject_id ? Number(existing.subject_id) : null));
    const nextFront = nextKind === 'intervalo' ? null : (d.front_id !== undefined ? d.front_id : (existing.front_id ? Number(existing.front_id) : null));
    const nextSyllabus = nextKind === 'intervalo' ? null : (d.syllabus_key !== undefined ? d.syllabus_key : (existing.syllabus_key ? String(existing.syllabus_key) : null));
    const nextColor = d.color ?? String(existing.color);
    const nextNotes = d.notes !== undefined ? (d.notes?.trim() || null) : (existing.notes ? String(existing.notes) : null);
    const nextPriority = d.priority ?? String(existing.priority);
    const nextActive = d.active ?? Number(existing.active);
    const now = Date.now();

    db.prepare(
      `UPDATE weekly_tempo_templates
       SET day_of_week = ?, position = ?, kind = ?, title = ?, duration_min = ?, block_type = ?,
           subject_id = ?, front_id = ?, syllabus_key = ?, color = ?, notes = ?, priority = ?, active = ?, updated_at = ?
       WHERE id = ?`
    ).run(
      nextDay,
      nextPos,
      nextKind,
      nextTitle,
      nextDuration,
      nextType,
      nextSubject,
      nextFront,
      nextSyllabus,
      nextColor,
      nextNotes,
      nextPriority,
      nextActive,
      now,
      id
    );

    const rolloverHour = getSettingValue<number>(db, 'rolloverHour', 5);
    const currentWeekStart = getMondayOfWeekISO(computeStudyDay(Date.now(), rolloverHour));
    db.prepare(
      `UPDATE weekly_tempo_entries
       SET day_of_week = ?, entry_date = ?, position = ?, kind = ?, title = ?, duration_min = ?, block_type = ?,
           subject_id = ?, front_id = ?, syllabus_key = ?, color = ?, notes = ?, priority = ?, updated_at = ?
       WHERE template_id = ? AND week_start >= ? AND deleted_at IS NULL AND status = 'pending'`
    ).run(
      nextDay,
      addDaysISO(currentWeekStart, nextDay - 1),
      nextPos,
      nextKind,
      nextTitle,
      nextDuration,
      nextType,
      nextSubject,
      nextFront,
      nextSyllabus,
      nextColor,
      nextNotes,
      nextPriority,
      now,
      id,
      currentWeekStart
    );

    const row = db
      .prepare(
        `SELECT t.*, s.name as subject_name, s.color as subject_color,
                sf.code as front_code, sf.name as front_name
         FROM weekly_tempo_templates t
         LEFT JOIN subjects s ON s.id = t.subject_id
         LEFT JOIN study_fronts sf ON sf.id = t.front_id AND sf.deleted_at IS NULL
         WHERE t.id = ?`
      )
      .get(id) as Record<string, unknown>;
    res.json(hydrateTempoTemplate(row));
  });

  // Delete standard Tempo template
  router.delete('/weekly-schedule/tempo/templates/:id', (req, res) => {
    const id = Number(req.params.id);
    const now = Date.now();
    const tx = db.transaction(() => {
      db.prepare('UPDATE weekly_tempo_templates SET deleted_at = ?, updated_at = ? WHERE id = ?').run(now, now, id);
      db.prepare("UPDATE weekly_tempo_entries SET deleted_at = ?, updated_at = ? WHERE template_id = ? AND status = 'pending'").run(
        now,
        now,
        id
      );
      logActivity(db, 'weekly_tempo_template', id, 'delete', `Tempo padrão #${id} removido`);
    });
    tx();
    res.json({ ok: true });
  });

  // Reorder Tempo templates within a day
  router.post('/weekly-schedule/tempo/templates/reorder', (req, res) => {
    const schema = z.object({
      day_of_week: z.number().int().min(1).max(7),
      orderedIds: z.array(z.number().int()).min(1).max(100),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION', message: 'Ordem inválida.' } });
      return;
    }

    const now = Date.now();
    const stmt = db.prepare('UPDATE weekly_tempo_templates SET position = ?, updated_at = ? WHERE id = ? AND day_of_week = ?');
    const tx = db.transaction(() => {
      parsed.data.orderedIds.forEach((id, idx) => {
        stmt.run(idx, now, id, parsed.data.day_of_week);
      });
    });
    tx();
    res.json({ ok: true });
  });

  // Create week-only Tempo entry
  router.post('/weekly-schedule/tempo/entries', (req, res) => {
    const schema = z.object({
      weekStart: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      day_of_week: z.number().int().min(1).max(7),
      kind: TEMPO_KIND_ENUM.default('tempo'),
      title: z.string().trim().min(1, 'Informe o nome').max(120),
      duration_min: z.number().int().min(5).max(720),
      block_type: BLOCK_TYPE_SCHEMA.default('study'),
      subject_id: z.number().int().nullable().optional(),
      front_id: z.number().int().nullable().optional(),
      syllabus_key: z.string().max(160).nullable().optional(),
      color: z.string().regex(/^#[0-9A-Fa-f]{6}$/).optional(),
      notes: z.string().max(600).nullable().optional(),
      priority: PRIORITY_ENUM.default('normal'),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: { code: 'VALIDATION', message: parsed.error.issues[0]?.message || 'Dados inválidos.' },
      });
      return;
    }

    const d = parsed.data;
    const weekStart = getMondayOfWeekISO(d.weekStart);
    const resolved = resolveTempoColorsAndSubject(db, {
      kind: d.kind,
      subject_id: d.subject_id,
      front_id: d.front_id,
      color: d.color,
    });
    const now = Date.now();
    const pos = getNextEntryPosition(db, weekStart, d.day_of_week);
    const entryDate = addDaysISO(weekStart, d.day_of_week - 1);

    const info = db
      .prepare(
        `INSERT INTO weekly_tempo_entries (
          week_start, entry_date, template_id, day_of_week, position, kind, title,
          duration_min, block_type, subject_id, front_id, syllabus_key, color, notes,
          priority, status, created_at, updated_at
        ) VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)`
      )
      .run(
        weekStart,
        entryDate,
        d.day_of_week,
        pos,
        d.kind,
        d.title,
        d.duration_min,
        d.kind === 'intervalo' ? 'other' : d.block_type,
        resolved.subjectId,
        d.kind === 'intervalo' ? null : (d.front_id ?? null),
        d.kind === 'intervalo' ? null : (d.syllabus_key ?? null),
        resolved.color,
        d.notes?.trim() || null,
        d.priority,
        now,
        now
      );

    const row = db
      .prepare(
        `SELECT e.*, s.name as subject_name, s.color as subject_color,
                sf.code as front_code, sf.name as front_name
         FROM weekly_tempo_entries e
         LEFT JOIN subjects s ON s.id = e.subject_id
         LEFT JOIN study_fronts sf ON sf.id = e.front_id AND sf.deleted_at IS NULL
         WHERE e.id = ?`
      )
      .get(Number(info.lastInsertRowid)) as Record<string, unknown>;
    res.status(201).json(hydrateTempoEntry(row));
  });

  // Update week Tempo entry
  router.patch('/weekly-schedule/tempo/entries/:id', (req, res) => {
    const id = Number(req.params.id);
    const existing = db
      .prepare('SELECT * FROM weekly_tempo_entries WHERE id = ? AND deleted_at IS NULL')
      .get(id) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Bloco não encontrado.' } });
      return;
    }

    const schema = z.object({
      kind: TEMPO_KIND_ENUM.optional(),
      title: z.string().trim().min(1).max(120).optional(),
      duration_min: z.number().int().min(5).max(720).optional(),
      block_type: BLOCK_TYPE_SCHEMA.optional(),
      day_of_week: z.number().int().min(1).max(7).optional(),
      subject_id: z.number().int().nullable().optional(),
      front_id: z.number().int().nullable().optional(),
      syllabus_key: z.string().max(160).nullable().optional(),
      color: z.string().regex(/^#[0-9A-Fa-f]{6}$/).optional(),
      notes: z.string().max(600).nullable().optional(),
      priority: PRIORITY_ENUM.optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION', message: 'Dados inválidos.' } });
      return;
    }

    const d = parsed.data;
    const nextKind = (d.kind ?? existing.kind) as WeeklyTempoKind;
    const nextDay = d.day_of_week ?? Number(existing.day_of_week);
    const nextPos =
      d.day_of_week !== undefined && d.day_of_week !== Number(existing.day_of_week)
        ? getNextEntryPosition(db, String(existing.week_start), d.day_of_week)
        : Number(existing.position);
    const nextEntryDate = addDaysISO(String(existing.week_start), nextDay - 1);
    const nextTitle = d.title ?? String(existing.title);
    const nextDuration = d.duration_min ?? Number(existing.duration_min);
    const nextType = nextKind === 'intervalo' ? 'other' : (d.block_type ?? String(existing.block_type));
    const nextSubject = nextKind === 'intervalo' ? null : (d.subject_id !== undefined ? d.subject_id : (existing.subject_id ? Number(existing.subject_id) : null));
    const nextFront = nextKind === 'intervalo' ? null : (d.front_id !== undefined ? d.front_id : (existing.front_id ? Number(existing.front_id) : null));
    const nextSyllabus = nextKind === 'intervalo' ? null : (d.syllabus_key !== undefined ? d.syllabus_key : (existing.syllabus_key ? String(existing.syllabus_key) : null));
    const nextColor = d.color ?? String(existing.color);
    const nextNotes = d.notes !== undefined ? (d.notes?.trim() || null) : (existing.notes ? String(existing.notes) : null);
    const nextPriority = d.priority ?? String(existing.priority);
    const now = Date.now();

    db.prepare(
      `UPDATE weekly_tempo_entries
       SET day_of_week = ?, entry_date = ?, position = ?, kind = ?, title = ?, duration_min = ?, block_type = ?,
           subject_id = ?, front_id = ?, syllabus_key = ?, color = ?, notes = ?, priority = ?, updated_at = ?
       WHERE id = ?`
    ).run(
      nextDay,
      nextEntryDate,
      nextPos,
      nextKind,
      nextTitle,
      nextDuration,
      nextType,
      nextSubject,
      nextFront,
      nextSyllabus,
      nextColor,
      nextNotes,
      nextPriority,
      now,
      id
    );

    const row = db
      .prepare(
        `SELECT e.*, s.name as subject_name, s.color as subject_color,
                sf.code as front_code, sf.name as front_name
         FROM weekly_tempo_entries e
         LEFT JOIN subjects s ON s.id = e.subject_id
         LEFT JOIN study_fronts sf ON sf.id = e.front_id AND sf.deleted_at IS NULL
         WHERE e.id = ?`
      )
      .get(id) as Record<string, unknown>;
    res.json(hydrateTempoEntry(row));
  });

  // Delete week Tempo entry
  router.delete('/weekly-schedule/tempo/entries/:id', (req, res) => {
    const id = Number(req.params.id);
    const now = Date.now();
    db.prepare('UPDATE weekly_tempo_entries SET deleted_at = ?, updated_at = ? WHERE id = ?').run(now, now, id);
    logActivity(db, 'weekly_tempo_entry', id, 'delete', `Tempo #${id} removido nesta semana`);
    res.json({ ok: true });
  });

  // Reorder Tempo entries within a day of a specific week
  router.post('/weekly-schedule/tempo/entries/reorder', (req, res) => {
    const schema = z.object({
      weekStart: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      day_of_week: z.number().int().min(1).max(7),
      orderedIds: z.array(z.number().int()).min(1).max(100),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION', message: 'Ordem inválida.' } });
      return;
    }

    const weekStart = getMondayOfWeekISO(parsed.data.weekStart);
    const now = Date.now();
    const stmt = db.prepare(
      'UPDATE weekly_tempo_entries SET position = ?, updated_at = ? WHERE id = ? AND week_start = ? AND day_of_week = ?'
    );
    const tx = db.transaction(() => {
      parsed.data.orderedIds.forEach((id, idx) => {
        stmt.run(idx, now, id, weekStart, parsed.data.day_of_week);
      });
    });
    tx();
    res.json({ ok: true });
  });

  // Feedback (Done / Partial / Missed + optional intra-week reschedule)
  router.post('/weekly-schedule/tempo/entries/:id/feedback', (req, res) => {
    const id = Number(req.params.id);
    const row = db
      .prepare('SELECT * FROM weekly_tempo_entries WHERE id = ? AND deleted_at IS NULL')
      .get(id) as Record<string, unknown> | undefined;
    if (!row) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Bloco não encontrado.' } });
      return;
    }

    const schema = z.object({
      status: ENTRY_STATUS_ENUM,
      feedback_focus: z.number().int().min(1).max(5).nullable().optional(),
      feedback_fatigue: z.number().int().min(1).max(5).nullable().optional(),
      feedback_note: z.string().max(500).nullable().optional(),
      actual_minutes: z.number().int().min(0).max(720).nullable().optional(),
      autoReschedule: z.boolean().optional(),
      rescheduleDayOfWeek: z.number().int().min(1).max(7).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION', message: 'Feedback inválido.' } });
      return;
    }

    const entry = hydrateTempoEntry(row);
    const d = parsed.data;
    const now = Date.now();
    let rescheduledEntry: WeeklyTempoEntry | null = null;
    let nextRescheduledToId = entry.rescheduled_to_entry_id;

    const resolvedActual =
      d.actual_minutes !== undefined
        ? d.actual_minutes
        : d.status === 'missed'
          ? 0
          : d.status === 'done'
            ? entry.duration_min
            : entry.actual_minutes;

    const tx = db.transaction(() => {
      if (d.status === 'missed' && entry.kind === 'tempo' && (d.autoReschedule || d.rescheduleDayOfWeek)) {
        const targetDay =
          d.rescheduleDayOfWeek ?? (entry.day_of_week < 7 ? entry.day_of_week + 1 : null);
        if (targetDay && !entry.rescheduled_to_entry_id) {
          const targetDate = addDaysISO(entry.week_start, targetDay - 1);
          const targetPos = getNextEntryPosition(db, entry.week_start, targetDay);
          const ins = db
            .prepare(
              `INSERT INTO weekly_tempo_entries (
                week_start, entry_date, template_id, day_of_week, position, kind, title,
                duration_min, block_type, subject_id, front_id, syllabus_key, color, notes,
                priority, status, rescheduled_from_id, rescheduled_from_day, created_at, updated_at
              ) VALUES (?, ?, NULL, ?, ?, 'tempo', ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?)`
            )
            .run(
              entry.week_start,
              targetDate,
              targetDay,
              targetPos,
              entry.title,
              entry.duration_min,
              entry.block_type,
              entry.subject_id ?? null,
              entry.front_id ?? null,
              entry.syllabus_key ?? null,
              entry.color,
              entry.notes ?? null,
              entry.priority,
              entry.id,
              entry.day_of_week,
              now,
              now
            );
          nextRescheduledToId = Number(ins.lastInsertRowid);
          const cloneRow = db
            .prepare(
              `SELECT e.*, s.name as subject_name, s.color as subject_color,
                      sf.code as front_code, sf.name as front_name
               FROM weekly_tempo_entries e
               LEFT JOIN subjects s ON s.id = e.subject_id
               LEFT JOIN study_fronts sf ON sf.id = e.front_id AND sf.deleted_at IS NULL
               WHERE e.id = ?`
            )
            .get(nextRescheduledToId) as Record<string, unknown>;
          rescheduledEntry = hydrateTempoEntry(cloneRow);
        }
      }

      db.prepare(
        `UPDATE weekly_tempo_entries
         SET status = ?, feedback_focus = ?, feedback_fatigue = ?, feedback_note = ?,
             actual_minutes = ?, rescheduled_to_entry_id = ?, updated_at = ?
         WHERE id = ?`
      ).run(
        d.status,
        d.feedback_focus !== undefined ? d.feedback_focus : entry.feedback_focus,
        d.feedback_fatigue !== undefined ? d.feedback_fatigue : entry.feedback_fatigue,
        d.feedback_note !== undefined ? (d.feedback_note?.trim() || null) : entry.feedback_note,
        resolvedActual,
        nextRescheduledToId,
        now,
        entry.id
      );
    });
    tx();

    const updatedRow = db
      .prepare(
        `SELECT e.*, s.name as subject_name, s.color as subject_color,
                sf.code as front_code, sf.name as front_name
         FROM weekly_tempo_entries e
         LEFT JOIN subjects s ON s.id = e.subject_id
         LEFT JOIN study_fronts sf ON sf.id = e.front_id AND sf.deleted_at IS NULL
         WHERE e.id = ?`
      )
      .get(id) as Record<string, unknown>;

    res.json({
      entry: hydrateTempoEntry(updatedRow),
      rescheduledEntry,
    });
  });

  // Copy all Tempo blocks from one day to one or more days
  router.post('/weekly-schedule/tempo/copy-day', (req, res) => {
    const schema = z.object({
      mode: z.enum(['template', 'week']).default('template'),
      weekStart: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      sourceDay: z.number().int().min(1).max(7),
      targetDays: z.array(z.number().int().min(1).max(7)).min(1).max(6),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION', message: 'Parâmetros inválidos.' } });
      return;
    }

    const d = parsed.data;
    const targets = Array.from(new Set(d.targetDays)).filter((day) => day !== d.sourceDay);
    if (targets.length === 0) {
      res.status(400).json({ error: { code: 'VALIDATION', message: 'Escolha ao menos um dia de destino diferente.' } });
      return;
    }

    const now = Date.now();
    let copied = 0;

    if (d.mode === 'template') {
      const sourceItems = getTempoTemplatesList(db).filter((t) => t.day_of_week === d.sourceDay);
      const stmt = db.prepare(
        `INSERT INTO weekly_tempo_templates (
          day_of_week, position, kind, title, duration_min, block_type,
          subject_id, front_id, syllabus_key, color, notes, priority, active, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
      );
      const tx = db.transaction(() => {
        for (const targetDay of targets) {
          let pos = getNextTemplatePosition(db, targetDay);
          for (const item of sourceItems) {
            stmt.run(
              targetDay,
              pos++,
              item.kind,
              item.title,
              item.duration_min,
              item.block_type,
              item.subject_id,
              item.front_id ?? null,
              item.syllabus_key,
              item.color,
              item.notes,
              item.priority,
              now,
              now
            );
            copied++;
          }
        }
      });
      tx();
    } else {
      const weekStart = getMondayOfWeekISO(d.weekStart || computeStudyDay(Date.now(), 5));
      const sourceItems = getTempoEntriesForWeek(db, weekStart).filter((e) => e.day_of_week === d.sourceDay);
      const stmt = db.prepare(
        `INSERT INTO weekly_tempo_entries (
          week_start, entry_date, template_id, day_of_week, position, kind, title,
          duration_min, block_type, subject_id, front_id, syllabus_key, color, notes,
          priority, status, created_at, updated_at
        ) VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)`
      );
      const tx = db.transaction(() => {
        for (const targetDay of targets) {
          let pos = getNextEntryPosition(db, weekStart, targetDay);
          const targetDate = addDaysISO(weekStart, targetDay - 1);
          for (const item of sourceItems) {
            stmt.run(
              weekStart,
              targetDate,
              targetDay,
              pos++,
              item.kind,
              item.title,
              item.duration_min,
              item.block_type,
              item.subject_id,
              item.front_id ?? null,
              item.syllabus_key,
              item.color,
              item.notes,
              item.priority,
              now,
              now
            );
            copied++;
          }
        }
      });
      tx();
    }

    res.json({ ok: true, copied });
  });

  // Restore week cleanly back to Semana Padrão por Tempo
  router.post('/weekly-schedule/tempo/reset-week', (req, res) => {
    const weekRaw = String(req.body?.weekStart || '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(weekRaw)) {
      res.status(400).json({ error: { code: 'INVALID_WEEK', message: 'Semana inválida.' } });
      return;
    }
    const weekStart = getMondayOfWeekISO(weekRaw);
    const tx = db.transaction(() => {
      db.prepare('DELETE FROM weekly_tempo_entries WHERE week_start = ?').run(weekStart);
      logActivity(db, 'weekly_tempo', null, 'update', `Semana por tempo ${weekStart} restaurada para a Semana Padrão`);
    });
    tx();
    const customBlockTypes = getCustomBlockTypes(db);
    const { templates, entries } = ensureTempoWeekMaterialized(db, weekStart);
    res.json({
      weekStart,
      weekEnd: addDaysISO(weekStart, 6),
      templates,
      entries,
      summary: summarizeWeeklyTempo(entries, weekStart, customBlockTypes),
      templateSummary: summarizeWeeklyTempo(
        tempoTemplatesToComparableEntries(templates, weekStart),
        weekStart,
        customBlockTypes
      ),
      customBlockTypes,
    });
  });

  // Clear all Tempo schedule data (requires exact confirmation text APAGAR DADOS)
  router.post('/weekly-schedule/tempo/clear-all', (req, res) => {
    const schema = z.object({
      confirmText: z.string(),
      scope: z.enum(['week', 'template', 'all']).default('all'),
      weekStart: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success || parsed.data.confirmText.trim() !== 'APAGAR DADOS') {
      res.status(400).json({
        error: { code: 'CONFIRM_REQUIRED', message: 'Digite APAGAR DADOS em maiúsculo para confirmar.' },
      });
      return;
    }

    const now = Date.now();
    const weekStart = parsed.data.weekStart ? getMondayOfWeekISO(parsed.data.weekStart) : null;
    const tx = db.transaction(() => {
      if (parsed.data.scope === 'template' || parsed.data.scope === 'all') {
        db.prepare('UPDATE weekly_tempo_templates SET deleted_at = ?, updated_at = ? WHERE deleted_at IS NULL').run(
          now,
          now
        );
      }
      if (parsed.data.scope === 'all') {
        db.prepare('UPDATE weekly_tempo_entries SET deleted_at = ?, updated_at = ? WHERE deleted_at IS NULL').run(
          now,
          now
        );
      } else if (parsed.data.scope === 'week' && weekStart) {
        db.prepare(
          'UPDATE weekly_tempo_entries SET deleted_at = ?, updated_at = ? WHERE week_start = ? AND deleted_at IS NULL'
        ).run(now, now, weekStart);
      }
      logActivity(db, 'weekly_tempo', null, 'delete', 'Cronograma por Tempo limpo pelo usuário');
    });
    tx();
    res.json({ ok: true });
  });
}
