import test from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import { applyPendingMigrations, SCHEMA_VERSION } from './schema.ts';
import { ensureInitialData } from './seed.ts';
import { commitBackupRestore, createBackupArchive, parseAndVerifyBackupBytes } from './backup.ts';
import { registerWeeklyScheduleRoutes } from './routes/weeklyScheduleRoutes.ts';
import { registerWeeklyTempoRoutes } from './routes/weeklyTempoRoutes.ts';
import { registerExamsEssaysBackupRoutes } from './routes/examsEssaysBackupRoutes.ts';
import type {
  Exam,
  WeeklyScheduleEntry,
  WeeklySchedulePayload,
  WeeklyScheduleTemplate,
  WeeklyTempoEntry,
  WeeklyTempoPayload,
  WeeklyTempoTemplate,
} from '../types.ts';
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

  registerWeeklyScheduleRoutes(router, dbLike, platform);
  registerWeeklyTempoRoutes(router, dbLike, platform);
  registerExamsEssaysBackupRoutes(router, dbLike, platform);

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

  return { db, dbLike, platform, call };
}

test('schema reaches version >= 14 and weekly schedule missed-block reschedule stays isolated to that single week', async () => {
  assert.ok(SCHEMA_VERSION >= 14);
  const { call, dbLike, platform } = createTestHarness();

  // Create Monday template (08:00-10:00) and Saturday Simulado template (13:00-18:30)
  const tpl1Res = await call<WeeklyScheduleTemplate[]>('POST', '/weekly-schedule/templates', {
    title: 'Matemática',
    block_type: 'study',
    day_of_week: 1,
    start_time: '08:00',
    end_time: '10:00',
    subject_id: 1,
  });
  assert.equal(tpl1Res.status, 201);

  const tpl2Res = await call<WeeklyScheduleTemplate[]>('POST', '/weekly-schedule/templates', {
    title: 'Simulado ENEM',
    block_type: 'exam',
    day_of_week: 6,
    start_time: '13:00',
    end_time: '18:30',
  });
  assert.equal(tpl2Res.status, 201);

  // Materialize Week 1 (2026-11-30)
  const w1 = await call<WeeklySchedulePayload>('GET', '/weekly-schedule?weekStart=2026-11-30');
  assert.equal(w1.status, 200);
  assert.equal(w1.data.entries.length, 2);
  const monEntry = w1.data.entries.find((e: WeeklyScheduleEntry) => e.day_of_week === 1)!;

  // Mark Monday missed -> auto-reschedules into Week 1 (e.g. Tuesday)
  const fbRes = await call<{
    entry: { id: number; status: string; rescheduled_to_entry_id: number | null };
    rescheduledEntry: { id: number; week_start: string; day_of_week: number; rescheduled_from_id: number | null } | null;
  }>('POST', `/weekly-schedule/entries/${monEntry.id}/feedback`, {
    status: 'missed',
    auto_reschedule: true,
    feedback_note: 'Imprevisto hoje',
  });
  assert.equal(fbRes.status, 200);
  assert.equal(fbRes.data.entry.status, 'missed');
  assert.ok(fbRes.data.rescheduledEntry);
  assert.equal(fbRes.data.rescheduledEntry.week_start, '2026-11-30');
  assert.ok(fbRes.data.rescheduledEntry.day_of_week > 1);
  assert.equal(fbRes.data.rescheduledEntry.rescheduled_from_id, monEntry.id);

  // Verify Week 1 now has 3 entries (original missed + recovery clone + Saturday simulado)
  const w1After = await call<WeeklySchedulePayload>('GET', '/weekly-schedule?weekStart=2026-11-30');
  assert.equal(w1After.data.entries.length, 3);
  assert.equal(w1After.data.summary.missedBlocks, 1);
  assert.equal(w1After.data.summary.rescheduledBlocks, 1);

  // CRITICAL: Week 2 (2026-12-07) automatically reverts to exact standard Semana Padrão!
  const w2 = await call<WeeklySchedulePayload>('GET', '/weekly-schedule?weekStart=2026-12-07');
  assert.equal(w2.status, 200);
  assert.equal(w2.data.entries.length, 2);
  assert.equal(w2.data.entries.every((e: WeeklyScheduleEntry) => e.status === 'pending' && e.rescheduled_from_id === null), true);

  // Reset Week 1 back to standard schedule removes recovery clone
  const resetRes = await call<WeeklySchedulePayload>('POST', '/weekly-schedule/reset-week', {
    weekStart: '2026-11-30',
  });
  assert.equal(resetRes.status, 200);
  assert.equal(resetRes.data.entries.length, 2);
  assert.equal(resetRes.data.summary.missedBlocks, 0);

  // Verify backup archive includes weekly schedule tables across roundtrip
  const archive = await createBackupArchive(dbLike, platform, { kind: 'manual' });
  const archiveBytes = await platform.readBackupArchive('Backups ENEM', archive.filename);
  assert.ok(archiveBytes);
  const preview = parseAndVerifyBackupBytes(archiveBytes);
  assert.equal(preview.manifest.counts.weekly_schedule_templates, 2);
  assert.equal(preview.manifest.counts.weekly_schedule_entries, 4);

  // Restore archive into a fresh DB
  const db2 = new Database(':memory:');
  db2.pragma('foreign_keys = ON');
  const db2Like = db2 as unknown as DbLike;
  applyPendingMigrations(db2Like);
  ensureInitialData(db2Like, 'Backups ENEM');
  await commitBackupRestore(db2Like, platform, archiveBytes, 'replace', 'RESTAURAR');
  const restoredCount = (db2.prepare('SELECT COUNT(*) as c FROM weekly_schedule_templates').get() as { c: number }).c;
  assert.equal(restoredCount, 2);
});

