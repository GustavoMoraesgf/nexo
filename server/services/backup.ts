import AdmZip from 'adm-zip';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type Database from 'better-sqlite3';
import { SCHEMA_VERSION } from '../db/schema.ts';
import type { BackupManifest, BackupStatus } from '../../src/shared/types.ts';
import { pad2 } from '../../src/shared/rules.ts';

const BACKUP_TABLES = [
  'settings',
  'cycles',
  'subjects',
  'axes',
  'axis_topics',
  'reading_purposes',
  'books',
  'book_progress_events',
  'book_highlights',
  'study_sessions',
  'reading_session_details',
  'tasks',
  'task_occurrences',
  'events',
  'day_offs',
  'study_checkins',
  'ddays',
  'essay_graders',
  'essays',
  'essay_files',
  'repertoires',
  'repertoire_reviews',
  'essay_repertoires',
  'exam_sessions',
  'exams',
  'exam_blocks',
  'exam_files',
  'exam_splits',
  'enem_years_config',
  'errors',
  'goals',
  'library_items',
  'activity_log',
] as const;

function sha256(buf: Buffer | string): string {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

export function getSettingValue<T>(db: Database.Database, key: string, fallback: T): T {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value: string } | undefined;
  if (!row) return fallback;
  try {
    return JSON.parse(row.value) as T;
  } catch {
    return fallback;
  }
}

export function getBackupStatus(db: Database.Database, defaultBackupDir: string): BackupStatus {
  const backupDir = getSettingValue<string>(db, 'backupDir', defaultBackupDir);
  const frequencyDays = getSettingValue<number>(db, 'backupFrequencyDays', 7);
  const volumeThreshold = getSettingValue<number>(db, 'backupVolumeThreshold', 30);

  const counter = db.prepare('SELECT since_backup, last_backup_at FROM change_counter WHERE id = 1').get() as
    | { since_backup: number; last_backup_at: number | null }
    | undefined;

  const lastRow = db
    .prepare("SELECT created_at FROM backups WHERE kind != 'pre_action' ORDER BY created_at DESC LIMIT 1")
    .get() as { created_at: number } | undefined;

  const lastBackupAt = counter?.last_backup_at ?? lastRow?.created_at ?? null;
  const changesSince = counter?.since_backup ?? 0;

  let daysSinceLast: number | null = null;
  if (lastBackupAt !== null) {
    daysSinceLast = Math.floor((Date.now() - lastBackupAt) / (1000 * 60 * 60 * 24));
  }

  let level: BackupStatus['level'] = 'ok';
  let reason: BackupStatus['reason'] = 'ok';

  if (lastBackupAt === null) {
    if (changesSince > 0) {
      level = changesSince >= volumeThreshold ? 'overdue' : 'warning';
      reason = changesSince >= volumeThreshold ? 'volume' : 'never';
    }
  } else if (daysSinceLast !== null && daysSinceLast >= frequencyDays) {
    level = daysSinceLast >= frequencyDays + 3 ? 'overdue' : 'warning';
    reason = 'weekly';
  } else if (changesSince >= volumeThreshold) {
    level = 'warning';
    reason = 'volume';
  }

  return {
    daysSinceLast,
    lastBackupAt,
    changesSince,
    level,
    reason,
    backupDir,
    frequencyDays,
    volumeThreshold,
  };
}

export function buildCounts(db: Database.Database): Record<string, number> {
  const countTable = (t: string, hasDeleted = true) => {
    const sql = hasDeleted
      ? `SELECT COUNT(*) as c FROM ${t} WHERE deleted_at IS NULL`
      : `SELECT COUNT(*) as c FROM ${t}`;
    return (db.prepare(sql).get() as { c: number }).c;
  };
  return {
    subjects: countTable('subjects'),
    study_sessions: countTable('study_sessions'),
    tasks: countTable('tasks'),
    events: countTable('events'),
    books: countTable('books'),
    book_highlights: countTable('book_highlights'),
    repertoires: countTable('repertoires'),
    axes: countTable('axes'),
    essay_graders: countTable('essay_graders'),
    essays: countTable('essays'),
    exam_sessions: countTable('exam_sessions'),
    exams: countTable('exams'),
    errors: countTable('errors'),
    goals: countTable('goals'),
    library_items: countTable('library_items'),
    files:
      (db.prepare('SELECT COUNT(*) as c FROM essay_files').get() as { c: number }).c +
      (db.prepare('SELECT COUNT(*) as c FROM exam_files').get() as { c: number }).c,
    backups: (db.prepare('SELECT COUNT(*) as c FROM backups').get() as { c: number }).c,
  };
}

