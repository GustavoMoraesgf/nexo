import test from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import { applyPendingMigrations } from './schema.ts';
import { ensureInitialData } from './seed.ts';
import { registerExamsEssaysBackupRoutes } from './routes/examsEssaysBackupRoutes.ts';
import { registerPracticeRoutes } from './routes/practiceRoutes.ts';
import { registerReadingAndRepertoireRoutes } from './routes/readingAndRepertoireRoutes.ts';
import { registerReviewsAndFlashcardsRoutes } from './routes/reviewsAndFlashcardsRoutes.ts';
import type { AppRequest, AppResponse, AppRouterLike, BackendPlatform, DbLike, RouteHandler } from './types.ts';

function compilePattern(pattern: string): { regex: RegExp; paramNames: string[] } {
  const paramNames: string[] = [];
  const escaped = pattern
    .split('/')
    .map((segment) => {
      if (segment.startsWith(':')) {
        paramNames.push(segment.slice(1));
        return '([^/]+)';
      }
      return segment.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    })
    .join('/');
  return { regex: new RegExp(`^${escaped}$`), paramNames };
}

function createTestHarness() {
  const db = new Database(':memory:');
  db.pragma('foreign_keys = ON');
  const dbLike = db as unknown as DbLike;
  applyPendingMigrations(dbLike);
  ensureInitialData(dbLike, 'Backups ENEM');

  const routes: Array<{ method: string; regex: RegExp; paramNames: string[]; handler: RouteHandler }> = [];
  const router: AppRouterLike = {
    get: (p, h) => routes.push({ method: 'GET', ...compilePattern(p), handler: h }),
    post: (p, h) => routes.push({ method: 'POST', ...compilePattern(p), handler: h }),
    patch: (p, h) => routes.push({ method: 'PATCH', ...compilePattern(p), handler: h }),
    put: (p, h) => routes.push({ method: 'PUT', ...compilePattern(p), handler: h }),
    delete: (p, h) => routes.push({ method: 'DELETE', ...compilePattern(p), handler: h }),
  };

  const platform: BackendPlatform = {
    engineName: 'node',
    defaultBackupDir: 'Backups ENEM',
    async getNetworkInfo() {
      return { port: 3000, localUrls: [] };
    },
    async readUploadedPayloadBytes(f) {
      return f.buffer ?? new Uint8Array();
    },
    async saveUploadedFile(f) {
      return { storedName: f.originalname || 'file.bin', size: f.size || 0 };
    },
    async readStoredFile() {
      return null;
    },
    async deleteStoredFile() {},
    async listStoredFiles() {
      return [];
    },
    async clearStoredFiles() {},
    async saveBackupArchive(_d, fn) {
      return fn;
    },
    async readBackupArchive() {
      return null;
    },
    async deleteBackupArchive() {},
    sendBinary() {},
  };

  registerExamsEssaysBackupRoutes(router, dbLike, platform);
  registerReadingAndRepertoireRoutes(router, dbLike, platform);
  registerPracticeRoutes(router, dbLike, platform);
  registerReviewsAndFlashcardsRoutes(router, dbLike, platform);

  async function call(
    method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE',
    rawPath: string,
    body?: Record<string, unknown>
  ): Promise<{ status: number; data: any }> {
    const [pathname, queryString] = rawPath.split('?');
    const query: Record<string, string> = {};
    if (queryString) {
      new URLSearchParams(queryString).forEach((v, k) => {
        query[k] = v;
      });
    }
    for (const r of routes) {
      if (r.method !== method) continue;
      const m = r.regex.exec(pathname);
      if (!m) continue;
      const params: Record<string, string> = {};
      r.paramNames.forEach((n, idx) => {
        params[n] = decodeURIComponent(m[idx + 1] || '');
      });
      const req: AppRequest = { params, query, body: body ?? {} };
      let statusCode = 200;
      let payload: unknown = {};
      const res: AppResponse = {
        status(code) {
          statusCode = code;
          return this;
        },
        json(data) {
          payload = data;
        },
        setHeader() {},
        send(data) {
          payload = data;
        },
      };
      await r.handler(req, res);
      return { status: statusCode, data: payload };
    }
    return { status: 404, data: { error: { code: 'NOT_FOUND' } } };
  }

  return { db, call, close: () => db.close() };
}

