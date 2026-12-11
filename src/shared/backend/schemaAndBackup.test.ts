import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import Database from 'better-sqlite3';
import initSqlJs from 'sql.js';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import {
  MIGRATIONS,
  SCHEMA_VERSION,
  applyPendingMigrations,
  ensureMigrationsTable,
} from './schema.ts';
import {
  BACKUP_TABLES,
  commitBackupRestore,
  createBackupArchive,
} from './backup.ts';
import { ensureInitialData, seedRichDemoData } from './seed.ts';
import { sha256Hex } from './sha256.ts';
import type { BackendPlatform, DbLike, DbRunResult, DbStatement } from './types.ts';

const TECHNICAL_TABLES = new Set([
  '_migrations',
  'change_counter',
  'running_timer',
  'backups',
  'sqlite_sequence',
]);

function extractCreatedTablesFromMigrations(): string[] {
  const names = new Set<string>();
  const regex = /CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?([a-zA-Z_][a-zA-Z0-9_]*)/gi;
  for (const mig of MIGRATIONS) {
    let m: RegExpExecArray | null;
    while ((m = regex.exec(mig.sql)) !== null) {
      names.add(m[1]);
    }
  }
  return Array.from(names);
}

function createMemoryPlatform(): { platform: BackendPlatform; backups: Map<string, Uint8Array>; files: Map<string, Uint8Array> } {
  const backups = new Map<string, Uint8Array>();
  const files = new Map<string, Uint8Array>();
  const platform: BackendPlatform = {
    engineName: 'node',
    defaultBackupDir: 'Backups ENEM',
    async getNetworkInfo() {
      return { port: 3000, localUrls: [] };
    },
    async readUploadedPayloadBytes(file) {
      return file.buffer ?? new Uint8Array();
    },
    async saveUploadedFile(file) {
      const name = file.filename || file.originalname || 'file.bin';
      const bytes = file.buffer ?? new Uint8Array();
      files.set(name, bytes);
      return { storedName: name, size: bytes.byteLength };
    },
    async readStoredFile(storedName) {
      return files.get(storedName) ?? null;
    },
    async deleteStoredFile(storedName) {
      files.delete(storedName);
    },
    async listStoredFiles() {
      return Array.from(files.entries()).map(([name, data]) => ({ name, data }));
    },
    async clearStoredFiles() {
      files.clear();
    },
    async saveBackupArchive(_dir, filename, data) {
      backups.set(filename, data);
      return filename;
    },
    async readBackupArchive(_dir, filename) {
      return backups.get(filename) ?? null;
    },
    async deleteBackupArchive(_dir, filename) {
      backups.delete(filename);
    },
    sendBinary() {},
  };
  return { platform, backups, files };
}

async function createMemorySqlJsDb(): Promise<{ db: DbLike; close: () => void }> {
  const wasmDir = path.resolve(process.cwd(), 'node_modules/sql.js/dist');
  const SQL = await initSqlJs({
    locateFile: (file) => path.join(wasmDir, file),
    useOldExtensionFunctions: false,
  });
  const rawDb = new SQL.Database();
  let txDepth = 0;

  const normalize = (val: unknown) => {
    if (val === undefined || val === null) return null;
    if (typeof val === 'boolean') return val ? 1 : 0;
    if (typeof val === 'bigint') return Number(val);
    if (val instanceof Uint8Array || typeof val === 'number' || typeof val === 'string') return val;
    return String(val);
  };

  const db: DbLike = {
    prepare(sql: string): DbStatement {
      return {
        get(...params: unknown[]) {
          const stmt = rawDb.prepare(sql);
          try {
            if (params.length > 0) stmt.bind(params.map(normalize));
            if (!stmt.step()) return undefined;
            return stmt.getAsObject();
          } finally {
            stmt.free();
          }
        },
        all(...params: unknown[]) {
          const stmt = rawDb.prepare(sql);
          try {
            if (params.length > 0) stmt.bind(params.map(normalize));
            const out: unknown[] = [];
            while (stmt.step()) out.push(stmt.getAsObject());
            return out;
          } finally {
            stmt.free();
          }
        },
        run(...params: unknown[]): DbRunResult {
          const stmt = rawDb.prepare(sql);
          try {
            if (params.length > 0) stmt.bind(params.map(normalize));
            stmt.step();
          } finally {
            stmt.free();
          }
          const changes = rawDb.getRowsModified();
          const lastRes = rawDb.exec('SELECT last_insert_rowid()');
          const lastInsertRowid = Number(lastRes[0]?.values?.[0]?.[0] ?? 0);
          return { changes, lastInsertRowid };
        },
      };
    },
    exec(sql: string) {
      rawDb.exec(sql);
      return db;
    },
    pragma(sql: string) {
      if (/journal_mode/i.test(sql)) return [];
      return rawDb.exec(`PRAGMA ${sql}`);
    },
    transaction<T extends (...args: any[]) => any>(fn: T): T {
      return ((...args: any[]) => {
        const depth = txDepth;
        rawDb.run(depth === 0 ? 'BEGIN' : `SAVEPOINT sp_${depth}`);
        txDepth = depth + 1;
        try {
          const res = fn(...args);
          txDepth = depth;
          rawDb.run(depth === 0 ? 'COMMIT' : `RELEASE SAVEPOINT sp_${depth}`);
          return res;
        } catch (err) {
          txDepth = depth;
          try {
            if (depth === 0) rawDb.run('ROLLBACK');
            else {
              rawDb.run(`ROLLBACK TO SAVEPOINT sp_${depth}`);
              rawDb.run(`RELEASE SAVEPOINT sp_${depth}`);
            }
          } catch {
            // ignore
          }
          throw err;
        }
      }) as T;
    },
  };
  db.pragma('foreign_keys = ON');
  return { db, close: () => rawDb.close() };
}

