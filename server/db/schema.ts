import Database from 'better-sqlite3';
import fs from 'fs';
import path from 'path';
import {
  SCHEMA_VERSION,
  applyPendingMigrations,
  getPendingMigrations,
  logActivity as sharedLogActivity,
} from '../../src/shared/backend/schema.ts';
import type { DbLike } from '../../src/shared/backend/types.ts';

export { SCHEMA_VERSION };

export function resolveDataPaths(customBase?: string) {
  const rootDir = customBase ?? process.cwd();
  const dataDir = process.env.ENEM_DATA_DIR || path.join(rootDir, 'data');
  const uploadsDir = path.join(dataDir, 'uploads');
  const logsDir = path.join(dataDir, 'logs');
  const defaultBackupDir = path.join(rootDir, 'Backups ENEM');
  const dbPath = process.env.ENEM_DB_PATH || path.join(dataDir, 'enem.db');

  for (const dir of [dataDir, uploadsDir, logsDir, defaultBackupDir]) {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }

  return { rootDir, dataDir, uploadsDir, logsDir, defaultBackupDir, dbPath };
}

function openVerifiedSqlite(dbPath: string): Database.Database {
  const db = new Database(dbPath);
  db.pragma('busy_timeout = 5000');
  try {
    db.pragma('wal_checkpoint(TRUNCATE)');
  } catch {
    // Ignore if database was not in WAL mode
  }
  db.pragma('journal_mode = DELETE');
  db.pragma('foreign_keys = ON');
  const check = db.pragma('quick_check') as Array<{ quick_check?: string }>;
  if (!Array.isArray(check) || check[0]?.quick_check !== 'ok') {
    db.close();
    const err = new Error('SQLite quick_check failed') as Error & { code?: string };
    err.code = 'SQLITE_CORRUPT';
    throw err;
  }
  return db;
}

function quarantineSidecars(dbPath: string, logsDir: string) {
  const stamp = Date.now();
  for (const suffix of ['-wal', '-shm']) {
    const sidecar = `${dbPath}${suffix}`;
    if (fs.existsSync(sidecar)) {
      try {
        fs.renameSync(sidecar, path.join(logsDir, `enem.corrupt-${stamp}${suffix}`));
      } catch {
        try {
          fs.unlinkSync(sidecar);
        } catch {
          // Ignore cleanup errors
        }
      }
    }
  }
}

export function initDatabase(customBase?: string) {
  const paths = resolveDataPaths(customBase);
  const existed = fs.existsSync(paths.dbPath);

  let db: Database.Database;
  try {
    db = openVerifiedSqlite(paths.dbPath);
  } catch (firstErr) {
    console.warn('[Nexo] Falha ao abrir banco SQLite, tentando recuperar WAL/SHM:', firstErr);
    quarantineSidecars(paths.dbPath, paths.logsDir);
    try {
      db = openVerifiedSqlite(paths.dbPath);
    } catch (secondErr) {
      console.error('[Nexo] Banco SQLite principal corrompido; movendo para logs e recriando:', secondErr);
      if (fs.existsSync(paths.dbPath)) {
        try {
          fs.renameSync(paths.dbPath, path.join(paths.logsDir, `enem.corrupt-${Date.now()}.db`));
        } catch {
          fs.unlinkSync(paths.dbPath);
        }
      }
      db = openVerifiedSqlite(paths.dbPath);
    }
  }

  const dbLike = db as unknown as DbLike;
  const pending = getPendingMigrations(dbLike);

  if (existed && pending.length > 0 && fs.existsSync(paths.dbPath)) {
    const copyPath = path.join(paths.logsDir, `enem.pre-migration-${Date.now()}.db`);
    try {
      fs.copyFileSync(paths.dbPath, copyPath);
    } catch {
      // Ignora falha na copia preventiva se arquivo vazio
    }
  }

  applyPendingMigrations(dbLike);

  return { db, paths };
}

export function logActivity(
  db: Database.Database,
  entity: string,
  entityId: number | null,
  action: string,
  summary: string,
  countChange = true
) {
  sharedLogActivity(db as unknown as DbLike, entity, entityId, action, summary, countChange);
}
