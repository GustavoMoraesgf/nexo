import { z } from 'zod';
import { computeStudyDay } from '../../rules.ts';
import { ALL_SYLLABUS_TOPICS } from '../../syllabusData.ts';
import { nextFrontCode, suggestFrontsBatch } from '../../studyFronts.ts';
import type {
  ExamBoard,
  StudyFrontRecord,
  StudyFrontsOverviewPayload,
  StudyFrontTopicItem,
  StudyFrontTopicStatus,
} from '../../types.ts';
import { computeBlockDurationMinutes, getMondayOfWeekISO } from '../../weeklySchedule.ts';
import { getSettingValue } from '../backup.ts';
import { logActivity } from '../schema.ts';
import type { AppRouterLike, BackendPlatform, DbLike } from '../types.ts';

const TOPIC_BY_KEY = new Map(ALL_SYLLABUS_TOPICS.map((t) => [t.key, t]));
const BOARD_ENUM = z.enum(['ENEM', 'UNIRV', 'UFG']);
const TOPIC_STATUS_ENUM = z.enum(['pendente', 'estudando', 'revisao', 'dominado']);

function hydrateFrontTopic(row: Record<string, unknown>): StudyFrontTopicItem {
  const sylKey = row.syllabus_key ? String(row.syllabus_key) : null;
  const syl = sylKey ? TOPIC_BY_KEY.get(sylKey) : undefined;
  const customTitle = row.custom_title ? String(row.custom_title) : null;
  return {
    id: Number(row.id),
    front_id: Number(row.front_id),
    syllabus_key: sylKey,
    custom_title: customTitle,
    title: customTitle || syl?.title || sylKey || 'Tópico da frente',
    board: syl?.board ?? null,
    discipline: syl?.discipline ?? null,
    macro_topic: syl?.macroTopic ?? null,
    incidence_label: syl?.incidenceLabel ?? null,
    percent: syl?.percent ?? null,
    status: (String(row.status || 'pendente') as StudyFrontTopicStatus),
    position: Number(row.position ?? 0),
    notes: row.notes ? String(row.notes) : null,
    studied_at: row.studied_at !== null && row.studied_at !== undefined ? Number(row.studied_at) : null,
    created_at: Number(row.created_at ?? 0),
    updated_at: Number(row.updated_at ?? 0),
  };
}