test('flashcards decks/cards CRUD, error->flashcard conversion, unified SM-2 queue, and stats work end-to-end', async () => {
  const h = createTestHarness();
  try {
    // 1. Create a deck & flashcard linked to an ENEM topic
    const deckRes = await h.call('POST', '/flashcards/decks', {
      title: 'Razão e Proporção',
      board: 'ENEM',
      area: 'MT',
      syllabus_key: 'enem:mt:basica:razao_proporcao',
      color: '#3B82F6',
    });
    assert.equal(deckRes.status, 201);
    const deckId = deckRes.data.id;
    assert.equal(deckRes.data.topic_title != null, true);

    const cardRes = await h.call('POST', '/flashcards', {
      deck_id: deckId,
      front: 'Como resolver regra de três inversa?',
      back: 'Inverta uma das razões antes de multiplicar cruzado.',
    });
    assert.equal(cardRes.status, 201);
    const cardId = cardRes.data.id;
    assert.equal(cardRes.data.syllabus_key, 'enem:mt:basica:razao_proporcao');

    // 2. Topic detail reflects linked flashcard & upcomingReview
    const topicRes = await h.call('GET', '/syllabus/topic/enem%3Amt%3Abasica%3Arazao_proporcao');
    assert.equal(topicRes.status, 200);
    assert.equal(topicRes.data.flashcards.length, 1);
    assert.equal(topicRes.data.upcomingReviews.some((u: any) => u.kind === 'flashcard' && u.id === cardId), true);

    // 3. Create an error & convert it to flashcard
    const errRes = await h.call('POST', '/errors', {
      origin: 'Simulado',
      board: 'ENEM',
      area: 'CN',
      topic: 'Ozonólise de Alcenos',
      syllabus_key: 'enem:cn:quimica_organica',
      reason: 'lacuna',
      question_note: 'Confundi produto com clivagem oxidativa.',
      resolution: 'Ozonólise forma aldeído ou cetona.',
      action_plan: 'Revisar reações orgânicas com O3/Zn.',
    });
    assert.equal(errRes.status, 201);
    const errId = errRes.data.id;

    const fromErr1 = await h.call('POST', `/flashcards/from-error/${errId}`);
    assert.equal(fromErr1.status, 201);
    assert.equal(fromErr1.data.created, true);
    assert.match(fromErr1.data.flashcard.front, /Ozonólise/);
    assert.match(fromErr1.data.flashcard.back, /aldeído/);

    // Calling again without force returns existing card without duplicating
    const fromErr2 = await h.call('POST', `/flashcards/from-error/${errId}`);
    assert.equal(fromErr2.status, 200);
    assert.equal(fromErr2.data.created, false);

    // 4. Create a repertoire (due today by default)
    const repRes = await h.call('POST', '/repertoires', {
      title: 'Modernidade Líquida',
      author_source: 'Zygmunt Bauman',
      category: 'sociologo',
      summary: 'Relações sociais frágeis e fluidas na contemporaneidade.',
      how_to_apply: 'Usar na introdução ou D1 sobre vínculos digitais.',
    });
    assert.equal(repRes.status, 201);
    const repId = repRes.data.id;

    // 5. Initially error is scheduled for tomorrow (+1d); moving its review date to today puts it in the due queue
    const q0 = await h.call('GET', '/reviews/queue');
    assert.equal(q0.status, 200);
    assert.equal(q0.data.summary.flashcardsDue, 2);
    assert.equal(q0.data.summary.repertoiresDue, 1);
    assert.equal(q0.data.summary.errorsDue, 0);
    assert.equal(q0.data.summary.upcomingCount, 1);

    h.db.prepare('UPDATE errors SET next_review_date = ? WHERE id = ?').run(q0.data.todayIso, errId);

    const q1 = await h.call('GET', '/reviews/queue');
    assert.equal(q1.status, 200);
    assert.equal(q1.data.summary.flashcardsDue, 2);
    assert.equal(q1.data.summary.errorsDue, 1);
    assert.equal(q1.data.summary.repertoiresDue, 1);
    assert.equal(q1.data.summary.totalDue, 4);
    assert.ok(q1.data.items[0].previews['3'].intervalDays >= 1);

    // 6. Rate all three item types through /reviews/item
    const rCard = await h.call('POST', '/reviews/item', { kind: 'flashcard', id: cardId, rating: 4, elapsed_ms: 3500 });
    assert.equal(rCard.status, 200);
    assert.equal(rCard.data.interval_days, 4); // Easy on new card = 4 days

    const rErr = await h.call('POST', '/reviews/item', { kind: 'error', id: errId, rating: 3 });
    assert.equal(rErr.status, 200);
    assert.equal(rErr.data.repetitions, 1);

    const rRep = await h.call('POST', '/reviews/item', { kind: 'repertoire', id: repId, rating: 1 });
    assert.equal(rRep.status, 200);
    assert.equal(rRep.data.lapses, 1);
    assert.equal(rRep.data.interval_days, 1);

    // 7. Stats reflect reviews & 7d retention
    const statsRes = await h.call('GET', '/reviews/stats');
    assert.equal(statsRes.status, 200);
    assert.equal(statsRes.data.reviewedToday, 2); // 1 flashcard_review + 1 repertoire_review
    assert.equal(statsRes.data.totalReviews7d, 2);
    assert.equal(statsRes.data.retentionPct7d, 50); // 1 passed (rating 4), 1 failed (rating 1)
    assert.equal(statsRes.data.maturity.learning, 1);
    assert.equal(statsRes.data.maturity.newCards, 1);

    // 8. Soft-delete deck soft-deletes its cards too
    const delDeck = await h.call('DELETE', `/flashcards/decks/${deckId}`);
    assert.equal(delDeck.status, 200);
    const cardsLeft = await h.call('GET', `/flashcards?deck_id=${deckId}`);
    assert.equal(cardsLeft.data.length, 0);
  } finally {
    h.close();
  }
});
