import { z } from 'zod';
import { addDaysISO, computeStudyDay } from '../../rules.ts';
import {
  DEFAULT_WEEKLY_TIME_SLOTS,
  computeBlockDurationMinutes,
  findNextAvailableSlotInWeek,
  getMondayOfWeekISO,
  normalizeAndSortTimeSlots,
  parseTimeToMinutes,
  sortScheduleBlocks,
  summarizeWeeklySchedule,
  templatesToComparableEntries,
} from '../../weeklySchedule.ts';
import type {
  WeeklyBlockPriority,
  WeeklyBlockType,
  WeeklyCustomBlockType,
  WeeklyEntryStatus,
  WeeklyScheduleEntry,
  WeeklyScheduleTemplate,
  WeeklyTimeSlotRow,
} from '../../types.ts';
import { getSettingValue, setSettingValue } from '../backup.ts';
import { logActivity } from '../schema.ts';
import type { AppRouterLike, BackendPlatform, DbLike } from '../types.ts';

const BLOCK_TYPE_SCHEMA = z.string().trim().min(1, 'Selecione o tipo de bloco').max(60);

const ENTRY_STATUS_ENUM = z.enum(['pending', 'done', 'partial', 'missed']);
const PRIORITY_ENUM = z.enum(['low', 'normal', 'high']);
const TIME_REGEX = /^([01]\d|2[0-3]):[0-5]\d$/;

function getScheduleConfig(db: DbLike): {
  timeSlots: WeeklyTimeSlotRow[];
  customBlockTypes: WeeklyCustomBlockType[];
} {
  const storedSlots = getSettingValue<WeeklyTimeSlotRow[] | null>(db, 'weeklyScheduleTimeSlots', null);
  const timeSlots = Array.isArray(storedSlots)
    ? normalizeAndSortTimeSlots(storedSlots)
    : DEFAULT_WEEKLY_TIME_SLOTS;

  const storedTypes = getSettingValue<WeeklyCustomBlockType[] | null>(db, 'weeklyScheduleCustomTypes', null);
  const customBlockTypes = Array.isArray(storedTypes)
    ? storedTypes.filter((c) => c && typeof c.key === 'string' && typeof c.label === 'string')
    : [];

  return { timeSlots, customBlockTypes };
}

function hydrateTemplate(row: Record<string, unknown>): WeeklyScheduleTemplate {
  return {
    id: Number(row.id),
    title: String(row.title ?? ''),
    block_type: String(row.block_type || 'study') as WeeklyBlockType,
    day_of_week: Number(row.day_of_week ?? 1),
    start_time: String(row.start_time ?? '08:00'),
    end_time: String(row.end_time ?? '09:00'),
    subject_id: row.subject_id !== null && row.subject_id !== undefined ? Number(row.subject_id) : null,
    subject_name: row.subject_name ? String(row.subject_name) : null,
    subject_color: row.subject_color ? String(row.subject_color) : null,
    syllabus_key: row.syllabus_key ? String(row.syllabus_key) : null,
    color: String(row.color || row.subject_color || '#EA6A12'),
    notes: row.notes ? String(row.notes) : null,
    priority: (String(row.priority || 'normal') as WeeklyBlockPriority),
    active: Number(row.active ?? 1),
    deleted_at: row.deleted_at !== null && row.deleted_at !== undefined ? Number(row.deleted_at) : null,
    created_at: Number(row.created_at ?? 0),
    updated_at: Number(row.updated_at ?? 0),
  };
}

