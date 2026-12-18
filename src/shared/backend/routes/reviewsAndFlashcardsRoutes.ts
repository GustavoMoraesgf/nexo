import { z } from 'zod';
import { addDaysISO, computeStudyDay, getExamBlockMeta, getQuestionPedagogicalLabel } from '../../rules.ts';
import {
  computeRetentionPercent,
  computeSm2Next,
  DEFAULT_EASE_FACTOR,
  mapQualityToSrsRating,
  previewSrsIntervals,
  rankUnifiedReviewItems,
  daysBetweenIso,
} from '../../srs.ts';
import { ALL_SYLLABUS_TOPICS } from '../../syllabusData.ts';
import type {
  Flashcard,
  FlashcardDeck,
  QuestionDifficulty,
  ReviewsQueuePayload,
  ReviewsStatsPayload,
  SrsRating,
  UnifiedReviewItem,
} from '../../types.ts';
import { getSettingValue } from '../backup.ts';
import { logActivity } from '../schema.ts';
import type { AppRouterLike, BackendPlatform, DbLike } from '../types.ts';

const TOPIC_BY_KEY = new Map(ALL_SYLLABUS_TOPICS.map((t) => [t.key, t]));

function hydrateDeckRow(row: Record<string, unknown>): FlashcardDeck {
  const sylKey = row.syllabus_key ? String(row.syllabus_key) : null;
  return {
    id: Number(row.id),
    title: String(row.title ?? ''),
    description: row.description ? String(row.description) : null,
    area: row.area ? String(row.area) : null,
    board: row.board ? String(row.board) : null,
    syllabus_key: sylKey,
    topic_title: sylKey ? (TOPIC_BY_KEY.get(sylKey)?.title ?? null) : null,
    subject_id: row.subject_id !== null && row.subject_id !== undefined ? Number(row.subject_id) : null,
    subject_name: row.subject_name ? String(row.subject_name) : null,
    subject_color: row.subject_color ? String(row.subject_color) : null,
    color: String(row.color || '#FF7A1F'),
    total_cards: Number(row.total_cards ?? 0),
    due_cards: Number(row.due_cards ?? 0),
    new_cards: Number(row.new_cards ?? 0),
    mastered_cards: Number(row.mastered_cards ?? 0),
    deleted_at: row.deleted_at !== null && row.deleted_at !== undefined ? Number(row.deleted_at) : null,
    created_at: Number(row.created_at ?? 0),
    updated_at: Number(row.updated_at ?? 0),
  };
}

function hydrateFlashcardRow(row: Record<string, unknown>): Flashcard {
  const sylKey = row.syllabus_key ? String(row.syllabus_key) : null;
  return {
    id: Number(row.id),
    deck_id: Number(row.deck_id),
    deck_title: row.deck_title ? String(row.deck_title) : null,
    deck_color: row.deck_color ? String(row.deck_color) : null,
    front: String(row.front ?? ''),
    back: String(row.back ?? ''),
    syllabus_key: sylKey,
    topic_title: sylKey ? (TOPIC_BY_KEY.get(sylKey)?.title ?? null) : null,
    source_error_id:
      row.source_error_id !== null && row.source_error_id !== undefined ? Number(row.source_error_id) : null,
    source_highlight_id:
      row.source_highlight_id !== null && row.source_highlight_id !== undefined
        ? Number(row.source_highlight_id)
        : null,
    ease_factor: Number(row.ease_factor ?? DEFAULT_EASE_FACTOR),
    interval_days: Number(row.interval_days ?? 0),
    repetitions: Number(row.repetitions ?? 0),
    lapses: Number(row.lapses ?? 0),
    next_review_date: row.next_review_date ? String(row.next_review_date) : null,
    last_reviewed_at:
      row.last_reviewed_at !== null && row.last_reviewed_at !== undefined ? Number(row.last_reviewed_at) : null,
    suspended: Number(row.suspended ?? 0),
    deleted_at: row.deleted_at !== null && row.deleted_at !== undefined ? Number(row.deleted_at) : null,
    created_at: Number(row.created_at ?? 0),
    updated_at: Number(row.updated_at ?? 0),
  };
}

