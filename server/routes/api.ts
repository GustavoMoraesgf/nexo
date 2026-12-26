import { AsyncLocalStorage } from 'node:async_hooks';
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
import {
  AUTH_COOKIE_NAME,
  normalizeIpAddress,
  parseCookieHeader,
  parseDeviceLabel,
  resolveSessionByToken,
  type AuthUserRow,
  type ResolvedAuthSession,
} from '../../src/shared/backend/auth.ts';
import { buildLiveStudyingPayload } from '../../src/shared/backend/liveStudying.ts';
import { reconcileRunningTimer } from '../../src/shared/backend/timerGuard.ts';
import {
  countFileReferencesInDb,
  enqueuePdfLosslessOptimization,
  findExistingFileByHash,
  recordFileHash,
  removeFileHashByName,
  runSerializedImageOptimization,
  sha256Buffer,
} from '../mediaOptimizer.ts';
import { registerAuthRoutes, type AuthRouteRuntime } from '../../src/shared/backend/routes/authRoutes.ts';
import { registerStudyAndPlanRoutes } from '../../src/shared/backend/routes/studyAndPlanRoutes.ts';
import { registerExamsEssaysBackupRoutes } from '../../src/shared/backend/routes/examsEssaysBackupRoutes.ts';
import { registerCustomExamRoutes } from '../../src/shared/backend/routes/customExamRoutes.ts';
import {
  estimateCustomEssayWithAi,
  extractEditalBlueprint,
  GeminiConfigError,
} from '../geminiCustomExamService.ts';
import type { CustomExamBlueprint } from '../../src/shared/customExam.ts';
import { registerStatsRoutes } from '../../src/shared/backend/routes/statsRoutes.ts';
import { registerYieldRoutes } from '../../src/shared/backend/routes/yieldRoutes.ts';
import { registerReadingAndRepertoireRoutes } from '../../src/shared/backend/routes/readingAndRepertoireRoutes.ts';
import { registerPracticeRoutes } from '../../src/shared/backend/routes/practiceRoutes.ts';
import { registerReviewsAndFlashcardsRoutes } from '../../src/shared/backend/routes/reviewsAndFlashcardsRoutes.ts';
import { registerContentReviewsRoutes } from '../../src/shared/backend/routes/contentReviewsRoutes.ts';
import { registerStudyFrontsRoutes } from '../../src/shared/backend/routes/studyFrontsRoutes.ts';
import { registerPlannerRoutes } from '../../src/shared/backend/routes/plannerRoutes.ts';
import { registerWeeklyScheduleRoutes } from '../../src/shared/backend/routes/weeklyScheduleRoutes.ts';
import { registerMentorRoutes } from '../../src/shared/backend/routes/mentorRoutes.ts';
import { registerQuestionStreakRoutes } from '../../src/shared/backend/routes/questionStreakRoutes.ts';
import { registerQuestionBankRoutes } from '../../src/shared/backend/routes/questionBankRoutes.ts';
import { registerRecapRoutes } from '../../src/shared/backend/routes/recapRoutes.ts';
import { seedMonthlyRecapDemoData } from '../../src/shared/backend/seed.ts';
import { getPreviousMonthKey, getSaoPauloTodayParts } from '../../src/shared/recap.ts';
import { questionTranscribeQueue } from '../questionTranscribeQueue.ts';
import { createNodeAuthCrypto } from '../authCrypto.ts';
import {
  assertSafeDbKey,
  openUserWorkspaceDatabase,
  type DataPaths,
} from '../db/schema.ts';

function extractHeaders(req: express.Request): Record<string, string | undefined> {
  const headers: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(req.headers)) {
    headers[k.toLowerCase()] = Array.isArray(v) ? v[0] : v;
  }
  return headers;
}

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
    headers: extractHeaders(req),
    ip: req.ip || req.socket?.remoteAddress || undefined,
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

