import express from 'express';
import type Database from 'better-sqlite3';
import fs from 'fs';
import os from 'os';
import path from 'path';
import multer from 'multer';
import type {
  AppRequest,
  AppResponse,
  AppRouterLike,
  BackendPlatform,
  DbLike,
  RouteHandler,
  UploadedFilePayload,
} from '../../src/shared/backend/types.ts';
import { registerStudyAndPlanRoutes } from '../../src/shared/backend/routes/studyAndPlanRoutes.ts';
import { registerExamsEssaysBackupRoutes } from '../../src/shared/backend/routes/examsEssaysBackupRoutes.ts';
import { registerStatsRoutes } from '../../src/shared/backend/routes/statsRoutes.ts';
import { registerYieldRoutes } from '../../src/shared/backend/routes/yieldRoutes.ts';
import { registerReadingAndRepertoireRoutes } from '../../src/shared/backend/routes/readingAndRepertoireRoutes.ts';
import { registerPracticeRoutes } from '../../src/shared/backend/routes/practiceRoutes.ts';
import { registerReviewsAndFlashcardsRoutes } from '../../src/shared/backend/routes/reviewsAndFlashcardsRoutes.ts';
import { registerPlannerRoutes } from '../../src/shared/backend/routes/plannerRoutes.ts';
import { registerWeeklyScheduleRoutes } from '../../src/shared/backend/routes/weeklyScheduleRoutes.ts';

function toAppRequest(req: express.Request): AppRequest {
  const query: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(req.query)) {
    if (typeof v === 'string') query[k] = v;
    else if (Array.isArray(v) && typeof v[0] === 'string') query[k] = v[0];
  }
  const mapFile = (f: Express.Multer.File): UploadedFilePayload => ({
    originalname: f.originalname,
    mimetype: f.mimetype,
    size: f.size,
    filename: f.filename,
    buffer: f.buffer,
    path: f.path,
  });

  return {
    params: req.params as Record<string, string>,
    query,
    body: req.body,
    files: Array.isArray(req.files) ? req.files.map(mapFile) : undefined,
    file: req.file ? mapFile(req.file) : undefined,
  };
}

function toAppResponse(res: express.Response): AppResponse {
  return {
    status(code: number) {
      res.status(code);
      return this;
    },
    json(data: unknown) {
      res.json(data);
    },
    setHeader(name: string, value: string) {
      res.setHeader(name, value);
    },
    send(data: unknown) {
      res.send(data);
    },
  };
}