test('migrations 1..SCHEMA_VERSION apply cleanly on empty better-sqlite3 and sql.js databases', async () => {
  const bDb = new Database(':memory:');
  bDb.pragma('foreign_keys = ON');
  const bLike = bDb as unknown as DbLike;
  const appliedB = applyPendingMigrations(bLike);
  assert.equal(appliedB, MIGRATIONS.length);
  assert.equal(applyPendingMigrations(bLike), 0);
  const maxMigB = bDb.prepare('SELECT MAX(version) as v FROM _migrations').get() as { v: number };
  assert.equal(maxMigB.v, SCHEMA_VERSION);
  bDb.close();

  const { db: sDb, close } = await createMemorySqlJsDb();
  try {
    const appliedS = applyPendingMigrations(sDb);
    assert.equal(appliedS, MIGRATIONS.length);
    assert.equal(applyPendingMigrations(sDb), 0);
    const maxMigS = sDb.prepare('SELECT MAX(version) as v FROM _migrations').get() as { v: number };
    assert.equal(Number(maxMigS.v), SCHEMA_VERSION);
  } finally {
    close();
  }
});

test('migrations upgrade a populated v9 database to latest SCHEMA_VERSION preserving existing rows', () => {
  const db = new Database(':memory:');
  db.pragma('foreign_keys = ON');
  const dbLike = db as unknown as DbLike;

  // Apply only migrations 1..9
  ensureMigrationsTable(dbLike);
  for (const mig of MIGRATIONS.filter((m) => m.version <= 9)) {
    db.transaction(() => {
      dbLike.exec(mig.sql);
      dbLike.prepare('INSERT INTO _migrations (version, applied_at) VALUES (?, ?)').run(mig.version, Date.now());
    })();
  }

  ensureInitialData(dbLike, 'Backups ENEM');
  const now = Date.now();
  const subj = db.prepare('SELECT id FROM subjects LIMIT 1').get() as { id: number };

  // Populate v9 tables
  const bookRes = db
    .prepare('INSERT INTO books (title, subject_id, total_pages, current_page, created_at, updated_at) VALUES (?, ?, 200, 45, ?, ?)')
    .run('Dom Casmurro', subj.id, now, now);
  const taskRes = db
    .prepare('INSERT INTO tasks (subject_id, title, date, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
    .run(subj.id, 'Lista de Funções', '2026-11-30', now, now);
  db.prepare(
    'INSERT INTO study_sessions (subject_id, book_id, task_id, started_at, ended_at, duration_sec, study_day, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 1800, ?, ?, ?)'
  ).run(subj.id, Number(bookRes.lastInsertRowid), Number(taskRes.lastInsertRowid), now - 1800_000, now, '2026-11-30', now, now);
  db.prepare(
    'INSERT INTO errors (origin, area, subject_id, topic, reason, next_review_date, review_interval_days, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 7, ?, ?)'
  ).run('simulado', 'MT', subj.id, 'Logaritmos', 'erro_conceito', '2026-12-05', now, now);
  db.prepare(
    'INSERT INTO syllabus_progress (topic_key, exam_board, seen, mastery, updated_at) VALUES (?, ?, 1, ?, ?)'
  ).run('enem:mt:funcao_afim', 'ENEM', 'dominado', now);

  // Upgrade v9 -> latest
  const pendingCount = applyPendingMigrations(dbLike);
  assert.equal(pendingCount, MIGRATIONS.filter((m) => m.version > 9).length);

  const maxMig = db.prepare('SELECT MAX(version) as v FROM _migrations').get() as { v: number };
  assert.equal(maxMig.v, SCHEMA_VERSION);

  // Verify v9 data remains intact
  assert.equal((db.prepare('SELECT COUNT(*) as c FROM tasks').get() as { c: number }).c, 1);
  assert.equal((db.prepare('SELECT COUNT(*) as c FROM study_sessions').get() as { c: number }).c, 1);
  const errRow = db.prepare('SELECT topic, next_review_date, review_interval_days FROM errors LIMIT 1').get() as {
    topic: string;
    next_review_date: string;
    review_interval_days: number;
  };
  assert.equal(errRow.topic, 'Logaritmos');
  assert.equal(errRow.next_review_date, '2026-12-05');
  assert.equal(errRow.review_interval_days, 7);

  const sylRow = db.prepare('SELECT mastery FROM syllabus_progress WHERE topic_key = ?').get('enem:mt:funcao_afim') as {
    mastery: string;
  };
  assert.equal(sylRow.mastery, 'dominado');

  db.close();
});

test('guard: every user table created by MIGRATIONS is registered in BACKUP_TABLES', () => {
  const db = new Database(':memory:');
  db.pragma('foreign_keys = ON');
  applyPendingMigrations(db as unknown as DbLike);

  const migrationTables = extractCreatedTablesFromMigrations();
  const backupSet = new Set<string>(BACKUP_TABLES);

  for (const table of migrationTables) {
    if (TECHNICAL_TABLES.has(table)) continue;
    assert.ok(backupSet.has(table), `Table "${table}" created in MIGRATIONS is missing from BACKUP_TABLES`);
  }

  const sqliteTables = new Set(
    (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as Array<{ name: string }>).map(
      (r) => r.name
    )
  );
  for (const table of BACKUP_TABLES) {
    assert.ok(sqliteTables.has(table), `Table "${table}" listed in BACKUP_TABLES does not exist after migrations`);
  }

  db.close();
});

test('backup round-trip exports and restores exact row counts for every table in BACKUP_TABLES', async () => {
  const db = new Database(':memory:');
  db.pragma('foreign_keys = ON');
  const dbLike = db as unknown as DbLike;
  applyPendingMigrations(dbLike);
  ensureInitialData(dbLike, 'Backups ENEM');
  const now = Date.now();
  seedRichDemoData(dbLike, '2026-11-30', now);

  // Ensure even tables not seeded by seedRichDemoData have at least 1 row to verify round-trip
  db.prepare(
    'INSERT OR IGNORE INTO syllabus_progress (topic_key, exam_board, seen, mastery, notes, updated_at) VALUES (?, ?, 1, ?, ?, ?)'
  ).run('enem:mt:funcoes', 'ENEM', 'dominado', 'Nota teste', now);

  const anyExam = db.prepare('SELECT id FROM exams LIMIT 1').get() as { id: number } | undefined;
  if (anyExam) {
    db.prepare(
      `INSERT INTO exam_discursive_items
       (exam_id, question_number, area, max_points, points, my_answer, expected_answer, discount_reason, created_at, updated_at)
       VALUES (?, 1, 'FUVEST_D1_POR', 5, 4.5, 'Minha resposta teste', 'Esperada teste', 'desatencao', ?, ?)`
    ).run(anyExam.id, now, now);
  }

  const anySubj = db.prepare('SELECT id FROM subjects LIMIT 1').get() as { id: number } | undefined;
  const tempoTplId = Number(
    db
      .prepare(
        `INSERT INTO weekly_tempo_templates
         (day_of_week, position, kind, title, duration_min, block_type, subject_id, color, priority, active, created_at, updated_at)
         VALUES (1, 1, 'tempo', 'Biologia Celular', 90, 'study', ?, '#10B981', 'normal', 1, ?, ?)`
      )
      .run(anySubj?.id ?? null, now, now).lastInsertRowid
  );
  db.prepare(
    `INSERT INTO weekly_tempo_entries
     (week_start, entry_date, template_id, day_of_week, position, kind, title, duration_min, block_type, subject_id, color, priority, status, created_at, updated_at)
     VALUES ('2026-11-30', '2026-11-30', ?, 1, 1, 'tempo', 'Biologia Celular', 90, 'study', ?, '#10B981', 'normal', 'done', ?, ?)`
  ).run(tempoTplId, anySubj?.id ?? null, now, now);

  if (anyExam) {
    const corrId = Number(
      db
        .prepare(
          `INSERT INTO exam_corrections (exam_id, status, current_step, checklist_json, started_at, created_at, updated_at)
           VALUES (?, 'in_progress', 2, '{"prep_48h":true}', ?, ?, ?)`
        )
        .run(anyExam.id, now, now, now).lastInsertRowid
    );
    db.prepare(
      `INSERT INTO mentor_fragile_hits (exam_id, correction_id, area, question_number, item_label, confidence, topic, created_at, updated_at)
       VALUES (?, ?, 'MT', 142, 'Q.142', 'chute', 'Probabilidade', ?, ?)`
    ).run(anyExam.id, corrId, now, now);
  }
  const anyErr = db.prepare('SELECT id FROM errors LIMIT 1').get() as { id: number } | undefined;
  if (anyErr) {
    db.prepare(
      `INSERT INTO mentor_retests (error_id, step, due_date, status, created_at, updated_at)
       VALUES (?, 1, '2026-12-03', 'pending', ?, ?)`
    ).run(anyErr.id, now, now);
    db.prepare(
      `INSERT INTO mentor_rules (text, reason, sub_reason, area, source_error_id, active, times_reinforced, created_at, updated_at)
       VALUES ('Circular comando e EXCETO antes de ler opções', 'desatencao', 'comando', 'CH', ?, 1, 2, ?, ?)`
    ).run(anyErr.id, now, now);
  }

  const countsBefore: Record<string, number> = {};
  for (const table of BACKUP_TABLES) {
    countsBefore[table] = Number((db.prepare(`SELECT COUNT(*) as c FROM ${table}`).get() as { c: number }).c);
  }

  const { platform, backups, files } = createMemoryPlatform();
  files.set('sample-essay.png', new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]));

  const created = await createBackupArchive(dbLike, platform, {
    kind: 'manual',
    customName: 'RoundTripTest',
    includeUploads: true,
  });
  const archiveBytes = backups.get(created.filename);
  assert.ok(archiveBytes && archiveBytes.byteLength > 0);

  // Wipe user tables and stored files
  db.pragma('foreign_keys = OFF');
  for (const table of [...BACKUP_TABLES].reverse()) {
    db.prepare(`DELETE FROM ${table}`).run();
  }
  db.pragma('foreign_keys = ON');
  files.clear();

  // Restore in replace mode
  await commitBackupRestore(dbLike, platform, archiveBytes, 'replace', 'RESTAURAR');

  for (const table of BACKUP_TABLES) {
    const afterCount = Number((db.prepare(`SELECT COUNT(*) as c FROM ${table}`).get() as { c: number }).c);
    if (table === 'activity_log') {
      // commitBackupRestore appends restore activity entries
      assert.ok(afterCount >= countsBefore[table], `activity_log count shrunk unexpectedly`);
    } else {
      assert.equal(afterCount, countsBefore[table], `Mismatch in restored row count for table "${table}"`);
    }
  }
  assert.ok(files.has('sample-essay.png'), 'Uploaded binary file should be restored from backup');

  db.close();
});

