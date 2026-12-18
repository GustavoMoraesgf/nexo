import { z } from 'zod';
import { computeContentSrsNext } from '../../contentSrs.ts';
import { DEFAULT_EASE_FACTOR } from '../../srs.ts';
import { computeTopicMastery, rankCoolingTopics } from '../../mastery.ts';
import { addDaysISO, computeStudyDay } from '../../rules.ts';
import { ALL_SYLLABUS_TOPICS } from '../../syllabusData.ts';
import type {
  ContentFeeling,
  ErrorNote,
  Flashcard,
  MasteryMode,
  PracticeLog,
  PracticeSource,
  PracticeSummary,
  StudySession,
  SyllabusProgressRecord,
  TopicDetailPayload,
  TopicMasteryResult,
} from '../../types.ts';
import { getSettingValue } from '../backup.ts';
import { logActivity } from '../schema.ts';
import type { AppRouterLike, BackendPlatform, DbLike } from '../types.ts';
import { hydrateQuestionRow } from './questionBankRoutes.ts';

const TOPIC_BY_KEY = new Map(ALL_SYLLABUS_TOPICS.map((t) => [t.key, t]));

function computePracticeSummary(rows: PracticeLog[]): PracticeSummary {
  let totalQuestions = 0;
  let totalCorrect = 0;
  let totalBlank = 0;
  let totalTimeSec = 0;

  const sourceAcc = new Map<PracticeSource, { entries: number; total: number; correct: number }>();
  const dayAcc = new Map<string, { total: number; correct: number }>();

  for (const r of rows) {
    const t = Math.max(0, Number(r.total || 0));
    const c = Math.max(0, Math.min(t, Number(r.correct || 0)));
    const b = Math.max(0, Math.min(t - c, Number(r.blank || 0)));
    totalQuestions += t;
    totalCorrect += c;
    totalBlank += b;
    if (typeof r.time_sec === 'number' && r.time_sec > 0) {
      totalTimeSec += r.time_sec;
    }

    const src = (r.source || 'lista') as PracticeSource;
    const prevS = sourceAcc.get(src) ?? { entries: 0, total: 0, correct: 0 };
    prevS.entries += 1;
    prevS.total += t;
    prevS.correct += c;
    sourceAcc.set(src, prevS);

    const prevD = dayAcc.get(r.date) ?? { total: 0, correct: 0 };
    prevD.total += t;
    prevD.correct += c;
    dayAcc.set(r.date, prevD);
  }

  const bySource = Array.from(sourceAcc.entries()).map(([source, v]) => ({
    source,
    entries: v.entries,
    total: v.total,
    correct: v.correct,
    accuracyPct: v.total > 0 ? Math.round((v.correct / v.total) * 100) : null,
  }));

  const dailySeries = Array.from(dayAcc.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, v]) => ({
      date,
      total: v.total,
      correct: v.correct,
      accuracyPct: v.total > 0 ? Math.round((v.correct / v.total) * 100) : null,
    }));

  return {
    totalQuestions,
    totalCorrect,
    totalBlank,
    accuracyPct: totalQuestions > 0 ? Math.round((totalCorrect / totalQuestions) * 100) : null,
    totalTimeSec,
    entriesCount: rows.length,
    bySource,
    dailySeries,
  };
}

function hydratePracticeRow(row: Record<string, unknown>): PracticeLog {
  const key = typeof row.syllabus_key === 'string' ? row.syllabus_key : null;
  const topic = key ? TOPIC_BY_KEY.get(key) : undefined;
  return {
    id: Number(row.id),
    date: String(row.date),
    syllabus_key: key,
    subject_id: row.subject_id !== null && row.subject_id !== undefined ? Number(row.subject_id) : null,
    subject_name: typeof row.subject_name === 'string' ? row.subject_name : null,
    subject_color: typeof row.subject_color === 'string' ? row.subject_color : null,
    topic_title: topic?.title ?? null,
    area: typeof row.area === 'string' ? row.area : topic?.area ?? null,
    board: typeof row.board === 'string' ? row.board : topic?.board ?? null,
    source: (typeof row.source === 'string' ? row.source : 'lista') as PracticeSource,
    source_label: typeof row.source_label === 'string' ? row.source_label : null,
    total: Number(row.total ?? 0),
    correct: Number(row.correct ?? 0),
    blank: Number(row.blank ?? 0),
    time_sec: row.time_sec !== null && row.time_sec !== undefined ? Number(row.time_sec) : null,
    perceived_difficulty:
      row.perceived_difficulty !== null && row.perceived_difficulty !== undefined
        ? Number(row.perceived_difficulty)
        : null,
    note: typeof row.note === 'string' ? row.note : null,
    deleted_at: row.deleted_at !== null && row.deleted_at !== undefined ? Number(row.deleted_at) : null,
    created_at: Number(row.created_at ?? 0),
    updated_at: Number(row.updated_at ?? 0),
  };
}