test('POST /exams/:id/timer/finish persists target_duration_sec and independent essay_duration_sec', async () => {
  const { call, db } = createTestHarness();

  const sessId = (db.prepare("SELECT id FROM exam_sessions WHERE kind = 'custom' LIMIT 1").get() as { id: number } | undefined)?.id
    ?? Number(
      db
        .prepare("INSERT INTO exam_sessions (name, kind, color, created_at, updated_at) VALUES ('SAS', 'custom', '#FF7A1F', 1000, 1000)")
        .run().lastInsertRowid
    );

  const created = await call<Exam>('POST', '/exams', {
    session_id: sessId,
    name: 'Simulado SAS Dia 1',
    date: '2026-12-01',
    exam_board: 'ENEM',
    day_choice: '1',
  });
  assert.equal(created.status, 201);

  const finished = await call<Exam>('POST', `/exams/${created.data.id}/timer/finish`, {
    duration_sec: 14400,
    target_duration_sec: 18000,
    essay_duration_sec: 4200,
    splits: [{ label: 'Redação', at_sec: 4200 }],
  });
  assert.equal(finished.status, 200);
  assert.equal(finished.data.duration_sec, 14400);
  assert.equal(finished.data.target_duration_sec, 18000);
  assert.equal(finished.data.essay_duration_sec, 4200);
});

