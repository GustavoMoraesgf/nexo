import { Zip, ZipDeflate, strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { SCHEMA_VERSION } from './schema.ts';
import { sha256Hex } from './sha256.ts';
import type { BackendPlatform, DbLike } from './types.ts';
import type { BackupManifest, BackupStatus } from '../types.ts';
import { pad2 } from '../rules.ts';

export const BACKUP_TABLES = [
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
  'exam_discursive_items',
  'custom_exam_templates',
  'custom_exam_template_versions',
  'custom_syllabus_progress',
  'enem_years_config',
  'errors',
  'error_files',
  'exam_corrections',
  'mentor_fragile_hits',
  'mentor_retests',
  'mentor_rules',
  'syllabus_progress',
  'practice_log',
  'flashcard_decks',
  'flashcards',
  'flashcard_reviews',
  'content_reviews',
  'content_review_logs',
  'content_review_files',
  'study_fronts',
  'study_front_topics',
  'study_plan_config',
  'study_plan_blocks',
  'weekly_schedule_templates',
  'weekly_schedule_entries',
  'weekly_tempo_templates',
  'weekly_tempo_entries',
  'question_streak_goals',
  'question_streak_days',
  'practice_files',
  'exam_question_supports',
  'exam_questions',
  'exam_question_jobs',
  'monthly_recaps',
  'goals',
  'library_items',
  'activity_log',
] as const;

export function getSettingValue<T>(db: DbLike, key: string, fallback: T): T {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value: string } | undefined;
  if (!row) return fallback;
  try {
    return JSON.parse(row.value) as T;
  } catch {
    return fallback;
  }
}

export function setSettingValue<T>(db: DbLike, key: string, value: T): void {
  const now = Date.now();
  db.prepare(
    'INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at'
  ).run(key, JSON.stringify(value), now);
}

export function getBackupStatus(db: DbLike, defaultBackupDir: string): BackupStatus {
  const backupDir = getSettingValue<string>(db, 'backupDir', defaultBackupDir);
  const backupSubpath = getSettingValue<string>(db, 'backupSubpath', '');
  const localFolderName = getSettingValue<string | null>(db, 'backupLocalFolderName', null);
  const localSubpath = getSettingValue<string>(db, 'backupLocalSubpath', '');
  const autoDownloadLocal = getSettingValue<boolean>(db, 'backupAutoDownloadLocal', true);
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
    defaultBackupDir,
    backupSubpath,
    localFolderName,
    localSubpath,
    autoDownloadLocal,
    frequencyDays,
    volumeThreshold,
  };
}

export function buildCounts(db: DbLike): Record<string, number> {
  const countTable = (t: string, hasDeleted = true) => {
    const sql = hasDeleted
      ? `SELECT COUNT(*) as c FROM ${t} WHERE deleted_at IS NULL`
      : `SELECT COUNT(*) as c FROM ${t}`;
    return Number((db.prepare(sql).get() as { c: number }).c);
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
    exam_corrections: countTable('exam_corrections'),
    mentor_fragile_hits: countTable('mentor_fragile_hits'),
    mentor_retests: countTable('mentor_retests', false),
    mentor_rules: countTable('mentor_rules'),
    syllabus_progress: countTable('syllabus_progress', false),
    practice_log: countTable('practice_log'),
    flashcard_decks: countTable('flashcard_decks'),
    flashcards: countTable('flashcards'),
    content_reviews: countTable('content_reviews'),
    weekly_schedule_templates: countTable('weekly_schedule_templates'),
    weekly_schedule_entries: countTable('weekly_schedule_entries'),
    weekly_tempo_templates: countTable('weekly_tempo_templates'),
    weekly_tempo_entries: countTable('weekly_tempo_entries'),
    question_streak_goals: countTable('question_streak_goals', false),
    question_streak_days: countTable('question_streak_days', false),
    practice_files: countTable('practice_files'),
    exam_question_supports: countTable('exam_question_supports'),
    exam_questions: countTable('exam_questions'),
    goals: countTable('goals'),
    library_items: countTable('library_items'),
    files:
      Number((db.prepare('SELECT COUNT(*) as c FROM essay_files').get() as { c: number }).c) +
      Number((db.prepare('SELECT COUNT(*) as c FROM exam_files').get() as { c: number }).c) +
      Number((db.prepare('SELECT COUNT(*) as c FROM error_files').get() as { c: number }).c) +
      Number((db.prepare("SELECT COUNT(*) as c FROM content_review_files WHERE path != ''").get() as { c: number }).c) +
      Number((db.prepare('SELECT COUNT(*) as c FROM practice_files WHERE deleted_at IS NULL').get() as { c: number }).c),
    backups: Number((db.prepare('SELECT COUNT(*) as c FROM backups').get() as { c: number }).c),
  };
}