test('schema 15 database with ENEM, UNIRV & UFG upgrades to v18 without data loss and seeds fuvest_past idempotently', () => {
  const db = new Database(':memory:');
  db.pragma('foreign_keys = ON');
  const dbLike = db as unknown as DbLike;

  ensureMigrationsTable(dbLike);
  for (const mig of MIGRATIONS.filter((m) => m.version <= 15)) {
    db.transaction(() => {
      dbLike.exec(mig.sql);
      dbLike.prepare('INSERT INTO _migrations (version, applied_at) VALUES (?, ?)').run(mig.version, Date.now());
    })();
  }
  ensureInitialData(dbLike, 'Backups ENEM');

  // Verify UniRV & UFG rows exist prior to v18 upgrade
  const beforeUnirv = (db.prepare("SELECT COUNT(*) as c FROM exam_sessions WHERE kind = 'unirv_past'").get() as { c: number }).c;
  const beforeUfg = (db.prepare("SELECT COUNT(*) as c FROM exam_sessions WHERE kind = 'ufg_past'").get() as { c: number }).c;
  assert.equal(beforeUnirv, 1);
  assert.equal(beforeUfg, 1);

  applyPendingMigrations(dbLike);
  ensureInitialData(dbLike, 'Backups ENEM');
  ensureInitialData(dbLike, 'Backups ENEM'); // idempotency check

  const maxMig = (db.prepare('SELECT MAX(version) as v FROM _migrations').get() as { v: number }).v;
  assert.equal(maxMig, SCHEMA_VERSION);

  const fuvestSessions = (
    db.prepare("SELECT COUNT(*) as c FROM exam_sessions WHERE kind = 'fuvest_past' AND deleted_at IS NULL").get() as { c: number }
  ).c;
  assert.equal(fuvestSessions, 1);
  assert.equal((db.prepare("SELECT COUNT(*) as c FROM exam_sessions WHERE kind = 'unirv_past'").get() as { c: number }).c, 1);
  assert.equal((db.prepare("SELECT COUNT(*) as c FROM exam_sessions WHERE kind = 'ufg_past'").get() as { c: number }).c, 1);

  db.close();
});

