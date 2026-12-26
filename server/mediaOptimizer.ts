import { execFile } from 'child_process';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { promisify } from 'util';
import type { DbLike } from '../src/shared/backend/types.ts';

const execFileAsync = promisify(execFile);

export const MAX_UPLOAD_IMAGE_SIDE = 2000;
export const UPLOAD_WEBP_QUALITY = 84;
export const UPLOAD_WEBP_ALPHA_QUALITY = 92;

const HASH_INDEX_FILE = '.sha256-index.json';

let gsAvailableCache: boolean | null = null;

async function isGhostscriptAvailable(): Promise<boolean> {
  if (gsAvailableCache !== null) return gsAvailableCache;
  try {
    await execFileAsync('gs', ['--version'], { timeout: 5000 });
    gsAvailableCache = true;
  } catch {
    gsAvailableCache = false;
  }
  return gsAvailableCache;
}

export function sha256Buffer(bytes: Uint8Array): string {
  return crypto.createHash('sha256').update(bytes).digest('hex');
}

export function sha256FileSync(filePath: string): string {
  const hash = crypto.createHash('sha256');
  const fd = fs.openSync(filePath, 'r');
  try {
    const buf = Buffer.allocUnsafe(64 * 1024);
    let bytesRead = 0;
    while ((bytesRead = fs.readSync(fd, buf, 0, buf.length, null)) > 0) {
      hash.update(bytesRead === buf.length ? buf : buf.subarray(0, bytesRead));
    }
  } finally {
    fs.closeSync(fd);
  }
  return hash.digest('hex');
}

function getHashIndexPath(uploadsDir: string): string {
  return path.join(uploadsDir, HASH_INDEX_FILE);
}

function loadHashIndex(uploadsDir: string): Record<string, string> {
  try {
    const fp = getHashIndexPath(uploadsDir);
    if (!fs.existsSync(fp)) return {};
    const parsed = JSON.parse(fs.readFileSync(fp, 'utf8'));
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, string>) : {};
  } catch {
    return {};
  }
}