function hydrateEntry(row: Record<string, unknown>): WeeklyScheduleEntry {
  return {
    id: Number(row.id),
    week_start: String(row.week_start ?? ''),
    entry_date: String(row.entry_date ?? ''),
    template_id: row.template_id !== null && row.template_id !== undefined ? Number(row.template_id) : null,
    day_of_week: Number(row.day_of_week ?? 1),
    start_time: String(row.start_time ?? '08:00'),
    end_time: String(row.end_time ?? '09:00'),
    title: String(row.title ?? ''),
    block_type: String(row.block_type || 'study') as WeeklyBlockType,
    subject_id: row.subject_id !== null && row.subject_id !== undefined ? Number(row.subject_id) : null,
    subject_name: row.subject_name ? String(row.subject_name) : null,
    subject_color: row.subject_color ? String(row.subject_color) : null,
    syllabus_key: row.syllabus_key ? String(row.syllabus_key) : null,
    color: String(row.color || row.subject_color || '#EA6A12'),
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

function getTemplatesList(db: DbLike): WeeklyScheduleTemplate[] {
  const rows = db
    .prepare(
      `SELECT t.*, s.name as subject_name, s.color as subject_color
       FROM weekly_schedule_templates t
       LEFT JOIN subjects s ON s.id = t.subject_id
       WHERE t.deleted_at IS NULL
       ORDER BY t.day_of_week ASC, t.start_time ASC, t.id ASC`
    )
    .all() as Array<Record<string, unknown>>;
  return sortScheduleBlocks(rows.map(hydrateTemplate));
}

function getEntriesListForWeek(db: DbLike, weekStart: string): WeeklyScheduleEntry[] {
  const rows = db
    .prepare(
      `SELECT e.*, s.name as subject_name, s.color as subject_color
       FROM weekly_schedule_entries e
       LEFT JOIN subjects s ON s.id = e.subject_id
       WHERE e.week_start = ? AND e.deleted_at IS NULL
       ORDER BY e.day_of_week ASC, e.start_time ASC, e.id ASC`
    )
    .all(weekStart) as Array<Record<string, unknown>>;
  return sortScheduleBlocks(rows.map(hydrateEntry));
}

/**
 * Materializes active standard templates into a specific week's entries if not yet materialized
 * (respecting any template_id already recorded in that week, even if soft-deleted for that single week).
 * Crucially, temporary reschedules from previous weeks live ONLY in those weeks' rows and never leak forward.
 */
export function ensureWeekMaterialized(db: DbLike, weekStart: string): {
  templates: WeeklyScheduleTemplate[];
  entries: WeeklyScheduleEntry[];
} {
  const templates = getTemplatesList(db);
  const existingRows = db
    .prepare('SELECT template_id FROM weekly_schedule_entries WHERE week_start = ? AND template_id IS NOT NULL')
    .all(weekStart) as Array<{ template_id: number }>;
  const existingTemplateIds = new Set(existingRows.map((r) => Number(r.template_id)));

  const toCreate = templates.filter((t) => Number(t.active) === 1 && !existingTemplateIds.has(t.id));
  if (toCreate.length > 0) {
    const now = Date.now();
    const stmt = db.prepare(
      `INSERT INTO weekly_schedule_entries (
        week_start, entry_date, template_id, day_of_week, start_time, end_time,
        title, block_type, subject_id, syllabus_key, color, notes, priority,
        status, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)`
    );
    const tx = db.transaction(() => {
      for (const tpl of toCreate) {
        stmt.run(
          weekStart,
          addDaysISO(weekStart, tpl.day_of_week - 1),
          tpl.id,
          tpl.day_of_week,
          tpl.start_time,
          tpl.end_time,
          tpl.title,
          tpl.block_type,
          tpl.subject_id ?? null,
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
    entries: getEntriesListForWeek(db, weekStart),
  };
}

export function registerWeeklyScheduleRoutes(
  router: AppRouterLike,
  db: DbLike,
  _platform: BackendPlatform
) {
  router.get('/weekly-schedule', (req, res) => {
    const rolloverHour = getSettingValue<number>(db, 'rolloverHour', 5);
    const todayIso = computeStudyDay(Date.now(), rolloverHour);
    const rawWeek = typeof req.query.weekStart === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.weekStart)
      ? req.query.weekStart
      : todayIso;
    const weekStart = getMondayOfWeekISO(rawWeek);
    const weekEnd = addDaysISO(weekStart, 6);
    const currentWeekStart = getMondayOfWeekISO(todayIso);

    const { timeSlots, customBlockTypes } = getScheduleConfig(db);
    const { templates, entries } = ensureWeekMaterialized(db, weekStart);
    const summary = summarizeWeeklySchedule(entries, weekStart, customBlockTypes);
    const templateSummary = summarizeWeeklySchedule(
      templatesToComparableEntries(templates, weekStart),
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
      timeSlots,
      customBlockTypes,
    });
  });

  // Save user-configured timetable rows (Horários da tabela)
  router.put('/weekly-schedule/time-slots', (req, res) => {
    const slotSchema = z.object({
      id: z.string().trim().min(1).max(80).optional(),
      start_time: z.string().regex(TIME_REGEX, 'Horário inicial inválido'),
      end_time: z.string().regex(TIME_REGEX, 'Horário final inválido'),
    });
    const schema = z.object({
      timeSlots: z.array(slotSchema).max(48),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION', message: 'Lista de horários inválida' } });
      return;
    }
    const normalized = normalizeAndSortTimeSlots(
      parsed.data.timeSlots.map((s) => ({
        id: s.id || `slot-${s.start_time.replace(':', '')}-${s.end_time.replace(':', '')}`,
        start_time: s.start_time,
        end_time: s.end_time,
      }))
    );
    setSettingValue(db, 'weeklyScheduleTimeSlots', normalized);
    res.json({ timeSlots: normalized });
  });

  // Save user-created custom block types
  router.put('/weekly-schedule/custom-types', (req, res) => {
    const typeSchema = z.object({
      key: z.string().trim().min(1).max(60),
      label: z.string().trim().min(1).max(60),
      shortLabel: z.string().trim().min(1).max(24).optional(),
      defaultColor: z.string().regex(/^#[0-9A-Fa-f]{6}$/).default('#64748B'),
      description: z.string().trim().max(160).optional(),
    });
    const schema = z.object({
      customBlockTypes: z.array(typeSchema).max(40),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION', message: 'Tipos de bloco inválidos' } });
      return;
    }
    const cleaned = parsed.data.customBlockTypes.map((c) => ({
      key: c.key,
      label: c.label,
      shortLabel: c.shortLabel || c.label.slice(0, 18),
      defaultColor: c.defaultColor,
      description: c.description || 'Tipo personalizado',
    }));
    setSettingValue(db, 'weeklyScheduleCustomTypes', cleaned);
    res.json({ customBlockTypes: cleaned });
  });

  // Create block(s) in standard fixed schedule (Semana Padrão)
  router.post('/weekly-schedule/templates', (req, res) => {
    const schema = z.object({
      title: z.string().trim().min(1, 'Informe o título do bloco').max(120),
      block_type: BLOCK_TYPE_SCHEMA.default('study'),
      day_of_week: z.number().int().min(1).max(7).optional(),
      days_of_week: z.array(z.number().int().min(1).max(7)).min(1).max(7).optional(),
      start_time: z.string().regex(TIME_REGEX, 'Horário inicial inválido'),
      end_time: z.string().regex(TIME_REGEX, 'Horário final inválido'),
      subject_id: z.number().int().nullable().optional(),
      syllabus_key: z.string().max(160).nullable().optional(),
      color: z.string().regex(/^#[0-9A-Fa-f]{6}$/).optional(),
      notes: z.string().max(600).nullable().optional(),
      priority: PRIORITY_ENUM.default('normal'),
    });

    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: { code: 'VALIDATION', message: parsed.error.issues[0]?.message || 'Dados do bloco inválidos' },
      });
      return;
    }

    const d = parsed.data;
    if (parseTimeToMinutes(d.end_time) <= parseTimeToMinutes(d.start_time)) {
      res.status(400).json({
        error: { code: 'INVALID_TIME_RANGE', message: 'O horário de término deve ser maior que o de início.' },
      });
      return;
    }

    const days = d.days_of_week && d.days_of_week.length > 0
      ? Array.from(new Set(d.days_of_week))
      : [d.day_of_week ?? 1];

    let resolvedColor = d.color;
    if (!resolvedColor && d.subject_id) {
      const sub = db.prepare('SELECT color FROM subjects WHERE id = ?').get(d.subject_id) as { color: string } | undefined;
      if (sub?.color) resolvedColor = sub.color;
    }
    const finalColor = resolvedColor || '#EA6A12';
    const now = Date.now();
    const createdIds: number[] = [];

    const tx = db.transaction(() => {
      const stmt = db.prepare(
        `INSERT INTO weekly_schedule_templates (
          title, block_type, day_of_week, start_time, end_time,
          subject_id, syllabus_key, color, notes, priority, active, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
      );
      for (const day of days) {
        const info = stmt.run(
          d.title,
          d.block_type,
          day,
          d.start_time,
          d.end_time,
          d.subject_id ?? null,
          d.syllabus_key ?? null,
          finalColor,
          d.notes?.trim() || null,
          d.priority,
          now,
          now
        );
        const tplId = Number(info.lastInsertRowid);
        createdIds.push(tplId);
        logActivity(db, 'weekly_schedule_template', tplId, 'create', `Bloco padrão "${d.title}" adicionado (${d.start_time}–${d.end_time})`);
      }
    });
    tx();

    const created = createdIds.map((id) =>
      hydrateTemplate(
        db
          .prepare(
            `SELECT t.*, s.name as subject_name, s.color as subject_color
             FROM weekly_schedule_templates t LEFT JOIN subjects s ON s.id = t.subject_id
             WHERE t.id = ?`
          )
          .get(id) as Record<string, unknown>
      )
    );
    res.status(201).json(created);
  });

  // Update a standard weekly template & sync unstarted future/current week entries
  router.patch('/weekly-schedule/templates/:id', (req, res) => {
    const id = Number(req.params.id);
    const existing = db
      .prepare('SELECT * FROM weekly_schedule_templates WHERE id = ? AND deleted_at IS NULL')
      .get(id) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Bloco padrão não encontrado' } });
      return;
    }

    const schema = z.object({
      title: z.string().trim().min(1).max(120).optional(),
      block_type: BLOCK_TYPE_SCHEMA.optional(),
      day_of_week: z.number().int().min(1).max(7).optional(),
      start_time: z.string().regex(TIME_REGEX).optional(),
      end_time: z.string().regex(TIME_REGEX).optional(),
      subject_id: z.number().int().nullable().optional(),
      syllabus_key: z.string().max(160).nullable().optional(),
      color: z.string().regex(/^#[0-9A-Fa-f]{6}$/).optional(),
      notes: z.string().max(600).nullable().optional(),
      priority: PRIORITY_ENUM.optional(),
      active: z.number().int().min(0).max(1).optional(),
    });

    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION', message: 'Dados inválidos para atualizar bloco' } });
      return;
    }
    const d = parsed.data;
    const nextStart = d.start_time ?? String(existing.start_time);
    const nextEnd = d.end_time ?? String(existing.end_time);
    if (parseTimeToMinutes(nextEnd) <= parseTimeToMinutes(nextStart)) {
      res.status(400).json({ error: { code: 'INVALID_TIME_RANGE', message: 'O horário de término deve ser maior que o de início.' } });
      return;
    }

    const now = Date.now();
    const rolloverHour = getSettingValue<number>(db, 'rolloverHour', 5);
    const currentWeekStart = getMondayOfWeekISO(computeStudyDay(now, rolloverHour));

    const nextTitle = d.title ?? String(existing.title);
    const nextType = d.block_type ?? String(existing.block_type);
    const nextDay = d.day_of_week ?? Number(existing.day_of_week);
    const nextSubId = d.subject_id !== undefined ? d.subject_id : (existing.subject_id !== null ? Number(existing.subject_id) : null);
    const nextSylKey = d.syllabus_key !== undefined ? d.syllabus_key : (existing.syllabus_key ? String(existing.syllabus_key) : null);
    const nextColor = d.color ?? String(existing.color);
    const nextNotes = d.notes !== undefined ? (d.notes?.trim() || null) : (existing.notes ? String(existing.notes) : null);
    const nextPriority = d.priority ?? String(existing.priority || 'normal');
    const nextActive = d.active !== undefined ? d.active : Number(existing.active ?? 1);

    const tx = db.transaction(() => {
      db.prepare(
        `UPDATE weekly_schedule_templates SET
          title = ?, block_type = ?, day_of_week = ?, start_time = ?, end_time = ?,
          subject_id = ?, syllabus_key = ?, color = ?, notes = ?, priority = ?, active = ?, updated_at = ?
         WHERE id = ?`
      ).run(
        nextTitle,
        nextType,
        nextDay,
        nextStart,
        nextEnd,
        nextSubId,
        nextSylKey,
        nextColor,
        nextNotes,
        nextPriority,
        nextActive,
        now,
        id
      );

      if (nextActive === 0) {
        db.prepare(
          `UPDATE weekly_schedule_entries
           SET deleted_at = ?, updated_at = ?
           WHERE template_id = ? AND week_start >= ? AND status = 'pending' AND rescheduled_from_id IS NULL AND deleted_at IS NULL`
        ).run(now, now, id, currentWeekStart);
      } else {
        const pendingRows = db
          .prepare(
            `SELECT id, week_start FROM weekly_schedule_entries
             WHERE template_id = ? AND week_start >= ? AND status = 'pending' AND rescheduled_from_id IS NULL AND deleted_at IS NULL`
          )
          .all(id, currentWeekStart) as Array<{ id: number; week_start: string }>;
        const updStmt = db.prepare(
          `UPDATE weekly_schedule_entries SET
            title = ?, block_type = ?, day_of_week = ?, entry_date = ?, start_time = ?, end_time = ?,
            subject_id = ?, syllabus_key = ?, color = ?, notes = ?, priority = ?, updated_at = ?
           WHERE id = ?`
        );
        for (const row of pendingRows) {
          updStmt.run(
            nextTitle,
            nextType,
            nextDay,
            addDaysISO(row.week_start, nextDay - 1),
            nextStart,
            nextEnd,
            nextSubId,
            nextSylKey,
            nextColor,
            nextNotes,
            nextPriority,
            now,
            row.id
          );
        }
      }
      logActivity(db, 'weekly_schedule_template', id, 'update', `Bloco padrão "${nextTitle}" atualizado`);
    });
    tx();

    const updated = db
      .prepare(
        `SELECT t.*, s.name as subject_name, s.color as subject_color
         FROM weekly_schedule_templates t LEFT JOIN subjects s ON s.id = t.subject_id
         WHERE t.id = ?`
      )
      .get(id) as Record<string, unknown>;
    res.json(hydrateTemplate(updated));
  });

  router.delete('/weekly-schedule/templates/:id', (req, res) => {
    const id = Number(req.params.id);
    const now = Date.now();
    const rolloverHour = getSettingValue<number>(db, 'rolloverHour', 5);
    const currentWeekStart = getMondayOfWeekISO(computeStudyDay(now, rolloverHour));

    const tx = db.transaction(() => {
      db.prepare('UPDATE weekly_schedule_templates SET deleted_at = ?, updated_at = ? WHERE id = ?').run(now, now, id);
      db.prepare(
        `UPDATE weekly_schedule_entries
         SET deleted_at = ?, updated_at = ?
         WHERE template_id = ? AND week_start >= ? AND status = 'pending' AND rescheduled_from_id IS NULL AND deleted_at IS NULL`
      ).run(now, now, id, currentWeekStart);
      logActivity(db, 'weekly_schedule_template', id, 'delete', `Bloco padrão #${id} removido`);
    });
    tx();
    res.json({ ok: true });
  });

  // Add a one-off block ONLY to a specific week
  router.post('/weekly-schedule/entries', (req, res) => {
    const schema = z.object({
      week_start: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      day_of_week: z.number().int().min(1).max(7),
      start_time: z.string().regex(TIME_REGEX),
      end_time: z.string().regex(TIME_REGEX),
      title: z.string().trim().min(1).max(120),
      block_type: BLOCK_TYPE_SCHEMA.default('study'),
      subject_id: z.number().int().nullable().optional(),
      syllabus_key: z.string().max(160).nullable().optional(),
      color: z.string().regex(/^#[0-9A-Fa-f]{6}$/).optional(),
      notes: z.string().max(600).nullable().optional(),
      priority: PRIORITY_ENUM.default('normal'),
    });

    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION', message: parsed.error.issues[0]?.message || 'Dados inválidos' } });
      return;
    }
    const d = parsed.data;
    if (parseTimeToMinutes(d.end_time) <= parseTimeToMinutes(d.start_time)) {
      res.status(400).json({ error: { code: 'INVALID_TIME_RANGE', message: 'O horário de término deve ser maior que o de início.' } });
      return;
    }
    const weekStart = getMondayOfWeekISO(d.week_start);
    const entryDate = addDaysISO(weekStart, d.day_of_week - 1);
    let color = d.color;
    if (!color && d.subject_id) {
      const sub = db.prepare('SELECT color FROM subjects WHERE id = ?').get(d.subject_id) as { color: string } | undefined;
      if (sub?.color) color = sub.color;
    }
    const now = Date.now();
    const info = db
      .prepare(
        `INSERT INTO weekly_schedule_entries (
          week_start, entry_date, template_id, day_of_week, start_time, end_time,
          title, block_type, subject_id, syllabus_key, color, notes, priority,
          status, created_at, updated_at
        ) VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)`
      )
      .run(
        weekStart,
        entryDate,
        d.day_of_week,
        d.start_time,
        d.end_time,
        d.title,
        d.block_type,
        d.subject_id ?? null,
        d.syllabus_key ?? null,
        color || '#EA6A12',
        d.notes?.trim() || null,
        d.priority,
        now,
        now
      );
    const id = Number(info.lastInsertRowid);
    logActivity(db, 'weekly_schedule_entry', id, 'create', `Bloco pontual "${d.title}" adicionado em ${entryDate}`);
    const created = db
      .prepare(
        `SELECT e.*, s.name as subject_name, s.color as subject_color
         FROM weekly_schedule_entries e LEFT JOIN subjects s ON s.id = e.subject_id
         WHERE e.id = ?`
      )
      .get(id) as Record<string, unknown>;
    res.status(201).json(hydrateEntry(created));
  });

  // Edit a block in a specific week (optionally also updating template if scope = 'template')
  router.patch('/weekly-schedule/entries/:id', (req, res) => {
    const id = Number(req.params.id);
    const existingRow = db
      .prepare('SELECT * FROM weekly_schedule_entries WHERE id = ? AND deleted_at IS NULL')
      .get(id) as Record<string, unknown> | undefined;
    if (!existingRow) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Bloco da semana não encontrado' } });
      return;
    }

    const schema = z.object({
      title: z.string().trim().min(1).max(120).optional(),
      block_type: BLOCK_TYPE_SCHEMA.optional(),
      day_of_week: z.number().int().min(1).max(7).optional(),
      start_time: z.string().regex(TIME_REGEX).optional(),
      end_time: z.string().regex(TIME_REGEX).optional(),
      subject_id: z.number().int().nullable().optional(),
      syllabus_key: z.string().max(160).nullable().optional(),
      color: z.string().regex(/^#[0-9A-Fa-f]{6}$/).optional(),
      notes: z.string().max(600).nullable().optional(),
      priority: PRIORITY_ENUM.optional(),
      status: ENTRY_STATUS_ENUM.optional(),
      scope: z.enum(['week', 'template']).default('week'),
    });

    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION', message: 'Dados inválidos' } });
      return;
    }
    const d = parsed.data;
    const nextStart = d.start_time ?? String(existingRow.start_time);
    const nextEnd = d.end_time ?? String(existingRow.end_time);
    if (parseTimeToMinutes(nextEnd) <= parseTimeToMinutes(nextStart)) {
      res.status(400).json({ error: { code: 'INVALID_TIME_RANGE', message: 'O horário de término deve ser maior que o de início.' } });
      return;
    }

    const nextDay = d.day_of_week ?? Number(existingRow.day_of_week);
    const weekStart = String(existingRow.week_start);
    const nextEntryDate = addDaysISO(weekStart, nextDay - 1);
    const nextTitle = d.title ?? String(existingRow.title);
    const nextType = d.block_type ?? String(existingRow.block_type);
    const nextSubId = d.subject_id !== undefined ? d.subject_id : (existingRow.subject_id !== null ? Number(existingRow.subject_id) : null);
    const nextSylKey = d.syllabus_key !== undefined ? d.syllabus_key : (existingRow.syllabus_key ? String(existingRow.syllabus_key) : null);
    const nextColor = d.color ?? String(existingRow.color);
    const nextNotes = d.notes !== undefined ? (d.notes?.trim() || null) : (existingRow.notes ? String(existingRow.notes) : null);
    const nextPriority = d.priority ?? String(existingRow.priority || 'normal');
    const nextStatus = d.status ?? String(existingRow.status || 'pending');
    const now = Date.now();

    const tx = db.transaction(() => {
      db.prepare(
        `UPDATE weekly_schedule_entries SET
          title = ?, block_type = ?, day_of_week = ?, entry_date = ?, start_time = ?, end_time = ?,
          subject_id = ?, syllabus_key = ?, color = ?, notes = ?, priority = ?, status = ?, updated_at = ?
         WHERE id = ?`
      ).run(
        nextTitle,
        nextType,
        nextDay,
        nextEntryDate,
        nextStart,
        nextEnd,
        nextSubId,
        nextSylKey,
        nextColor,
        nextNotes,
        nextPriority,
        nextStatus,
        now,
        id
      );

      if (d.scope === 'template' && existingRow.template_id) {
        const tplId = Number(existingRow.template_id);
        db.prepare(
          `UPDATE weekly_schedule_templates SET
            title = ?, block_type = ?, day_of_week = ?, start_time = ?, end_time = ?,
            subject_id = ?, syllabus_key = ?, color = ?, notes = ?, priority = ?, updated_at = ?
           WHERE id = ?`
        ).run(
          nextTitle,
          nextType,
          nextDay,
          nextStart,
          nextEnd,
          nextSubId,
          nextSylKey,
          nextColor,
          nextNotes,
          nextPriority,
          now,
          tplId
        );
      }
      logActivity(db, 'weekly_schedule_entry', id, 'update', `Bloco "${nextTitle}" ajustado`);
    });
    tx();

    const updated = db
      .prepare(
        `SELECT e.*, s.name as subject_name, s.color as subject_color
         FROM weekly_schedule_entries e LEFT JOIN subjects s ON s.id = e.subject_id
         WHERE e.id = ?`
      )
      .get(id) as Record<string, unknown>;
    res.json(hydrateEntry(updated));
  });

  // Feedback + automatic week-scoped rescheduling when missed ("Não consegui estudar")
  router.post('/weekly-schedule/entries/:id/feedback', (req, res) => {
    const id = Number(req.params.id);
    const row = db
      .prepare(
        `SELECT e.*, s.name as subject_name, s.color as subject_color
         FROM weekly_schedule_entries e LEFT JOIN subjects s ON s.id = e.subject_id
         WHERE e.id = ? AND e.deleted_at IS NULL`
      )
      .get(id) as Record<string, unknown> | undefined;
    if (!row) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Bloco não encontrado' } });
      return;
    }
    const entry = hydrateEntry(row);

    const schema = z.object({
      status: ENTRY_STATUS_ENUM,
      feedback_focus: z.number().int().min(1).max(5).nullable().optional(),
      feedback_fatigue: z.number().int().min(1).max(5).nullable().optional(),
      feedback_note: z.string().max(500).nullable().optional(),
      actual_minutes: z.number().int().min(0).max(1440).nullable().optional(),
      auto_reschedule: z.boolean().optional(),
      manual_target_day: z.number().int().min(1).max(7).optional(),
      manual_start_time: z.string().regex(TIME_REGEX).optional(),
      manual_end_time: z.string().regex(TIME_REGEX).optional(),
    });

    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION', message: 'Feedback inválido' } });
      return;
    }

    const d = parsed.data;
    const now = Date.now();
    const durMin = computeBlockDurationMinutes(entry.start_time, entry.end_time);
    const resolvedActual =
      d.actual_minutes !== undefined
        ? d.actual_minutes
        : d.status === 'done'
          ? durMin
          : d.status === 'missed'
            ? 0
            : entry.actual_minutes;

    let rescheduledEntry: WeeklyScheduleEntry | null = null;
    let rescheduleInfo: {
      targetDayOfWeek: number;
      targetDate: string;
      startTime: string;
      endTime: string;
      note: string;
    } | null = null;

    const tx = db.transaction(() => {
      let nextRescheduledToId = entry.rescheduled_to_entry_id;

      // If reverting a previously missed entry back to done/pending, clean up untouched clone if still pending
      if (d.status !== 'missed' && entry.rescheduled_to_entry_id) {
        const clone = db
          .prepare('SELECT id, status FROM weekly_schedule_entries WHERE id = ? AND deleted_at IS NULL')
          .get(entry.rescheduled_to_entry_id) as { id: number; status: string } | undefined;
        if (clone && clone.status === 'pending') {
          db.prepare('UPDATE weekly_schedule_entries SET deleted_at = ?, updated_at = ? WHERE id = ?').run(now, now, clone.id);
        }
        nextRescheduledToId = null;
      }

      if (d.status === 'missed' && d.auto_reschedule !== false) {
        const existingActiveClone = entry.rescheduled_to_entry_id
          ? (db
              .prepare('SELECT id FROM weekly_schedule_entries WHERE id = ? AND deleted_at IS NULL')
              .get(entry.rescheduled_to_entry_id) as { id: number } | undefined)
          : undefined;

        if (!existingActiveClone) {
          const weekEntries = getEntriesListForWeek(db, entry.week_start);

          let targetSlot =
            d.manual_target_day && d.manual_start_time && d.manual_end_time
              ? {
                  targetDayOfWeek: d.manual_target_day,
                  targetDate: addDaysISO(entry.week_start, d.manual_target_day - 1),
                  startTime: d.manual_start_time,
                  endTime: d.manual_end_time,
                  durationMinutes: computeBlockDurationMinutes(d.manual_start_time, d.manual_end_time),
                  note: `Reagendado manualmente nesta semana`,
                }
              : findNextAvailableSlotInWeek({
                  missedEntry: entry,
                  weekEntries,
                  weekStart: entry.week_start,
                });

          if (targetSlot) {
            const ins = db
              .prepare(
                `INSERT INTO weekly_schedule_entries (
                  week_start, entry_date, template_id, day_of_week, start_time, end_time,
                  title, block_type, subject_id, syllabus_key, color, notes, priority,
                  status, rescheduled_from_id, rescheduled_from_day, created_at, updated_at
                ) VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'high', 'pending', ?, ?, ?, ?)`
              )
              .run(
                entry.week_start,
                targetSlot.targetDate,
                targetSlot.targetDayOfWeek,
                targetSlot.startTime,
                targetSlot.endTime,
                entry.title,
                entry.block_type,
                entry.subject_id ?? null,
                entry.syllabus_key ?? null,
                entry.color,
                entry.notes ?? null,
                entry.id,
                entry.day_of_week,
                now,
                now
              );
            const cloneId = Number(ins.lastInsertRowid);
            nextRescheduledToId = cloneId;
            rescheduleInfo = targetSlot;
            const cloneRow = db
              .prepare(
                `SELECT e.*, s.name as subject_name, s.color as subject_color
                 FROM weekly_schedule_entries e LEFT JOIN subjects s ON s.id = e.subject_id
                 WHERE e.id = ?`
              )
              .get(cloneId) as Record<string, unknown>;
            rescheduledEntry = hydrateEntry(cloneRow);
          }
        }
      }

      db.prepare(
        `UPDATE weekly_schedule_entries SET
          status = ?,
          feedback_focus = ?,
          feedback_fatigue = ?,
          feedback_note = ?,
          actual_minutes = ?,
          rescheduled_to_entry_id = ?,
          updated_at = ?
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

      logActivity(
        db,
        'weekly_schedule_entry',
        entry.id,
        'update',
        rescheduleInfo
          ? `"${entry.title}" marcado como não estudado e reagendado para ${rescheduleInfo.targetDate} (${rescheduleInfo.startTime})`
          : `Feedback registrado em "${entry.title}" (${d.status})`
      );
    });
    tx();

    const updatedRow = db
      .prepare(
        `SELECT e.*, s.name as subject_name, s.color as subject_color
         FROM weekly_schedule_entries e LEFT JOIN subjects s ON s.id = e.subject_id
         WHERE e.id = ?`
      )
      .get(id) as Record<string, unknown>;

    res.json({
      entry: hydrateEntry(updatedRow),
      rescheduledEntry,
      rescheduleInfo,
    });
  });

  router.delete('/weekly-schedule/entries/:id', (req, res) => {
    const id = Number(req.params.id);
    const now = Date.now();
    db.prepare('UPDATE weekly_schedule_entries SET deleted_at = ?, updated_at = ? WHERE id = ?').run(now, now, id);
    logActivity(db, 'weekly_schedule_entry', id, 'delete', `Bloco semanal #${id} removido nesta semana`);
    res.json({ ok: true });
  });

  // Restore a specific week cleanly back to the fixed Semana Padrão (discarding temporary reschedules)
  router.post('/weekly-schedule/reset-week', (req, res) => {
    const weekRaw = String(req.body?.weekStart || '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(weekRaw)) {
      res.status(400).json({ error: { code: 'INVALID_WEEK', message: 'Semana inválida.' } });
      return;
    }
    const weekStart = getMondayOfWeekISO(weekRaw);
    const tx = db.transaction(() => {
      db.prepare('DELETE FROM weekly_schedule_entries WHERE week_start = ?').run(weekStart);
      logActivity(db, 'weekly_schedule', null, 'update', `Semana ${weekStart} restaurada para a Semana Padrão`);
    });
    tx();
    const { timeSlots, customBlockTypes } = getScheduleConfig(db);
    const { templates, entries } = ensureWeekMaterialized(db, weekStart);
    res.json({
      weekStart,
      weekEnd: addDaysISO(weekStart, 6),
      templates,
      entries,
      summary: summarizeWeeklySchedule(entries, weekStart, customBlockTypes),
      templateSummary: summarizeWeeklySchedule(
        templatesToComparableEntries(templates, weekStart),
        weekStart,
        customBlockTypes
      ),
      timeSlots,
      customBlockTypes,
    });
  });
}