function createNodeBackendPlatform(
  uploadsDir: string,
  defaultBackupDir: string,
  getDb?: () => DbLike
): BackendPlatform {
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
      const rawBytes =
        file.buffer ?? (file.path && fs.existsSync(file.path) ? fs.readFileSync(file.path) : new Uint8Array());

      // Optimize images (max 2000px long side -> legible WebP) sequentially before saving.
      let finalBytes: Uint8Array = rawBytes;
      let finalMime = detectedMime;
      let ext =
        detectedMime === 'application/pdf'
          ? 'pdf'
          : detectedMime === 'image/png'
            ? 'png'
            : detectedMime === 'image/webp'
              ? 'webp'
              : 'jpg';

      if (detectedMime.startsWith('image/')) {
        const opt = await runSerializedImageOptimization(rawBytes, detectedMime);
        finalBytes = opt.data;
        finalMime = opt.mime;
        ext = opt.ext;
      }

      // Content-hash deduplication: reuse existing identical file instead of duplicating bytes.
      const digest = sha256Buffer(finalBytes);
      const existingName = findExistingFileByHash(uploadsDir, digest, ext);
      if (existingName) {
        const existingPath = path.join(uploadsDir, existingName);
        return { storedName: existingName, size: fs.statSync(existingPath).size, mime: finalMime };
      }

      const storedName = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}.${ext}`;
      const dest = path.join(uploadsDir, storedName);
      fs.writeFileSync(dest, finalBytes);
      recordFileHash(uploadsDir, digest, storedName);

      // Queue lossless PDF optimization in background (1 at a time, never blocks upload response).
      if (finalMime === 'application/pdf' && getDb) {
        enqueuePdfLosslessOptimization(getDb(), uploadsDir, storedName);
      }

      return { storedName, size: finalBytes.byteLength || file.size, mime: finalMime };
    },
    async readStoredFile(storedName) {
      const fullPath = safePathInDir(uploadsDir, storedName);
      if (!fs.existsSync(fullPath)) return null;
      return fs.readFileSync(fullPath);
    },
    async deleteStoredFile(storedName) {
      try {
        const clean = path.basename(storedName);
        // Reference-safe deletion: keep shared deduplicated files while any DB row still uses them.
        if (getDb && countFileReferencesInDb(getDb(), clean) > 0) {
          return;
        }
        const fullPath = safePathInDir(uploadsDir, clean);
        if (fs.existsSync(fullPath)) fs.unlinkSync(fullPath);
        removeFileHashByName(uploadsDir, clean);
      } catch {
        // Ignore cleanup failure
      }
    },
    async listStoredFileNames() {
      if (!fs.existsSync(uploadsDir)) return [];
      const names: string[] = [];
      for (const name of fs.readdirSync(uploadsDir)) {
        if (name.startsWith('.')) continue;
        const full = path.join(uploadsDir, name);
        if (fs.statSync(full).isFile()) names.push(name);
      }
      return names;
    },
    async listStoredFiles() {
      if (!fs.existsSync(uploadsDir)) return [];
      const entries = fs.readdirSync(uploadsDir);
      const result: Array<{ name: string; data: Uint8Array }> = [];
      for (const name of entries) {
        if (name.startsWith('.')) continue;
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
        if (name.startsWith('.')) continue;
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
    getQuestionTranscriptionStatus({ targetKind, targetId }) {
      return {
        job: null,
        queuePosition: questionTranscribeQueue.getQueuePosition(targetKind, targetId),
      };
    },
  };
}

function isRequestHttps(headers: Record<string, string | undefined> | undefined, expressReq?: express.Request): boolean {
  if (expressReq?.secure) return true;
  const proto = headers?.['x-forwarded-proto'];
  if (proto && proto.split(',')[0]?.trim().toLowerCase() === 'https') return true;
  return false;
}

function isSameOriginMutationAllowed(req: express.Request): boolean {
  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    return true;
  }
  const hasCookie = Boolean(parseCookieHeader(req.headers.cookie, AUTH_COOKIE_NAME));
  if (!hasCookie) {
    return true;
  }
  if (req.headers['x-requested-with'] === 'Nexo') {
    return true;
  }
  const hostHeader = (req.headers['x-forwarded-host'] || req.headers.host || '').toString().split(',')[0]?.trim().toLowerCase();
  const originHeader = (req.headers.origin || req.headers.referer || '').toString();
  if (hostHeader && originHeader) {
    try {
      const parsed = new URL(originHeader);
      if (parsed.host.toLowerCase() === hostHeader) {
        return true;
      }
    } catch {
      return false;
    }
  }
  return false;
}

interface WorkspaceEntry {
  db: Database.Database;
  dbLike: DbLike;
  platform: BackendPlatform;
  uploadsDir: string;
}

export function createApiRouter(
  mainDb: Database.Database,
  paths: DataPaths,
  authDb: Database.Database
) {
  const api = express.Router();
  api.use(express.json({ limit: '10mb' }));

  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 25 * 1024 * 1024 },
  });

  const authDbLike = authDb as unknown as DbLike;
  const mainDbLike = mainDb as unknown as DbLike;
  const mainPlatform = createNodeBackendPlatform(paths.uploadsDir, paths.defaultBackupDir, () => mainDbLike);

  const workspaces = new Map<string, WorkspaceEntry>([
    ['main', { db: mainDb, dbLike: mainDbLike, platform: mainPlatform, uploadsDir: paths.uploadsDir }],
  ]);

  const getOrOpenWorkspace = (dbKeyRaw: string, displayName?: string): WorkspaceEntry => {
    const dbKey = assertSafeDbKey(dbKeyRaw);
    const existing = workspaces.get(dbKey);
    if (existing) return existing;
    const { db, wsPaths } = openUserWorkspaceDatabase(dbKey, paths, displayName);
    const wsDbLike = db as unknown as DbLike;
    const entry: WorkspaceEntry = {
      db,
      dbLike: wsDbLike,
      platform: createNodeBackendPlatform(wsPaths.uploadsDir, wsPaths.defaultBackupDir, () => wsDbLike),
      uploadsDir: wsPaths.uploadsDir,
    };
    workspaces.set(dbKey, entry);
    return entry;
  };

  const workspaceStorage = new AsyncLocalStorage<{ db: DbLike; platform: BackendPlatform; uploadsDir: string }>();

  const getActiveDb = (): DbLike => workspaceStorage.getStore()?.db ?? mainDbLike;
  const getActivePlatform = (): BackendPlatform => workspaceStorage.getStore()?.platform ?? mainPlatform;
  const getActiveUploadsDir = (): string => workspaceStorage.getStore()?.uploadsDir ?? paths.uploadsDir;

  const scopedDbProxy: DbLike = {
    prepare(sql: string) {
      return getActiveDb().prepare(sql);
    },
    exec(sql: string) {
      return getActiveDb().exec(sql);
    },
    pragma(sql: string) {
      return getActiveDb().pragma(sql);
    },
    transaction<T extends (...args: any[]) => any>(fn: T): T {
      return ((...args: any[]) => getActiveDb().transaction(fn)(...args)) as T;
    },
  };

  interface LiveSubscriber {
    res: express.Response;
    userId: number;
    heartbeat: ReturnType<typeof setInterval>;
  }
  const liveStudyingSubscribers = new Set<LiveSubscriber>();

  const formatSseForSubscriber = (
    basePayload: Awaited<ReturnType<typeof buildLiveStudyingPayload>>,
    userId: number
  ) => ({
    ...basePayload,
    items: basePayload.items.map((item) => ({
      ...item,
      is_current_user: item.user_id === userId,
    })),
  });

  const broadcastLiveStudying = async () => {
    if (liveStudyingSubscribers.size === 0) return;
    try {
      const basePayload = await buildLiveStudyingPayload({
        authDb: authDbLike,
        currentUserId: -1,
        getWorkspaceDbIfExists: (dbKey: string) => {
          try {
            return getOrOpenWorkspace(dbKey).dbLike;
          } catch {
            return null;
          }
        },
      });
      for (const sub of Array.from(liveStudyingSubscribers)) {
        try {
          const personalized = formatSseForSubscriber(basePayload, sub.userId);
          sub.res.write(`event: live-studying\ndata: ${JSON.stringify(personalized)}\n\n`);
        } catch {
          clearInterval(sub.heartbeat);
          liveStudyingSubscribers.delete(sub);
        }
      }
    } catch {
      // Ignore broadcast errors so timer mutations never fail
    }
  };

  const scopedPlatformProxy: BackendPlatform = {
    engineName: 'node',
    get defaultBackupDir() {
      return getActivePlatform().defaultBackupDir;
    },
    getNetworkInfo: () => getActivePlatform().getNetworkInfo(),
    readUploadedPayloadBytes: (file) => getActivePlatform().readUploadedPayloadBytes(file),
    saveUploadedFile: (file, detectedMime) => getActivePlatform().saveUploadedFile(file, detectedMime),
    readStoredFile: (storedName) => getActivePlatform().readStoredFile(storedName),
    deleteStoredFile: (storedName) => getActivePlatform().deleteStoredFile(storedName),
    listStoredFiles: () => getActivePlatform().listStoredFiles(),
    clearStoredFiles: () => getActivePlatform().clearStoredFiles(),
    saveBackupArchive: (backupDir, filename, data) =>
      getActivePlatform().saveBackupArchive(backupDir, filename, data),
    readBackupArchive: (backupDir, filename) => getActivePlatform().readBackupArchive(backupDir, filename),
    deleteBackupArchive: (backupDir, filename) => getActivePlatform().deleteBackupArchive(backupDir, filename),
    sendBinary: (res, data, mime, filename, asDownload) =>
      getActivePlatform().sendBinary(res, data, mime, filename, asDownload),
    onTimerChanged: () => {
      void broadcastLiveStudying();
    },
    startQuestionTranscription: async ({ targetKind, targetId, reprocess, foreignLanguage, onlyNumbers, mode }) => {
      return questionTranscribeQueue.enqueue({
        db: getActiveDb(),
        uploadsDir: getActiveUploadsDir(),
        targetKind,
        targetId,
        reprocess: Boolean(reprocess),
        foreignLanguage,
        onlyNumbers,
        mode,
      });
    },
    getQuestionTranscriptionStatus: ({ targetKind, targetId }) => ({
      job: null,
      queuePosition: questionTranscribeQueue.getQueuePosition(targetKind, targetId),
    }),
  };

  const authCrypto = createNodeAuthCrypto(paths.dataDir);

  const extractToken = (req: AppRequest): string | null => {
    const authHeader = req.headers?.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      return authHeader.slice(7).trim();
    }
    return parseCookieHeader(req.headers?.cookie, AUTH_COOKIE_NAME);
  };

  const getClientMetaFromAppReq = (req: AppRequest) => {
    const forwarded = req.headers?.['x-forwarded-for'];
    const rawIp = forwarded || req.ip || '127.0.0.1';
    const userAgent = req.headers?.['user-agent'] || null;
    return {
      ipAddress: normalizeIpAddress(rawIp),
      deviceLabel: parseDeviceLabel(userAgent),
      userAgent,
    };
  };

  const resolveAuthFromAppReq = (req: AppRequest): ResolvedAuthSession | null => {
    const token = extractToken(req);
    if (!token) return null;
    const meta = getClientMetaFromAppReq(req);
    return resolveSessionByToken(authDbLike, token, meta);
  };

  const authRuntime: AuthRouteRuntime = {
    authDb: authDbLike,
    crypto: authCrypto,
    adminPasscode: process.env.ADMIN_PASSCODE || null,
    getClientMeta: getClientMetaFromAppReq,
    getCurrentAuth: resolveAuthFromAppReq,
    onSessionIssued(req, res, rawToken, _rememberDevice, expiresAt) {
      const https = isRequestHttps(req.headers);
      const maxAgeSec = Math.max(60, Math.floor((expiresAt - Date.now()) / 1000));
      const cookie = https
        ? `${AUTH_COOKIE_NAME}=${encodeURIComponent(rawToken)}; Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=${maxAgeSec}`
        : `${AUTH_COOKIE_NAME}=${encodeURIComponent(rawToken)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSec}`;
      res.setHeader('Set-Cookie', cookie);
    },
    onSessionCleared(req, res) {
      const https = isRequestHttps(req.headers);
      const cookie = https
        ? `${AUTH_COOKIE_NAME}=; Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=0`
        : `${AUTH_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
      res.setHeader('Set-Cookie', cookie);
    },
    getWorkspaceDbIfExists(dbKey: string) {
      try {
        return getOrOpenWorkspace(dbKey).dbLike;
      } catch {
        return null;
      }
    },
    syncWorkspaceProfile(user: AuthUserRow) {
      const entry = getOrOpenWorkspace(user.db_key, user.display_name);
      if (user.db_key !== 'main') {
        entry.dbLike
          .prepare('INSERT OR REPLACE INTO settings (key, value, updated_at) VALUES (?, ?, ?)')
          .run('studentName', JSON.stringify(user.display_name), Date.now());
      }
    },
    onUsersOrTimersChanged() {
      void broadcastLiveStudying();
    },
  };

  // CSRF check for all cookie-authenticated mutations
  api.use((req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'OPTIONS') {
      if (!isSameOriginMutationAllowed(req)) {
        res.status(403).json({
          error: { code: 'CSRF_BLOCKED', message: 'Origem da requisição não autorizada.' },
        });
        return;
      }
    }
    next();
  });

  // Public health check (used by Render & client engine detection)
  api.get('/health', (_req, res) => {
    res.json({ ok: true, time: Date.now(), engine: 'node' });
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

  // Real-time SSE stream for users currently studying across the site
  api.get('/auth/live-studying/stream', async (req, res) => {
    const resolved = resolveAuthFromAppReq(toAppRequest(req));
    if (!resolved) {
      res.status(401).json({
        error: { code: 'UNAUTHORIZED', message: 'Faça login em um perfil para acompanhar ao vivo.' },
      });
      return;
    }

    res.status(200);
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const heartbeat = setInterval(() => {
      try {
        res.write(': keepalive\n\n');
      } catch {
        clearInterval(heartbeat);
        liveStudyingSubscribers.delete(subscriber);
      }
    }, 15_000);

    const subscriber: LiveSubscriber = {
      res,
      userId: resolved.user.id,
      heartbeat,
    };
    liveStudyingSubscribers.add(subscriber);

    try {
      const initialPayload = await buildLiveStudyingPayload({
        authDb: authDbLike,
        currentUserId: resolved.user.id,
        getWorkspaceDbIfExists: authRuntime.getWorkspaceDbIfExists,
      });
      res.write(`event: live-studying\ndata: ${JSON.stringify(initialPayload)}\n\n`);
    } catch {
      // keep connection open even if initial push hiccups
    }

    req.on('close', () => {
      clearInterval(heartbeat);
      liveStudyingSubscribers.delete(subscriber);
    });
  });

  // Register auth & admin routes (protected internally by authRuntime checks)
  registerAuthRoutes(routerAdapter, authRuntime);

  // Enforce authenticated user + isolated workspace DB/platform for all domain routes
  api.use((req, res, next) => {
    if (req.path === '/health' || req.path.startsWith('/auth/') || req.path.startsWith('/admin/')) {
      next();
      return;
    }

    const appReq = toAppRequest(req);
    const resolved = resolveAuthFromAppReq(appReq);
    if (!resolved) {
      res.status(401).json({
        error: { code: 'UNAUTHORIZED', message: 'Sessão não autenticada. Selecione seu perfil para entrar.' },
      });
      return;
    }

    try {
      const ws = getOrOpenWorkspace(resolved.user.db_key, resolved.user.display_name);
      workspaceStorage.run({ db: ws.dbLike, platform: ws.platform, uploadsDir: ws.uploadsDir }, () => next());
    } catch (err) {
      next(err);
    }
  });

  registerStudyAndPlanRoutes(routerAdapter, scopedDbProxy, scopedPlatformProxy);
  registerExamsEssaysBackupRoutes(routerAdapter, scopedDbProxy, scopedPlatformProxy);
  registerCustomExamRoutes(routerAdapter, scopedDbProxy, scopedPlatformProxy);

  // Server-side Gemini endpoints for Custom Exams (never persist automatically; key stays server-side)
  api.post('/custom-exams/import-edital', upload.single('file'), async (req, res) => {
    try {
      const text = typeof req.body?.text === 'string' ? req.body.text : '';
      const file = req.file;
      if (!text.trim() && !file?.buffer?.byteLength) {
        res.status(400).json({
          error: { code: 'EMPTY_INPUT', message: 'Envie um arquivo PDF do edital ou cole o texto.' },
        });
        return;
      }
      if (file && file.mimetype !== 'application/pdf' && !file.originalname?.toLowerCase().endsWith('.pdf')) {
        res.status(400).json({
          error: { code: 'INVALID_FILE', message: 'Apenas arquivos PDF são suportados para leitura de edital.' },
        });
        return;
      }
      const extracted = await extractEditalBlueprint({
        text: text.trim() || undefined,
        pdfBytes: file?.buffer ? new Uint8Array(file.buffer) : undefined,
        pdfMime: file?.mimetype,
      });
      res.json(extracted);
    } catch (err) {
      if (err instanceof GeminiConfigError) {
        res.status(503).json({ error: { code: 'GEMINI_CONFIG_ERROR', message: err.message } });
        return;
      }
      const msg = err instanceof Error ? err.message : 'Falha ao analisar edital com IA.';
      res.status(500).json({ error: { code: 'EDITAL_PARSE_ERROR', message: msg } });
    }
  });

  api.post('/custom-exams/exams/:examId/essays/:slotId/ai-grade', async (req, res) => {
    try {
      const examId = Number(req.params.examId);
      const slotId = String(req.params.slotId || '');
      const essayText = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
      const theme = typeof req.body?.theme === 'string' ? req.body.theme.trim() : '';
      const lineCount = typeof req.body?.line_count === 'number' ? req.body.line_count : null;

      if (essayText.length < 30) {
        res.status(400).json({
          error: { code: 'TEXT_TOO_SHORT', message: 'Escreva ou cole o texto da redação (mínimo 30 caracteres) para estimar.' },
        });
        return;
      }

      const activeDb = getActiveDb();
      const examRow = activeDb
        .prepare('SELECT custom_snapshot_json FROM exams WHERE id = ? AND deleted_at IS NULL AND exam_board = ?')
        .get(examId, 'CUSTOM') as { custom_snapshot_json?: string | null } | undefined;
      if (!examRow?.custom_snapshot_json) {
        res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Prova personalizada não encontrada.' } });
        return;
      }
      const bp = JSON.parse(String(examRow.custom_snapshot_json)) as CustomExamBlueprint;
      const slot = bp.essay_slots.find((s) => s.id === slotId);
      if (!slot) {
        res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Slot de redação não encontrado no modelo.' } });
        return;
      }
      const result = await estimateCustomEssayWithAi({ slot, theme, essayText, lineCount });
      res.json(result);
    } catch (err) {
      if (err instanceof GeminiConfigError) {
        res.status(503).json({ error: { code: 'GEMINI_CONFIG_ERROR', message: err.message } });
        return;
      }
      const msg = err instanceof Error ? err.message : 'Falha ao gerar estimativa de redação.';
      res.status(500).json({ error: { code: 'AI_ESSAY_ERROR', message: msg } });
    }
  });

  registerStatsRoutes(routerAdapter, scopedDbProxy, scopedPlatformProxy);
  registerYieldRoutes(routerAdapter, scopedDbProxy, scopedPlatformProxy);
  registerReadingAndRepertoireRoutes(routerAdapter, scopedDbProxy, scopedPlatformProxy);
  registerPracticeRoutes(routerAdapter, scopedDbProxy, scopedPlatformProxy);
  registerReviewsAndFlashcardsRoutes(routerAdapter, scopedDbProxy, scopedPlatformProxy);
  registerContentReviewsRoutes(routerAdapter, scopedDbProxy, scopedPlatformProxy);
  registerStudyFrontsRoutes(routerAdapter, scopedDbProxy, scopedPlatformProxy);
  registerPlannerRoutes(routerAdapter, scopedDbProxy, scopedPlatformProxy);
  registerWeeklyScheduleRoutes(routerAdapter, scopedDbProxy, scopedPlatformProxy);
  registerMentorRoutes(routerAdapter, scopedDbProxy, scopedPlatformProxy);
  registerQuestionStreakRoutes(routerAdapter, scopedDbProxy, scopedPlatformProxy);
  registerQuestionBankRoutes(routerAdapter, scopedDbProxy, scopedPlatformProxy);
  registerRecapRoutes(routerAdapter, {
    authDb: authDbLike,
    getCurrentAuth: resolveAuthFromAppReq,
    getWorkspaceDbIfExists: authRuntime.getWorkspaceDbIfExists,
  });

  // Idempotent seed for test admin user `teste.retro` (hashed password, excluded from public ranking)
  void (async () => {
    try {
      const existing = authDbLike
        .prepare("SELECT id, db_key, password_hash FROM users WHERE LOWER(username) = 'teste.retro' LIMIT 1")
        .get() as { id: number; db_key: string; password_hash: string | null } | undefined;
      const now = Date.now();
      let dbKey = existing?.db_key ?? 'user_teste_retro_demo';

      if (!existing) {
        const passwordHash = await authCrypto.hashPassword('Retro@2026');
        authDbLike
          .prepare(
            `INSERT INTO users (username, display_name, role, avatar_color, bio, db_key, password_hash, encrypted_secret, is_demo, created_at, updated_at)
             VALUES ('teste.retro', 'Teste Retrospectiva', 'admin', '#8B5CF6', 'Conta admin dedicada para testar a Retrospectiva Mensal', ?, ?, NULL, 1, ?, ?)`
          )
          .run(dbKey, passwordHash, now, now);
      } else {
        // Ensure is_demo flag & admin role remain set without overwriting a password changed by the user
        if (!existing.password_hash) {
          const passwordHash = await authCrypto.hashPassword('Retro@2026');
          authDbLike
            .prepare("UPDATE users SET password_hash = ?, is_demo = 1, role = 'admin', deleted_at = NULL, updated_at = ? WHERE id = ?")
            .run(passwordHash, now, existing.id);
        } else {
          authDbLike
            .prepare("UPDATE users SET is_demo = 1, role = 'admin', deleted_at = NULL WHERE id = ?")
            .run(existing.id);
        }
      }

      const demoWs = getOrOpenWorkspace(dbKey, 'Teste Retrospectiva');
      const sp = getSaoPauloTodayParts(now);
      const m1 = getPreviousMonthKey(sp.monthKey);
      const m2 = getPreviousMonthKey(m1);
      const m3 = getPreviousMonthKey(m2);
      seedMonthlyRecapDemoData(demoWs.dbLike, [m3, m2, m1], now, false);
    } catch (err) {
      console.error('Aviso: falha ao semear conta teste.retro:', err);
    }
  })();

  const timerSweepInterval = setInterval(() => {
    const now = Date.now();
    let changed = false;
    for (const entry of workspaces.values()) {
      try {
        const res = reconcileRunningTimer(entry.dbLike, now);
        if (res.autoStopped) changed = true;
      } catch {
        // Ignore sweep error on individual workspace
      }
    }
    if (changed) {
      void broadcastLiveStudying();
    }
  }, 15_000);
  timerSweepInterval.unref?.();

  (api as express.Router & { closeWorkspaces?: () => void }).closeWorkspaces = () => {
    clearInterval(timerSweepInterval);
    for (const sub of Array.from(liveStudyingSubscribers)) {
      clearInterval(sub.heartbeat);
      try {
        sub.res.end();
      } catch {
        // ignore stream close errors
      }
    }
    liveStudyingSubscribers.clear();
    for (const [key, entry] of workspaces.entries()) {
      if (key === 'main') continue;
      try {
        entry.db.close();
      } catch {
        // ignore close errors
      }
    }
    workspaces.clear();
  };

  return api;
}