export function registerReviewsAndFlashcardsRoutes(
  router: AppRouterLike,
  db: DbLike,
  _platform: BackendPlatform
) {
  const getRollover = () => getSettingValue(db, 'rolloverHour', 5);

  const selectDeckById = (id: number, todayIso: string): FlashcardDeck | null => {
    const row = db
      .prepare(
        `SELECT d.*, s.name as subject_name, s.color as subject_color,
          (SELECT COUNT(*) FROM flashcards f WHERE f.deck_id = d.id AND f.deleted_at IS NULL) as total_cards,
          (SELECT COUNT(*) FROM flashcards f WHERE f.deck_id = d.id AND f.deleted_at IS NULL AND COALESCE(f.suspended, 0) = 0 AND (f.next_review_date IS NULL OR f.next_review_date <= ?)) as due_cards,
          (SELECT COUNT(*) FROM flashcards f WHERE f.deck_id = d.id AND f.deleted_at IS NULL AND COALESCE(f.repetitions, 0) = 0) as new_cards,
          (SELECT COUNT(*) FROM flashcards f WHERE f.deck_id = d.id AND f.deleted_at IS NULL AND COALESCE(f.interval_days, 0) >= 21) as mastered_cards
         FROM flashcard_decks d
         LEFT JOIN subjects s ON s.id = d.subject_id
         WHERE d.id = ? AND d.deleted_at IS NULL`
      )
      .get(todayIso, id) as Record<string, unknown> | undefined;
    return row ? hydrateDeckRow(row) : null;
  };

  const selectFlashcardById = (id: number): Flashcard | null => {
    const row = db
      .prepare(
        `SELECT f.*, d.title as deck_title, d.color as deck_color
         FROM flashcards f
         LEFT JOIN flashcard_decks d ON d.id = f.deck_id
         WHERE f.id = ? AND f.deleted_at IS NULL`
      )
      .get(id) as Record<string, unknown> | undefined;
    return row ? hydrateFlashcardRow(row) : null;
  };

  const applySrsItemReview = (
    kind: 'flashcard' | 'error' | 'repertoire',
    id: number,
    rating: SrsRating,
    elapsedMs: number | null = null
  ) => {
    const now = Date.now();
    const rollover = getRollover();
    const todayIso = computeStudyDay(now, rollover);

    if (kind === 'flashcard') {
      const card = db
        .prepare(
          `SELECT f.id, f.ease_factor, f.interval_days, f.repetitions, f.lapses
           FROM flashcards f
           JOIN flashcard_decks d ON d.id = f.deck_id AND d.deleted_at IS NULL
           WHERE f.id = ? AND f.deleted_at IS NULL`
        )
        .get(id) as
        | { id: number; ease_factor: number; interval_days: number; repetitions: number; lapses: number }
        | undefined;
      if (!card) return null;

      const next = computeSm2Next(
        {
          easeFactor: Number(card.ease_factor ?? DEFAULT_EASE_FACTOR),
          intervalDays: Number(card.interval_days ?? 0),
          repetitions: Number(card.repetitions ?? 0),
          lapses: Number(card.lapses ?? 0),
        },
        rating,
        todayIso
      );

      db.transaction(() => {
        db.prepare(
          `UPDATE flashcards
           SET ease_factor = ?, interval_days = ?, repetitions = ?, lapses = ?,
               next_review_date = ?, last_reviewed_at = ?, updated_at = ?
           WHERE id = ?`
        ).run(
          next.easeFactor,
          next.intervalDays,
          next.repetitions,
          next.lapses,
          next.nextReviewDate,
          now,
          now,
          id
        );
        db.prepare(
          `INSERT INTO flashcard_reviews (
            card_id, reviewed_at, rating, ease_before, ease_after, interval_before, interval_after, elapsed_ms
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          id,
          now,
          rating,
          Number(card.ease_factor ?? DEFAULT_EASE_FACTOR),
          next.easeFactor,
          Number(card.interval_days ?? 0),
          next.intervalDays,
          elapsedMs
        );
      })();

      return {
        kind,
        id,
        next_review_date: next.nextReviewDate,
        interval_days: next.intervalDays,
        ease_factor: next.easeFactor,
        repetitions: next.repetitions,
        lapses: next.lapses,
        flashcard: selectFlashcardById(id),
      };
    }

    if (kind === 'error') {
      const err = db
        .prepare(
          `SELECT id, ease_factor, review_interval_days, repetitions, lapses
           FROM errors
           WHERE id = ? AND deleted_at IS NULL`
        )
        .get(id) as
        | {
            id: number;
            ease_factor: number | null;
            review_interval_days: number;
            repetitions: number | null;
            lapses: number | null;
          }
        | undefined;
      if (!err) return null;

      const next = computeSm2Next(
        {
          easeFactor: Number(err.ease_factor ?? DEFAULT_EASE_FACTOR),
          intervalDays: Number(err.review_interval_days ?? 0),
          repetitions: Number(err.repetitions ?? 0),
          lapses: Number(err.lapses ?? 0),
        },
        rating,
        todayIso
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

      return {
        kind,
        id,
        next_review_date: next.nextReviewDate,
        interval_days: next.intervalDays,
        ease_factor: next.easeFactor,
        repetitions: next.repetitions,
        lapses: next.lapses,
      };
    }

    // kind === 'repertoire'
    const rep = db
      .prepare(
        `SELECT id, ease_factor, review_interval_days, repetitions, lapses
         FROM repertoires
         WHERE id = ? AND deleted_at IS NULL`
      )
      .get(id) as
      | {
          id: number;
          ease_factor: number | null;
          review_interval_days: number;
          repetitions: number | null;
          lapses: number | null;
        }
      | undefined;
    if (!rep) return null;

    const next = computeSm2Next(
      {
        easeFactor: Number(rep.ease_factor ?? DEFAULT_EASE_FACTOR),
        intervalDays: Number(rep.review_interval_days ?? 0),
        repetitions: Number(rep.repetitions ?? 0),
        lapses: Number(rep.lapses ?? 0),
      },
      rating,
      todayIso
    );

    const legacyRecallQuality = rating === 1 ? 1 : rating === 2 ? 2 : rating === 3 ? 3 : 5;
    db.transaction(() => {
      db.prepare(
        `UPDATE repertoires
         SET ease_factor = ?,
             repetitions = ?,
             lapses = ?,
             review_interval_days = ?,
             next_review_date = ?,
             last_reviewed_at = ?,
             review_count = review_count + 1,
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
      db.prepare(
        `INSERT INTO repertoire_reviews (repertoire_id, reviewed_at, recall_quality, next_interval_days)
         VALUES (?, ?, ?, ?)`
      ).run(id, now, legacyRecallQuality, next.intervalDays);
    })();

    return {
      kind,
      id,
      next_review_date: next.nextReviewDate,
      interval_days: next.intervalDays,
      ease_factor: next.easeFactor,
      repetitions: next.repetitions,
      lapses: next.lapses,
    };
  };

  // ============================================================
  // FLASHCARD DECKS
  // ============================================================
  router.get('/flashcards/decks', (_req, res) => {
    const todayIso = computeStudyDay(Date.now(), getRollover());
    const rows = db
      .prepare(
        `SELECT d.*, s.name as subject_name, s.color as subject_color,
          (SELECT COUNT(*) FROM flashcards f WHERE f.deck_id = d.id AND f.deleted_at IS NULL) as total_cards,
          (SELECT COUNT(*) FROM flashcards f WHERE f.deck_id = d.id AND f.deleted_at IS NULL AND COALESCE(f.suspended, 0) = 0 AND (f.next_review_date IS NULL OR f.next_review_date <= ?)) as due_cards,
          (SELECT COUNT(*) FROM flashcards f WHERE f.deck_id = d.id AND f.deleted_at IS NULL AND COALESCE(f.repetitions, 0) = 0) as new_cards,
          (SELECT COUNT(*) FROM flashcards f WHERE f.deck_id = d.id AND f.deleted_at IS NULL AND COALESCE(f.interval_days, 0) >= 21) as mastered_cards
         FROM flashcard_decks d
         LEFT JOIN subjects s ON s.id = d.subject_id
         WHERE d.deleted_at IS NULL
         ORDER BY due_cards DESC, d.updated_at DESC, d.id DESC`
      )
      .all(todayIso) as Array<Record<string, unknown>>;
    res.json(rows.map(hydrateDeckRow));
  });

  router.post('/flashcards/decks', (req, res) => {
    const schema = z.object({
      title: z.string().trim().min(1, 'Informe o nome do baralho').max(140),
      description: z.string().max(400).nullable().optional(),
      area: z.string().max(30).nullable().optional(),
      board: z.string().max(30).nullable().optional(),
      syllabus_key: z.string().max(180).nullable().optional(),
      subject_id: z.coerce.number().int().positive().nullable().optional(),
      color: z.string().max(20).default('#FF7A1F'),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION', message: parsed.error.issues[0]?.message || 'Dados inválidos.' } });
      return;
    }
    const d = parsed.data;
    const now = Date.now();
    const todayIso = computeStudyDay(now, getRollover());
    const info = db
      .prepare(
        `INSERT INTO flashcard_decks (title, description, area, board, syllabus_key, subject_id, color, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        d.title,
        d.description?.trim() || null,
        d.area || null,
        d.board || null,
        d.syllabus_key || null,
        d.subject_id ?? null,
        d.color || '#FF7A1F',
        now,
        now
      );
    const id = Number(info.lastInsertRowid);
    logActivity(db, 'flashcard_deck', id, 'create', `Baralho "${d.title}" criado`);
    res.status(201).json(selectDeckById(id, todayIso));
  });

  router.patch('/flashcards/decks/:id', (req, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT id FROM flashcard_decks WHERE id = ? AND deleted_at IS NULL').get(id);
    if (!existing) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Baralho não encontrado' } });
      return;
    }
    const schema = z.object({
      title: z.string().trim().min(1).max(140).optional(),
      description: z.string().max(400).nullable().optional(),
      area: z.string().max(30).nullable().optional(),
      board: z.string().max(30).nullable().optional(),
      syllabus_key: z.string().max(180).nullable().optional(),
      subject_id: z.coerce.number().int().positive().nullable().optional(),
      color: z.string().max(20).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION', message: 'Atualização de baralho inválida.' } });
      return;
    }
    const d = parsed.data;
    const now = Date.now();
    const todayIso = computeStudyDay(now, getRollover());
    db.prepare(
      `UPDATE flashcard_decks
       SET title = COALESCE(?, title),
           description = CASE WHEN ? = 1 THEN ? ELSE description END,
           area = CASE WHEN ? = 1 THEN ? ELSE area END,
           board = CASE WHEN ? = 1 THEN ? ELSE board END,
           syllabus_key = CASE WHEN ? = 1 THEN ? ELSE syllabus_key END,
           subject_id = CASE WHEN ? = 1 THEN ? ELSE subject_id END,
           color = COALESCE(?, color),
           updated_at = ?
       WHERE id = ?`
    ).run(
      d.title ?? null,
      d.description !== undefined ? 1 : 0,
      d.description ?? null,
      d.area !== undefined ? 1 : 0,
      d.area ?? null,
      d.board !== undefined ? 1 : 0,
      d.board ?? null,
      d.syllabus_key !== undefined ? 1 : 0,
      d.syllabus_key ?? null,
      d.subject_id !== undefined ? 1 : 0,
      d.subject_id ?? null,
      d.color ?? null,
      now,
      id
    );
    res.json(selectDeckById(id, todayIso));
  });

  router.delete('/flashcards/decks/:id', (req, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT title FROM flashcard_decks WHERE id = ? AND deleted_at IS NULL').get(id) as
      | { title: string }
      | undefined;
    if (!existing) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Baralho não encontrado' } });
      return;
    }
    const now = Date.now();
    db.transaction(() => {
      db.prepare('UPDATE flashcard_decks SET deleted_at = ?, updated_at = ? WHERE id = ?').run(now, now, id);
      db.prepare('UPDATE flashcards SET deleted_at = ?, updated_at = ? WHERE deck_id = ? AND deleted_at IS NULL').run(
        now,
        now,
        id
      );
      logActivity(db, 'flashcard_deck', id, 'delete', `Baralho "${existing.title}" movido para a lixeira`);
    })();
    res.json({ ok: true });
  });

  // ============================================================
  // FLASHCARDS CRUD & CONVERSIONS
  // ============================================================
  router.get('/flashcards', (req, res) => {
    const todayIso = computeStudyDay(Date.now(), getRollover());
    const deckId = req.query.deck_id ? Number(req.query.deck_id) : null;
    const syllabusKey = req.query.syllabus_key ? String(req.query.syllabus_key) : null;
    const dueOnly = req.query.due === '1' || req.query.due === 'true';
    const q = req.query.q ? String(req.query.q).trim() : '';

    let sql = `SELECT f.*, d.title as deck_title, d.color as deck_color
               FROM flashcards f
               JOIN flashcard_decks d ON d.id = f.deck_id AND d.deleted_at IS NULL
               WHERE f.deleted_at IS NULL`;
    const params: unknown[] = [];
    if (deckId) {
      sql += ' AND f.deck_id = ?';
      params.push(deckId);
    }
    if (syllabusKey) {
      sql += ' AND f.syllabus_key = ?';
      params.push(syllabusKey);
    }
    if (dueOnly) {
      sql += ' AND COALESCE(f.suspended, 0) = 0 AND (f.next_review_date IS NULL OR f.next_review_date <= ?)';
      params.push(todayIso);
    }
    if (q) {
      sql += ' AND (f.front LIKE ? OR f.back LIKE ? OR d.title LIKE ?)';
      const like = `%${q}%`;
      params.push(like, like, like);
    }
    sql += ' ORDER BY COALESCE(f.suspended, 0) ASC, COALESCE(f.next_review_date, ?) ASC, f.id DESC';
    params.push(todayIso);

    const rows = db.prepare(sql).all(...params) as Array<Record<string, unknown>>;
    res.json(rows.map(hydrateFlashcardRow));
  });

  router.post('/flashcards', (req, res) => {
    const schema = z.object({
      deck_id: z.coerce.number().int().positive('Selecione um baralho válido'),
      front: z.string().trim().min(1, 'Informe a frente (pergunta) do flashcard').max(4000),
      back: z.string().trim().min(1, 'Informe o verso (resposta) do flashcard').max(6000),
      syllabus_key: z.string().max(180).nullable().optional(),
      source_error_id: z.coerce.number().int().positive().nullable().optional(),
      source_highlight_id: z.coerce.number().int().positive().nullable().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION', message: parsed.error.issues[0]?.message || 'Flashcard inválido.' } });
      return;
    }
    const d = parsed.data;
    const deck = db.prepare('SELECT id, syllabus_key FROM flashcard_decks WHERE id = ? AND deleted_at IS NULL').get(d.deck_id) as
      | { id: number; syllabus_key: string | null }
      | undefined;
    if (!deck) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Baralho não encontrado' } });
      return;
    }

    const now = Date.now();
    const todayIso = computeStudyDay(now, getRollover());
    const info = db
      .prepare(
        `INSERT INTO flashcards (
          deck_id, front, back, syllabus_key, source_error_id, source_highlight_id,
          ease_factor, interval_days, repetitions, lapses, next_review_date, suspended, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, 0, 0, ?, 0, ?, ?)`
      )
      .run(
        d.deck_id,
        d.front,
        d.back,
        d.syllabus_key ?? deck.syllabus_key ?? null,
        d.source_error_id ?? null,
        d.source_highlight_id ?? null,
        DEFAULT_EASE_FACTOR,
        todayIso,
        now,
        now
      );
    const id = Number(info.lastInsertRowid);
    logActivity(db, 'flashcard', id, 'create', `Flashcard criado no baralho #${d.deck_id}`);
    res.status(201).json(selectFlashcardById(id));
  });

  router.patch('/flashcards/:id', (req, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT id FROM flashcards WHERE id = ? AND deleted_at IS NULL').get(id);
    if (!existing) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Flashcard não encontrado' } });
      return;
    }
    const schema = z.object({
      deck_id: z.coerce.number().int().positive().optional(),
      front: z.string().trim().min(1).max(4000).optional(),
      back: z.string().trim().min(1).max(6000).optional(),
      syllabus_key: z.string().max(180).nullable().optional(),
      suspended: z.union([z.boolean(), z.number().int()]).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION', message: 'Atualização de flashcard inválida.' } });
      return;
    }
    const d = parsed.data;
    db.prepare(
      `UPDATE flashcards
       SET deck_id = COALESCE(?, deck_id),
           front = COALESCE(?, front),
           back = COALESCE(?, back),
           syllabus_key = CASE WHEN ? = 1 THEN ? ELSE syllabus_key END,
           suspended = CASE WHEN ? = 1 THEN ? ELSE suspended END,
           updated_at = ?
       WHERE id = ?`
    ).run(
      d.deck_id ?? null,
      d.front ?? null,
      d.back ?? null,
      d.syllabus_key !== undefined ? 1 : 0,
      d.syllabus_key ?? null,
      d.suspended !== undefined ? 1 : 0,
      d.suspended ? 1 : 0,
      Date.now(),
      id
    );
    res.json(selectFlashcardById(id));
  });

  router.delete('/flashcards/:id', (req, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT id FROM flashcards WHERE id = ? AND deleted_at IS NULL').get(id);
    if (!existing) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Flashcard não encontrado' } });
      return;
    }
    const now = Date.now();
    db.prepare('UPDATE flashcards SET deleted_at = ?, updated_at = ? WHERE id = ?').run(now, now, id);
    logActivity(db, 'flashcard', id, 'delete', `Flashcard #${id} movido para a lixeira`);
    res.json({ ok: true });
  });

  router.post('/flashcards/from-error/:errorId', (req, res) => {
    const errorId = Number(req.params.errorId);
    const errRow = db
      .prepare('SELECT * FROM errors WHERE id = ? AND deleted_at IS NULL')
      .get(errorId) as Record<string, unknown> | undefined;
    if (!errRow) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Erro não encontrado' } });
      return;
    }

    const now = Date.now();
    const todayIso = computeStudyDay(now, getRollover());

    const existingCard = db
      .prepare(
        `SELECT f.* FROM flashcards f
         JOIN flashcard_decks d ON d.id = f.deck_id AND d.deleted_at IS NULL
         WHERE f.source_error_id = ? AND f.deleted_at IS NULL
         LIMIT 1`
      )
      .get(errorId) as Record<string, unknown> | undefined;

    if (existingCard && !req.body?.force) {
      const deck = selectDeckById(Number(existingCard.deck_id), todayIso);
      res.json({
        flashcard: selectFlashcardById(Number(existingCard.id)),
        deck,
        created: false,
      });
      return;
    }

    const area = String(errRow.area || 'MT');
    const areaMeta = getExamBlockMeta(area);
    const board = errRow.board ? String(errRow.board) : areaMeta.board;
    const syllabusKey = errRow.syllabus_key ? String(errRow.syllabus_key) : null;
    const subjectId = errRow.subject_id !== null && errRow.subject_id !== undefined ? Number(errRow.subject_id) : null;

    let deckId: number | null = req.body?.deck_id ? Number(req.body.deck_id) : null;
    if (deckId) {
      const validDeck = db.prepare('SELECT id FROM flashcard_decks WHERE id = ? AND deleted_at IS NULL').get(deckId);
      if (!validDeck) deckId = null;
    }

    if (!deckId) {
      const matchedDeck = db
        .prepare(
          `SELECT id FROM flashcard_decks
           WHERE deleted_at IS NULL AND area = ? AND (board = ? OR board IS NULL)
           ORDER BY id ASC LIMIT 1`
        )
        .get(area, board) as { id: number } | undefined;
      if (matchedDeck) {
        deckId = matchedDeck.id;
      } else {
        const deckTitle = `Erros · ${board} · ${areaMeta.short}`;
        const dInfo = db
          .prepare(
            `INSERT INTO flashcard_decks (title, description, area, board, syllabus_key, subject_id, color, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            deckTitle,
            `Flashcards gerados a partir do Caderno de Erros (${areaMeta.name}).`,
            area,
            board,
            syllabusKey,
            subjectId,
            areaMeta.color,
            now,
            now
          );
        deckId = Number(dInfo.lastInsertRowid);
      }
    }

    const topicText = String(errRow.topic || 'Questão do caderno de erros').trim();
    const qNote = errRow.question_note ? String(errRow.question_note).trim() : '';
    const frontBody =
      String(req.body?.front || '').trim() ||
      (qNote ? `${topicText}\n\n${qNote}` : topicText);

    const resolution = errRow.resolution ? String(errRow.resolution).trim() : '';
    const actionPlan = errRow.action_plan ? String(errRow.action_plan).trim() : '';
    const backBody =
      String(req.body?.back || '').trim() ||
      ([resolution, actionPlan ? `Plano de ação: ${actionPlan}` : '']
        .filter(Boolean)
        .join('\n\n') ||
        'Revise o conceito base deste erro e refaça a questão sem consultar o gabarito.');

    const info = db
      .prepare(
        `INSERT INTO flashcards (
          deck_id, front, back, syllabus_key, source_error_id, source_highlight_id,
          ease_factor, interval_days, repetitions, lapses, next_review_date, suspended, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, NULL, ?, 0, 0, 0, ?, 0, ?, ?)`
      )
      .run(deckId, frontBody, backBody, syllabusKey, errorId, DEFAULT_EASE_FACTOR, todayIso, now, now);

    const newCardId = Number(info.lastInsertRowid);
    logActivity(db, 'flashcard', newCardId, 'create', `Flashcard criado do erro "${topicText}"`);
    res.status(201).json({
      flashcard: selectFlashcardById(newCardId),
      deck: selectDeckById(deckId, todayIso),
      created: true,
    });
  });

  router.post('/flashcards/:id/review', (req, res) => {
    const id = Number(req.params.id);
    const rating = mapQualityToSrsRating(req.body?.rating ?? req.body?.quality);
    const elapsedMs =
      req.body?.elapsed_ms !== undefined && Number.isFinite(Number(req.body.elapsed_ms))
        ? Math.max(0, Math.round(Number(req.body.elapsed_ms)))
        : null;
    const result = applySrsItemReview('flashcard', id, rating, elapsedMs);
    if (!result || !result.flashcard) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Flashcard não encontrado' } });
      return;
    }
    res.json(result.flashcard);
  });

  // ============================================================
  // UNIFIED SRS QUEUE & STATS (/reviews/*)
  // ============================================================
  router.get('/reviews/queue', (req, res) => {
    const now = Date.now();
    const todayIso = computeStudyDay(now, getRollover());
    const kindFilter = String(req.query.kind || 'all');
    const deckIdFilter = req.query.deck_id ? Number(req.query.deck_id) : null;

    const allCards = db
      .prepare(
        `SELECT f.*, d.title as deck_title, d.color as deck_color, d.area as deck_area, d.board as deck_board
         FROM flashcards f
         JOIN flashcard_decks d ON d.id = f.deck_id AND d.deleted_at IS NULL
         WHERE f.deleted_at IS NULL AND COALESCE(f.suspended, 0) = 0`
      )
      .all() as Array<Record<string, unknown>>;

    const allErrors = db
      .prepare(
        `SELECT e.*, ex.name as exam_name
         FROM errors e
         LEFT JOIN exams ex ON ex.id = e.exam_id
         WHERE e.deleted_at IS NULL AND COALESCE(e.resolved, 0) = 0`
      )
      .all() as Array<Record<string, unknown>>;

    const allRepertoires = db
      .prepare(
        `SELECT r.*, a.name as axis_name, a.color as axis_color
         FROM repertoires r
         LEFT JOIN axes a ON a.id = r.axis_id
         WHERE r.deleted_at IS NULL`
      )
      .all() as Array<Record<string, unknown>>;

    const questionByErrorId = new Map<
      number,
      { difficulty: QuestionDifficulty; difficulty_score: number; is_correct: number | null; is_guess: number }
    >();
    const linkedQRows = db
      .prepare(
        `SELECT error_id, difficulty, difficulty_score, is_correct, is_guess
         FROM exam_questions
         WHERE deleted_at IS NULL AND error_id IS NOT NULL`
      )
      .all() as Array<{
      error_id: number;
      difficulty: QuestionDifficulty;
      difficulty_score: number;
      is_correct: number | null;
      is_guess: number;
    }>;
    for (const qRow of linkedQRows) {
      questionByErrorId.set(Number(qRow.error_id), qRow);
    }

    const dueItems: UnifiedReviewItem[] = [];
    const upcoming: ReviewsQueuePayload['upcoming'] = [];

    let flashcardsDue = 0;
    let errorsDue = 0;
    let repertoiresDue = 0;
    let masteredFlashcards = 0;

    for (const c of allCards) {
      const intervalDays = Number(c.interval_days ?? 0);
      if (intervalDays >= 21) masteredFlashcards += 1;
      const deckId = Number(c.deck_id);
      if (deckIdFilter && deckId !== deckIdFilter) continue;

      const dueDate = c.next_review_date ? String(c.next_review_date) : null;
      const isDue = !dueDate || dueDate <= todayIso;

      if (isDue) {
        flashcardsDue += 1;
        if (kindFilter === 'all' || kindFilter === 'flashcard') {
          const easeFactor = Number(c.ease_factor ?? DEFAULT_EASE_FACTOR);
          const repetitions = Number(c.repetitions ?? 0);
          const lapses = Number(c.lapses ?? 0);
          const previews = previewSrsIntervals({ easeFactor, intervalDays, repetitions, lapses }, todayIso);
          const linkedQ = c.source_error_id ? questionByErrorId.get(Number(c.source_error_id)) : undefined;
          const ped = linkedQ
            ? getQuestionPedagogicalLabel({
                difficulty: linkedQ.difficulty,
                isCorrect: linkedQ.is_correct,
                isGuess: linkedQ.is_guess,
              })
            : null;
          dueItems.push({
            kind: 'flashcard',
            id: Number(c.id),
            title: String(c.deck_title || 'Flashcard'),
            prompt: String(c.front || ''),
            answer: String(c.back || ''),
            secondaryNote: c.syllabus_key ? TOPIC_BY_KEY.get(String(c.syllabus_key))?.title ?? null : null,
            badge: String(c.deck_title || 'Flashcard'),
            color: String(c.deck_color || '#FF7A1F'),
            deckId,
            deckTitle: c.deck_title ? String(c.deck_title) : null,
            area: c.deck_area ? String(c.deck_area) : null,
            board: c.deck_board ? String(c.deck_board) : null,
            syllabusKey: c.syllabus_key ? String(c.syllabus_key) : null,
            dueDate,
            overdueDays: dueDate ? Math.max(0, daysBetweenIso(dueDate, todayIso)) : 0,
            easeFactor,
            intervalDays,
            repetitions,
            lapses,
            previews,
            difficulty: linkedQ ? linkedQ.difficulty : null,
            difficultyScore: linkedQ ? Number(linkedQ.difficulty_score) : null,
            pedagogicalLabel: ped?.label ?? null,
          });
        }
      } else if (dueDate) {
        upcoming.push({
          kind: 'flashcard',
          id: Number(c.id),
          title: String(c.front || '').slice(0, 90),
          badge: String(c.deck_title || 'Flashcard'),
          dueDate,
          intervalDays,
          repetitions: Number(c.repetitions ?? 0),
        });
      }
    }

    if (!deckIdFilter) {
      for (const e of allErrors) {
        const dueDate = e.next_review_date ? String(e.next_review_date) : null;
        const isDue = !dueDate || dueDate <= todayIso;
        const areaMeta = getExamBlockMeta(String(e.area || 'MT'));
        const intervalDays = Number(e.review_interval_days ?? 1);
        const repetitions = Number(e.repetitions ?? e.reviewed ?? 0);
        const lapses = Number(e.lapses ?? 0);
        const easeFactor = Number(e.ease_factor ?? DEFAULT_EASE_FACTOR);

        if (isDue) {
          errorsDue += 1;
          if (kindFilter === 'all' || kindFilter === 'error') {
            const answerParts = [
              e.resolution ? String(e.resolution) : null,
              e.action_plan ? `Plano de ação: ${String(e.action_plan)}` : null,
            ].filter(Boolean);
            const answerText =
              answerParts.join('\n\n') ||
              'Refaça mentalmente a questão e verifique o motivo do erro antes de avançar.';
            const linkedQ = questionByErrorId.get(Number(e.id));
            const ped = linkedQ
              ? getQuestionPedagogicalLabel({
                  difficulty: linkedQ.difficulty,
                  isCorrect: linkedQ.is_correct,
                  isGuess: linkedQ.is_guess,
                })
              : null;
            dueItems.push({
              kind: 'error',
              id: Number(e.id),
              title: String(e.topic || 'Erro registrado'),
              prompt: e.question_note ? `${String(e.topic)}\n\n${String(e.question_note)}` : String(e.topic || ''),
              answer: answerText,
              secondaryNote: e.exam_name ? String(e.exam_name) : String(e.origin || ''),
              badge: `${areaMeta.board} · ${areaMeta.short}`,
              color: areaMeta.color,
              area: String(e.area || ''),
              board: e.board ? String(e.board) : areaMeta.board,
              syllabusKey: e.syllabus_key ? String(e.syllabus_key) : null,
              dueDate,
              overdueDays: dueDate ? Math.max(0, daysBetweenIso(dueDate, todayIso)) : 0,
              easeFactor,
              intervalDays,
              repetitions,
              lapses,
              previews: previewSrsIntervals({ easeFactor, intervalDays, repetitions, lapses }, todayIso),
              difficulty: linkedQ ? linkedQ.difficulty : null,
              difficultyScore: linkedQ ? Number(linkedQ.difficulty_score) : null,
              pedagogicalLabel: ped?.label ?? null,
            });
          }
        } else if (dueDate) {
          upcoming.push({
            kind: 'error',
            id: Number(e.id),
            title: String(e.topic || 'Erro'),
            badge: `${areaMeta.board} · ${areaMeta.short}`,
            dueDate,
            intervalDays,
            repetitions,
          });
        }
      }

      for (const r of allRepertoires) {
        const dueDate = r.next_review_date ? String(r.next_review_date) : null;
        const isDue = !dueDate || dueDate <= todayIso;
        const intervalDays = Number(r.review_interval_days ?? 1);
        const repetitions = Number(r.repetitions ?? r.review_count ?? 0);
        const lapses = Number(r.lapses ?? 0);
        const easeFactor = Number(r.ease_factor ?? DEFAULT_EASE_FACTOR);

        if (isDue) {
          repertoiresDue += 1;
          if (kindFilter === 'all' || kindFilter === 'repertoire') {
            const answerParts = [
              String(r.quote_or_summary || ''),
              r.usage_hint ? `Como aplicar: ${String(r.usage_hint)}` : null,
            ].filter(Boolean);
            dueItems.push({
              kind: 'repertoire',
              id: Number(r.id),
              title: String(r.title || 'Repertório'),
              prompt: `Relembre a tese e como aplicar: ${String(r.title || '')}${r.author_or_source ? ` (${String(r.author_or_source)})` : ''}`,
              answer: answerParts.join('\n\n'),
              secondaryNote: r.axis_name ? `Eixo: ${String(r.axis_name)}` : null,
              badge: r.axis_name ? String(r.axis_name) : 'Repertório',
              color: String(r.axis_color || '#8B5CF6'),
              dueDate,
              overdueDays: dueDate ? Math.max(0, daysBetweenIso(dueDate, todayIso)) : 0,
              easeFactor,
              intervalDays,
              repetitions,
              lapses,
              previews: previewSrsIntervals({ easeFactor, intervalDays, repetitions, lapses }, todayIso),
            });
          }
        } else if (dueDate) {
          upcoming.push({
            kind: 'repertoire',
            id: Number(r.id),
            title: String(r.title || 'Repertório'),
            badge: r.axis_name ? String(r.axis_name) : 'Repertório',
            dueDate,
            intervalDays,
            repetitions,
          });
        }
      }
    }

    const ranked = rankUnifiedReviewItems(dueItems, todayIso);
    upcoming.sort((a, b) => a.dueDate.localeCompare(b.dueDate));

    // Today's review count + 7d retention across flashcard_reviews and repertoire_reviews
    const window7Start = addDaysISO(todayIso, -6);
    const fRows = db
      .prepare('SELECT reviewed_at, rating FROM flashcard_reviews WHERE reviewed_at >= ?')
      .all(now - 31 * 86_400_000) as Array<{ reviewed_at: number; rating: number }>;
    const rRows = db
      .prepare('SELECT reviewed_at, recall_quality FROM repertoire_reviews WHERE reviewed_at >= ?')
      .all(now - 31 * 86_400_000) as Array<{ reviewed_at: number; recall_quality: number }>;
    const eTodayCountRow = db
      .prepare('SELECT COUNT(*) as c FROM errors WHERE deleted_at IS NULL AND last_reviewed_at >= ?')
      .get(now - 24 * 3_600_000) as { c: number } | undefined;

    const rollover = getRollover();
    let reviewedTodayCount = 0;
    let total7d = 0;
    let passed7d = 0;

    for (const row of fRows) {
      const day = computeStudyDay(Number(row.reviewed_at), rollover);
      if (day === todayIso) reviewedTodayCount += 1;
      if (day >= window7Start && day <= todayIso) {
        total7d += 1;
        if (Number(row.rating) >= 3) passed7d += 1;
      }
    }
    for (const row of rRows) {
      const day = computeStudyDay(Number(row.reviewed_at), rollover);
      if (day === todayIso) reviewedTodayCount += 1;
      if (day >= window7Start && day <= todayIso) {
        total7d += 1;
        if (Number(row.recall_quality) >= 3) passed7d += 1;
      }
    }
    // Count errors reviewed today via last_reviewed_at if day matches
    if (eTodayCountRow && Number(eTodayCountRow.c) > 0) {
      const errReviewedRows = db
        .prepare('SELECT last_reviewed_at FROM errors WHERE deleted_at IS NULL AND last_reviewed_at >= ?')
        .all(now - 28 * 3_600_000) as Array<{ last_reviewed_at: number }>;
      for (const er of errReviewedRows) {
        if (computeStudyDay(Number(er.last_reviewed_at), rollover) === todayIso) {
          reviewedTodayCount += 1;
        }
      }
    }

    const payload: ReviewsQueuePayload = {
      todayIso,
      summary: {
        totalDue: flashcardsDue + errorsDue + repertoiresDue,
        flashcardsDue,
        errorsDue,
        repertoiresDue,
        upcomingCount: upcoming.length,
        reviewedTodayCount,
        retentionPct7d: computeRetentionPercent(total7d, passed7d),
        totalFlashcards: allCards.length,
        masteredFlashcards,
      },
      items: ranked,
      upcoming: upcoming.slice(0, 30),
    };

    res.json(payload);
  });

  router.post('/reviews/item', (req, res) => {
    const schema = z.object({
      kind: z.enum(['flashcard', 'error', 'repertoire']),
      id: z.coerce.number().int().positive(),
      rating: z.union([z.number(), z.string()]).optional(),
      quality: z.union([z.number(), z.string()]).optional(),
      elapsed_ms: z.coerce.number().int().nonnegative().nullable().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION', message: 'Parâmetros de revisão inválidos.' } });
      return;
    }
    const d = parsed.data;
    const rating = mapQualityToSrsRating(d.rating ?? d.quality ?? 3);
    const result = applySrsItemReview(d.kind, d.id, rating, d.elapsed_ms ?? null);
    if (!result) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Item de revisão não encontrado' } });
      return;
    }
    res.json({ ok: true, ...result });
  });

  router.get('/reviews/stats', (_req, res) => {
    const now = Date.now();
    const rollover = getRollover();
    const todayIso = computeStudyDay(now, rollover);
    const start30 = addDaysISO(todayIso, -29);
    const start14 = addDaysISO(todayIso, -13);
    const start7 = addDaysISO(todayIso, -6);

    const fRows = db
      .prepare('SELECT reviewed_at, rating FROM flashcard_reviews WHERE reviewed_at >= ?')
      .all(now - 35 * 86_400_000) as Array<{ reviewed_at: number; rating: number }>;
    const rRows = db
      .prepare('SELECT reviewed_at, recall_quality FROM repertoire_reviews WHERE reviewed_at >= ?')
      .all(now - 35 * 86_400_000) as Array<{ reviewed_at: number; recall_quality: number }>;

    let reviewedToday = 0;
    let total7d = 0;
    let passed7d = 0;
    let total30d = 0;
    let passed30d = 0;

    const dailyMap = new Map<
      string,
      { flashcards: number; repertoires: number; passed: number }
    >();
    for (let i = 0; i < 14; i += 1) {
      const d = addDaysISO(start14, i);
      dailyMap.set(d, { flashcards: 0, repertoires: 0, passed: 0 });
    }

    for (const row of fRows) {
      const day = computeStudyDay(Number(row.reviewed_at), rollover);
      const passed = Number(row.rating) >= 3;
      if (day === todayIso) reviewedToday += 1;
      if (day >= start7 && day <= todayIso) {
        total7d += 1;
        if (passed) passed7d += 1;
      }
      if (day >= start30 && day <= todayIso) {
        total30d += 1;
        if (passed) passed30d += 1;
      }
      const bucket = dailyMap.get(day);
      if (bucket) {
        bucket.flashcards += 1;
        if (passed) bucket.passed += 1;
      }
    }

    for (const row of rRows) {
      const day = computeStudyDay(Number(row.reviewed_at), rollover);
      const passed = Number(row.recall_quality) >= 3;
      if (day === todayIso) reviewedToday += 1;
      if (day >= start7 && day <= todayIso) {
        total7d += 1;
        if (passed) passed7d += 1;
      }
      if (day >= start30 && day <= todayIso) {
        total30d += 1;
        if (passed) passed30d += 1;
      }
      const bucket = dailyMap.get(day);
      if (bucket) {
        bucket.repertoires += 1;
        if (passed) bucket.passed += 1;
      }
    }

    const cards = db
      .prepare(
        `SELECT f.repetitions, f.interval_days, f.suspended
         FROM flashcards f
         JOIN flashcard_decks d ON d.id = f.deck_id AND d.deleted_at IS NULL
         WHERE f.deleted_at IS NULL`
      )
      .all() as Array<{ repetitions: number; interval_days: number; suspended: number }>;

    const maturity = { newCards: 0, learning: 0, mature: 0, suspended: 0 };
    for (const c of cards) {
      if (Number(c.suspended) === 1) {
        maturity.suspended += 1;
      } else if (Number(c.repetitions ?? 0) === 0) {
        maturity.newCards += 1;
      } else if (Number(c.interval_days ?? 0) >= 21) {
        maturity.mature += 1;
      } else {
        maturity.learning += 1;
      }
    }

    const dailySeries = Array.from(dailyMap.entries()).map(([date, b]) => ({
      date,
      label: `${date.slice(8, 10)}/${date.slice(5, 7)}`,
      total: b.flashcards + b.repertoires,
      flashcards: b.flashcards,
      repertoires: b.repertoires,
      passed: b.passed,
    }));

    const payload: ReviewsStatsPayload = {
      todayIso,
      reviewedToday,
      retentionPct7d: computeRetentionPercent(total7d, passed7d),
      retentionPct30d: computeRetentionPercent(total30d, passed30d),
      totalReviews7d: total7d,
      totalReviews30d: total30d,
      maturity,
      dailySeries,
    };

    res.json(payload);
  });
}