test('PUT /weekly-schedule/time-slots and /custom-types persist and work with custom block types in GET /weekly-schedule', async () => {
  const { call } = createTestHarness();

  const slotsRes = await call<{ timeSlots: Array<{ id: string; start_time: string; end_time: string }> }>(
    'PUT',
    '/weekly-schedule/time-slots',
    {
      timeSlots: [
        { id: 'slot-1000-1100', start_time: '10:00', end_time: '11:00' },
        { id: 'slot-0800-0900', start_time: '08:00', end_time: '09:00' },
        { id: 'slot-0800-0900-dup', start_time: '08:00', end_time: '09:00' },
      ],
    }
  );
  assert.equal(slotsRes.status, 200);
  assert.equal(slotsRes.data.timeSlots.length, 2);
  assert.equal(slotsRes.data.timeSlots[0].start_time, '08:00');
  assert.equal(slotsRes.data.timeSlots[1].start_time, '10:00');

  const typesRes = await call<{ customBlockTypes: Array<{ key: string; label: string; shortLabel: string; defaultColor: string; description: string }> }>(
    'PUT',
    '/weekly-schedule/custom-types',
    {
      customBlockTypes: [
        {
          key: 'custom_monitoria',
          label: 'Monitoria Química',
          shortLabel: 'Monitoria',
          defaultColor: '#EC4899',
          description: 'Plantão de dúvidas',
        },
      ],
    }
  );
  assert.equal(typesRes.status, 200);
  assert.equal(typesRes.data.customBlockTypes.length, 1);
  assert.equal(typesRes.data.customBlockTypes[0].key, 'custom_monitoria');

  const tplCustom = await call<WeeklyScheduleTemplate[]>('POST', '/weekly-schedule/templates', {
    title: 'Plantão de Orgânica',
    block_type: 'custom_monitoria',
    day_of_week: 2,
    start_time: '08:00',
    end_time: '09:00',
    color: '#EC4899',
  });
  assert.equal(tplCustom.status, 201);
  assert.equal(tplCustom.data[0].block_type, 'custom_monitoria');

  const weekPayload = await call<WeeklySchedulePayload>('GET', '/weekly-schedule?weekStart=2026-11-30');
  assert.equal(weekPayload.status, 200);
  assert.equal(weekPayload.data.timeSlots.length, 2);
  assert.equal(weekPayload.data.customBlockTypes.length, 1);
  assert.equal(weekPayload.data.entries.length, 1);
  assert.equal(weekPayload.data.entries[0].block_type, 'custom_monitoria');
  assert.equal(weekPayload.data.summary.byBlockType[0].label, 'Monitoria Química');
  assert.equal(weekPayload.data.summary.byBlockType[0].color, '#EC4899');
  assert.equal(weekPayload.data.summary.adherencePct, 100);

  // Toggle X ("Não fiz") -> marks missed and creates clone on Wednesday
  const entryId = weekPayload.data.entries[0].id;
  const markMissed = await call<{ entry: WeeklyScheduleEntry; rescheduledEntry: WeeklyScheduleEntry | null }>(
    'POST',
    `/weekly-schedule/entries/${entryId}/feedback`,
    { status: 'missed', auto_reschedule: true, actual_minutes: 0 }
  );
  assert.equal(markMissed.status, 200);
  assert.equal(markMissed.data.entry.status, 'missed');
  assert.ok(markMissed.data.rescheduledEntry);

  // Undo ("Desfazer") -> restores to pending and cleans up untouched recovery clone
  const undoMissed = await call<{ entry: WeeklyScheduleEntry }>(
    'POST',
    `/weekly-schedule/entries/${entryId}/feedback`,
    { status: 'pending', actual_minutes: null }
  );
  assert.equal(undoMissed.status, 200);
  assert.equal(undoMissed.data.entry.status, 'pending');
  assert.equal(undoMissed.data.entry.rescheduled_to_entry_id, null);

  const afterUndo = await call<WeeklySchedulePayload>('GET', '/weekly-schedule?weekStart=2026-11-30');
  assert.equal(afterUndo.data.entries.length, 1);
  assert.equal(afterUndo.data.summary.adherencePct, 100);
});

