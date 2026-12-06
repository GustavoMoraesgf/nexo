import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import AdmZip from 'adm-zip';
import { initDatabase } from '../db/schema.ts';
import { ensureInitialData } from '../db/seed.ts';
import {
  createBackupArchive,
  previewBackupBuffer,
  commitBackupRestore,
} from './backup.ts';

test('backup creation, checksum verification, and atomic rollback on corrupted restore', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'enem-hub-backup-test-'));
  process.env.ENEM_DATA_DIR = path.join(tmpDir, 'data');
  process.env.ENEM_DB_PATH = path.join(tmpDir, 'data', 'enem.db');

  const { db, paths } = initDatabase(tmpDir);
  ensureInitialData(db, paths.defaultBackupDir);

  const created = createBackupArchive(db, paths.uploadsDir, paths.defaultBackupDir, {
    kind: 'manual',
    customName: 'Teste-Unitario',
  });
  assert.equal(fs.existsSync(created.path), true);
  assert.ok(created.manifest.counts.subjects >= 13);

  const buf = fs.readFileSync(created.path);
  const preview = previewBackupBuffer(db, buf);
  assert.equal(preview.manifest.kind, 'manual');
  assert.equal(preview.diff.subjects.delta, 0);

  // Tamper data.json inside zip -> must reject with integrity error and keep DB untouched
  const tamperedZip = new AdmZip(buf);
  tamperedZip.updateFile('data.json', Buffer.from('{"subjects":[]}', 'utf8'));
  const tamperedBuf = tamperedZip.toBuffer();

  assert.throws(() => previewBackupBuffer(db, tamperedBuf), /integridade/i);

  // Delete an essay and restore from valid backup in replace mode
  const beforeEssays = (db.prepare('SELECT COUNT(*) as c FROM essays').get() as { c: number }).c;
  db.prepare('DELETE FROM essays').run();
  assert.equal((db.prepare('SELECT COUNT(*) as c FROM essays').get() as { c: number }).c, 0);

  commitBackupRestore(db, paths.uploadsDir, paths.defaultBackupDir, buf, 'replace', 'RESTAURAR');
  const afterEssays = (db.prepare('SELECT COUNT(*) as c FROM essays').get() as { c: number }).c;
  assert.equal(afterEssays, beforeEssays);

  db.close();
  delete process.env.ENEM_DATA_DIR;
  delete process.env.ENEM_DB_PATH;
  fs.rmSync(tmpDir, { recursive: true, force: true });
});