test('legacy schema-15 backup restores cleanly onto SCHEMA_VERSION and FUVEST backup round-trip preserves discursive items', async () => {
  const { platform: memPlatform, backups: memBackups } = createMemoryPlatform();
  const db = new Database(':memory:');
  db.pragma('foreign_keys = ON');
  const dbLike = db as unknown as DbLike;
  applyPendingMigrations(dbLike);
  ensureInitialData(dbLike, 'Backups ENEM');
  const now = Date.now();

  // Seed UFG exam, export archive, and strip FUVEST schema-16+ additions to simulate a true schema-15 .enembackup
  const ufgSess = db.prepare("SELECT id FROM exam_sessions WHERE kind = 'ufg_past' LIMIT 1").get() as { id: number };
  db.prepare(
    `INSERT INTO exams (session_id, name, date, status, color, split_mode, exam_board, exam_edition, shift_kind, delivery_mode, duration_sec, created_at, updated_at)
     VALUES (?, 'UFG 2025 Matutino', '2026-10-10', 'done', '#EC407A', 'area', 'UFG', '2025', 'matutino', 'printed', 7200, ?, ?)`
  ).run(ufgSess.id, now, now);

  const baseArchive = await createBackupArchive(dbLike, memPlatform, {
    kind: 'manual',
    customName: 'Legacy15Sim',
    includeUploads: false,
  });
  const baseBytes = memBackups.get(baseArchive.filename)!;
  const parsedZip = unzipSync(baseBytes);
  const dataJson = JSON.parse(strFromU8(parsedZip['data.json'])) as Record<string, Array<Record<string, unknown>>>;
  delete dataJson.exam_discursive_items;
  if (Array.isArray(dataJson.exams)) {
    dataJson.exams = dataJson.exams.map((row) => {
      const copy = { ...row };
      delete copy.fuvest_phase;
      delete copy.fuvest_format;
      delete copy.fuvest_booklet;
      delete copy.fuvest_day2_type;
      delete copy.fuvest_career;
      delete copy.fuvest_is_simulado;
      return copy;
    });
  }
  const manifest = JSON.parse(strFromU8(parsedZip['manifest.json']));
  manifest.schema_version = 15;
  const manifestBytes = strToU8(JSON.stringify(manifest, null, 2));
  const dataBytes = strToU8(JSON.stringify(dataJson, null, 2));
  const checksums = JSON.parse(strFromU8(parsedZip['checksums.json'])) as Record<string, string>;
  checksums['manifest.json'] = sha256Hex(manifestBytes);
  checksums['data.json'] = sha256Hex(dataBytes);
  const legacyBytes = zipSync({
    ...parsedZip,
    'manifest.json': manifestBytes,
    'data.json': dataBytes,
    'checksums.json': strToU8(JSON.stringify(checksums, null, 2)),
  });

  // Restore schema-15 archive cleanly onto SCHEMA_VERSION DB
  await commitBackupRestore(dbLike, memPlatform, legacyBytes, 'replace', 'RESTAURAR');
  const restoredUfg = db.prepare("SELECT exam_board, fuvest_is_simulado FROM exams WHERE name = 'UFG 2025 Matutino'").get() as {
    exam_board: string;
    fuvest_is_simulado: number;
  };
  assert.equal(restoredUfg.exam_board, 'UFG');
  assert.equal(restoredUfg.fuvest_is_simulado, 0);

  // Now create FUVEST edition + discursive items + FUVEST essay, export backup, wipe, and restore
  const fuvestSess = db.prepare("SELECT id FROM exam_sessions WHERE kind = 'fuvest_past' LIMIT 1").get() as { id: number };
  const essayId = Number(
    db
      .prepare(
        `INSERT INTO essays (theme, origin, exam_board, theme_option, total, max_score, status, rubric_data, done_date, created_at, updated_at)
         VALUES ('Proposta 1 FUVEST', 'fuvest_past', 'FUVEST', 'Proposta 1', 42.5, 50, 'graded', '{"rubric_version":"guia_2027"}', '2026-12-06', ?, ?)`
      )
      .run(now, now).lastInsertRowid
  );
  const examId = Number(
    db
      .prepare(
        `INSERT INTO exams (session_id, name, date, status, color, split_mode, exam_board, exam_edition, fuvest_phase, fuvest_format, fuvest_booklet, fuvest_career, essay_id, delivery_mode, duration_sec, created_at, updated_at)
         VALUES (?, 'FUVEST 2027 — 2ª Fase D1', '2026-12-06', 'done', '#F59E0B', 'area', 'FUVEST', '2027', 'fase2_dia1', 'v2027', 'D1', 'Medicina', ?, 'printed', 14400, ?, ?)`
      )
      .run(fuvestSess.id, essayId, now, now).lastInsertRowid
  );
  db.prepare(
    `INSERT INTO exam_blocks (exam_id, area, questions, start_question, correct, blank, annulled, tri_score, time_sec)
     VALUES (?, 'FUVEST_D1_POR', 10, 1, 0, 0, 0, 38.5, 7200)`
  ).run(examId);
  db.prepare(
    `INSERT INTO exam_discursive_items (exam_id, area, question_number, subitem, points, max_points, self_assessed, notes, created_at, updated_at)
     VALUES (?, 'FUVEST_D1_POR', 1, 'a', 4.5, 5, 1, 'Boa justificativa', ?, ?)`
  ).run(examId, now, now);

  const created = await createBackupArchive(dbLike, memPlatform, {
    kind: 'manual',
    customName: 'FuvestRoundTrip',
    includeUploads: false,
  });
  const bytes = memBackups.get(created.filename);
  assert.ok(bytes);

  db.pragma('foreign_keys = OFF');
  for (const table of [...BACKUP_TABLES].reverse()) {
    db.prepare(`DELETE FROM ${table}`).run();
  }
  db.pragma('foreign_keys = ON');

  await commitBackupRestore(dbLike, memPlatform, bytes, 'replace', 'RESTAURAR');

  const restoredExam = db.prepare("SELECT * FROM exams WHERE exam_board = 'FUVEST'").get() as {
    fuvest_phase: string;
    fuvest_format: string;
    fuvest_career: string;
  };
  assert.equal(restoredExam.fuvest_phase, 'fase2_dia1');
  assert.equal(restoredExam.fuvest_format, 'v2027');
  assert.equal(restoredExam.fuvest_career, 'Medicina');

  const restoredItem = db.prepare('SELECT points, notes FROM exam_discursive_items LIMIT 1').get() as {
    points: number;
    notes: string;
  };
  assert.equal(restoredItem.points, 4.5);
  assert.equal(restoredItem.notes, 'Boa justificativa');

  db.close();
});

