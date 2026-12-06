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
import { registerExamsEssaysBackupRoutes } from './routes/examsEssaysBackupRoutes.ts';
import type { ErrorFile, ErrorNote, Exam, ExamDiagnosticsPayload } from '../types.ts';
import type {
  AppRequest,
  AppResponse,
  AppRouterLike,
  BackendPlatform,
  DbLike,
  RouteHandler,
  UploadedFilePayload,
} from './types.ts';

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

function createFase4Harness() {
  const db = new Database(':memory:');
  db.pragma('foreign_keys = ON');
  const dbLike = db as unknown as DbLike;
  applyPendingMigrations(dbLike);
  ensureInitialData(dbLike, 'Backups ENEM');

  const routes: Array<{ method: string; regex: RegExp; paramNames: string[]; handler: RouteHandler }> = [];
  const router: AppRouterLike = {
    get: (p, h) => routes.push({ method: 'GET', ...compilePattern(p), handler: h }),
    post: (p, h) => routes.push({ method: 'POST', ...compilePattern(p), handler: h }),
    postUpload: (p, _f, _m, _max, h) => routes.push({ method: 'POST', ...compilePattern(p), handler: h }),
    patch: (p, h) => routes.push({ method: 'PATCH', ...compilePattern(p), handler: h }),
    put: (p, h) => routes.push({ method: 'PUT', ...compilePattern(p), handler: h }),
    delete: (p, h) => routes.push({ method: 'DELETE', ...compilePattern(p), handler: h }),
  };

  const archives = new Map<string, Uint8Array>();
  const storedFiles = new Map<string, Uint8Array>();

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
      const name = `${storedFiles.size + 1}-${f.originalname || 'file.png'}`;
      storedFiles.set(name, f.buffer ?? new Uint8Array());
      return { storedName: name, size: f.size || f.buffer?.byteLength || 0 };
    },
    async readStoredFile(name) {
      return storedFiles.get(name) ?? null;
    },
    async deleteStoredFile(name) {
      storedFiles.delete(name);
    },
    async listStoredFiles() {
      return Array.from(storedFiles.entries()).map(([name, data]) => ({ name, data }));
    },
    async clearStoredFiles() {
      storedFiles.clear();
    },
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
    sendBinary(res, data, mime, filename) {
      res.setHeader('Content-Type', mime);
      res.setHeader('X-Filename', filename);
      res.send(data);
    },
  };

  registerExamsEssaysBackupRoutes(router, dbLike, platform);

  async function call<T = unknown>(
    method: string,
    rawUrl: string,
    body?: Record<string, unknown>,
    files?: UploadedFilePayload[]
  ): Promise<{ status: number; data: T; headers: Record<string, string> }> {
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
      const headers: Record<string, string> = {};
      const req: AppRequest = { params, query, body: body ?? {}, files };
      const res: AppResponse = {
        status(c) {
          status = c;
          return this;
        },
        json(d) {
          data = d;
        },
        setHeader(k, v) {
          headers[k] = v;
        },
        send(d) {
          data = d;
        },
      };
      await r.handler(req, res);
      return { status, data: data as T, headers };
    }
    throw new Error(`No route matched ${method} ${pathname}`);
  }

  return { db, dbLike, platform, call, storedFiles };
}

