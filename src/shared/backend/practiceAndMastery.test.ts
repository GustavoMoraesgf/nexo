import assert from 'node:assert/strict';
import test from 'node:test';
import Database from 'better-sqlite3';
import { registerExamsEssaysBackupRoutes } from './routes/examsEssaysBackupRoutes.ts';
import { registerPlannerRoutes } from './routes/plannerRoutes.ts';
import { registerPracticeRoutes } from './routes/practiceRoutes.ts';
import { registerStudyAndPlanRoutes } from './routes/studyAndPlanRoutes.ts';
import { addDaysISO } from '../rules.ts';
import { applyPendingMigrations } from './schema.ts';
import { ensureInitialData, seedRichDemoData } from './seed.ts';
import type { AppRequest, AppResponse, AppRouterLike, BackendPlatform, DbLike, RouteHandler } from './types.ts';

function createTestHarness() {
  const db = new Database(':memory:');
  db.pragma('foreign_keys = ON');
  const dbLike = db as unknown as DbLike;
  applyPendingMigrations(dbLike);
  ensureInitialData(dbLike, 'Backups ENEM');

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
      return { storedName: f.filename || 'f.bin', size: 0 };
    },
    async readStoredFile() {
      return null;
    },
    async deleteStoredFile() {},
    async listStoredFiles() {
      return [];
    },
    async clearStoredFiles() {},
    async saveBackupArchive() {
      return 'ok.zip';
    },
    async readBackupArchive() {
      return null;
    },
    async deleteBackupArchive() {},
    sendBinary(_res, _status, _contentType, _bytes) {},
  };

  interface RouteEntry {
    method: string;
    regex: RegExp;
    paramNames: string[];
    handler: RouteHandler;
  }
  const routes: RouteEntry[] = [];
  const add = (method: string, pattern: string, handler: RouteHandler) => {
    const paramNames: string[] = [];
    const escaped = pattern
      .split('/')
      .map((seg) => {
        if (seg.startsWith(':')) {
          paramNames.push(seg.slice(1));
          return '([^/]+)';
        }
        return seg.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      })
      .join('/');
    routes.push({ method, regex: new RegExp(`^${escaped}$`), paramNames, handler });
  };
  const router: AppRouterLike = {
    get: (p, h) => add('GET', p, h),
    post: (p, h) => add('POST', p, h),
    postUpload: (p, _f, _m, _c, h) => add('POST', p, h),
    patch: (p, h) => add('PATCH', p, h),
    put: (p, h) => add('PUT', p, h),
    delete: (p, h) => add('DELETE', p, h),
  };

  registerStudyAndPlanRoutes(router, dbLike, platform);
  registerPracticeRoutes(router, dbLike, platform);
  registerExamsEssaysBackupRoutes(router, dbLike, platform);
  registerPlannerRoutes(router, dbLike, platform);

  async function call(method: string, rawPath: string, body?: unknown) {
    const [pathname, qs] = rawPath.split('?');
    const query: Record<string, string | undefined> = {};
    if (qs) {
      new URLSearchParams(qs).forEach((v, k) => {
        query[k] = v;
      });
    }
    const params: Record<string, string> = {};
    let matched: RouteEntry | null = null;
    for (const r of routes) {
      if (r.method !== method) continue;
      const m = r.regex.exec(pathname);
      if (m) {
        matched = r;
        r.paramNames.forEach((n, idx) => {
          params[n] = decodeURIComponent(m[idx + 1] || '');
        });
        break;
      }
    }
    assert.ok(matched, `Route not found: ${method} ${pathname}`);
    let status = 200;
    let payload: unknown = null;
    const req: AppRequest = { params, query, body };
    const res: AppResponse = {
      status(code) {
        status = code;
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
    await matched.handler(req, res);
    return { status, data: payload as any };
  }

  return { db, dbLike, call };
}

test('timer inherits syllabus_key from linked task and propagates to study_sessions', async () => {
  const { db, call } = createTestHarness();
  const sub = db.prepare('SELECT id FROM subjects LIMIT 1').get() as { id: number };
  const topicKey = 'enem:mt:func:exponencial_log';

  const taskRes = await call('POST', '/tasks', {
    subject_id: sub.id,
    title: 'Lista de logaritmos',
    date: '2026-11-30',
    syllabus_key: topicKey,
  });
  assert.equal(taskRes.status, 201);
  assert.equal(taskRes.data.syllabus_key, topicKey);

  const startRes = await call('POST', '/timer/start', {
    subject_id: sub.id,
    task_id: taskRes.data.id,
    mode: 'stopwatch',
  });
  assert.equal(startRes.status, 200);
  assert.equal(startRes.data.timer.syllabus_key, topicKey);

  // Backdate started_at by 120 seconds so stop persists a session segment
  db.prepare('UPDATE running_timer SET started_at = ? WHERE id = 1').run(Date.now() - 120_000);

  const stopRes = await call('POST', '/timer/stop', { note: 'Concluído' });
  assert.equal(stopRes.status, 200);
  assert.equal(stopRes.data.savedIds.length, 1);

  const sessionsRes = await call('GET', `/sessions?syllabusKey=${encodeURIComponent(topicKey)}`);
  assert.equal(sessionsRes.status, 200);
  assert.equal(sessionsRes.data.length, 1);
  assert.equal(sessionsRes.data[0].syllabus_key, topicKey);

  db.close();
});

test('practice_log CRUD, validation, summary, mastery, and topic detail work end to end', async () => {
  const { db, dbLike, call } = createTestHarness();
  const now = Date.now();
  seedRichDemoData(dbLike, '2026-11-30', now);

  const invalidRes = await call('POST', '/practice', {
    total: 10,
    correct: 12,
    source: 'lista',
  });
  assert.equal(invalidRes.status, 400);

  const createRes = await call('POST', '/practice', {
    date: '2026-11-30',
    syllabus_key: 'enem:mt:basica:razao_proporcao',
    source: 'lista',
    source_label: 'Lista ENEM Razão e Proporção',
    total: 14,
    correct: 11,
    blank: 1,
    time_sec: 1500,
    perceived_difficulty: 3,
    note: 'Atenção nas conversões de escala.',
  });
  assert.equal(createRes.status, 201);
  assert.equal(createRes.data.board, 'ENEM');
  assert.equal(createRes.data.area, 'MT');

  const patchRes = await call('PATCH', `/practice/${createRes.data.id}`, {
    correct: 12,
  });
  assert.equal(patchRes.status, 200);
  assert.equal(patchRes.data.correct, 12);

  const summaryRes = await call('GET', `/practice/summary?syllabus_key=${encodeURIComponent('enem:mt:basica:razao_proporcao')}`);
  assert.equal(summaryRes.status, 200);
  assert.equal(summaryRes.data.totalQuestions, 14);
  assert.equal(summaryRes.data.totalCorrect, 12);
  assert.equal(summaryRes.data.accuracyPct, 86);

  const masteryRes = await call('GET', '/syllabus/mastery');
  assert.equal(masteryRes.status, 200);
  assert.equal(masteryRes.data.masteryMode, 'automatico');
  assert.ok(masteryRes.data.topics.length > 50);
  assert.ok(masteryRes.data.coolingTopics.some((t: any) => t.topicKey === 'enem:mt:basica:porcentagem'));

  const detailRes = await call('GET', `/syllabus/topic/${encodeURIComponent('enem:mt:func:exponencial_log')}`);
  assert.equal(detailRes.status, 200);
  assert.equal(detailRes.data.topic.key, 'enem:mt:func:exponencial_log');
  assert.ok(detailRes.data.practiceLogs.length >= 1);
  assert.ok(detailRes.data.studySessions.length >= 1);
  assert.ok(detailRes.data.suggestedNextStep.label.length > 0);

  const notFoundRes = await call('GET', '/syllabus/topic/nao_existe');
  assert.equal(notFoundRes.status, 404);

  const delRes = await call('DELETE', `/practice/${createRes.data.id}`);
  assert.equal(delRes.status, 200);
  const afterDel = await call('GET', `/practice/summary?syllabus_key=${encodeURIComponent('enem:mt:basica:razao_proporcao')}`);
  assert.equal(afterDel.data.totalQuestions, 0);

  db.close();
});

test('ENEM past editions support Regular, PPL, Reaplicação, and custom Outros types without collision', async () => {
  const { db, call } = createTestHarness();

  const regRes = await call('POST', '/enem/years', {
    year: 2027,
    application_type: 'Regular',
    color: '#FF7A1F',
  });
  assert.equal(regRes.status, 201);
  assert.equal(regRes.data.edition_key, '2027::Regular');

  const pplRes = await call('POST', '/enem/years', {
    year: 2027,
    application_type: 'PPL',
    color: '#8B5CF6',
  });
  assert.equal(pplRes.status, 201);
  assert.equal(pplRes.data.edition_key, '2027::PPL');

  const reapRes = await call('POST', '/enem/years', {
    year: 2027,
    application_type: 'Reaplicação',
    color: '#10B981',
  });
  assert.equal(reapRes.status, 201);

  const invalidCustom = await call('POST', '/enem/years', {
    year: 2027,
    application_type: 'Outros',
    custom_type: ' ',
  });
  assert.equal(invalidCustom.status, 400);

  const customRes = await call('POST', '/enem/years', {
    year: 2027,
    application_type: 'Outros',
    custom_type: 'Edição Libras',
    color: '#0EA5E9',
  });
  assert.equal(customRes.status, 201);
  assert.equal(customRes.data.application_type, 'Edição Libras');
  assert.equal(customRes.data.edition_key, '2027::Edição Libras');

  const dupRes = await call('POST', '/enem/years', {
    year: 2027,
    application_type: 'PPL',
  });
  assert.equal(dupRes.status, 409);

  const listRes = await call('GET', '/enem/years');
  assert.equal(listRes.status, 200);
  const for2027 = (listRes.data as any[]).filter((y) => y.year === 2027);
  assert.equal(for2027.length, 4);
  assert.deepEqual(
    for2027.map((y) => y.application_type),
    ['Regular', 'PPL', 'Reaplicação', 'Edição Libras']
  );

  const patchRes = await call('PATCH', '/enem/years/2027', {
    application_type: 'PPL',
    color: '#EF4444',
  });
  assert.equal(patchRes.status, 200);

  const listAfterPatch = await call('GET', '/enem/years');
  const pplAfter = (listAfterPatch.data as any[]).find((y) => y.edition_key === '2027::PPL');
  const regAfter = (listAfterPatch.data as any[]).find((y) => y.edition_key === '2027::Regular');
  assert.equal(pplAfter.color, '#EF4444');
  assert.equal(regAfter.color, '#FF7A1F');

  db.close();
});

test('POST /practice atomically creates up to 10 errors and schedules/updates SRS review only when accuracy < 70%', async () => {
  const { db, call } = createTestHarness();
  const topicKey = 'enem:mt:func:exponencial_log';
  const sub = db.prepare('SELECT id FROM subjects LIMIT 1').get() as { id: number };

  // 15 total, 2 correct, 1 blank = 12 wrong (13% accuracy) -> capped at 10 errors + creates content_review
  const firstRes = await call('POST', '/practice', {
    date: '2026-12-10',
    syllabus_key: topicKey,
    subject_id: sub.id,
    source: 'lista',
    total: 15,
    correct: 2,
    blank: 1,
    perceived_difficulty: 4,
    note: 'Errei propriedades de log.',
    create_errors: true,
    schedule_review: true,
  });
  assert.equal(firstRes.status, 201);
  assert.equal(firstRes.data.errors_created, 10);
  assert.equal(firstRes.data.review_action, 'created');
  assert.ok(typeof firstRes.data.review_next_date === 'string');

  const errorsRows = db
    .prepare("SELECT origin, reviewed, review_interval_days, next_review_date, syllabus_key FROM errors WHERE syllabus_key = ? AND deleted_at IS NULL")
    .all(topicKey) as Array<{
    origin: string;
    reviewed: number;
    review_interval_days: number;
    next_review_date: string;
    syllabus_key: string;
  }>;
  assert.equal(errorsRows.length, 10);
  assert.equal(errorsRows[0].origin, 'questões');
  assert.equal(errorsRows[0].reviewed, 0);
  assert.equal(errorsRows[0].review_interval_days, 1);
  assert.equal(errorsRows[0].next_review_date, addDaysISO('2026-12-10', 1));

  // Second call below 70% logs onto existing content_review without duplicating it
  const secondRes = await call('POST', '/practice', {
    date: '2026-12-11',
    syllabus_key: topicKey,
    subject_id: sub.id,
    source: 'lista',
    total: 10,
    correct: 6, // 60% < 70%
    blank: 0,
    create_errors: false,
    schedule_review: true,
  });
  assert.equal(secondRes.status, 201);
  assert.equal(secondRes.data.errors_created, 0);
  assert.equal(secondRes.data.review_action, 'logged');

  const reviewsCount = db
    .prepare('SELECT COUNT(*) as c FROM content_reviews WHERE syllabus_key = ? AND deleted_at IS NULL')
    .get(topicKey) as { c: number };
  assert.equal(reviewsCount.c, 1);

  const logsCount = db
    .prepare(
      `SELECT COUNT(*) as c FROM content_review_logs l
       JOIN content_reviews cr ON cr.id = l.content_review_id
       WHERE cr.syllabus_key = ?`
    )
    .get(topicKey) as { c: number };
  assert.equal(logsCount.c, 2);

  // Accuracy >= 70% should NOT trigger schedule_review even if passed true
  const highAccRes = await call('POST', '/practice', {
    date: '2026-12-12',
    syllabus_key: 'enem:mt:basica:razao_proporcao',
    subject_id: sub.id,
    source: 'lista',
    total: 10,
    correct: 8, // 80% >= 70%
    blank: 0,
    create_errors: false,
    schedule_review: true,
  });
  assert.equal(highAccRes.status, 201);
  assert.equal(highAccRes.data.review_action, null);
  assert.equal(highAccRes.data.review_next_date, null);

  const highAccReviews = db
    .prepare('SELECT COUNT(*) as c FROM content_reviews WHERE syllabus_key = ? AND deleted_at IS NULL')
    .get('enem:mt:basica:razao_proporcao') as { c: number };
  assert.equal(highAccReviews.c, 0);

  // Planner dueReviewsBreakdown exposes contentReviewsDue without breaking existing totals
  db.prepare(
    "UPDATE content_reviews SET next_review_date = '2020-01-01' WHERE syllabus_key = ?"
  ).run(topicKey);
  const plannerRes = await call('GET', '/planner');
  assert.equal(plannerRes.status, 200);
  const plannerBreakdown = (plannerRes.data as { dueReviewsBreakdown?: { contentReviewsDue?: number } }).dueReviewsBreakdown;
  assert.equal(plannerBreakdown?.contentReviewsDue, 1);

  db.close();
});

