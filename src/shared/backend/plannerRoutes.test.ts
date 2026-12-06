import test from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import { applyPendingMigrations } from './schema.ts';
import { ensureInitialData } from './seed.ts';
import {
  commitBackupRestore,
  createBackupArchive,
  parseAndVerifyBackupBytes,
} from './backup.ts';
import { registerPlannerRoutes } from './routes/plannerRoutes.ts';
import type { PlannerOverviewPayload, StudyPlanBlock } from '../types.ts';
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

  const archives = new Map<string, Uint8Array>();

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
    async saveBackupArchive(_d, fn, data) {
      archives.set(fn, data);
      return fn;
    },
    async readBackupArchive(_d, fn) {
      return archives.get(fn) ?? null;
    },
    async deleteBackupArchive(_d, fn) {
      archives.delete(fn);
    },
    sendBinary() {},
  };

  registerPlannerRoutes(router, dbLike, platform);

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
    throw new Error(`Route not found: ${method} ${pathname}`);
  }

  return { db, dbLike, platform, archives, call };
}

test('plannerRoutes handles config, adaptive week generation, preserving done blocks, manual blocks, and backup roundtrip', async () => {
  const { db, dbLike, platform, archives, call } = createTestHarness();

  const initial = await call<PlannerOverviewPayload>('GET', '/planner?weekStart=2026-11-30');
  assert.equal(initial.status, 200);
  assert.equal(initial.data.config.board, 'ENEM');
  assert.equal(initial.data.weekStart, '2026-11-30');
  assert.ok(initial.data.topPriorities.length >= 5);
  assert.equal(initial.data.projection.status, 'insufficient_data');

  const updatedCfg = await call<PlannerOverviewPayload>('PUT', '/planner/config?weekStart=2026-11-30', {
    target_course: 'Engenharia de Computação',
    target_score: 760,
    weekly_hours_target: 24,
    weight_mt: 3,
    available_days: ['seg', 'ter', 'qua', 'qui', 'sex'],
  });
  assert.equal(updatedCfg.status, 200);
  assert.equal(updatedCfg.data.config.target_course, 'Engenharia de Computação');
  assert.equal(updatedCfg.data.config.weight_mt, 3);
  assert.deepEqual(updatedCfg.data.config.available_days, ['seg', 'ter', 'qua', 'qui', 'sex']);

  const generated = await call<PlannerOverviewPayload>('POST', '/planner/generate', {
    weekStart: '2026-11-30',
  });
  assert.equal(generated.status, 201);
  assert.ok(generated.data.blocks.length >= 4);
  assert.ok(generated.data.blocks.some((b) => b.kind === 'essay'));

  const firstBlock = generated.data.blocks[0];
  const markedDone = await call<StudyPlanBlock>('PATCH', `/planner/blocks/${firstBlock.id}`, {
    status: 'done',
  });
  assert.equal(markedDone.status, 200);
  assert.equal(markedDone.data.status, 'done');
  assert.ok(markedDone.data.completed_at !== null);

  // Regenerating must preserve the 'done' block
  const regenerated = await call<PlannerOverviewPayload>('POST', '/planner/generate', {
    weekStart: '2026-11-30',
  });
  assert.equal(regenerated.status, 201);
  assert.ok(regenerated.data.blocks.some((b) => b.id === firstBlock.id && b.status === 'done'));

  // Manual block CRUD
  const manual = await call<StudyPlanBlock>('POST', '/planner/blocks', {
    plan_date: '2026-12-02',
    kind: 'practice',
    title: 'Bateria manual de Geometria',
    duration_min: 50,
  });
  assert.equal(manual.status, 201);
  assert.equal(manual.data.week_start, '2026-11-30');

  const del = await call<{ ok: boolean }>('DELETE', `/planner/blocks/${manual.data.id}`);
  assert.equal(del.status, 200);
  assert.equal(del.data.ok, true);

  // Verify backup export/restore preserves study_plan_config & study_plan_blocks
  const archive = await createBackupArchive(dbLike, platform, {
    kind: 'manual',
    customName: 'Teste planner',
    includeUploads: false,
  });
  const archiveBytes = archives.get(archive.filename)!;
  const parsed = parseAndVerifyBackupBytes(archiveBytes);
  assert.ok(Array.isArray(parsed.data.study_plan_config));
  assert.equal(parsed.data.study_plan_config.length, 1);
  assert.ok(parsed.data.study_plan_blocks.length >= 1);

  const db2 = new Database(':memory:');
  db2.pragma('foreign_keys = ON');
  applyPendingMigrations(db2 as unknown as DbLike);
  await commitBackupRestore(db2 as unknown as DbLike, platform, archiveBytes, 'replace', 'RESTAURAR');
  const restoredCfg = db2.prepare('SELECT target_course FROM study_plan_config WHERE id = 1').get() as {
    target_course: string;
  };
  assert.equal(restoredCfg.target_course, 'Engenharia de Computação');

  db.close();
  db2.close();
});

test('plannerRoutes computes linear projection when >= 4 scored ENEM exams exist', async () => {
  const { db, call } = createTestHarness();
  const now = Date.now();

  const datesAndTris = [
    { date: '2026-09-01', lc: 610, ch: 630, cn: 620, mt: 650 },
    { date: '2026-09-15', lc: 630, ch: 650, cn: 650, mt: 680 },
    { date: '2026-10-01', lc: 650, ch: 670, cn: 670, mt: 710 },
    { date: '2026-10-15', lc: 670, ch: 690, cn: 700, mt: 740 },
  ];

  const sessRow = db.prepare('SELECT id FROM exam_sessions ORDER BY id ASC LIMIT 1').get() as { id: number };
  const sessionId = sessRow.id;

  for (let i = 0; i < datesAndTris.length; i += 1) {
    const item = datesAndTris[i];
    const exInfo = db
      .prepare(
        `INSERT INTO exams (session_id, exam_board, name, date, status, color, split_mode, delivery_mode, duration_sec, created_at, updated_at)
         VALUES (?, 'ENEM', ?, ?, 'done', '#FF7A1F', 'area', 'printed', 18000, ?, ?)`
      )
      .run(sessionId, `Simulado Proj ${i + 1}`, item.date, now, now);
    const examId = Number(exInfo.lastInsertRowid);
    for (const [area, tri] of [
      ['LC', item.lc],
      ['CH', item.ch],
      ['CN', item.cn],
      ['MT', item.mt],
    ] as const) {
      db.prepare(
        'INSERT INTO exam_blocks (exam_id, area, questions, correct, blank, tri_score, time_sec) VALUES (?, ?, 45, 32, 0, ?, 4000)'
      ).run(examId, area, tri);
    }
  }

  const res = await call<PlannerOverviewPayload>('GET', '/planner?weekStart=2026-11-30');
  assert.equal(res.status, 200);
  assert.notEqual(res.data.projection.status, 'insufficient_data');
  assert.ok(res.data.projection.pointsCount >= 4);
  assert.ok((res.data.projection.projectedScore ?? 0) > 650);
  assert.ok((res.data.projection.weeklyRate ?? 0) > 0);

  db.close();
});