function saveHashIndex(uploadsDir: string, index: Record<string, string>): void {
  try {
    fs.mkdirSync(uploadsDir, { recursive: true });
    const fp = getHashIndexPath(uploadsDir);
    const tmp = `${fp}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(index), 'utf8');
    fs.renameSync(tmp, fp);
  } catch {
    // Index is a best-effort deduplication cache; never fail an upload on index write.
  }
}

export function findExistingFileByHash(uploadsDir: string, sha256: string, expectedExt: string): string | null {
  const index = loadHashIndex(uploadsDir);
  const candidate = index[sha256];
  if (!candidate) return null;
  if (!candidate.toLowerCase().endsWith(`.${expectedExt.toLowerCase()}`)) return null;
  const full = path.join(uploadsDir, path.basename(candidate));
  if (fs.existsSync(full) && fs.statSync(full).isFile()) {
    return path.basename(candidate);
  }
  delete index[sha256];
  saveHashIndex(uploadsDir, index);
  return null;
}

export function recordFileHash(uploadsDir: string, sha256: string, storedName: string): void {
  const index = loadHashIndex(uploadsDir);
  index[sha256] = path.basename(storedName);
  saveHashIndex(uploadsDir, index);
}

export function removeFileHashByName(uploadsDir: string, storedName: string): void {
  const target = path.basename(storedName);
  const index = loadHashIndex(uploadsDir);
  let changed = false;
  for (const [k, v] of Object.entries(index)) {
    if (v === target) {
      delete index[k];
      changed = true;
    }
  }
  if (changed) saveHashIndex(uploadsDir, index);
}

/**
 * Counts references to a stored filename across all tables that attach uploads.
 * Returns >= 1 if still referenced anywhere in the database, 0 if safe to unlink.
 */
export function countFileReferencesInDb(db: DbLike, storedName: string): number {
  const base = path.basename(storedName);
  const checks: Array<{ table: string; col: string }> = [
    { table: 'essay_files', col: 'path' },
    { table: 'exam_files', col: 'path' },
    { table: 'error_files', col: 'path' },
    { table: 'content_review_files', col: 'path' },
    { table: 'practice_files', col: 'path' },
    { table: 'library_items', col: 'url_or_path' },
    { table: 'books', col: 'cover_path' },
  ];
  let total = 0;
  for (const c of checks) {
    try {
      const row = db
        .prepare(`SELECT COUNT(*) as c FROM ${c.table} WHERE ${c.col} = ? OR ${c.col} LIKE ?`)
        .get(base, `%/${base}`) as { c: number } | undefined;
      total += Number(row?.c ?? 0);
    } catch {
      // Ignore if table/column does not exist in older schemas
    }
  }
  return total;
}

/**
 * Resizes images to max 2000px on the longest side and converts to legible WebP.
 * Uses sharp (native libvips threadpool, non-blocking to JS event loop).
 * Keeps original if conversion fails or does not save space.
 */
export async function optimizeImageBytes(
  bytes: Uint8Array,
  detectedMime: string
): Promise<{ data: Uint8Array; mime: string; ext: string; optimized: boolean }> {
  const fallbackExt = detectedMime === 'image/png' ? 'png' : detectedMime === 'image/webp' ? 'webp' : 'jpg';
  if (!detectedMime.startsWith('image/') || bytes.byteLength < 2048) {
    return { data: bytes, mime: detectedMime, ext: fallbackExt, optimized: false };
  }

  try {
    const sharpMod = await import('sharp');
    const sharpFn = sharpMod.default;
    const inputBuf = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes);
    const meta = await sharpFn(inputBuf, { failOn: 'none' }).metadata();
    if ((meta.pages ?? 1) > 1) {
      // Keep animated images untouched to avoid losing animation frames.
      return { data: bytes, mime: detectedMime, ext: fallbackExt, optimized: false };
    }

    const webpBuf = await sharpFn(inputBuf, { failOn: 'none' })
      .rotate()
      .resize({
        width: MAX_UPLOAD_IMAGE_SIDE,
        height: MAX_UPLOAD_IMAGE_SIDE,
        fit: 'inside',
        withoutEnlargement: true,
      })
      .webp({
        quality: UPLOAD_WEBP_QUALITY,
        alphaQuality: UPLOAD_WEBP_ALPHA_QUALITY,
        effort: 4,
      })
      .toBuffer();

    if (webpBuf.byteLength > 0 && webpBuf.byteLength < inputBuf.byteLength) {
      return { data: webpBuf, mime: 'image/webp', ext: 'webp', optimized: true };
    }
  } catch {
    // Graceful fallback: keep original image intact if sharp fails on exotic input.
  }

  return { data: bytes, mime: detectedMime, ext: fallbackExt, optimized: false };
}

async function getPdfPageCount(pdfPath: string): Promise<number | null> {
  try {
    const { stdout } = await execFileAsync(
      'gs',
      [
        '-q',
        '-dNODISPLAY',
        '-dSAFER',
        '-dBATCH',
        '-c',
        `(${pdfPath.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)')}) (r) file runpdfbegin pdfpagecount = quit`,
      ],
      { timeout: 30_000, maxBuffer: 1024 * 1024 }
    );
    const num = Number(stdout.trim().split(/\s+/).pop());
    return Number.isInteger(num) && num > 0 ? num : null;
  } catch {
    return null;
  }
}

async function getPdfTextLength(pdfPath: string): Promise<number | null> {
  try {
    const { stdout } = await execFileAsync(
      'gs',
      ['-q', '-dSAFER', '-dBATCH', '-dNOPAUSE', '-sDEVICE=txtwrite', '-sOutputFile=-', pdfPath],
      { timeout: 45_000, maxBuffer: 16 * 1024 * 1024 }
    );
    return stdout.replace(/\s+/g, '').length;
  } catch {
    return null;
  }
}

export interface PdfOptimizeResult {
  optimized: boolean;
  originalBytes: number;
  finalBytes: number;
  pageCount: number | null;
  reason?: string;
}

/**
 * Losslessly optimizes a PDF (removes duplicate/unused objects, compresses fonts/streams)
 * WITHOUT downsampling images. Accepts the optimized PDF ONLY if:
 * 1. strictly smaller
 * 2. opens cleanly
 * 3. exact same page count
 * 4. selectable text preserved (>= 98% normalized character length if original had text)
 */
