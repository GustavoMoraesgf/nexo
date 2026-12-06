import type Database from 'better-sqlite3';
import {
  ensureInitialData as sharedEnsureInitialData,
  seedRichDemoData as sharedSeedRichDemoData,
} from '../../src/shared/backend/seed.ts';
import type { DbLike } from '../../src/shared/backend/types.ts';

export function ensureInitialData(db: Database.Database, defaultBackupDir: string) {
  sharedEnsureInitialData(db as unknown as DbLike, defaultBackupDir);
}

export function seedRichDemoData(db: Database.Database, todayIso: string, now: number) {
  return sharedSeedRichDemoData(db as unknown as DbLike, todayIso, now);
}