test('weekly schedule splitBySlots, batch-create, remove-slot across all tables, and clear-all require APAGAR DADOS', async () => {
  const { call } = createTestHarness();

  // Configure 05:00-08:00 hourly slots
  const slotsRes = await call<{ timeSlots: Array<{ id: string; start_time: string; end_time: string }> }>(
    'PUT',
    '/weekly-schedule/time-slots',
    {
      timeSlots: [
        { id: 'slot-0500-0600', start_time: '05:00', end_time: '06:00' },
        { id: 'slot-0600-0700', start_time: '06:00', end_time: '07:00' },
        { id: 'slot-0700-0800', start_time: '07:00', end_time: '08:00' },
      ],
    }
  );
  assert.equal(slotsRes.status, 200);

  // Creating 05:00-08:00 with splitBySlots: true splits into 3 hourly blocks
  const tplRes = await call<WeeklyScheduleTemplate[]>('POST', '/weekly-schedule/templates', {
    title: 'Ferretto',
    block_type: 'custom_curso',
    day_of_week: 1,
    start_time: '05:00',
    end_time: '08:00',
    splitBySlots: true,
  });
  assert.equal(tplRes.status, 201);
  assert.equal(tplRes.data.length, 3);
  assert.deepEqual(
    tplRes.data.map((t) => `${t.start_time}-${t.end_time}`),
    ['05:00-06:00', '06:00-07:00', '07:00-08:00']
  );

  // Batch create (Excel drag-fill across Tuesday/Wednesday)
  const batchRes = await call<{ ok: boolean; createdCount: number }>('POST', '/weekly-schedule/batch-create', {
    mode: 'template',
    cells: [
      { day_of_week: 2, start_time: '05:00', end_time: '06:00' },
      { day_of_week: 3, start_time: '05:00', end_time: '06:00' },
      { day_of_week: 1, start_time: '05:00', end_time: '06:00' }, // duplicate -> skipped
    ],
    block: {
      title: 'Ferretto',
      block_type: 'custom_curso',
      priority: 'normal',
    },
    skipDuplicates: true,
  });
  assert.equal(batchRes.status, 201);
  assert.equal(batchRes.data.createdCount, 2);

  // Materialize week
  const w1 = await call<WeeklySchedulePayload>('GET', '/weekly-schedule?weekStart=2026-11-30');
  assert.equal(w1.data.entries.length, 5);

  // Delete 05:00-06:00 via remove-slot -> removes row and all 3 matching blocks across templates & weeks
  const rmRes = await call<{ ok: boolean; timeSlots: unknown[]; removedTemplates: number; removedEntries: number }>(
    'POST',
    '/weekly-schedule/remove-slot',
    {
      slotId: 'slot-0500-0600',
      start_time: '05:00',
      end_time: '06:00',
    }
  );
  assert.equal(rmRes.status, 200);
  assert.equal(rmRes.data.timeSlots.length, 2);
  assert.equal(rmRes.data.removedTemplates, 3);
  assert.equal(rmRes.data.removedEntries, 3);

  // Clear all rejects lowercase confirmation
  const badClear = await call('POST', '/weekly-schedule/clear-all', { confirmText: 'apagar dados' });
  assert.equal(badClear.status, 400);

  // Clear all succeeds with exact APAGAR DADOS
  const okClear = await call<{ ok: boolean; timeSlots: unknown[] }>('POST', '/weekly-schedule/clear-all', {
    confirmText: 'APAGAR DADOS',
  });
  assert.equal(okClear.status, 200);
  assert.equal(okClear.data.timeSlots.length, 0);

  const afterClear = await call<WeeklySchedulePayload>('GET', '/weekly-schedule?weekStart=2026-11-30');
  assert.equal(afterClear.data.timeSlots.length, 0);
  assert.equal(afterClear.data.templates.length, 0);
  assert.equal(afterClear.data.entries.length, 0);
});