export function registerPracticeRoutes(router: AppRouterLike, db: DbLike, _platform: BackendPlatform) {
  function getRollover(): number {
    return getSettingValue<number>(db, 'rolloverHour', 5);
  }

  function getMasteryMode(): MasteryMode {
    const raw = getSettingValue<string>(db, 'masteryMode', 'automatico');
    return raw === 'manual' ? 'manual' : 'automatico';
  }

  // List outside-exam practice logs
  router.get('/practice', (req, res) => {
    const from = req.query.from ? String(req.query.from) : null;
    const to = req.query.to ? String(req.query.to) : null;
    const syllabusKey = req.query.syllabus_key ? String(req.query.syllabus_key) : null;
    const subjectId = req.query.subject_id ? Number(req.query.subject_id) : null;
    const source = req.query.source ? String(req.query.source) : null;

    let sql = `SELECT pl.*, s.name as subject_name, s.color as subject_color
               FROM practice_log pl
               LEFT JOIN subjects s ON s.id = pl.subject_id
               WHERE pl.deleted_at IS NULL`;
    const params: unknown[] = [];

    if (from && to) {
      sql += ' AND pl.date BETWEEN ? AND ?';
      params.push(from, to);
    } else if (from) {
      sql += ' AND pl.date >= ?';
      params.push(from);
    } else if (to) {
      sql += ' AND pl.date <= ?';
      params.push(to);
    }
    if (syllabusKey) {
      sql += ' AND pl.syllabus_key = ?';
      params.push(syllabusKey);
    }
    if (subjectId) {
      sql += ' AND pl.subject_id = ?';
      params.push(subjectId);
    }
    if (source) {
      sql += ' AND pl.source = ?';
      params.push(source);
    }

    sql += ' ORDER BY pl.date DESC, pl.created_at DESC';
    const rows = db.prepare(sql).all(...params) as Array<Record<string, unknown>>;
    res.json(rows.map(hydratePracticeRow));
  });

  // Aggregated summary (explicitly outside-exam practice only; never double-counts exams)
  router.get('/practice/summary', (req, res) => {
    const from = req.query.from ? String(req.query.from) : null;
    const to = req.query.to ? String(req.query.to) : null;
    const syllabusKey = req.query.syllabus_key ? String(req.query.syllabus_key) : null;

    let sql = `SELECT pl.*, s.name as subject_name, s.color as subject_color
               FROM practice_log pl
               LEFT JOIN subjects s ON s.id = pl.subject_id
               WHERE pl.deleted_at IS NULL`;
    const params: unknown[] = [];

    if (from && to) {
      sql += ' AND pl.date BETWEEN ? AND ?';
      params.push(from, to);
    } else if (from) {
      sql += ' AND pl.date >= ?';
      params.push(from);
    } else if (to) {
      sql += ' AND pl.date <= ?';
      params.push(to);
    }
    if (syllabusKey) {
      sql += ' AND pl.syllabus_key = ?';
      params.push(syllabusKey);
    }

    sql += ' ORDER BY pl.date ASC, pl.id ASC';
    const rows = (db.prepare(sql).all(...params) as Array<Record<string, unknown>>).map(hydratePracticeRow);
    res.json(computePracticeSummary(rows));
  });

  // Create practice log entry
  router.post('/practice', (req, res) => {
    const schema = z.object({
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      syllabus_key: z.string().max(120).nullable().optional(),
      subject_id: z.number().int().nullable().optional(),
      area: z.string().max(40).nullable().optional(),
      board: z.string().max(20).nullable().optional(),
      source: z.enum(['lista', 'livro', 'plataforma', 'outro']).default('lista'),
      source_label: z.string().max(160).nullable().optional(),
      total: z.number().int().min(1).max(1000),
      correct: z.number().int().min(0).max(1000),
      blank: z.number().int().min(0).max(1000).default(0),
      time_sec: z.number().int().min(0).max(86400).nullable().optional(),
      perceived_difficulty: z.number().int().min(1).max(5).nullable().optional(),
      note: z.string().max(500).nullable().optional(),
      create_errors: z.boolean().optional().default(false),
      schedule_review: z.boolean().optional().default(false),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION', message: 'Dados inválidos para registro de questões.' } });
      return;
    }

    const d = parsed.data;
    if (d.correct > d.total) {
      res.status(400).json({ error: { code: 'VALIDATION', message: 'Acertos não podem exceder o total de questões.' } });
      return;
    }
    if (d.correct + d.blank > d.total) {
      res.status(400).json({ error: { code: 'VALIDATION', message: 'A soma de acertos e em branco não pode exceder o total.' } });
      return;
    }

    const now = Date.now();
    const date = d.date ?? computeStudyDay(now, getRollover());
    const syllabusKey = d.syllabus_key ? d.syllabus_key.trim() || null : null;
    const topicMeta = syllabusKey ? TOPIC_BY_KEY.get(syllabusKey) : undefined;
    const area = d.area?.trim() || topicMeta?.area || null;
    const board = d.board?.trim() || topicMeta?.board || null;
    const sourceLabel = d.source_label?.trim() || (topicMeta ? topicMeta.title.slice(0, 80) : null);

    const wrongCount = Math.max(0, d.total - d.correct - d.blank);
    const errorsToCreate = d.create_errors ? Math.min(10, wrongCount) : 0;
    const accuracyRatioPct = (d.correct / d.total) * 100;
    const shouldScheduleReview = Boolean(d.schedule_review && syllabusKey && accuracyRatioPct < 70);

    let practiceId = 0;
    let errorsCreated = 0;
    let reviewAction: 'created' | 'logged' | null = null;
    let reviewNextDate: string | null = null;

    db.transaction(() => {
      const info = db
        .prepare(
          `INSERT INTO practice_log
           (date, syllabus_key, subject_id, area, board, source, source_label, total, correct, blank, time_sec, perceived_difficulty, note, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          date,
          syllabusKey,
          d.subject_id ?? null,
          area,
          board,
          d.source,
          sourceLabel,
          d.total,
          d.correct,
          d.blank,
          d.time_sec ?? null,
          d.perceived_difficulty ?? null,
          d.note?.trim() || null,
          now,
          now
        );

      practiceId = Number(info.lastInsertRowid);
      const labelForLog = topicMeta?.title ?? sourceLabel ?? `${d.total} questões`;
      logActivity(db, 'practice_log', practiceId, 'create', `Prática registrada: ${d.correct}/${d.total} em ${labelForLog}`);

      if (errorsToCreate > 0) {
        const subjectRow = d.subject_id
          ? (db.prepare('SELECT id, name, area FROM subjects WHERE id = ?').get(d.subject_id) as
              | { id: number; name: string; area: string }
              | undefined)
          : undefined;
        const resolvedErrorArea =
          area ||
          (subjectRow?.area && subjectRow.area !== 'OUTRA' ? subjectRow.area : null) ||
          'MT';
        const resolvedErrorBoard = board || 'ENEM';
        const resolvedErrorTopic = topicMeta?.title || sourceLabel || subjectRow?.name || 'Questões avulsas';
        const nextErrorReviewDate = addDaysISO(date, 1);
        const insertErrStmt = db.prepare(
          `INSERT INTO errors (
            origin, exam_id, board, area, subject_id, topic, question_number, syllabus_key,
            reason, question_note, error_date, resolved, triage_status, is_careless_easy,
            reviewed, next_review_date, review_interval_days, created_at, updated_at
          ) VALUES ('questões', NULL, ?, ?, ?, ?, NULL, ?, 'lacuna', ?, ?, 0, 'pending', 0, 0, ?, 1, ?, ?)`
        );
        for (let i = 0; i < errorsToCreate; i += 1) {
          insertErrStmt.run(
            resolvedErrorBoard,
            resolvedErrorArea,
            d.subject_id ?? null,
            resolvedErrorTopic,
            syllabusKey,
            d.note?.trim() || null,
            date,
            nextErrorReviewDate,
            now,
            now
          );
        }
        errorsCreated = errorsToCreate;
        logActivity(
          db,
          'error',
          null,
          'create',
          `${errorsCreated} erro(s) criado(s) a partir de questões em "${resolvedErrorTopic}"`
        );
      }

      if (shouldScheduleReview && syllabusKey) {
        const feeling: ContentFeeling =
          d.perceived_difficulty === 5
            ? 'muito_dificil'
            : d.perceived_difficulty === 4
              ? 'dificil'
              : d.perceived_difficulty === 2
                ? 'facil'
                : d.perceived_difficulty === 1
                  ? 'dominado'
                  : d.perceived_difficulty === 3
                    ? 'bom'
                    : accuracyRatioPct < 50
                      ? 'dificil'
                      : 'bom';

        const existingReview = db
          .prepare(
            `SELECT * FROM content_reviews
             WHERE syllabus_key = ? AND deleted_at IS NULL
             ORDER BY CASE status WHEN 'ativo' THEN 0 WHEN 'pausado' THEN 1 ELSE 2 END, id DESC
             LIMIT 1`
          )
          .get(syllabusKey) as Record<string, unknown> | undefined;

        const reviewNote = d.note?.trim() || null;

        if (existingReview) {
          const revId = Number(existingReview.id);
          const easeBefore = Number(existingReview.ease_factor ?? DEFAULT_EASE_FACTOR);
          const diffBefore = Number(existingReview.difficulty_score ?? 5);
          const stabBefore = Number(existingReview.stability_days ?? 1);
          const intervalBefore = Number(existingReview.interval_days ?? 1);
          const repsBefore = Number(existingReview.repetitions ?? 0);
          const lapsesBefore = Number(existingReview.lapses ?? 0);

          const calc = computeContentSrsNext({
            totalQuestions: d.total,
            correctQuestions: d.correct,
            feeling,
            todayIso: date,
            editalPercent: topicMeta?.percent ?? null,
            state: {
              easeFactor: easeBefore,
              difficultyScore: diffBefore,
              stabilityDays: stabBefore,
              intervalDays: intervalBefore,
              repetitions: repsBefore,
              lapses: lapsesBefore,
            },
          });

          db.prepare(
            `UPDATE content_reviews
             SET last_total_questions = ?, last_correct_questions = ?, last_wrong_questions = ?,
                 last_accuracy_pct = ?, last_feeling = ?, notes = COALESCE(?, notes),
                 ease_factor = ?, difficulty_score = ?, stability_days = ?, interval_days = ?,
                 repetitions = ?, lapses = ?, last_reviewed_date = ?, next_review_date = ?,
                 last_algorithm_reason = ?, status = 'ativo', updated_at = ?
             WHERE id = ?`
          ).run(
            d.total,
            d.correct,
            calc.wrongQuestions,
            calc.accuracyPct,
            feeling,
            reviewNote,
            calc.easeFactor,
            calc.difficultyScore,
            calc.stabilityDays,
            calc.intervalDays,
            calc.repetitions,
            calc.lapses,
            date,
            calc.nextReviewDate,
            calc.algorithmReason,
            now,
            revId
          );

          db.prepare(
            `INSERT INTO content_review_logs (
              content_review_id, reviewed_date, reviewed_at,
              total_questions, correct_questions, wrong_questions, accuracy_pct, feeling, note,
              ease_before, ease_after, stability_before, stability_after, interval_before, interval_after,
              next_review_date, algorithm_reason
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          ).run(
            revId,
            date,
            now,
            d.total,
            d.correct,
            calc.wrongQuestions,
            calc.accuracyPct,
            feeling,
            reviewNote,
            easeBefore,
            calc.easeFactor,
            stabBefore,
            calc.stabilityDays,
            intervalBefore,
            calc.intervalDays,
            calc.nextReviewDate,
            calc.algorithmReason
          );

          reviewAction = 'logged';
          reviewNextDate = calc.nextReviewDate;
          logActivity(
            db,
            'content_review',
            revId,
            'update',
            `Revisão de "${String(existingReview.title)}" atualizada via prática (${d.correct}/${d.total})`
          );
        } else {
          const calc = computeContentSrsNext({
            totalQuestions: d.total,
            correctQuestions: d.correct,
            feeling,
            todayIso: date,
            editalPercent: topicMeta?.percent ?? null,
            state: null,
          });
          const finalTitle = topicMeta?.title || sourceLabel || syllabusKey;

          const revInfo = db
            .prepare(
              `INSERT INTO content_reviews (
                title, subject_id, syllabus_key, board, area,
                last_total_questions, last_correct_questions, last_wrong_questions, last_accuracy_pct, last_feeling, notes,
                ease_factor, difficulty_score, stability_days, interval_days, repetitions, lapses,
                last_reviewed_date, next_review_date, sync_schedule, linked_schedule_entry_id, status, last_algorithm_reason,
                created_at, updated_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, NULL, 'ativo', ?, ?, ?)`
            )
            .run(
              finalTitle,
              d.subject_id ?? null,
              syllabusKey,
              board,
              area,
              d.total,
              d.correct,
              calc.wrongQuestions,
              calc.accuracyPct,
              feeling,
              reviewNote,
              calc.easeFactor,
              calc.difficultyScore,
              calc.stabilityDays,
              calc.intervalDays,
              calc.repetitions,
              calc.lapses,
              date,
              calc.nextReviewDate,
              calc.algorithmReason,
              now,
              now
            );

          const revId = Number(revInfo.lastInsertRowid);
          db.prepare(
            `INSERT INTO content_review_logs (
              content_review_id, reviewed_date, reviewed_at,
              total_questions, correct_questions, wrong_questions, accuracy_pct, feeling, note,
              ease_before, ease_after, stability_before, stability_after, interval_before, interval_after,
              next_review_date, algorithm_reason
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          ).run(
            revId,
            date,
            now,
            d.total,
            d.correct,
            calc.wrongQuestions,
            calc.accuracyPct,
            feeling,
            reviewNote,
            DEFAULT_EASE_FACTOR,
            calc.easeFactor,
            0,
            calc.stabilityDays,
            0,
            calc.intervalDays,
            calc.nextReviewDate,
            calc.algorithmReason
          );

          reviewAction = 'created';
          reviewNextDate = calc.nextReviewDate;
          logActivity(
            db,
            'content_review',
            revId,
            'create',
            `Revisão de conteúdo "${finalTitle}" agendada para ${calc.nextReviewDate} (${d.correct}/${d.total})`
          );
        }
      }
    })();

    const created = db
      .prepare(
        `SELECT pl.*, s.name as subject_name, s.color as subject_color
         FROM practice_log pl
         LEFT JOIN subjects s ON s.id = pl.subject_id
         WHERE pl.id = ?`
      )
      .get(practiceId) as Record<string, unknown>;
    res.status(201).json({
      ...hydratePracticeRow(created),
      errors_created: errorsCreated,
      review_action: reviewAction,
      review_next_date: reviewNextDate,
    });
  });

  // Update practice log entry
  router.patch('/practice/:id', (req, res) => {
    const id = Number(req.params.id);
    const existing = db
      .prepare('SELECT * FROM practice_log WHERE id = ? AND deleted_at IS NULL')
      .get(id) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Registro de prática não encontrado.' } });
      return;
    }

    const schema = z.object({
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      syllabus_key: z.string().max(120).nullable().optional(),
      subject_id: z.number().int().nullable().optional(),
      area: z.string().max(40).nullable().optional(),
      board: z.string().max(20).nullable().optional(),
      source: z.enum(['lista', 'livro', 'plataforma', 'outro']).optional(),
      source_label: z.string().max(160).nullable().optional(),
      total: z.number().int().min(1).max(1000).optional(),
      correct: z.number().int().min(0).max(1000).optional(),
      blank: z.number().int().min(0).max(1000).optional(),
      time_sec: z.number().int().min(0).max(86400).nullable().optional(),
      perceived_difficulty: z.number().int().min(1).max(5).nullable().optional(),
      note: z.string().max(500).nullable().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION', message: 'Dados inválidos para atualizar prática.' } });
      return;
    }

    const d = parsed.data;
    const total = d.total ?? Number(existing.total);
    const correct = d.correct ?? Number(existing.correct);
    const blank = d.blank ?? Number(existing.blank ?? 0);
    if (correct > total || correct + blank > total) {
      res.status(400).json({ error: { code: 'VALIDATION', message: 'Acertos/brancos excedem o total de questões.' } });
      return;
    }

    const nextSyllabusKey =
      d.syllabus_key !== undefined ? (d.syllabus_key ? d.syllabus_key.trim() || null : null) : (existing.syllabus_key as string | null);
    const topicMeta = nextSyllabusKey ? TOPIC_BY_KEY.get(nextSyllabusKey) : undefined;
    const nextArea = d.area !== undefined ? d.area : (topicMeta?.area ?? (existing.area as string | null));
    const nextBoard = d.board !== undefined ? d.board : (topicMeta?.board ?? (existing.board as string | null));
    const nextSourceLabel =
      d.source_label !== undefined
        ? (d.source_label?.trim() || null)
        : (existing.source_label as string | null);

    db.prepare(
      `UPDATE practice_log SET
        date = ?, syllabus_key = ?, subject_id = ?, area = ?, board = ?,
        source = ?, source_label = ?, total = ?, correct = ?, blank = ?,
        time_sec = ?, perceived_difficulty = ?, note = ?, updated_at = ?
       WHERE id = ?`
    ).run(
      d.date ?? String(existing.date),
      nextSyllabusKey,
      d.subject_id !== undefined ? d.subject_id : (existing.subject_id as number | null),
      nextArea,
      nextBoard,
      d.source ?? String(existing.source),
      nextSourceLabel,
      total,
      correct,
      blank,
      d.time_sec !== undefined ? d.time_sec : (existing.time_sec as number | null),
      d.perceived_difficulty !== undefined
        ? d.perceived_difficulty
        : (existing.perceived_difficulty as number | null),
      d.note !== undefined ? (d.note?.trim() || null) : (existing.note as string | null),
      Date.now(),
      id
    );

    logActivity(db, 'practice_log', id, 'update', `Prática #${id} atualizada (${correct}/${total})`);
    const updated = db
      .prepare(
        `SELECT pl.*, s.name as subject_name, s.color as subject_color
         FROM practice_log pl
         LEFT JOIN subjects s ON s.id = pl.subject_id
         WHERE pl.id = ?`
      )
      .get(id) as Record<string, unknown>;
    res.json(hydratePracticeRow(updated));
  });

  // Soft delete practice log entry
  router.delete('/practice/:id', (req, res) => {
    const id = Number(req.params.id);
    const now = Date.now();
    db.prepare('UPDATE practice_log SET deleted_at = ?, updated_at = ? WHERE id = ?').run(now, now, id);
    logActivity(db, 'practice_log', id, 'delete', `Prática #${id} movida para a lixeira`);
    res.json({ ok: true });
  });

  // Computed mastery across all syllabus topics + cooling list
  router.get('/syllabus/mastery', (_req, res) => {
    const todayIso = computeStudyDay(Date.now(), getRollover());
    const masteryMode = getMasteryMode();

    const progRows = db.prepare('SELECT * FROM syllabus_progress').all() as SyllabusProgressRecord[];
    const progMap = new Map(progRows.map((p) => [p.topic_key, p]));

    const practiceRows = db
      .prepare('SELECT syllabus_key, date, total, correct, perceived_difficulty FROM practice_log WHERE deleted_at IS NULL AND syllabus_key IS NOT NULL')
      .all() as Array<{ syllabus_key: string; date: string; total: number; correct: number; perceived_difficulty: number | null }>;
    const practiceByTopic = new Map<string, typeof practiceRows>();
    for (const r of practiceRows) {
      const list = practiceByTopic.get(r.syllabus_key) ?? [];
      list.push(r);
      practiceByTopic.set(r.syllabus_key, list);
    }

    const sessionRows = db
      .prepare('SELECT syllabus_key, study_day, duration_sec FROM study_sessions WHERE deleted_at IS NULL AND syllabus_key IS NOT NULL')
      .all() as Array<{ syllabus_key: string; study_day: string; duration_sec: number }>;
    const sessionsByTopic = new Map<string, typeof sessionRows>();
    for (const s of sessionRows) {
      const list = sessionsByTopic.get(s.syllabus_key) ?? [];
      list.push(s);
      sessionsByTopic.set(s.syllabus_key, list);
    }

    const errorRows = db
      .prepare('SELECT syllabus_key, error_date, created_at, updated_at, reviewed, resolved FROM errors WHERE deleted_at IS NULL AND syllabus_key IS NOT NULL')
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

    const topics: TopicMasteryResult[] = ALL_SYLLABUS_TOPICS.map((t) =>
      computeTopicMastery({
        topicKey: t.key,
        todayIso,
        masteryMode,
        manualRecord: progMap.get(t.key) ?? null,
        practiceLogs: practiceByTopic.get(t.key) ?? [],
        errors: errorsByTopic.get(t.key) ?? [],
        studySessions: sessionsByTopic.get(t.key) ?? [],
      })
    );

    const coolingTopics = rankCoolingTopics(topics, 12).map((m) => {
      const meta = TOPIC_BY_KEY.get(m.topicKey)!;
      return {
        ...m,
        title: meta.title,
        board: meta.board,
        discipline: meta.discipline,
        macroTopic: meta.macroTopic,
        percent: meta.percent,
        incidenceLabel: meta.incidenceLabel,
      };
    });

    res.json({
      masteryMode,
      todayIso,
      topics,
      coolingTopics,
    });
  });

  // Detailed topic dossier endpoint
  router.get('/syllabus/topic/:key', (req, res) => {
    let key = String(req.params.key || '');
    try {
      key = decodeURIComponent(key);
    } catch {
      // keep raw key if already decoded
    }
    const topic = TOPIC_BY_KEY.get(key);
    if (!topic) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Tópico do edital não encontrado.' } });
      return;
    }

    const todayIso = computeStudyDay(Date.now(), getRollover());
    const masteryMode = getMasteryMode();
    const progress =
      (db.prepare('SELECT * FROM syllabus_progress WHERE topic_key = ?').get(key) as SyllabusProgressRecord | undefined) ??
      null;

    const practiceRows = (
      db
        .prepare(
          `SELECT pl.*, s.name as subject_name, s.color as subject_color
           FROM practice_log pl
           LEFT JOIN subjects s ON s.id = pl.subject_id
           WHERE pl.deleted_at IS NULL AND pl.syllabus_key = ?
           ORDER BY pl.date DESC, pl.created_at DESC`
        )
        .all(key) as Array<Record<string, unknown>>
    ).map(hydratePracticeRow);

    const studySessions = db
      .prepare(
        `SELECT ss.*, s.name as subject_name, s.color as subject_color, b.title as book_title
         FROM study_sessions ss
         JOIN subjects s ON s.id = ss.subject_id
         LEFT JOIN books b ON b.id = ss.book_id
         WHERE ss.deleted_at IS NULL AND ss.syllabus_key = ?
         ORDER BY ss.started_at DESC`
      )
      .all(key) as StudySession[];

    const errors = db
      .prepare(
        `SELECT e.*, s.name as subject_name, s.color as subject_color
         FROM errors e
         LEFT JOIN subjects s ON s.id = e.subject_id
         WHERE e.deleted_at IS NULL AND e.syllabus_key = ?
         ORDER BY e.resolved ASC, e.next_review_date ASC, e.created_at DESC`
      )
      .all(key) as ErrorNote[];

    const mastery = computeTopicMastery({
      topicKey: key,
      todayIso,
      masteryMode,
      manualRecord: progress,
      practiceLogs: practiceRows,
      errors,
      studySessions,
    });

    const flashcardsRows = db
      .prepare(
        `SELECT f.*, d.title as deck_title, d.color as deck_color
         FROM flashcards f
         JOIN flashcard_decks d ON d.id = f.deck_id AND d.deleted_at IS NULL
         WHERE f.deleted_at IS NULL AND f.syllabus_key = ?
         ORDER BY COALESCE(f.suspended, 0) ASC, COALESCE(f.next_review_date, ?) ASC, f.id DESC`
      )
      .all(key, todayIso) as Array<Record<string, unknown>>;

    const flashcards: Flashcard[] = flashcardsRows.map((r) => ({
      id: Number(r.id),
      deck_id: Number(r.deck_id),
      deck_title: r.deck_title ? String(r.deck_title) : null,
      deck_color: r.deck_color ? String(r.deck_color) : null,
      front: String(r.front ?? ''),
      back: String(r.back ?? ''),
      syllabus_key: r.syllabus_key ? String(r.syllabus_key) : null,
      topic_title: topic.title,
      source_error_id:
        r.source_error_id !== null && r.source_error_id !== undefined ? Number(r.source_error_id) : null,
      source_highlight_id:
        r.source_highlight_id !== null && r.source_highlight_id !== undefined ? Number(r.source_highlight_id) : null,
      ease_factor: Number(r.ease_factor ?? 2.5),
      interval_days: Number(r.interval_days ?? 0),
      repetitions: Number(r.repetitions ?? 0),
      lapses: Number(r.lapses ?? 0),
      next_review_date: r.next_review_date ? String(r.next_review_date) : null,
      last_reviewed_at:
        r.last_reviewed_at !== null && r.last_reviewed_at !== undefined ? Number(r.last_reviewed_at) : null,
      suspended: Number(r.suspended ?? 0),
      deleted_at: null,
      created_at: Number(r.created_at ?? 0),
      updated_at: Number(r.updated_at ?? 0),
    }));

    const upcomingReviews = [
      ...errors
        .filter((e) => Number(e.resolved ?? 0) === 0 && e.next_review_date)
        .map((e) => ({
          kind: 'error' as const,
          id: e.id,
          label: e.topic || topic.title,
          dueDate: String(e.next_review_date),
          intervalDays: Number(e.review_interval_days ?? 1),
        })),
      ...flashcards
        .filter((f) => Number(f.suspended ?? 0) === 0 && f.next_review_date)
        .map((f) => ({
          kind: 'flashcard' as const,
          id: f.id,
          label: f.front.slice(0, 80),
          dueDate: String(f.next_review_date),
          intervalDays: Number(f.interval_days ?? 1),
        })),
    ].sort((a, b) => a.dueDate.localeCompare(b.dueDate));

    const topicQuestionRows = db
      .prepare(
        `SELECT eq.*, e.name as exam_name, e.exam_board as exam_board, es.kind as session_kind,
                ef.original_name as file_name, pf.title as practice_file_title
         FROM exam_questions eq
         LEFT JOIN exams e ON e.id = eq.exam_id
         LEFT JOIN exam_sessions es ON es.id = e.session_id
         LEFT JOIN exam_files ef ON ef.id = eq.file_id
         LEFT JOIN practice_files pf ON pf.id = eq.practice_file_id
         WHERE eq.deleted_at IS NULL AND eq.syllabus_key = ?
           AND (eq.exam_id IS NULL OR (e.deleted_at IS NULL AND COALESCE(e.exam_board, 'ENEM') NOT IN ('UNIRV', 'UFG', 'FUVEST') AND COALESCE(es.kind, 'custom') NOT IN ('unirv_past', 'ufg_past', 'fuvest_past')))
           AND (eq.practice_file_id IS NULL OR pf.deleted_at IS NULL)
         ORDER BY CASE eq.difficulty WHEN 'facil' THEN 0 WHEN 'media' THEN 1 ELSE 2 END, COALESCE(eq.question_number, eq.id) ASC`
      )
      .all(key) as Array<Record<string, unknown>>;

    const payload: TopicDetailPayload = {
      topic,
      progress,
      mastery,
      practiceSummary: computePracticeSummary(practiceRows),
      practiceLogs: practiceRows,
      studySessions,
      errors,
      upcomingReviews,
      flashcards,
      questions: topicQuestionRows.map(hydrateQuestionRow),
      suggestedNextStep: mastery.suggestedNextStep,
    };

    res.json(payload);
  });
}
