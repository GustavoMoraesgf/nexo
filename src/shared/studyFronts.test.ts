import test from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import { ALL_SYLLABUS_TOPICS } from './syllabusData.ts';
import {
  nextFrontCode,
  suggestFrontsBatch,
  suggestFrontsForSubject,
} from './studyFronts.ts';
import { WEEKLY_BLOCK_TYPE_META, resolveBlockTypeMeta } from './weeklySchedule.ts';
import { applyPendingMigrations } from './backend/schema.ts';
import { ensureInitialData } from './backend/seed.ts';
import { initAuthSchema } from './backend/auth.ts';
import { registerStudyFrontsRoutes } from './backend/routes/studyFrontsRoutes.ts';
import { registerWeeklyScheduleRoutes } from './backend/routes/weeklyScheduleRoutes.ts';
import type {
  StudyFrontRecord,
  StudyFrontsOverviewPayload,
  WeeklySchedulePayload,
  WeeklyScheduleTemplate,
} from './types.ts';
import type {
  AppRequest,
  AppResponse,
  AppRouterLike,
  BackendPlatform,
  DbLike,
  RouteHandler,
} from './backend/types.ts';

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

function createFrontsHarness() {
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

  registerStudyFrontsRoutes(router, dbLike, platform);
  registerWeeklyScheduleRoutes(router, dbLike, platform);

  async function call<T = unknown>(
    method: string,
    rawUrl: string,
    body?: Record<string, unknown>
  ): Promise<{ status: number; data: T }> {
    const [pathname, qs] = rawUrl.split('?');
    const query: Record<string, string> = {};
    if (qs) {
      new URLSearchParams(qs).forEach((v, k) => {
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
      let status = 200;
      let data: unknown = {};
      const req: AppRequest = { params, query, body: body ?? {} };
      const res: AppResponse = {
        status(c) {
          status = c;
          return this;
        },
        json(d) {
          data = d;
        },
        setHeader() {},
        send(d) {
          data = d;
        },
      };
      await r.handler(req, res);
      return { status, data: data as T };
    }
    throw new Error(`Route not found: ${method} ${rawUrl}`);
  }

  return { db: dbLike, call };
}

test('nextFrontCode increments sequentially across Frente A, Frente B, Frente C', () => {
  assert.equal(nextFrontCode([]), 'Frente A');
  assert.equal(nextFrontCode(['Frente A']), 'Frente B');
  assert.equal(nextFrontCode(['Frente A', 'Frente B']), 'Frente C');
  assert.equal(nextFrontCode(['Frente A', 'Frente C']), 'Frente B');
});

test('suggestFrontsForSubject generates curated 3-front and flexible 2/4-front splits linked to real syllabus keys', () => {
  const validKeys = new Set(ALL_SYLLABUS_TOPICS.map((t) => t.key));

  const bio3 = suggestFrontsForSubject({
    subjectId: 1,
    subjectName: 'Biologia',
    board: 'ENEM',
    frontCount: 3,
  });
  assert.equal(bio3.fronts.length, 3);
  assert.deepEqual(
    bio3.fronts.map((f) => f.code),
    ['Frente A', 'Frente B', 'Frente C']
  );

  const seenBioKeys = new Set<string>();
  for (const front of bio3.fronts) {
    assert.ok(front.name.length > 0);
    assert.ok(front.topics.length > 0, `${front.code} deve ter tópicos do edital`);
    for (const t of front.topics) {
      assert.ok(validKeys.has(t.syllabus_key), `Chave inválida: ${t.syllabus_key}`);
      assert.ok(!seenBioKeys.has(t.syllabus_key), `Tópico duplicado entre frentes: ${t.syllabus_key}`);
      seenBioKeys.add(t.syllabus_key);
    }
  }

  const batch = suggestFrontsBatch({
    board: 'UNIRV',
    requests: [
      { subjectId: 1, subjectName: 'Matemática', frontCount: 2 },
      { subjectId: 2, subjectName: 'Física', frontCount: 4 },
    ],
  });
  assert.equal(batch.length, 2);
  assert.equal(batch[0].fronts.length, 2);
  assert.equal(batch[1].fronts.length, 4);
  assert.equal(batch[1].fronts[3].code, 'Frente D');
});

test('WEEKLY_BLOCK_TYPE_META includes built-in Frentes block type', () => {
  assert.ok(WEEKLY_BLOCK_TYPE_META.front);
  assert.equal(WEEKLY_BLOCK_TYPE_META.front.label, 'Frentes');
  assert.equal(resolveBlockTypeMeta('front', []).label, 'Frentes');
});

test('study fronts CRUD, batch suggestions, topic progress, and Cronograma front_id sync work end-to-end', async () => {
  const { db, call } = createFrontsHarness();

  const bioSubject = db
    .prepare("SELECT id, name, color FROM subjects WHERE lower(name) LIKE '%bio%' LIMIT 1")
    .get() as { id: number; name: string; color: string } | undefined;
  assert.ok(bioSubject, 'Seed deve conter Biologia');

  const bioSyllabus = ALL_SYLLABUS_TOPICS.filter(
    (t) => t.board === 'ENEM' && t.discipline.toLowerCase().includes('biologia')
  ).slice(0, 3);
  assert.ok(bioSyllabus.length >= 2);

  // 1) Manual creation with syllabus + custom topics
  const createRes = await call<StudyFrontRecord>('POST', '/study-fronts', {
    subject_id: bioSubject.id,
    code: 'Frente A',
    name: 'Citologia e Genética',
    board: 'ENEM',
    professor: 'Prof. Samuel',
    material_name: 'Apostila Frente A',
    color: '#16A34A',
    weekly_goal_minutes: 180,
    topics: [
      { syllabus_key: bioSyllabus[0].key },
      { custom_title: 'Exercícios extras de mitose' },
    ],
  });
  assert.equal(createRes.status, 201);
  assert.equal(createRes.data.code, 'Frente A');
  assert.equal(createRes.data.topics_count, 2);
  assert.equal(createRes.data.progress_pct, 0);

  // 2) Update one topic status -> dominado updates progress_pct to 50%
  const firstTopicId = createRes.data.topics[0].id;
  const patchTopic = await call<StudyFrontRecord>(
    'PATCH',
    `/study-fronts/${createRes.data.id}/topics/${firstTopicId}`,
    { status: 'dominado' }
  );
  assert.equal(patchTopic.status, 200);
  assert.equal(patchTopic.data.completed_topics_count, 1);
  assert.equal(patchTopic.data.progress_pct, 50);

  // 3) Connect Frente A to Cronograma Semanal (template + batch-create)
  const tplRes = await call<WeeklyScheduleTemplate[]>('POST', '/weekly-schedule/templates', {
    title: `${bioSubject.name} — Frente A: Citologia e Genética`,
    block_type: 'front',
    days_of_week: [1, 3],
    start_time: '08:00',
    end_time: '09:00',
    subject_id: bioSubject.id,
    front_id: createRes.data.id,
    color: '#16A34A',
    priority: 'high',
    splitBySlots: true,
  });
  assert.equal(tplRes.status, 201);
  assert.equal(tplRes.data.length, 2);
  assert.equal(tplRes.data[0].front_id, createRes.data.id);
  assert.equal(tplRes.data[0].front_code, 'Frente A');

  // Verify Cronograma GET hydrates front_code and front_name
  const schedRes = await call<WeeklySchedulePayload>('GET', '/weekly-schedule?weekStart=2026-12-07');
  assert.equal(schedRes.status, 200);
  const frontEntries = schedRes.data.entries.filter((e) => e.front_id === createRes.data.id);
  assert.equal(frontEntries.length, 2);
  assert.equal(frontEntries[0].block_type, 'front');
  assert.equal(frontEntries[0].front_code, 'Frente A');
  assert.equal(frontEntries[0].front_name, 'Citologia e Genética');

  // Verify batch-create (copy/paste + Excel drag-fill) preserves front_id
  const pasteRes = await call<{ ok: boolean; createdCount: number }>('POST', '/weekly-schedule/batch-create', {
    mode: 'template',
    cells: [{ day_of_week: 5, start_time: '10:00', end_time: '11:00' }],
    block: {
      title: `${bioSubject.name} — Frente A`,
      block_type: 'front',
      subject_id: bioSubject.id,
      front_id: createRes.data.id,
      color: '#16A34A',
      priority: 'normal',
    },
  });
  assert.equal(pasteRes.status, 201);
  assert.equal(pasteRes.data.createdCount, 1);

  // Insert practice_log entries linked to Frente A's syllabus_key and verify overview aggregation
  db.prepare(
    `INSERT INTO practice_log
     (date, syllabus_key, subject_id, area, board, source, total, correct, blank, created_at, updated_at)
     VALUES (?, ?, ?, 'CN', 'ENEM', 'lista', 20, 15, 0, ?, ?)`
  ).run('2026-12-10', bioSyllabus[0].key, bioSubject.id, Date.now(), Date.now());

  // Verify GET /study-fronts computes weekly planned minutes (3 blocks x 60m = 180m) + question aggregates
  const overviewRes = await call<StudyFrontsOverviewPayload>('GET', '/study-fronts');
  assert.equal(overviewRes.status, 200);
  const hydratedFront = overviewRes.data.fronts.find((f) => f.id === createRes.data.id);
  assert.ok(hydratedFront);
  assert.equal(hydratedFront.template_minutes_per_week, 180);
  assert.equal(hydratedFront.questions_done_total, 20);
  assert.equal(hydratedFront.questions_correct_total, 15);
  assert.equal(hydratedFront.questions_accuracy_pct, 75);

  // 4) System batch suggestion & batch-create
  const suggestRes = await call<{ groups: Array<{ subject_id: number | null; subject_name: string; fronts: Array<{ code: string; name: string; description: string; color: string; board: string; weekly_goal_minutes: number; topics: Array<{ syllabus_key: string }> }> }> }>(
    'POST',
    '/study-fronts/suggest',
    {
      board: 'ENEM',
      requests: [{ subjectId: bioSubject.id, subjectName: bioSubject.name, frontCount: 2 }],
    }
  );
  assert.equal(suggestRes.status, 200);
  assert.equal(suggestRes.data.groups.length, 1);
  assert.equal(suggestRes.data.groups[0].fronts.length, 2);

  const batchCreateRes = await call<{ ok: boolean; createdCount: number }>(
    'POST',
    '/study-fronts/batch-create',
    {
      fronts: suggestRes.data.groups[0].fronts.map((f) => ({
        subject_id: bioSubject.id,
        code: `${f.code} Sugerida`,
        name: f.name,
        board: f.board,
        description: f.description,
        color: f.color,
        weekly_goal_minutes: f.weekly_goal_minutes,
        topics: f.topics.map((t) => ({ syllabus_key: t.syllabus_key })),
      })),
    }
  );
  assert.equal(batchCreateRes.status, 201);
  assert.equal(batchCreateRes.data.createdCount, 2);
});

test('app_updates automatically seeds recent Cronograma and Frentes updates without exposing stealth monitoring', () => {
  const authDb = new Database(':memory:');
  const dbLike = authDb as unknown as DbLike;
  initAuthSchema(dbLike);

  const updates = dbLike
    .prepare('SELECT slug, title, summary, highlights_json FROM app_updates ORDER BY published_at DESC')
    .all() as Array<{ slug: string; title: string; summary: string; highlights_json: string }>;

  const slugs = updates.map((u) => u.slug);
  assert.ok(slugs.includes('2026-12-frentes-edital-cronograma'));
  assert.ok(slugs.includes('2026-12-cronograma-enem2027-perfil'));

  const combinedText = updates
    .map((u) => `${u.title} ${u.summary} ${u.highlights_json}`.toLowerCase())
    .join(' ');

  assert.ok(!combinedText.includes('computador'), 'Changelog não deve citar monitoramento por computador');
  assert.ok(!combinedText.includes('celular'), 'Changelog não deve citar monitoramento por celular');
  assert.ok(!combinedText.includes('site aberto'), 'Changelog não deve citar presença ao vivo do painel admin');
});