function createNodeBackendPlatform(uploadsDir: string, defaultBackupDir: string): BackendPlatform {
  const resolvedDefaultBackupDir = path.resolve(defaultBackupDir);

  const safeBackupSubdir = (backupDir?: string) => {
    const target = backupDir ? path.resolve(backupDir) : resolvedDefaultBackupDir;
    if (target !== resolvedDefaultBackupDir && !target.startsWith(resolvedDefaultBackupDir + path.sep)) {
      throw new Error('Caminho de pasta de backup inválido');
    }
    return target;
  };

  const safePathInDir = (dir: string, filename: string) => {
    const resolvedBase = path.resolve(dir);
    const clean = path.basename(filename);
    const resolved = path.resolve(resolvedBase, clean);
    if (!resolved.startsWith(resolvedBase + path.sep)) {
      throw new Error('Caminho inválido');
    }
    return resolved;
  };

  return {
    engineName: 'node',
    defaultBackupDir,
    async getNetworkInfo() {
      const port = Number(process.env.PORT) || 3000;
      const nets = os.networkInterfaces();
      const localUrls: string[] = [];
      for (const iface of Object.values(nets)) {
        if (!iface) continue;
        for (const info of iface) {
          if (info.family === 'IPv4' && !info.internal && !info.address.startsWith('169.254.')) {
            localUrls.push(`http://${info.address}:${port}`);
          }
        }
      }
      return { port, localUrls };
    },
    async readUploadedPayloadBytes(file) {
      if (file.buffer) return file.buffer;
      if (file.path && fs.existsSync(file.path)) return fs.readFileSync(file.path);
      return new Uint8Array();
    },
    async saveUploadedFile(file, detectedMime) {
      fs.mkdirSync(uploadsDir, { recursive: true });
      const ext =
        detectedMime === 'application/pdf'
          ? 'pdf'
          : detectedMime === 'image/png'
            ? 'png'
            : detectedMime === 'image/webp'
              ? 'webp'
              : 'jpg';
      const storedName = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}.${ext}`;
      const dest = path.join(uploadsDir, storedName);
      const bytes = file.buffer ?? (file.path && fs.existsSync(file.path) ? fs.readFileSync(file.path) : new Uint8Array());
      fs.writeFileSync(dest, bytes);
      return { storedName, size: bytes.byteLength || file.size };
    },
    async readStoredFile(storedName) {
      const fullPath = safePathInDir(uploadsDir, storedName);
      if (!fs.existsSync(fullPath)) return null;
      return fs.readFileSync(fullPath);
    },
    async deleteStoredFile(storedName) {
      try {
        const fullPath = safePathInDir(uploadsDir, storedName);
        if (fs.existsSync(fullPath)) fs.unlinkSync(fullPath);
      } catch {
        // Ignore cleanup failure
      }
    },
    async listStoredFiles() {
      if (!fs.existsSync(uploadsDir)) return [];
      const entries = fs.readdirSync(uploadsDir);
      const result: Array<{ name: string; data: Uint8Array }> = [];
      for (const name of entries) {
        const full = path.join(uploadsDir, name);
        if (fs.statSync(full).isFile()) {
          result.push({ name, data: fs.readFileSync(full) });
        }
      }
      return result;
    },
    async clearStoredFiles() {
      if (!fs.existsSync(uploadsDir)) return;
      for (const name of fs.readdirSync(uploadsDir)) {
        const full = path.join(uploadsDir, name);
        if (fs.statSync(full).isFile()) fs.unlinkSync(full);
      }
    },
    async saveBackupArchive(backupDir, filename, data) {
      const targetDir = safeBackupSubdir(backupDir);
      fs.mkdirSync(targetDir, { recursive: true });
      const fullPath = safePathInDir(targetDir, filename);
      fs.writeFileSync(fullPath, data);
      return fullPath;
    },
    async readBackupArchive(backupDir, filename) {
      let targetDir = resolvedDefaultBackupDir;
      try {
        targetDir = safeBackupSubdir(backupDir);
      } catch {
        targetDir = resolvedDefaultBackupDir;
      }
      const primary = safePathInDir(targetDir, filename);
      if (fs.existsSync(primary)) return fs.readFileSync(primary);
      const fallback = safePathInDir(resolvedDefaultBackupDir, filename);
      if (fs.existsSync(fallback)) return fs.readFileSync(fallback);
      return null;
    },
    async deleteBackupArchive(backupDir, filename) {
      const dirs: string[] = [resolvedDefaultBackupDir];
      try {
        const custom = safeBackupSubdir(backupDir);
        if (custom !== resolvedDefaultBackupDir) dirs.unshift(custom);
      } catch {
        // ignore invalid dir
      }
      for (const dir of dirs) {
        try {
          const full = safePathInDir(dir, filename);
          if (fs.existsSync(full)) fs.unlinkSync(full);
        } catch {
          // ignore
        }
      }
    },
    sendBinary(res, data, mime, filename, asDownload) {
      res.setHeader('Content-Type', mime);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      const disp = asDownload ? 'attachment' : 'inline';
      res.setHeader('Content-Disposition', `${disp}; filename="${filename.replace(/"/g, '')}"`);
      res.send(Buffer.from(data));
    },
  };
}

export function createApiRouter(
  db: Database.Database,
  uploadsDir: string,
  defaultBackupDir: string
) {
  const api = express.Router();
  api.use(express.json({ limit: '10mb' }));

  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 25 * 1024 * 1024 },
  });

  const wrap = (handler: RouteHandler): express.RequestHandler => {
    return (req, res, next) => {
      Promise.resolve(handler(toAppRequest(req), toAppResponse(res))).catch(next);
    };
  };

  const routerAdapter: AppRouterLike = {
    get(routePath, handler) {
      api.get(routePath, wrap(handler));
    },
    post(routePath, handler) {
      api.post(routePath, wrap(handler));
    },
    postUpload(routePath, fieldName, mode, maxCount, handler) {
      const mw = mode === 'array' ? upload.array(fieldName, maxCount) : upload.single(fieldName);
      api.post(routePath, mw, wrap(handler));
    },
    patch(routePath, handler) {
      api.patch(routePath, wrap(handler));
    },
    put(routePath, handler) {
      api.put(routePath, wrap(handler));
    },
    delete(routePath, handler) {
      api.delete(routePath, wrap(handler));
    },
  };

  const dbLike = db as unknown as DbLike;
  const platform = createNodeBackendPlatform(uploadsDir, defaultBackupDir);

  registerStudyAndPlanRoutes(routerAdapter, dbLike, platform);
  registerExamsEssaysBackupRoutes(routerAdapter, dbLike, platform);
  registerStatsRoutes(routerAdapter, dbLike, platform);
  registerYieldRoutes(routerAdapter, dbLike, platform);
  registerReadingAndRepertoireRoutes(routerAdapter, dbLike, platform);
  registerPracticeRoutes(routerAdapter, dbLike, platform);
  registerReviewsAndFlashcardsRoutes(routerAdapter, dbLike, platform);
  registerPlannerRoutes(routerAdapter, dbLike, platform);
  registerWeeklyScheduleRoutes(routerAdapter, dbLike, platform);

  return api;
}
