/**
 * Etapa 4 — Otimização segura, idempotente e resumível dos dados já salvos no Nexo.
 *
 * Cobre o workspace principal (data/enem.db + data/uploads) e todos os
 * workspaces multiusuário (data/users/<db_key>/enem.db + uploads), além de auth.db.
 *
 * Uso recomendado (NÃO rodar sem revisar o --dry-run primeiro):
 *   npx tsx scripts/optimize-existing-data.ts --dry-run
 *   npx tsx scripts/optimize-existing-data.ts
 *
 * Flags:
 *   --dry-run          Simula tudo e estima economia sem alterar arquivos nem bancos.
 *   --data-dir <path>  Caminho de ENEM_DATA_DIR (padrão: process.env.ENEM_DATA_DIR || ./data).
 *   --help             Exibe esta ajuda.
 */

import Database from 'better-sqlite3';
import fs from 'fs';
import path from 'path';
import {
  countFileReferencesInDb,
  optimizeImageBytes,
  optimizePdfFileLossless,
  recordFileHash,
  sha256FileSync,
} from '../server/mediaOptimizer.ts';
import type { DbLike } from '../src/shared/backend/types.ts';

interface CliOptions {
  dryRun: boolean;
  dataDir: string;
  help: boolean;
}

interface WorkspaceTarget {
  label: string;
  dbPath: string;
  uploadsDir: string;
}

interface StateFile {
  version: 1;
  updatedAt: string;
  completedKeys: Record<string, { status: string; savedBytes: number; at: string }>;
}

const FILE_TABLES: Array<{ table: string; pathCol: string; mimeCol: string; sizeCol: string }> = [
  { table: 'essay_files', pathCol: 'path', mimeCol: 'mime', sizeCol: 'size' },
  { table: 'exam_files', pathCol: 'path', mimeCol: 'mime', sizeCol: 'size' },
  { table: 'error_files', pathCol: 'path', mimeCol: 'mime', sizeCol: 'size' },
  { table: 'content_review_files', pathCol: 'path', mimeCol: 'mime', sizeCol: 'size' },
  { table: 'practice_files', pathCol: 'path', mimeCol: 'mime', sizeCol: 'size' },
];

function parseArgs(argv: string[]): CliOptions {
  let dryRun = false;
  let help = false;
  let dataDir = process.env.ENEM_DATA_DIR || path.resolve(process.cwd(), 'data');

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--dry-run') dryRun = true;
    else if (arg === '--help' || arg === '-h') help = true;
    else if (arg === '--data-dir' && argv[i + 1]) {
      dataDir = path.resolve(argv[i + 1]);
      i++;
    }
  }
  return { dryRun, dataDir, help };
}

function formatMB(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function dirSizeBytes(dir: string): number {
  if (!fs.existsSync(dir)) return 0;
  let total = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) total += dirSizeBytes(full);
    else if (entry.isFile()) total += fs.statSync(full).size;
  }
  return total;
}

function getFreeDiskBytes(targetPath: string): number | null {
  try {
    const stat = fs.statfsSync(targetPath);
    return Number(stat.bavail) * Number(stat.bsize);
  } catch {
    return null;
  }
}

function loadState(statePath: string): StateFile {
  try {
    if (fs.existsSync(statePath)) {
      const parsed = JSON.parse(fs.readFileSync(statePath, 'utf8'));
      if (parsed && parsed.version === 1 && parsed.completedKeys) return parsed as StateFile;
    }
  } catch {
    // Start fresh if checkpoint is unreadable
  }
  return { version: 1, updatedAt: new Date().toISOString(), completedKeys: {} };
}