test('Cronograma por Tempo routes handle tempo/intervalo templates, reordering, feedback, reschedule, copy-day, reset, and clear-all', async () => {
  const { call } = createTestHarness();

  // Create 1º Tempo (Biologia), Intervalo, and 2º Tempo (Matemática) on Monday (day 1)
  const bioRes = await call<WeeklyTempoTemplate[]>('POST', '/weekly-schedule/tempo/templates', {
    kind: 'tempo',
    title: 'Biologia Celular',
    duration_min: 90,
    block_type: 'study',
    day_of_week: 1,
    color: '#10B981',
  });
  assert.equal(bioRes.status, 201);
  assert.equal(bioRes.data.length, 1);

  const breakRes = await call<WeeklyTempoTemplate[]>('POST', '/weekly-schedule/tempo/templates', {
    kind: 'intervalo',
    title: 'Intervalo',
    duration_min: 15,
    day_of_week: 1,
  });
  assert.equal(breakRes.status, 201);

  const mathRes = await call<WeeklyTempoTemplate[]>('POST', '/weekly-schedule/tempo/templates', {
    kind: 'tempo',
    title: 'Matemática Básica',
    duration_min: 60,
    block_type: 'practice',
    day_of_week: 1,
    color: '#EA6A12',
  });
  assert.equal(mathRes.status, 201);

  // Materialize week
  const week1 = await call<WeeklyTempoPayload>('GET', '/weekly-schedule/tempo?weekStart=2026-11-30');
  assert.equal(week1.status, 200);
  assert.equal(week1.data.templates.length, 3);
  assert.equal(week1.data.entries.length, 3);
  assert.equal(week1.data.summary.totalTempos, 2);
  assert.equal(week1.data.summary.totalBreaks, 1);
  assert.equal(week1.data.summary.totalStudyMinutes, 150);
  assert.equal(week1.data.summary.totalBreakMinutes, 15);

  const monEntries = week1.data.entries.filter((e) => e.day_of_week === 1).sort((a, b) => a.position - b.position);
  assert.equal(monEntries[0].title, 'Biologia Celular');
  assert.equal(monEntries[2].title, 'Matemática Básica');

  // Reorder Monday week entries (put Matemática first)
  const reorderRes = await call<{ ok: boolean }>('POST', '/weekly-schedule/tempo/entries/reorder', {
    weekStart: '2026-11-30',
    day_of_week: 1,
    orderedIds: [monEntries[2].id, monEntries[1].id, monEntries[0].id],
  });
  assert.equal(reorderRes.status, 200);

  const weekAfterReorder = await call<WeeklyTempoPayload>('GET', '/weekly-schedule/tempo?weekStart=2026-11-30');
  const monAfterReorder = weekAfterReorder.data.entries
    .filter((e) => e.day_of_week === 1)
    .sort((a, b) => a.position - b.position);
  assert.equal(monAfterReorder[0].title, 'Matemática Básica');

  // Mark Biologia as missed and auto-reschedule to Tuesday (day 2)
  const bioEntryId = monAfterReorder[2].id;
  const fbRes = await call<{ entry: WeeklyTempoEntry; rescheduledEntry: WeeklyTempoEntry | null }>(
    'POST',
    `/weekly-schedule/tempo/entries/${bioEntryId}/feedback`,
    { status: 'missed', autoReschedule: true, rescheduleDayOfWeek: 2, actual_minutes: 0 }
  );
  assert.equal(fbRes.status, 200);
  assert.equal(fbRes.data.entry.status, 'missed');
  assert.ok(fbRes.data.rescheduledEntry);
  assert.equal(fbRes.data.rescheduledEntry?.day_of_week, 2);

  // Copy Monday templates to Wednesday (day 3)
  const copyRes = await call<{ ok: boolean; copied: number }>('POST', '/weekly-schedule/tempo/copy-day', {
    mode: 'template',
    sourceDay: 1,
    targetDays: [3],
  });
  assert.equal(copyRes.status, 200);
  assert.equal(copyRes.data.copied, 3);

  // Reset week back to template
  const resetRes = await call<WeeklyTempoPayload>('POST', '/weekly-schedule/tempo/reset-week', {
    weekStart: '2026-11-30',
  });
  assert.equal(resetRes.status, 200);
  assert.equal(resetRes.data.entries.length, 6); // 3 Mon + 3 Wed

  // Clear all rejects wrong text and clears on APAGAR DADOS
  const badClear = await call('POST', '/weekly-schedule/tempo/clear-all', { confirmText: 'nope' });
  assert.equal(badClear.status, 400);

  const okClear = await call<{ ok: boolean }>('POST', '/weekly-schedule/tempo/clear-all', {
    confirmText: 'APAGAR DADOS',
  });
  assert.equal(okClear.status, 200);

  const afterClear = await call<WeeklyTempoPayload>('GET', '/weekly-schedule/tempo?weekStart=2026-11-30');
  assert.equal(afterClear.data.templates.length, 0);
  assert.equal(afterClear.data.entries.length, 0);
});