function buildFrontsOverview(db: DbLike): StudyFrontsOverviewPayload {
  const rolloverHour = getSettingValue<number>(db, 'rolloverHour', 5);
  const todayIso = computeStudyDay(Date.now(), rolloverHour);
  const currentWeekStart = getMondayOfWeekISO(todayIso);

  const frontRows = db
    .prepare(
      `SELECT f.*, s.name as subject_name, s.color as subject_color
       FROM study_fronts f
       LEFT JOIN subjects s ON s.id = f.subject_id
       WHERE f.deleted_at IS NULL
       ORDER BY COALESCE(s.position, 999) ASC, f.position ASC, f.id ASC`
    )
    .all() as Array<Record<string, unknown>>;

  const topicRows = db
    .prepare(
      `SELECT t.*
       FROM study_front_topics t
       JOIN study_fronts f ON f.id = t.front_id
       WHERE f.deleted_at IS NULL
       ORDER BY t.position ASC, t.id ASC`
    )
    .all() as Array<Record<string, unknown>>;

  const topicsByFront = new Map<number, StudyFrontTopicItem[]>();
  for (const row of topicRows) {
    const item = hydrateFrontTopic(row);
    const arr = topicsByFront.get(item.front_id) ?? [];
    arr.push(item);
    topicsByFront.set(item.front_id, arr);
  }

  // Weekly planned minutes per front_id from active standard templates
  const templateRows = db
    .prepare(
      `SELECT front_id, start_time, end_time
       FROM weekly_schedule_templates
       WHERE deleted_at IS NULL AND COALESCE(active, 1) = 1 AND front_id IS NOT NULL`
    )
    .all() as Array<{ front_id: number; start_time: string; end_time: string }>;

  const templateMinByFront = new Map<number, number>();
  for (const r of templateRows) {
    const fid = Number(r.front_id);
    const dur = computeBlockDurationMinutes(r.start_time, r.end_time);
    templateMinByFront.set(fid, (templateMinByFront.get(fid) ?? 0) + dur);
  }

  // Current week scheduled minutes per front_id
  const entryRows = db
    .prepare(
      `SELECT front_id, start_time, end_time, status
       FROM weekly_schedule_entries
       WHERE deleted_at IS NULL AND week_start = ? AND front_id IS NOT NULL AND status != 'missed'`
    )
    .all(currentWeekStart) as Array<{ front_id: number; start_time: string; end_time: string; status: string }>;

  const weekMinByFront = new Map<number, number>();
  for (const r of entryRows) {
    const fid = Number(r.front_id);
    const dur = computeBlockDurationMinutes(r.start_time, r.end_time);
    weekMinByFront.set(fid, (weekMinByFront.get(fid) ?? 0) + dur);
  }

  // Study sessions accumulated per syllabus_key (best effort tracking for front topics)
  const sessionBySylKey = new Map<string, number>();
  const sylRows = db
    .prepare(
      `SELECT syllabus_key, COALESCE(SUM(duration_sec), 0) as total_sec
       FROM study_sessions
       WHERE deleted_at IS NULL AND syllabus_key IS NOT NULL
       GROUP BY syllabus_key`
    )
    .all() as Array<{ syllabus_key: string; total_sec: number }>;
  for (const sr of sylRows) {
    sessionBySylKey.set(String(sr.syllabus_key), Math.round(Number(sr.total_sec || 0) / 60));
  }

  // Practice logs accumulated per syllabus_key (single grouped query, no extra N+1)
  const practiceBySylKey = new Map<string, { total: number; correct: number }>();
  const practiceSylRows = db
    .prepare(
      `SELECT syllabus_key, COALESCE(SUM(total), 0) as total_q, COALESCE(SUM(correct), 0) as correct_q
       FROM practice_log
       WHERE deleted_at IS NULL AND syllabus_key IS NOT NULL
       GROUP BY syllabus_key`
    )
    .all() as Array<{ syllabus_key: string; total_q: number; correct_q: number }>;
  for (const pr of practiceSylRows) {
    practiceBySylKey.set(String(pr.syllabus_key), {
      total: Math.max(0, Number(pr.total_q || 0)),
      correct: Math.max(0, Number(pr.correct_q || 0)),
    });
  }

  const bankBySylKey = new Map<
    string,
    { total: number; answered: number; correct: number; facil: number; media: number; dificil: number }
  >();
  const bankSylRows = db
    .prepare(
      `SELECT eq.syllabus_key,
              COUNT(*) as total_cnt,
              SUM(CASE WHEN eq.is_correct IS NOT NULL THEN 1 ELSE 0 END) as answered_cnt,
              SUM(CASE WHEN eq.is_correct = 1 THEN 1 ELSE 0 END) as correct_cnt,
              SUM(CASE WHEN eq.difficulty = 'facil' THEN 1 ELSE 0 END) as facil_cnt,
              SUM(CASE WHEN eq.difficulty = 'media' THEN 1 ELSE 0 END) as media_cnt,
              SUM(CASE WHEN eq.difficulty = 'dificil' THEN 1 ELSE 0 END) as dificil_cnt
       FROM exam_questions eq
       LEFT JOIN exams e ON e.id = eq.exam_id
       LEFT JOIN exam_sessions es ON es.id = e.session_id
       WHERE eq.deleted_at IS NULL AND eq.syllabus_key IS NOT NULL
         AND (eq.exam_id IS NULL OR (e.deleted_at IS NULL AND COALESCE(e.exam_board, 'ENEM') NOT IN ('UNIRV', 'UFG', 'FUVEST') AND COALESCE(es.kind, 'custom') NOT IN ('unirv_past', 'ufg_past', 'fuvest_past')))
       GROUP BY eq.syllabus_key`
    )
    .all() as Array<{
    syllabus_key: string;
    total_cnt: number;
    answered_cnt: number;
    correct_cnt: number;
    facil_cnt: number;
    media_cnt: number;
    dificil_cnt: number;
  }>;
  for (const br of bankSylRows) {
    bankBySylKey.set(String(br.syllabus_key), {
      total: Number(br.total_cnt || 0),
      answered: Number(br.answered_cnt || 0),
      correct: Number(br.correct_cnt || 0),
      facil: Number(br.facil_cnt || 0),
      media: Number(br.media_cnt || 0),
      dificil: Number(br.dificil_cnt || 0),
    });
  }

  const fronts: StudyFrontRecord[] = frontRows.map((row) => {
    const id = Number(row.id);
    const topics = topicsByFront.get(id) ?? [];
    const topicsCount = topics.length;
    const completedCount = topics.filter((t) => t.status === 'dominado').length;
    const studyingCount = topics.filter((t) => t.status === 'estudando' || t.status === 'revisao').length;
    const progressPct = topicsCount > 0 ? Math.round((completedCount / topicsCount) * 100) : 0;

    const seenSylKeys = new Set<string>();
    let studiedMinutes = 0;
    let questionsDoneTotal = 0;
    let questionsCorrectTotal = 0;
    let questionsBankCount = 0;
    let questionsBankAnswered = 0;
    let questionsBankCorrect = 0;
    let bankFacil = 0;
    let bankMedia = 0;
    let bankDificil = 0;
    for (const t of topics) {
      if (t.syllabus_key && !seenSylKeys.has(t.syllabus_key)) {
        seenSylKeys.add(t.syllabus_key);
        studiedMinutes += sessionBySylKey.get(t.syllabus_key) ?? 0;
        const pq = practiceBySylKey.get(t.syllabus_key);
        if (pq) {
          questionsDoneTotal += pq.total;
          questionsCorrectTotal += pq.correct;
        }
        const bq = bankBySylKey.get(t.syllabus_key);
        if (bq) {
          questionsBankCount += bq.total;
          questionsBankAnswered += bq.answered;
          questionsBankCorrect += bq.correct;
          bankFacil += bq.facil;
          bankMedia += bq.media;
          bankDificil += bq.dificil;
        }
      }
    }
    const questionsAccuracyPct =
      questionsDoneTotal > 0 ? Math.round((questionsCorrectTotal / questionsDoneTotal) * 100) : null;
    const questionsBankAccuracyPct =
      questionsBankAnswered > 0 ? Math.round((questionsBankCorrect / questionsBankAnswered) * 100) : null;

    const templateMin = templateMinByFront.get(id) ?? 0;
    const weekMin = weekMinByFront.get(id) ?? templateMin;

    return {
      id,
      subject_id: row.subject_id !== null && row.subject_id !== undefined ? Number(row.subject_id) : null,
      subject_name: row.subject_name ? String(row.subject_name) : null,
      subject_color: row.subject_color ? String(row.subject_color) : null,
      code: String(row.code ?? 'Frente A'),
      name: String(row.name ?? ''),
      board: (row.board ? String(row.board) : null) as ExamBoard | null,
      description: row.description ? String(row.description) : null,
      professor: row.professor ? String(row.professor) : null,
      material_name: row.material_name ? String(row.material_name) : null,
      color: String(row.color || row.subject_color || '#8B5CF6'),
      weekly_goal_minutes: Math.max(0, Number(row.weekly_goal_minutes ?? 180)),
      position: Number(row.position ?? 0),
      archived: Number(row.archived ?? 0),
      topics,
      topics_count: topicsCount,
      completed_topics_count: completedCount,
      studying_topics_count: studyingCount,
      progress_pct: progressPct,
      template_minutes_per_week: templateMin,
      scheduled_minutes_this_week: weekMin,
      studied_minutes_total: studiedMinutes,
      questions_done_total: questionsDoneTotal,
      questions_correct_total: questionsCorrectTotal,
      questions_accuracy_pct: questionsAccuracyPct,
      questions_bank_count: questionsBankCount,
      questions_bank_accuracy_pct: questionsBankAccuracyPct,
      questions_bank_difficulty: {
        facil: bankFacil,
        media: bankMedia,
        dificil: bankDificil,
      },
      created_at: Number(row.created_at ?? 0),
      updated_at: Number(row.updated_at ?? 0),
    };
  });

  const activeFrontsList = fronts.filter((f) => f.archived === 0);
  const subjectsWithFronts = new Set(
    activeFrontsList.map((f) => (f.subject_id ? String(f.subject_id) : f.subject_name || 'custom'))
  );
  const totalTopics = activeFrontsList.reduce((acc, f) => acc + f.topics_count, 0);
  const completedTopics = activeFrontsList.reduce((acc, f) => acc + f.completed_topics_count, 0);
  const avgProgressPct = totalTopics > 0 ? Math.round((completedTopics / totalTopics) * 100) : 0;
  const weeklyPlannedMinutes = activeFrontsList.reduce(
    (acc, f) => acc + Math.max(f.template_minutes_per_week, f.scheduled_minutes_this_week),
    0
  );

  return {
    fronts,
    summary: {
      totalFronts: fronts.length,
      activeFronts: activeFrontsList.length,
      subjectsWithFrontsCount: subjectsWithFronts.size,
      totalTopics,
      completedTopics,
      avgProgressPct,
      weeklyPlannedMinutes,
    },
  };
}