test('Fase 4 backend: exam calibration/fatigue, splits diagnostics, error_files upload & backup roundtrip', async () => {
  const { db, dbLike, platform, call, storedFiles } = createFase4Harness();
  try {
    const now = Date.now();
    const sessId = Number(
      db
        .prepare("INSERT INTO exam_sessions (name, color, kind, is_system, archived, created_at, updated_at) VALUES ('Testes', '#FF7A1F', 'custom', 0, 0, ?, ?)")
        .run(now, now).lastInsertRowid
    );

    const createdExam = await call<Exam>('POST', '/exams', {
      session_id: sessId,
      name: 'Simulado Fase 4',
      date: '2026-05-01',
      exam_board: 'ENEM',
      split_mode: 'day',
      day_choice: '1',
      predicted_percent: 82,
      predicted_score: 760,
    });
    assert.equal(createdExam.status, 201);
    assert.equal(createdExam.data.predicted_percent, 82);
    assert.equal(createdExam.data.predicted_score, 760);

    const examId = createdExam.data.id;
    const blocks = createdExam.data.blocks ?? [];
    assert.equal(blocks.length, 2);

    const savedBlocks = await call<Exam>('PUT', `/exams/${examId}/blocks`, {
      status: 'done',
      blocks: [
        { id: blocks[0].id, area: 'LC', questions: 45, correct: 36, blank: 0, annulled: 0, tri_score: 710, time_sec: 0 },
        { id: blocks[1].id, area: 'CH', questions: 45, correct: 27, blank: 0, annulled: 0, tri_score: 650, time_sec: 0 },
      ],
    });
    assert.equal(savedBlocks.status, 200);

    await call('PATCH', `/exams/${examId}`, {
      perceived_fatigue: 4,
      calibration_note: 'Cansado nas últimas 20 questões',
    });

    await call('POST', `/exams/${examId}/timer/finish`, {
      duration_sec: 18000,
      splits: [
        { label: 'Linguagens', at_sec: 7200 },
        { label: 'Humanas', at_sec: 18000 },
      ],
    });

    // Error + triage + error_files upload (PNG magic header)
    const createdErr = await call<ErrorNote>('POST', '/errors', {
      origin: 'Simulado Fase 4',
      exam_id: examId,
      area: 'CH',
      topic: 'Revolução Industrial',
      reason: 'tempo',
      is_careless_easy: 1,
    });
    assert.equal(createdErr.status, 201);
    assert.equal(createdErr.data.triage_status, 'pending');
    assert.equal(createdErr.data.is_careless_easy, 1);

    const pngHeader = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]);
    const uploaded = await call<ErrorFile[]>(
      'POST',
      `/errors/${createdErr.data.id}/files`,
      {},
      [{ originalname: 'questao.png', mimetype: 'image/png', size: pngHeader.byteLength, buffer: pngHeader }]
    );
    assert.equal(uploaded.status, 201);
    assert.equal(uploaded.data.length, 1);
    const fileId = uploaded.data[0].id;

    // Serve binary via /files/error/:id
    const served = await call<Uint8Array>('GET', `/files/error/${fileId}`);
    assert.equal(served.status, 200);
    assert.equal(served.headers['Content-Type'], 'image/png');
    assert.equal(served.data.byteLength, pngHeader.byteLength);

    // Batch triage
    const batch = await call<{ ok: boolean; updated: number }>('POST', '/errors/triage/batch', {
      ids: [createdErr.data.id],
      reason: 'desatencao',
      is_careless_easy: 1,
      action_plan: 'Marcar comando antes de ler alternativas',
    });
    assert.equal(batch.status, 200);
    assert.equal(batch.data.updated, 1);

    // Diagnostics route (must not be shadowed by /exams/:id)
    const diag = await call<ExamDiagnosticsPayload>('GET', '/exams/diagnostics');
    assert.equal(diag.status, 200);
    assert.equal(diag.data.status, 'ok');
    assert.equal(diag.data.doneExamsCount, 1);
    assert.equal(diag.data.fatigue.fatigueDetected, true);
    assert.equal(diag.data.pace.examsWithSplitsCount, 1);
    assert.equal(diag.data.pace.latestSplits[0].segments.length, 2);
    assert.equal(diag.data.calibration.biasLabel, 'otimista');

    // Backup archive roundtrip preserves error_files
    const archive = await createBackupArchive(dbLike, platform, { kind: 'manual', includeUploads: true });
    const bytes = await platform.readBackupArchive(platform.defaultBackupDir, archive.filename);
    assert.ok(bytes);
    const parsed = parseAndVerifyBackupBytes(bytes);
    assert.ok((parsed.data.error_files ?? []).length >= 1);

    db.prepare('DELETE FROM error_files').run();
    storedFiles.clear();
    const restored = await commitBackupRestore(dbLike, platform, bytes, 'replace', 'RESTAURAR');
    assert.equal(restored.restoredMode, 'replace');
    assert.equal((db.prepare('SELECT COUNT(*) as c FROM error_files').get() as { c: number }).c, 1);
    assert.ok(storedFiles.size >= 1);

    // Delete file cleans up row and stored byte
    const del = await call<{ ok: boolean }>('DELETE', `/errors/${createdErr.data.id}/files/${fileId}`);
    assert.equal(del.status, 200);
    assert.equal((db.prepare('SELECT COUNT(*) as c FROM error_files').get() as { c: number }).c, 0);
  } finally {
    db.close();
  }
});