export function createBackupArchive(
  db: Database.Database,
  uploadsDir: string,
  defaultBackupDir: string,
  opts: {
    kind?: 'manual' | 'auto' | 'smart' | 'pre_action';
    customName?: string;
    includeUploads?: boolean;
  } = {}
) {
  const kind = opts.kind ?? 'manual';
  const includeUploads = opts.includeUploads ?? getSettingValue<boolean>(db, 'backupIncludeUploads', true);
  const backupDir = getSettingValue<string>(db, 'backupDir', defaultBackupDir);
  if (!fs.existsSync(backupDir)) {
    fs.mkdirSync(backupDir, { recursive: true });
  }

  const now = Date.now();
  const d = new Date(now);
  const defaultName =
    kind === 'pre_action'
      ? `Pre-acao ${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}-${pad2(d.getMinutes())}-${pad2(d.getSeconds())}`
      : `Backup ${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}-${pad2(d.getMinutes())}`;

  const safeBase = (opts.customName?.trim() || defaultName).replace(/[\\/:*?"<>|]/g, '-');
  const filename = safeBase.endsWith('.enembackup') ? safeBase : `${safeBase}.enembackup`;

  // Gather table snapshots
  const data: Record<string, unknown[]> = {};
  let firstRecordAt: number | null = null;
  let lastRecordAt: number | null = null;

  for (const table of BACKUP_TABLES) {
    const rows = db.prepare(`SELECT * FROM ${table}`).all() as Array<Record<string, unknown>>;
    data[table] = rows;
    for (const r of rows) {
      const ts = (r.created_at as number | undefined) ?? (r.ts as number | undefined);
      if (typeof ts === 'number') {
        if (firstRecordAt === null || ts < firstRecordAt) firstRecordAt = ts;
        if (lastRecordAt === null || ts > lastRecordAt) lastRecordAt = ts;
      }
    }
  }

  const recentActions = db
    .prepare('SELECT ts, entity, entity_id, action, summary FROM activity_log ORDER BY ts DESC, id DESC LIMIT 20')
    .all() as Array<{ ts: number; entity: string; action: string; summary: string }>;

  const manifest: BackupManifest = {
    version: '1.0.0',
    schema_version: SCHEMA_VERSION,
    created_at: now,
    kind,
    last_action: recentActions[0]?.summary ?? null,
    recent_actions: recentActions,
    counts: buildCounts(db),
    period: { first_record_at: firstRecordAt, last_record_at: lastRecordAt },
    includes_uploads: includeUploads,
  };

  const zip = new AdmZip();
  const manifestBuf = Buffer.from(JSON.stringify(manifest, null, 2), 'utf8');
  const dataBuf = Buffer.from(JSON.stringify(data, null, 2), 'utf8');

  const checksums: Record<string, string> = {
    'manifest.json': sha256(manifestBuf),
    'data.json': sha256(dataBuf),
  };

  zip.addFile('manifest.json', manifestBuf);
  zip.addFile('data.json', dataBuf);

  if (includeUploads && fs.existsSync(uploadsDir)) {
    const files = fs.readdirSync(uploadsDir);
    for (const f of files) {
      const full = path.join(uploadsDir, f);
      if (fs.statSync(full).isFile()) {
        const content = fs.readFileSync(full);
        const entryName = `uploads/${f}`;
        zip.addFile(entryName, content);
        checksums[entryName] = sha256(content);
      }
    }
  }

  zip.addFile('checksums.json', Buffer.from(JSON.stringify(checksums, null, 2), 'utf8'));

  const targetPath = path.join(backupDir, filename);
  const zipBuf = zip.toBuffer();
  fs.writeFileSync(targetPath, zipBuf);

  const archiveHash = sha256(zipBuf);
  const res = db
    .prepare('INSERT INTO backups (filename, kind, size, sha256, manifest, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(filename, kind, zipBuf.length, archiveHash, JSON.stringify(manifest), now);

  if (kind !== 'pre_action') {
    db.prepare('UPDATE change_counter SET since_backup = 0, last_backup_at = ? WHERE id = 1').run(now);
  }

  db.prepare('INSERT INTO activity_log (ts, entity, entity_id, action, summary) VALUES (?, ?, ?, ?, ?)').run(
    now,
    'backup',
    Number(res.lastInsertRowid),
    'create',
    `Backup "${filename}" criado (${kind})`
  );

  return {
    id: Number(res.lastInsertRowid),
    filename,
    kind,
    size: zipBuf.length,
    sha256: archiveHash,
    manifest,
    created_at: now,
    path: targetPath,
  };
}

export function parseAndVerifyBackupBuffer(buffer: Buffer) {
  let zip: AdmZip;
  try {
    zip = new AdmZip(buffer);
  } catch {
    throw new Error('Arquivo de backup inválido ou corrompido (não é um arquivo .enembackup válido).');
  }

  const manifestEntry = zip.getEntry('manifest.json');
  const dataEntry = zip.getEntry('data.json');
  const checksumsEntry = zip.getEntry('checksums.json');

  if (!manifestEntry || !dataEntry || !checksumsEntry) {
    throw new Error('Backup incompleto: manifest.json, data.json ou checksums.json ausente.');
  }

  const manifestRaw = manifestEntry.getData();
  const dataRaw = dataEntry.getData();
  const checksumsRaw = checksumsEntry.getData();

  let manifest: BackupManifest;
  let data: Record<string, Array<Record<string, unknown>>>;
  let checksums: Record<string, string>;

  try {
    manifest = JSON.parse(manifestRaw.toString('utf8'));
    data = JSON.parse(dataRaw.toString('utf8'));
    checksums = JSON.parse(checksumsRaw.toString('utf8'));
  } catch {
    throw new Error('Backup corrompido: JSON interno inválido.');
  }

  if (manifest.schema_version > SCHEMA_VERSION) {
    throw new Error(
      `Versão de esquema incompatível (${manifest.schema_version}). Atualize o Nexo antes de importar.`
    );
  }

  if (checksums['manifest.json'] !== sha256(manifestRaw) || checksums['data.json'] !== sha256(dataRaw)) {
    throw new Error('Falha na verificação de integridade (checksum SHA-256 inválido).');
  }

  for (const [entryPath, expectedHash] of Object.entries(checksums)) {
    if (entryPath === 'manifest.json' || entryPath === 'data.json') continue;
    const entry = zip.getEntry(entryPath);
    if (!entry || sha256(entry.getData()) !== expectedHash) {
      throw new Error(`Arquivo anexo corrompido no backup: ${entryPath}`);
    }
  }

  return { zip, manifest, data };
}

export function previewBackupBuffer(db: Database.Database, buffer: Buffer) {
  const { manifest } = parseAndVerifyBackupBuffer(buffer);
  const currentCounts = buildCounts(db);

  const diff: Record<string, { backup: number; current: number; delta: number }> = {};
  const keys = new Set([...Object.keys(manifest.counts), ...Object.keys(currentCounts)]);
  for (const k of keys) {
    const b = manifest.counts[k] ?? 0;
    const c = currentCounts[k] ?? 0;
    diff[k] = { backup: b, current: c, delta: b - c };
  }

  return { manifest, currentCounts, diff };
}

export function commitBackupRestore(
  db: Database.Database,
  uploadsDir: string,
  defaultBackupDir: string,
  buffer: Buffer,
  mode: 'replace' | 'merge',
  confirmText: string
) {
  if (confirmText.trim().toUpperCase() !== 'RESTAURAR') {
    throw new Error('Confirmação inválida: digite RESTAURAR para prosseguir.');
  }

  const { zip, manifest, data } = parseAndVerifyBackupBuffer(buffer);

  // Automatic pre_action safety backup before touching anything
  const preBackup = createBackupArchive(db, uploadsDir, defaultBackupDir, {
    kind: 'pre_action',
    includeUploads: true,
  });

  // Apply inside an atomic SQLite transaction
  const restoreTx = db.transaction(() => {
    db.pragma('foreign_keys = OFF');
    try {
      if (mode === 'replace') {
        for (const table of [...BACKUP_TABLES].reverse()) {
          db.prepare(`DELETE FROM ${table}`).run();
        }
      }

      for (const table of BACKUP_TABLES) {
        const rows = data[table];
        if (!Array.isArray(rows) || rows.length === 0) continue;

        const colsInfo = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string; pk: number }>;
        const validCols = new Set(colsInfo.map((c) => c.name));
        const pkCol = colsInfo.find((c) => c.pk === 1)?.name ?? 'id';

        for (const row of rows) {
          const keys = Object.keys(row).filter((k) => validCols.has(k));
          if (keys.length === 0) continue;

          if (mode === 'merge') {
            const pkVal = row[pkCol];
            const existing = db.prepare(`SELECT * FROM ${table} WHERE ${pkCol} = ?`).get(pkVal) as
              | Record<string, unknown>
              | undefined;
            if (existing) {
              const incomingUpdated = Number(row.updated_at ?? 0);
              const existingUpdated = Number(existing.updated_at ?? 0);
              if (incomingUpdated <= existingUpdated) {
                continue;
              }
              const setClause = keys.map((k) => `${k} = ?`).join(', ');
              db.prepare(`UPDATE ${table} SET ${setClause} WHERE ${pkCol} = ?`).run(
                ...keys.map((k) => row[k]),
                pkVal
              );
              continue;
            }
          }

          const placeholders = keys.map(() => '?').join(', ');
          db.prepare(`INSERT OR REPLACE INTO ${table} (${keys.join(', ')}) VALUES (${placeholders})`).run(
            ...keys.map((k) => row[k])
          );
        }
      }
    } finally {
      db.pragma('foreign_keys = ON');
    }
  });

  restoreTx();

  // Restore uploads files cleanly after DB transaction succeeds
  if (!fs.existsSync(uploadsDir)) fs.mkdirSync(uploadsDir, { recursive: true });
  for (const entry of zip.getEntries()) {
    if (entry.entryName.startsWith('uploads/') && !entry.isDirectory) {
      const base = path.basename(entry.entryName);
      if (base) {
        fs.writeFileSync(path.join(uploadsDir, base), entry.getData());
      }
    }
  }

  db.prepare('INSERT INTO activity_log (ts, entity, entity_id, action, summary) VALUES (?, ?, ?, ?, ?)').run(
    Date.now(),
    'backup',
    preBackup.id,
    'restore',
    `Restauração (${mode === 'replace' ? 'Substituir tudo' : 'Mesclar'}) executada a partir de backup`
  );

  return {
    restoredMode: mode,
    preBackupId: preBackup.id,
    manifest,
    countsAfter: buildCounts(db),
  };
}