function hydrateSingleFront(db: DbLike, frontId: number): StudyFrontRecord | null {
  const overview = buildFrontsOverview(db);
  return overview.fronts.find((f) => f.id === frontId) ?? null;
}

export function registerStudyFrontsRoutes(
  router: AppRouterLike,
  db: DbLike,
  _platform: BackendPlatform
): void {
  router.get('/study-fronts', (_req, res) => {
    res.json(buildFrontsOverview(db));
  });

  // Preview system-generated fronts split by subject and edital
  router.post('/study-fronts/suggest', (req, res) => {
    const schema = z.object({
      board: BOARD_ENUM.default('ENEM'),
      requests: z
        .array(
          z.object({
            subjectId: z.number().int().nullable().optional(),
            subjectName: z.string().trim().min(1).max(80),
            subjectColor: z.string().regex(/^#[0-9A-Fa-f]{6}$/).nullable().optional(),
            areaHint: z.string().max(40).nullable().optional(),
            frontCount: z.number().int().min(1).max(6).default(3),
          })
        )
        .min(1)
        .max(20),
    });

    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION', message: 'Parâmetros inválidos para gerar sugestões.' } });
      return;
    }

    const groups = suggestFrontsBatch({
      board: parsed.data.board,
      requests: parsed.data.requests.map((r) => ({
        subjectId: r.subjectId ?? null,
        subjectName: r.subjectName,
        subjectColor: r.subjectColor ?? null,
        areaHint: r.areaHint ?? null,
        frontCount: r.frontCount,
      })),
    });
    res.json({ groups });
  });

  const topicInputSchema = z.object({
    syllabus_key: z.string().trim().max(160).nullable().optional(),
    custom_title: z.string().trim().max(180).nullable().optional(),
    status: TOPIC_STATUS_ENUM.optional().default('pendente'),
    notes: z.string().trim().max(500).nullable().optional(),
  });

  // Create single front manually
  router.post('/study-fronts', (req, res) => {
    const schema = z.object({
      subject_id: z.number().int().nullable().optional(),
      code: z.string().trim().max(40).optional(),
      name: z.string().trim().min(1, 'Informe o nome da frente').max(120),
      board: BOARD_ENUM.nullable().optional(),
      description: z.string().trim().max(500).nullable().optional(),
      professor: z.string().trim().max(80).nullable().optional(),
      material_name: z.string().trim().max(100).nullable().optional(),
      color: z.string().regex(/^#[0-9A-Fa-f]{6}$/).optional(),
      weekly_goal_minutes: z.number().int().min(0).max(3000).default(180),
      topics: z.array(topicInputSchema).max(200).optional().default([]),
    });

    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: { code: 'VALIDATION', message: parsed.error.issues[0]?.message || 'Dados da frente inválidos.' },
      });
      return;
    }

    const d = parsed.data;
    const now = Date.now();
    const existingRows = db
      .prepare('SELECT code, position FROM study_fronts WHERE deleted_at IS NULL AND COALESCE(subject_id, -1) = ?')
      .all(d.subject_id ?? -1) as Array<{ code: string; position: number }>;

    const code = d.code && d.code.length > 0 ? d.code : nextFrontCode(existingRows.map((r) => r.code));
    const maxPos = existingRows.reduce((m, r) => Math.max(m, Number(r.position || 0)), -1);

    let resolvedColor = d.color;
    if (!resolvedColor && d.subject_id) {
      const sub = db.prepare('SELECT color FROM subjects WHERE id = ?').get(d.subject_id) as { color: string } | undefined;
      if (sub?.color) resolvedColor = sub.color;
    }
    const finalColor = resolvedColor || '#8B5CF6';

    let createdId = 0;
    const tx = db.transaction(() => {
      const info = db
        .prepare(
          `INSERT INTO study_fronts (
            subject_id, code, name, board, description, professor, material_name,
            color, weekly_goal_minutes, position, archived, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`
        )
        .run(
          d.subject_id ?? null,
          code,
          d.name,
          d.board ?? null,
          d.description || null,
          d.professor || null,
          d.material_name || null,
          finalColor,
          d.weekly_goal_minutes,
          maxPos + 1,
          now,
          now
        );
      createdId = Number(info.lastInsertRowid);

      const insTopic = db.prepare(
        `INSERT INTO study_front_topics (
          front_id, syllabus_key, custom_title, status, position, notes, studied_at, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      d.topics.forEach((t, idx) => {
        const sylKey = t.syllabus_key || null;
        const customTitle = t.custom_title || null;
        if (!sylKey && !customTitle) return;
        insTopic.run(
          createdId,
          sylKey,
          customTitle,
          t.status || 'pendente',
          idx,
          t.notes || null,
          t.status === 'dominado' ? now : null,
          now,
          now
        );
      });

      logActivity(db, 'study_front', createdId, 'create', `Frente "${code} — ${d.name}" criada`);
    });
    tx();

    res.status(201).json(hydrateSingleFront(db, createdId));
  });

  // Batch create fronts (used when confirming system-suggested fronts)
  router.post('/study-fronts/batch-create', (req, res) => {
    const itemSchema = z.object({
      subject_id: z.number().int().nullable().optional(),
      code: z.string().trim().min(1).max(40),
      name: z.string().trim().min(1).max(120),
      board: BOARD_ENUM.nullable().optional(),
      description: z.string().trim().max(500).nullable().optional(),
      professor: z.string().trim().max(80).nullable().optional(),
      material_name: z.string().trim().max(100).nullable().optional(),
      color: z.string().regex(/^#[0-9A-Fa-f]{6}$/).default('#8B5CF6'),
      weekly_goal_minutes: z.number().int().min(0).max(3000).default(120),
      topics: z.array(topicInputSchema).max(200).optional().default([]),
    });
    const schema = z.object({
      fronts: z.array(itemSchema).min(1).max(60),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION', message: 'Pacote de frentes inválido.' } });
      return;
    }

    const now = Date.now();
    const createdIds: number[] = [];

    const tx = db.transaction(() => {
      const insFront = db.prepare(
        `INSERT INTO study_fronts (
          subject_id, code, name, board, description, professor, material_name,
          color, weekly_goal_minutes, position, archived, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`
      );
      const insTopic = db.prepare(
        `INSERT INTO study_front_topics (
          front_id, syllabus_key, custom_title, status, position, notes, studied_at, created_at, updated_at
        ) VALUES (?, ?, ?, 'pendente', ?, NULL, NULL, ?, ?)`
      );

      parsed.data.fronts.forEach((f, fIdx) => {
        const info = insFront.run(
          f.subject_id ?? null,
          f.code,
          f.name,
          f.board ?? null,
          f.description || null,
          f.professor || null,
          f.material_name || null,
          f.color,
          f.weekly_goal_minutes,
          fIdx,
          now,
          now
        );
        const fid = Number(info.lastInsertRowid);
        createdIds.push(fid);
        f.topics.forEach((t, tIdx) => {
          const sylKey = t.syllabus_key || null;
          const customTitle = t.custom_title || null;
          if (!sylKey && !customTitle) return;
          insTopic.run(fid, sylKey, customTitle, tIdx, now, now);
        });
      });

      logActivity(db, 'study_front', null, 'create', `${createdIds.length} frente(s) adicionada(s) pelo gerador de edital`);
    });
    tx();

    res.status(201).json({
      ok: true,
      createdCount: createdIds.length,
      overview: buildFrontsOverview(db),
    });
  });

  // Update a front (and optionally sync topics list)
  router.patch('/study-fronts/:id', (req, res) => {
    const id = Number(req.params.id);
    const existing = db
      .prepare('SELECT * FROM study_fronts WHERE id = ? AND deleted_at IS NULL')
      .get(id) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Frente não encontrada.' } });
      return;
    }

    const schema = z.object({
      subject_id: z.number().int().nullable().optional(),
      code: z.string().trim().min(1).max(40).optional(),
      name: z.string().trim().min(1).max(120).optional(),
      board: BOARD_ENUM.nullable().optional(),
      description: z.string().trim().max(500).nullable().optional(),
      professor: z.string().trim().max(80).nullable().optional(),
      material_name: z.string().trim().max(100).nullable().optional(),
      color: z.string().regex(/^#[0-9A-Fa-f]{6}$/).optional(),
      weekly_goal_minutes: z.number().int().min(0).max(3000).optional(),
      archived: z.number().int().min(0).max(1).optional(),
      position: z.number().int().min(0).optional(),
      topics: z.array(topicInputSchema).max(200).optional(),
    });

    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION', message: 'Dados inválidos para atualizar frente.' } });
      return;
    }
    const d = parsed.data;
    const now = Date.now();

    const tx = db.transaction(() => {
      db.prepare(
        `UPDATE study_fronts SET
          subject_id = ?, code = ?, name = ?, board = ?, description = ?,
          professor = ?, material_name = ?, color = ?, weekly_goal_minutes = ?,
          archived = ?, position = ?, updated_at = ?
         WHERE id = ?`
      ).run(
        d.subject_id !== undefined ? d.subject_id : (existing.subject_id !== null ? Number(existing.subject_id) : null),
        d.code ?? String(existing.code),
        d.name ?? String(existing.name),
        d.board !== undefined ? d.board : (existing.board ? String(existing.board) : null),
        d.description !== undefined ? d.description : (existing.description ? String(existing.description) : null),
        d.professor !== undefined ? d.professor : (existing.professor ? String(existing.professor) : null),
        d.material_name !== undefined ? d.material_name : (existing.material_name ? String(existing.material_name) : null),
        d.color ?? String(existing.color || '#8B5CF6'),
        d.weekly_goal_minutes ?? Number(existing.weekly_goal_minutes ?? 180),
        d.archived ?? Number(existing.archived ?? 0),
        d.position ?? Number(existing.position ?? 0),
        now,
        id
      );

      if (d.topics) {
        const existingTopics = db
          .prepare('SELECT syllabus_key, status, notes, studied_at FROM study_front_topics WHERE front_id = ?')
          .all(id) as Array<{ syllabus_key: string | null; status: string; notes: string | null; studied_at: number | null }>;
        const preservedByKey = new Map(
          existingTopics.filter((et) => et.syllabus_key).map((et) => [String(et.syllabus_key), et])
        );

        db.prepare('DELETE FROM study_front_topics WHERE front_id = ?').run(id);
        const insTopic = db.prepare(
          `INSERT INTO study_front_topics (
            front_id, syllabus_key, custom_title, status, position, notes, studied_at, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        );
        d.topics.forEach((t, idx) => {
          const sylKey = t.syllabus_key || null;
          const customTitle = t.custom_title || null;
          if (!sylKey && !customTitle) return;
          const prev = sylKey ? preservedByKey.get(sylKey) : undefined;
          const status = t.status || prev?.status || 'pendente';
          insTopic.run(
            id,
            sylKey,
            customTitle,
            status,
            idx,
            t.notes !== undefined ? t.notes : prev?.notes || null,
            prev?.studied_at ?? (status === 'dominado' ? now : null),
            now,
            now
          );
        });
      }

      logActivity(db, 'study_front', id, 'update', `Frente "${d.code ?? existing.code} — ${d.name ?? existing.name}" atualizada`);
    });
    tx();

    res.json(hydrateSingleFront(db, id));
  });

  router.delete('/study-fronts/:id', (req, res) => {
    const id = Number(req.params.id);
    const now = Date.now();
    const tx = db.transaction(() => {
      db.prepare('UPDATE study_fronts SET deleted_at = ?, updated_at = ? WHERE id = ?').run(now, now, id);
      db.prepare('UPDATE weekly_schedule_templates SET front_id = NULL WHERE front_id = ?').run(id);
      db.prepare('UPDATE weekly_schedule_entries SET front_id = NULL WHERE front_id = ?').run(id);
      logActivity(db, 'study_front', id, 'delete', `Frente #${id} removida`);
    });
    tx();
    res.json({ ok: true });
  });

  // Add syllabus topics or custom topics to an existing front
  router.post('/study-fronts/:id/topics', (req, res) => {
    const frontId = Number(req.params.id);
    const existing = db
      .prepare('SELECT id FROM study_fronts WHERE id = ? AND deleted_at IS NULL')
      .get(frontId) as { id: number } | undefined;
    if (!existing) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Frente não encontrada.' } });
      return;
    }

    const schema = z.object({
      syllabusKeys: z.array(z.string().trim().min(1).max(160)).max(200).optional().default([]),
      customTitle: z.string().trim().max(180).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION', message: 'Tópicos inválidos.' } });
      return;
    }

    const now = Date.now();
    const existingRows = db
      .prepare('SELECT syllabus_key, position FROM study_front_topics WHERE front_id = ?')
      .all(frontId) as Array<{ syllabus_key: string | null; position: number }>;
    const existingKeys = new Set(existingRows.map((r) => r.syllabus_key).filter(Boolean));
    let nextPos = existingRows.reduce((m, r) => Math.max(m, Number(r.position || 0)), -1) + 1;

    const tx = db.transaction(() => {
      const ins = db.prepare(
        `INSERT INTO study_front_topics (
          front_id, syllabus_key, custom_title, status, position, notes, studied_at, created_at, updated_at
        ) VALUES (?, ?, ?, 'pendente', ?, NULL, NULL, ?, ?)`
      );
      for (const key of parsed.data.syllabusKeys) {
        if (existingKeys.has(key)) continue;
        existingKeys.add(key);
        ins.run(frontId, key, null, nextPos++, now, now);
      }
      if (parsed.data.customTitle && parsed.data.customTitle.trim()) {
        ins.run(frontId, null, parsed.data.customTitle.trim(), nextPos++, now, now);
      }
      db.prepare('UPDATE study_fronts SET updated_at = ? WHERE id = ?').run(now, frontId);
    });
    tx();

    res.status(201).json(hydrateSingleFront(db, frontId));
  });

  // Update individual topic status or notes inside a front
  router.patch('/study-fronts/:id/topics/:topicId', (req, res) => {
    const frontId = Number(req.params.id);
    const topicId = Number(req.params.topicId);
    const existing = db
      .prepare('SELECT * FROM study_front_topics WHERE id = ? AND front_id = ?')
      .get(topicId, frontId) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Tópico não encontrado nesta frente.' } });
      return;
    }

    const schema = z.object({
      status: TOPIC_STATUS_ENUM.optional(),
      notes: z.string().trim().max(500).nullable().optional(),
      custom_title: z.string().trim().min(1).max(180).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION', message: 'Dados inválidos.' } });
      return;
    }

    const d = parsed.data;
    const now = Date.now();
    const nextStatus = d.status ?? (String(existing.status || 'pendente') as StudyFrontTopicStatus);
    const nextStudiedAt =
      nextStatus === 'dominado' || nextStatus === 'estudando' || nextStatus === 'revisao'
        ? (existing.studied_at ? Number(existing.studied_at) : now)
        : null;

    db.prepare(
      `UPDATE study_front_topics
       SET status = ?, notes = ?, custom_title = ?, studied_at = ?, updated_at = ?
       WHERE id = ? AND front_id = ?`
    ).run(
      nextStatus,
      d.notes !== undefined ? d.notes : (existing.notes ? String(existing.notes) : null),
      d.custom_title !== undefined ? d.custom_title : (existing.custom_title ? String(existing.custom_title) : null),
      nextStudiedAt,
      now,
      topicId,
      frontId
    );
    db.prepare('UPDATE study_fronts SET updated_at = ? WHERE id = ?').run(now, frontId);

    res.json(hydrateSingleFront(db, frontId));
  });

  router.delete('/study-fronts/:id/topics/:topicId', (req, res) => {
    const frontId = Number(req.params.id);
    const topicId = Number(req.params.topicId);
    const now = Date.now();
    db.prepare('DELETE FROM study_front_topics WHERE id = ? AND front_id = ?').run(topicId, frontId);
    db.prepare('UPDATE study_fronts SET updated_at = ? WHERE id = ?').run(now, frontId);
    res.json(hydrateSingleFront(db, frontId));
  });
}
