import initSqlJs, { type BindParams, type Database as SqlJsDatabase, type SqlValue } from 'sql.js';
import { applyPendingMigrations } from '../../shared/backend/schema';
import { ensureInitialData } from '../../shared/backend/seed';
import type { DbLike, DbRunResult, DbStatement } from '../../shared/backend/types';
import { idbStore } from './idbStore';

function normalizeParam(val: unknown): SqlValue {
  if (val === undefined || val === null) return null;
  if (typeof val === 'boolean') return val ? 1 : 0;
  if (typeof val === 'bigint') return Number(val);
  if (val instanceof Uint8Array) return val;
  if (typeof val === 'number' || typeof val === 'string') return val;
  return String(val);
}

function normalizeParams(params: unknown[]): BindParams | undefined {
  if (params.length === 0) return undefined;
  return params.map(normalizeParam);
}

export interface SqlJsDbController {
  db: DbLike;
  rawDb: SqlJsDatabase;
  flushNow(): Promise<void>;
  markDirty(): void;
  close(): void;
}

export interface CreateSqlJsDbOptions {
  locateFile?: (file: string) => string;
  initialBytes?: Uint8Array | null;
  defaultBackupDir?: string;
  onPersist?: (bytes: Uint8Array) => Promise<void>;
  useIndexedDb?: boolean;
  storageKey?: string;
  applyDomainMigrations?: boolean;
  seedInitialData?: boolean;
}

export async function createSqlJsDb(options: CreateSqlJsDbOptions = {}): Promise<SqlJsDbController> {
  const SQL = await initSqlJs({
    locateFile: options.locateFile ?? ((file: string) => (file.endsWith('.wasm') ? '/sql-wasm.wasm' : `/${file}`)),
    useOldExtensionFunctions: false,
  });

  const useIdb = options.useIndexedDb ?? true;
  const storageKey = options.storageKey || 'sqlite_db';
  let initialBytes = options.initialBytes ?? null;
  if (!initialBytes && useIdb) {
    initialBytes = await idbStore.getKvBytes(storageKey);
  }

  const rawDb = initialBytes && initialBytes.byteLength > 0 ? new SQL.Database(initialBytes) : new SQL.Database();
  let txDepth = 0;
  let dirty = false;
  let flushTimer: ReturnType<typeof setTimeout> | null = null;
  let flushing: Promise<void> | null = null;
  let closed = false;

  const persistBytes = async () => {
    if (closed || !dirty) return;
    dirty = false;
    const exported = rawDb.export();
    if (useIdb) {
      await idbStore.setKvBytes(storageKey, exported);
    }
    if (options.onPersist) {
      await options.onPersist(exported);
    }
  };

  const flushNow = async () => {
    if (flushTimer) {
      clearTimeout(flushTimer);
      flushTimer = null;
    }
    if (!dirty) return;
    if (flushing) {
      await flushing;
      if (!dirty) return;
    }
    flushing = persistBytes().finally(() => {
      flushing = null;
    });
    await flushing;
  };

  const schedulePersist = () => {
    dirty = true;
    if (txDepth > 0 || closed) return;
    if (flushTimer) clearTimeout(flushTimer);
    flushTimer = setTimeout(() => {
      flushTimer = null;
      void flushNow();
    }, 80);
  };

  const db: DbLike = {
    prepare(sql: string): DbStatement {
      return {
        get(...params: unknown[]) {
          const stmt = rawDb.prepare(sql);
          try {
            const bound = normalizeParams(params);
            if (bound) stmt.bind(bound);
            if (!stmt.step()) return undefined;
            return stmt.getAsObject();
          } finally {
            stmt.free();
          }
        },
        all(...params: unknown[]) {
          const stmt = rawDb.prepare(sql);
          try {
            const bound = normalizeParams(params);
            if (bound) stmt.bind(bound);
            const rows: unknown[] = [];
            while (stmt.step()) {
              rows.push(stmt.getAsObject());
            }
            return rows;
          } finally {
            stmt.free();
          }
        },
        run(...params: unknown[]): DbRunResult {
          const stmt = rawDb.prepare(sql);
          try {
            const bound = normalizeParams(params);
            if (bound) stmt.bind(bound);
            stmt.step();
          } finally {
            stmt.free();
          }
          const changes = rawDb.getRowsModified();
          const lastRes = rawDb.exec('SELECT last_insert_rowid()');
          const lastInsertRowid = Number(lastRes[0]?.values?.[0]?.[0] ?? 0);
          schedulePersist();
          return { changes, lastInsertRowid };
        },
      };
    },
    exec(sql: string) {
      rawDb.exec(sql);
      schedulePersist();
      return db;
    },
    pragma(sql: string) {
      if (/journal_mode/i.test(sql)) {
        return [];
      }
      return rawDb.exec(`PRAGMA ${sql}`);
    },
    transaction<T extends (...args: any[]) => any>(fn: T): T {
      return ((...args: any[]) => {
        const depth = txDepth;
        if (depth === 0) {
          rawDb.run('BEGIN');
        } else {
          rawDb.run(`SAVEPOINT sp_${depth}`);
        }
        txDepth = depth + 1;
        try {
          const res = fn(...args);
          txDepth = depth;
          if (depth === 0) {
            rawDb.run('COMMIT');
            schedulePersist();
          } else {
            rawDb.run(`RELEASE SAVEPOINT sp_${depth}`);
          }
          return res;
        } catch (err) {
          txDepth = depth;
          try {
            if (depth === 0) {
              rawDb.run('ROLLBACK');
            } else {
              rawDb.run(`ROLLBACK TO SAVEPOINT sp_${depth}`);
              rawDb.run(`RELEASE SAVEPOINT sp_${depth}`);
            }
          } catch {
            // ignore rollback error
          }
          throw err;
        }
      }) as T;
    },
  };

  db.pragma('foreign_keys = ON');
  if (options.applyDomainMigrations !== false) {
    applyPendingMigrations(db);
  }
  if (options.seedInitialData !== false) {
    ensureInitialData(db, options.defaultBackupDir ?? 'Backups ENEM');
  }
  await flushNow();

  return {
    db,
    rawDb,
    flushNow,
    markDirty: schedulePersist,
    close() {
      closed = true;
      if (flushTimer) {
        clearTimeout(flushTimer);
        flushTimer = null;
      }
      rawDb.close();
    },
  };
}