function saveState(statePath: string, state: StateFile): void {
  state.updatedAt = new Date().toISOString();
  fs.mkdirSync(path.dirname(statePath), { recursive: true });
  const tmp = `${statePath}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(state, null, 2), 'utf8');
  fs.renameSync(tmp, statePath);
}

function copyDirRecursive(src: string, dest: string): void {
  if (!fs.existsSync(src)) return;
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, entry.name);
    const d = path.join(dest, entry.name);
    if (entry.isDirectory()) copyDirRecursive(s, d);
    else if (entry.isFile()) fs.copyFileSync(s, d);
  }
}

function collectWorkspaces(dataDir: string): WorkspaceTarget[] {
  const targets: WorkspaceTarget[] = [];
  const mainDb = path.join(dataDir, 'enem.db');
  if (fs.existsSync(mainDb)) {
    targets.push({
      label: 'main',
      dbPath: mainDb,
      uploadsDir: path.join(dataDir, 'uploads'),
    });
  }

  const usersDir = path.join(dataDir, 'users');
  if (fs.existsSync(usersDir)) {
    for (const entry of fs.readdirSync(usersDir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const wsDb = path.join(usersDir, entry.name, 'enem.db');
      if (fs.existsSync(wsDb)) {
        targets.push({
          label: `user:${entry.name}`,
          dbPath: wsDb,
          uploadsDir: path.join(usersDir, entry.name, 'uploads'),
        });
      }
    }
  }
  return targets;
}

function detectMimeByExt(filename: string): string {
  const ext = path.extname(filename).toLowerCase();
  if (ext === '.pdf') return 'application/pdf';
  if (ext === '.png') return 'image/png';
  if (ext === '.webp') return 'image/webp';
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
  return 'application/octet-stream';
}

function updateDbReferences(
  db: DbLike,
  oldName: string,
  newName: string,
  newMime: string,
  newSize: number
): void {
  const tx = db.transaction(() => {
    for (const t of FILE_TABLES) {
      try {
        db.prepare(
          `UPDATE ${t.table}
           SET ${t.pathCol} = ?, ${t.mimeCol} = ?, ${t.sizeCol} = ?
           WHERE ${t.pathCol} = ?`
        ).run(newName, newMime, newSize, oldName);
      } catch {
        // Ignore if table/column does not exist in older schema
      }
    }
    try {
      db.prepare(`UPDATE books SET cover_path = ? WHERE cover_path = ?`).run(newName, oldName);
    } catch {
      // ignore
    }
    try {
      db.prepare(`UPDATE library_items SET url_or_path = ? WHERE url_or_path = ?`).run(newName, oldName);
    } catch {
      // ignore
    }
  });
  tx();
}

async function processWorkspace(
  ws: WorkspaceTarget,
  opts: CliOptions,
  state: StateFile,
  statePath: string
): Promise<{ savedBytes: number; optimizedCount: number; dedupedCount: number; skippedCount: number }> {
  console.log(`\n=== Workspace: ${ws.label} (${ws.dbPath}) ===`);
  let savedBytes = 0;
  let optimizedCount = 0;
  let dedupedCount = 0;
  let skippedCount = 0;

  if (!fs.existsSync(ws.uploadsDir)) {
    console.log('  (sem pasta uploads)');
  } else {
    const db = new Database(ws.dbPath, { readonly: opts.dryRun });
    const dbLike = db as unknown as DbLike;
    const hashToCanonical = new Map<string, string>();
    const files = fs
      .readdirSync(ws.uploadsDir)
      .filter((n) => !n.startsWith('.') && fs.statSync(path.join(ws.uploadsDir, n)).isFile())
      .sort();

    for (const name of files) {
      const stateKey = `${ws.label}::${name}`;
      const fullPath = path.join(ws.uploadsDir, name);
      if (!fs.existsSync(fullPath)) continue;

      if (state.completedKeys[stateKey]) {
        const digest = sha256FileSync(fullPath);
        if (!hashToCanonical.has(digest)) hashToCanonical.set(digest, name);
        skippedCount++;
        continue;
      }

      const origSize = fs.statSync(fullPath).size;
      const mime = detectMimeByExt(name);

      // 1. Optimize image (max 2000px long side -> legible WebP) or PDF (lossless Ghostscript).
      if (mime === 'image/png' || mime === 'image/jpeg' || mime === 'image/webp') {
        const raw = fs.readFileSync(fullPath);
        const opt = await optimizeImageBytes(raw, mime);
        if (opt.optimized && opt.data.byteLength < origSize) {
          const delta = origSize - opt.data.byteLength;
          const newName = `${path.basename(name, path.extname(name))}.${opt.ext}`;
          const newPath = path.join(ws.uploadsDir, newName);
          savedBytes += delta;
          optimizedCount++;
          console.log(
            `  [IMG] ${name} -> ${newName} (${(origSize / 1024).toFixed(0)} KB -> ${(opt.data.byteLength / 1024).toFixed(0)} KB, -${(delta / 1024).toFixed(0)} KB)`
          );
          if (!opts.dryRun) {
            const tmpPath = `${newPath}.tmp-${Date.now()}`;
            fs.writeFileSync(tmpPath, opt.data);
            fs.renameSync(tmpPath, newPath);
            updateDbReferences(dbLike, name, newName, opt.mime, opt.data.byteLength);
            if (newName !== name && countFileReferencesInDb(dbLike, name) === 0 && fs.existsSync(fullPath)) {
              fs.unlinkSync(fullPath);
            }
            const newHash = sha256FileSync(newPath);
            recordFileHash(ws.uploadsDir, newHash, newName);
            hashToCanonical.set(newHash, newName);
            state.completedKeys[stateKey] = { status: 'img_optimized', savedBytes: delta, at: new Date().toISOString() };
            saveState(statePath, state);
          }
          continue;
        }
      } else if (mime === 'application/pdf') {
        const tmpOut = `${fullPath}.opt-${Date.now()}.tmp.pdf`;
        const res = await optimizePdfFileLossless(fullPath, tmpOut);
        if (res.optimized) {
          const delta = res.originalBytes - res.finalBytes;
          savedBytes += delta;
          optimizedCount++;
          console.log(
            `  [PDF] ${name} (${(res.originalBytes / 1024).toFixed(0)} KB -> ${(res.finalBytes / 1024).toFixed(0)} KB, -${(delta / 1024).toFixed(0)} KB, ${res.pageCount} págs)`
          );
          if (!opts.dryRun) {
            fs.renameSync(tmpOut, fullPath);
            updateDbReferences(dbLike, name, name, 'application/pdf', res.finalBytes);
            const newHash = sha256FileSync(fullPath);
            recordFileHash(ws.uploadsDir, newHash, name);
            hashToCanonical.set(newHash, name);
            state.completedKeys[stateKey] = { status: 'pdf_optimized', savedBytes: delta, at: new Date().toISOString() };
            saveState(statePath, state);
          } else if (fs.existsSync(tmpOut)) {
            fs.unlinkSync(tmpOut);
          }
          continue;
        }
        if (fs.existsSync(tmpOut)) fs.unlinkSync(tmpOut);
      }

      // 2. Deduplicate identical files by SHA-256 within workspace (never unlink if still referenced).
      const digest = sha256FileSync(fullPath);
      const canonical = hashToCanonical.get(digest);
      if (canonical && canonical !== name && path.extname(canonical).toLowerCase() === path.extname(name).toLowerCase()) {
        savedBytes += origSize;
        dedupedCount++;
        console.log(`  [DEDUPE] ${name} == ${canonical} (-${(origSize / 1024).toFixed(0)} KB)`);
        if (!opts.dryRun) {
          const canonicalPath = path.join(ws.uploadsDir, canonical);
          const canonicalSize = fs.statSync(canonicalPath).size;
          updateDbReferences(dbLike, name, canonical, detectMimeByExt(canonical), canonicalSize);
          if (countFileReferencesInDb(dbLike, name) === 0 && fs.existsSync(fullPath)) {
            fs.unlinkSync(fullPath);
          }
          state.completedKeys[stateKey] = { status: 'deduped', savedBytes: origSize, at: new Date().toISOString() };
          saveState(statePath, state);
        }
      } else {
        hashToCanonical.set(digest, name);
        if (!opts.dryRun) {
          recordFileHash(ws.uploadsDir, digest, name);
          state.completedKeys[stateKey] = { status: 'kept', savedBytes: 0, at: new Date().toISOString() };
          saveState(statePath, state);
        }
        skippedCount++;
      }
    }

    if (!opts.dryRun) {
      const beforeDb = fs.statSync(ws.dbPath).size;
      db.exec('PRAGMA optimize; VACUUM;');
      const afterDb = fs.statSync(ws.dbPath).size;
      if (afterDb < beforeDb) {
        savedBytes += beforeDb - afterDb;
        console.log(`  [VACUUM] ${path.basename(ws.dbPath)}: ${(beforeDb / 1024).toFixed(0)} KB -> ${(afterDb / 1024).toFixed(0)} KB`);
      }
    }
    db.close();
  }

  return { savedBytes, optimizedCount, dedupedCount, skippedCount };
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    console.log(
      [
        'Uso: npx tsx scripts/optimize-existing-data.ts [--dry-run] [--data-dir <caminho>]',
        '',
        '  --dry-run          Apenas simula e estima a economia de disco (nenhum arquivo é alterado).',
        '  --data-dir <path>  Pasta raiz dos dados (padrão: ENEM_DATA_DIR ou ./data).',
      ].join('\n')
    );
    return;
  }

  if (!fs.existsSync(opts.dataDir)) {
    throw new Error(`Pasta de dados não encontrada: ${opts.dataDir}`);
  }

  const workspaces = collectWorkspaces(opts.dataDir);
  const authDbPath = path.join(opts.dataDir, 'auth.db');
  const totalDataBytes = dirSizeBytes(opts.dataDir);
  const freeBytes = getFreeDiskBytes(opts.dataDir);
  const statePath = path.join(opts.dataDir, 'logs', 'optimize-existing-data.state.json');
  const state = loadState(statePath);

  console.log(`Modo: ${opts.dryRun ? 'DRY-RUN (simulação segura)' : 'EXECUÇÃO REAL'}`);
  console.log(`ENEM_DATA_DIR: ${opts.dataDir}`);
  console.log(`Tamanho atual: ${formatMB(totalDataBytes)}`);
  console.log(`Espaço livre:  ${freeBytes === null ? 'desconhecido' : formatMB(freeBytes)}`);
  console.log(`Workspaces:    ${workspaces.length}`);

  if (!opts.dryRun) {
    const requiredBytes = Math.ceil(totalDataBytes * 1.25);
    if (freeBytes !== null && freeBytes < requiredBytes) {
      throw new Error(
        `Espaço livre insuficiente para backup completo preventivo. Necessário ~${formatMB(requiredBytes)}, livre: ${formatMB(freeBytes)}.`
      );
    }
    const backupDir = path.join(opts.dataDir, 'backups', `pre-optimize-${Date.now()}`);
    console.log(`\nCriando backup completo preventivo em: ${backupDir}`);
    fs.mkdirSync(backupDir, { recursive: true });
    if (fs.existsSync(authDbPath)) fs.copyFileSync(authDbPath, path.join(backupDir, 'auth.db'));
    for (const ws of workspaces) {
      const wsBackup = path.join(backupDir, ws.label === 'main' ? 'main' : ws.label.replace(':', '/'));
      fs.mkdirSync(wsBackup, { recursive: true });
      fs.copyFileSync(ws.dbPath, path.join(wsBackup, 'enem.db'));
      copyDirRecursive(ws.uploadsDir, path.join(wsBackup, 'uploads'));
    }
    console.log('Backup preventivo concluído.');
  }

  let totalSaved = 0;
  let totalOptimized = 0;
  let totalDeduped = 0;
  let totalSkipped = 0;

  for (const ws of workspaces) {
    const stats = await processWorkspace(ws, opts, state, statePath);
    totalSaved += stats.savedBytes;
    totalOptimized += stats.optimizedCount;
    totalDeduped += stats.dedupedCount;
    totalSkipped += stats.skippedCount;
  }

  if (!opts.dryRun && fs.existsSync(authDbPath)) {
    const authDb = new Database(authDbPath);
    const before = fs.statSync(authDbPath).size;
    authDb.exec('PRAGMA optimize; VACUUM;');
    authDb.close();
    const after = fs.statSync(authDbPath).size;
    if (after < before) {
      totalSaved += before - after;
      console.log(`\n[VACUUM] auth.db: ${(before / 1024).toFixed(0)} KB -> ${(after / 1024).toFixed(0)} KB`);
    }
  }

  console.log('\n=== RESUMO ===');
  console.log(`Arquivos otimizados:     ${totalOptimized}`);
  console.log(`Duplicatas removidas:    ${totalDeduped}`);
  console.log(`Arquivos mantidos/pulados: ${totalSkipped}`);
  console.log(`Economia ${opts.dryRun ? 'estimada' : 'real'}:        ${formatMB(totalSaved)}`);
}

main().catch((err) => {
  console.error('Erro na migração:', (err as Error).message);
  process.exit(1);
});
