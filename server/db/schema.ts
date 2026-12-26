import Database from 'better-sqlite3';
import fs from 'fs';
import path from 'path';
import {
  SCHEMA_VERSION,
  applyPendingMigrations,
  getPendingMigrations,
  logActivity as sharedLogActivity,
} from '../../src/shared/backend/schema.ts';
import { ensureInitialData as sharedEnsureInitialData } from '../../src/shared/backend/seed.ts';
import { initAuthSchema } from '../../src/shared/backend/auth.ts';
import type { DbLike } from '../../src/shared/backend/types.ts';

export { SCHEMA_VERSION };

export interface DataPaths {
  rootDir: string;
  dataDir: string;
  uploadsDir: string;
  logsDir: string;
  defaultBackupDir: string;
  dbPath: string;
  authDbPath: string;
}

export function resolveDataPaths(customBase?: string): DataPaths {
  const rootDir = customBase ?? process.cwd();
  const dataDir = process.env.ENEM_DATA_DIR || path.join(rootDir, 'data');
  const uploadsDir = path.join(dataDir, 'uploads');
  const logsDir = path.join(dataDir, 'logs');
  // Keep backups inside persistent ENEM_DATA_DIR (e.g. /var/data/backups on Render) so deploys never wipe them.
  const defaultBackupDir = process.env.ENEM_BACKUP_DIR || path.join(dataDir, 'backups');
  const dbPath = process.env.ENEM_DB_PATH || path.join(dataDir, 'enem.db');
  const authDbPath = path.join(dataDir, 'auth.db');

  for (const dir of [dataDir, uploadsDir, logsDir, defaultBackupDir]) {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }

  return { rootDir, dataDir, uploadsDir, logsDir, defaultBackupDir, dbPath, authDbPath };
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

function openWithRecovery(dbPath: string, logsDir: string): Database.Database {
  try {
    return openVerifiedSqlite(dbPath);
  } catch (firstErr) {
    console.warn('[Nexo] Falha ao abrir banco SQLite, tentando recuperar WAL/SHM:', firstErr);
    quarantineSidecars(dbPath, logsDir);
    try {
      return openVerifiedSqlite(dbPath);
    } catch (secondErr) {
      console.error('[Nexo] Banco SQLite corrompido; movendo para logs e recriando:', secondErr);
      if (fs.existsSync(dbPath)) {
        try {
          fs.renameSync(dbPath, path.join(logsDir, `${path.basename(dbPath)}.corrupt-${Date.now()}`));
        } catch {
          fs.unlinkSync(dbPath);
        }
      }
      return openVerifiedSqlite(dbPath);
    }
  }
}

function prunePreMigrationCopies(logsDir: string, keep = 3) {
  try {
    const files = fs
      .readdirSync(logsDir)
      .filter((name) => /^enem\.pre-migration-\d+\.db$/.test(name))
      .map((name) => {
        const full = path.join(logsDir, name);
        return { full, mtime: fs.statSync(full).mtimeMs };
      })
      .sort((a, b) => b.mtime - a.mtime);
    for (const stale of files.slice(keep)) {
      try {
        fs.unlinkSync(stale.full);
      } catch {
        // Ignore individual cleanup failures
      }
    }
  } catch {
    // Ignore directory read errors
  }
}

export function initDatabase(customBase?: string) {
  const paths = resolveDataPaths(customBase);
  const existed = fs.existsSync(paths.dbPath);
  const db = openWithRecovery(paths.dbPath, paths.logsDir);

  const dbLike = db as unknown as DbLike;
  const pending = getPendingMigrations(dbLike);

  if (existed && pending.length > 0 && fs.existsSync(paths.dbPath)) {
    const copyPath = path.join(paths.logsDir, `enem.pre-migration-${Date.now()}.db`);
    try {
      fs.copyFileSync(paths.dbPath, copyPath);
      prunePreMigrationCopies(paths.logsDir, 3);
    } catch {
      // Ignora falha na copia preventiva se arquivo vazio
    }
  }

  applyPendingMigrations(dbLike);

  return { db, paths };
}

export function initAuthDatabase(paths: DataPaths): Database.Database {
  const authDb = openWithRecovery(paths.authDbPath, paths.logsDir);
  initAuthSchema(authDb as unknown as DbLike);
  return authDb;
}

export function assertSafeDbKey(dbKey: string): string {
  if (!/^[a-zA-Z0-9_-]{3,64}$/.test(dbKey)) {
    throw new Error('Identificador de workspace inválido');
  }
  return dbKey;
}

export function resolveWorkspacePaths(dbKey: string, paths: DataPaths) {
  const safeKey = assertSafeDbKey(dbKey);
  if (safeKey === 'main') {
    return {
      dbPath: paths.dbPath,
      uploadsDir: paths.uploadsDir,
      defaultBackupDir: paths.defaultBackupDir,
    };
  }
  const userDir = path.join(paths.dataDir, 'users', safeKey);
  const uploadsDir = path.join(userDir, 'uploads');
  const defaultBackupDir = path.join(paths.defaultBackupDir, 'users', safeKey);
  for (const dir of [userDir, uploadsDir, defaultBackupDir]) {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }
  return {
    dbPath: path.join(userDir, 'enem.db'),
    uploadsDir,
    defaultBackupDir,
  };
}

export function openUserWorkspaceDatabase(dbKey: string, paths: DataPaths, displayName?: string) {
  const wsPaths = resolveWorkspacePaths(dbKey, paths);
  const db = openWithRecovery(wsPaths.dbPath, paths.logsDir);
  const dbLike = db as unknown as DbLike;
  applyPendingMigrations(dbLike);
  sharedEnsureInitialData(dbLike, wsPaths.defaultBackupDir);

  if (displayName && dbKey !== 'main') {
    const existingNameRow = dbLike
      .prepare("SELECT value FROM settings WHERE key = 'studentName'")
      .get() as { value: string } | undefined;
    let currentName = '';
    try {
      currentName = existingNameRow ? String(JSON.parse(existingNameRow.value)) : '';
    } catch {
      currentName = '';
    }
    if (!currentName || currentName.toLowerCase() === 'estudante enem') {
      dbLike
        .prepare('INSERT OR REPLACE INTO settings (key, value, updated_at) VALUES (?, ?, ?)')
        .run('studentName', JSON.stringify(displayName), Date.now());
    }
  }

  return { db, wsPaths };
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