export async function createBackupArchive(
  db: DbLike,
  platform: BackendPlatform,
  opts: {
    kind?: 'manual' | 'auto' | 'smart' | 'pre_action';
    customName?: string;
    includeUploads?: boolean;
  } = {}
) {
  const kind = opts.kind ?? 'manual';
  const includeUploads = opts.includeUploads ?? getSettingValue<boolean>(db, 'backupIncludeUploads', true);
  const backupDir = getSettingValue<string>(db, 'backupDir', platform.defaultBackupDir);

  const now = Date.now();
  const d = new Date(now);
  const defaultName =
    kind === 'pre_action'
      ? `Pre-acao ${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}-${pad2(d.getMinutes())}-${pad2(d.getSeconds())}`
      : `Backup ${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}-${pad2(d.getMinutes())}`;

  const safeBase = (opts.customName?.trim() || defaultName).replace(/[\\/:*?"<>|]/g, '-');
  const filename = safeBase.endsWith('.enembackup') ? safeBase : `${safeBase}.enembackup`;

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

  const manifestBytes = strToU8(JSON.stringify(manifest, null, 2));
  const dataBytes = strToU8(JSON.stringify(data, null, 2));

  const checksums: Record<string, string> = {
    'manifest.json': sha256Hex(manifestBytes),
    'data.json': sha256Hex(dataBytes),
  };

  let zipBytes: Uint8Array;
  if (includeUploads && platform.listStoredFileNames) {
    // Low-memory path: read, hash, and deflate ONE upload at a time.
    const zipChunks: Uint8Array[] = [];
    let zipTotalLen = 0;
    const zip = new Zip((err, data) => {
      if (err) throw err;
      if (data && data.byteLength > 0) {
        zipChunks.push(data);
        zipTotalLen += data.byteLength;
      }
    });
    const addEntry = (name: string, bytes: Uint8Array, level: 0 | 6 = 6) => {
      const entry = new ZipDeflate(name, { level });
      zip.add(entry);
      entry.push(bytes, true);
    };

    addEntry('manifest.json', manifestBytes, 6);
    addEntry('data.json', dataBytes, 6);

    const names = await platform.listStoredFileNames();
    for (const name of names) {
      if (name.startsWith('.')) continue;
      const fileData = await platform.readStoredFile(name);
      if (!fileData) continue;
      const entryName = `uploads/${name}`;
      checksums[entryName] = sha256Hex(fileData);
      // Skip re-deflating already-compressed media/archives for speed & low CPU.
      const lower = name.toLowerCase();
      const level: 0 | 6 = /\.(webp|jpe?g|png|pdf|zip|gz)$/i.test(lower) ? 0 : 6;
      addEntry(entryName, fileData, level);
    }

    addEntry('checksums.json', strToU8(JSON.stringify(checksums, null, 2)), 6);
    zip.end();

    zipBytes = new Uint8Array(zipTotalLen);
    let offset = 0;
    for (const c of zipChunks) {
      zipBytes.set(c, offset);
      offset += c.byteLength;
    }
  } else {
    const zipEntries: Record<string, Uint8Array> = {
      'manifest.json': manifestBytes,
      'data.json': dataBytes,
    };

    if (includeUploads) {
      const files = await platform.listStoredFiles();
      for (const f of files) {
        if (f.name.startsWith('.')) continue;
        const entryName = `uploads/${f.name}`;
        zipEntries[entryName] = f.data;
        checksums[entryName] = sha256Hex(f.data);
      }
    }

    zipEntries['checksums.json'] = strToU8(JSON.stringify(checksums, null, 2));
    zipBytes = zipSync(zipEntries, { level: 6 });
  }

  const targetPath = await platform.saveBackupArchive(backupDir, filename, zipBytes);

  const archiveHash = sha256Hex(zipBytes);
  const res = db
    .prepare('INSERT INTO backups (filename, kind, size, sha256, manifest, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(filename, kind, zipBytes.length, archiveHash, JSON.stringify(manifest), now);

  if (kind !== 'pre_action') {
    db.prepare('UPDATE change_counter SET since_backup = 0, last_backup_at = ? WHERE id = 1').run(now);
  }

  // Cap retained automatic backups so the persistent disk never fills silently (manual backups are kept).
  if (kind === 'pre_action') {
    await pruneBackupsByKind(db, platform, backupDir, ['pre_action'], 3);
  } else if (kind === 'auto' || kind === 'smart') {
    await pruneBackupsByKind(db, platform, backupDir, ['auto', 'smart'], 5);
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
    size: zipBytes.length,
    sha256: archiveHash,
    manifest,
    created_at: now,
    path: targetPath,
  };
}

async function pruneBackupsByKind(
  db: DbLike,
  platform: BackendPlatform,
  backupDir: string,
  kinds: string[],
  keep: number
): Promise<void> {
  if (kinds.length === 0) return;
  const placeholders = kinds.map(() => '?').join(', ');
  const rows = db
    .prepare(`SELECT id, filename FROM backups WHERE kind IN (${placeholders}) ORDER BY created_at DESC, id DESC`)
    .all(...kinds) as Array<{ id: number; filename: string }>;
  for (const stale of rows.slice(keep)) {
    try {
      await platform.deleteBackupArchive(backupDir, stale.filename);
      db.prepare('DELETE FROM backups WHERE id = ?').run(stale.id);
    } catch {
      // Never fail backup creation due to cleanup error
    }
  }
}

export function parseAndVerifyBackupBytes(bytes: Uint8Array) {
  let entries: Record<string, Uint8Array>;
  try {
    entries = unzipSync(bytes);
  } catch {
    throw new Error('Arquivo de backup inválido ou corrompido (não é um arquivo .enembackup válido).');
  }

  const manifestRaw = entries['manifest.json'];
  const dataRaw = entries['data.json'];
  const checksumsRaw = entries['checksums.json'];

  if (!manifestRaw || !dataRaw || !checksumsRaw) {
    throw new Error('Backup incompleto: manifest.json, data.json ou checksums.json ausente.');
  }

  let manifest: BackupManifest;
  let data: Record<string, Array<Record<string, unknown>>>;
  let checksums: Record<string, string>;

  try {
    manifest = JSON.parse(strFromU8(manifestRaw));
    data = JSON.parse(strFromU8(dataRaw));
    checksums = JSON.parse(strFromU8(checksumsRaw));
  } catch {
    throw new Error('Backup corrompido: JSON interno inválido.');
  }

  if (manifest.schema_version > SCHEMA_VERSION) {
    throw new Error(
      `Versão de esquema incompatível (${manifest.schema_version}). Atualize o Nexo antes de importar.`
    );
  }

  if (checksums['manifest.json'] !== sha256Hex(manifestRaw) || checksums['data.json'] !== sha256Hex(dataRaw)) {
    throw new Error('Falha na verificação de integridade (checksum SHA-256 inválido).');
  }

  for (const [entryPath, expectedHash] of Object.entries(checksums)) {
    if (entryPath === 'manifest.json' || entryPath === 'data.json') continue;
    const fileBytes = entries[entryPath];
    if (!fileBytes || sha256Hex(fileBytes) !== expectedHash) {
      throw new Error(`Arquivo anexo corrompido no backup: ${entryPath}`);
    }
  }

  return { entries, manifest, data };
}

export function previewBackupBytes(db: DbLike, bytes: Uint8Array) {
  const { manifest } = parseAndVerifyBackupBytes(bytes);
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

export async function commitBackupRestore(
  db: DbLike,
  platform: BackendPlatform,
  bytes: Uint8Array,
  mode: 'replace' | 'merge',
  confirmText: string
) {
  if (confirmText.trim().toUpperCase() !== 'RESTAURAR') {
    throw new Error('Confirmação inválida: digite RESTAURAR para prosseguir.');
  }

  const { entries, manifest, data } = parseAndVerifyBackupBytes(bytes);

  const preBackup = await createBackupArchive(db, platform, {
    kind: 'pre_action',
    includeUploads: true,
  });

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
        const pkCol = colsInfo.find((c) => Number(c.pk) === 1)?.name ?? 'id';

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

  for (const [entryName, fileBytes] of Object.entries(entries)) {
    if (entryName.startsWith('uploads/') && fileBytes.length > 0) {
      const base = entryName.slice('uploads/'.length).split('/').pop();
      if (base) {
        await platform.saveUploadedFile(
          { originalname: base, mimetype: 'application/octet-stream', size: fileBytes.length, filename: base, buffer: fileBytes },
          'application/octet-stream'
        );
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