export async function optimizePdfFileLossless(inputPath: string, outputPath: string): Promise<PdfOptimizeResult> {
  const originalBytes = fs.statSync(inputPath).size;
  if (!(await isGhostscriptAvailable())) {
    return { optimized: false, originalBytes, finalBytes: originalBytes, pageCount: null, reason: 'gs_missing' };
  }

  const origPages = await getPdfPageCount(inputPath);
  if (!origPages) {
    return { optimized: false, originalBytes, finalBytes: originalBytes, pageCount: null, reason: 'invalid_pdf' };
  }
  const origTextLen = await getPdfTextLength(inputPath);

  try {
    await execFileAsync(
      'gs',
      [
        '-sDEVICE=pdfwrite',
        '-dCompatibilityLevel=1.5',
        '-dNOPAUSE',
        '-dQUIET',
        '-dBATCH',
        '-dSAFER',
        '-dDetectDuplicateImages=true',
        '-dCompressFonts=true',
        '-dSubsetFonts=true',
        '-dColorImageDownsampleType=/None',
        '-dGrayImageDownsampleType=/None',
        '-dMonoImageDownsampleType=/None',
        '-dAutoRotatePages=/None',
        `-sOutputFile=${outputPath}`,
        inputPath,
      ],
      { timeout: 120_000, maxBuffer: 4 * 1024 * 1024 }
    );

    if (!fs.existsSync(outputPath)) {
      return { optimized: false, originalBytes, finalBytes: originalBytes, pageCount: origPages, reason: 'no_output' };
    }

    const newBytes = fs.statSync(outputPath).size;
    if (newBytes <= 0 || newBytes >= originalBytes) {
      fs.unlinkSync(outputPath);
      return { optimized: false, originalBytes, finalBytes: originalBytes, pageCount: origPages, reason: 'not_smaller' };
    }

    const newPages = await getPdfPageCount(outputPath);
    if (newPages !== origPages) {
      fs.unlinkSync(outputPath);
      return { optimized: false, originalBytes, finalBytes: originalBytes, pageCount: origPages, reason: 'page_mismatch' };
    }

    if (origTextLen !== null && origTextLen > 20) {
      const newTextLen = await getPdfTextLength(outputPath);
      if (newTextLen === null || newTextLen < Math.floor(origTextLen * 0.98)) {
        fs.unlinkSync(outputPath);
        return { optimized: false, originalBytes, finalBytes: originalBytes, pageCount: origPages, reason: 'text_lost' };
      }
    }

    return { optimized: true, originalBytes, finalBytes: newBytes, pageCount: origPages };
  } catch {
    if (fs.existsSync(outputPath)) {
      try {
        fs.unlinkSync(outputPath);
      } catch {
        // ignore
      }
    }
    return { optimized: false, originalBytes, finalBytes: originalBytes, pageCount: origPages, reason: 'gs_error' };
  }
}

/**
 * Low-memory sequential background queue: processes ONE PDF optimization at a time
 * so uploads respond instantly and Render starter RAM stays flat.
 */
class BackgroundOptimizationQueue {
  private queue: Array<() => Promise<void>> = [];
  private running = false;

  enqueue(task: () => Promise<void>): void {
    this.queue.push(task);
    if (!this.running) {
      void this.drain();
    }
  }

  private async drain(): Promise<void> {
    this.running = true;
    while (this.queue.length > 0) {
      const task = this.queue.shift();
      if (!task) continue;
      try {
        await task();
      } catch {
        // Background optimization is best-effort; original file remains untouched.
      }
    }
    this.running = false;
  }
}

export const backgroundMediaQueue = new BackgroundOptimizationQueue();

function updateDbFileSize(db: DbLike, storedName: string, newSize: number): void {
  const base = path.basename(storedName);
  const tables = ['essay_files', 'exam_files', 'error_files', 'content_review_files', 'practice_files'];
  for (const table of tables) {
    try {
      db.prepare(`UPDATE ${table} SET size = ? WHERE path = ? OR path LIKE ?`).run(newSize, base, `%/${base}`);
    } catch {
      // Ignore tables without size column
    }
  }
}

export function enqueuePdfLosslessOptimization(db: DbLike, uploadsDir: string, storedName: string): void {
  const base = path.basename(storedName);
  if (!base.toLowerCase().endsWith('.pdf')) return;
  backgroundMediaQueue.enqueue(async () => {
    const inputPath = path.join(uploadsDir, base);
    if (!fs.existsSync(inputPath)) return;
    const tmpPath = `${inputPath}.opt-${Date.now()}.tmp.pdf`;
    const result = await optimizePdfFileLossless(inputPath, tmpPath);
    if (!result.optimized) return;
    try {
      fs.renameSync(tmpPath, inputPath);
      const newHash = sha256FileSync(inputPath);
      removeFileHashByName(uploadsDir, base);
      recordFileHash(uploadsDir, newHash, base);
      updateDbFileSize(db, base, result.finalBytes);
    } catch {
      if (fs.existsSync(tmpPath)) {
        try {
          fs.unlinkSync(tmpPath);
        } catch {
          // ignore
        }
      }
    }
  });
}

// One-at-a-time mutex for sharp image processing so RAM never spikes on batch uploads.
let imageProcessingChain: Promise<unknown> = Promise.resolve();

export function runSerializedImageOptimization(
  bytes: Uint8Array,
  detectedMime: string
): Promise<{ data: Uint8Array; mime: string; ext: string; optimized: boolean }> {
  const job = imageProcessingChain.then(() => optimizeImageBytes(bytes, detectedMime));
  imageProcessingChain = job.catch(() => {});
  return job;
}
