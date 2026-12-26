import {
  AUTH_COOKIE_NAME,
  initAuthSchema,
  parseCookieHeader,
  parseDeviceLabel,
  resolveSessionByToken,
  type AuthUserRow,
  type ResolvedAuthSession,
} from '../../shared/backend/auth';
import { registerAuthRoutes, type AuthRouteRuntime } from '../../shared/backend/routes/authRoutes';
import { registerExamsEssaysBackupRoutes } from '../../shared/backend/routes/examsEssaysBackupRoutes';
import { registerCustomExamRoutes } from '../../shared/backend/routes/customExamRoutes';
import { registerReadingAndRepertoireRoutes } from '../../shared/backend/routes/readingAndRepertoireRoutes';
import { registerStatsRoutes } from '../../shared/backend/routes/statsRoutes';
import { registerStudyAndPlanRoutes } from '../../shared/backend/routes/studyAndPlanRoutes';
import { registerYieldRoutes } from '../../shared/backend/routes/yieldRoutes';
import { registerPracticeRoutes } from '../../shared/backend/routes/practiceRoutes';
import { registerReviewsAndFlashcardsRoutes } from '../../shared/backend/routes/reviewsAndFlashcardsRoutes';
import { registerContentReviewsRoutes } from '../../shared/backend/routes/contentReviewsRoutes';
import { registerStudyFrontsRoutes } from '../../shared/backend/routes/studyFrontsRoutes';
import { registerPlannerRoutes } from '../../shared/backend/routes/plannerRoutes';
import { registerWeeklyScheduleRoutes } from '../../shared/backend/routes/weeklyScheduleRoutes';
import { registerMentorRoutes } from '../../shared/backend/routes/mentorRoutes';
import { registerQuestionStreakRoutes } from '../../shared/backend/routes/questionStreakRoutes';
import { registerQuestionBankRoutes } from '../../shared/backend/routes/questionBankRoutes';
import { registerRecapRoutes } from '../../shared/backend/routes/recapRoutes';
import type {
  AppRequest,
  AppResponse,
  AppRouterLike,
  BackendPlatform,
  DbLike,
  RouteHandler,
  UploadedFilePayload,
} from '../../shared/backend/types';
import { createBrowserAuthCrypto } from './browserAuthCrypto';
import { createBrowserPlatform, type BinaryResponseMarker } from './browserPlatform';
import { idbStore } from './idbStore';
import { createSqlJsDb, type SqlJsDbController } from './sqljsAdapter';

const ACTIVE_SESSION_HANDLE_KEY = 'nexo_active_session_token';

interface RouteEntry {
  method: string;
  paramNames: string[];
  regex: RegExp;
  uploadField?: string;
  uploadMode?: 'array' | 'single';
  handler: RouteHandler;
}

export interface LocalDispatchResult {
  status: number;
  headers: Record<string, string>;
  data: unknown;
  binary?: BinaryResponseMarker;
}

function compileRoutePattern(pattern: string): { regex: RegExp; paramNames: string[] } {
  const paramNames: string[] = [];
  const escaped = pattern
    .split('/')
    .map((segment) => {
      if (segment.startsWith(':')) {
        paramNames.push(segment.slice(1));
        return '([^/]+)';
      }
      return segment.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    })
    .join('/');
  return {
    regex: new RegExp(`^${escaped}$`),
    paramNames,
  };
}

export interface CreateLocalBackendOptions {
  diskBridge?: boolean;
  locateFile?: (file: string) => string;
  initialBytes?: Uint8Array | null;
  useIndexedDb?: boolean;
  requireAuth?: boolean;
  adminPasscode?: string | null;
}

interface BrowserWorkspace {
  controller: SqlJsDbController;
  platform: BackendPlatform;
}

export async function createLocalBackend(options: CreateLocalBackendOptions = {}) {
  const diskBridge = Boolean(options.diskBridge);
  const useIdb = options.useIndexedDb ?? true;
  const requireAuth = options.requireAuth ?? useIdb;
  let initialBytes = options.initialBytes ?? null;

  if (!initialBytes && diskBridge && typeof fetch !== 'undefined') {
    try {
      const res = await fetch('/api/__disk/db', { cache: 'no-store' });
      if (res.status === 200) {
        const buf = new Uint8Array(await res.arrayBuffer());
        const magic = 'SQLite format 3\0';
        const isSqlite =
          buf.byteLength >= 100 &&
          Array.from(magic).every((ch, idx) => buf[idx] === ch.charCodeAt(0));
        if (isSqlite) {
          initialBytes = buf;
        }
      }
    } catch {
      // ignore disk fetch errors, fall back to IndexedDB
    }
  }

  const mainController: SqlJsDbController = await createSqlJsDb({
    locateFile: options.locateFile,
    initialBytes,
    useIndexedDb: useIdb,
    storageKey: 'sqlite_db',
    defaultBackupDir: 'Backups ENEM',
    onPersist: diskBridge
      ? async (bytes) => {
          try {
            await fetch('/api/__disk/db', {
              method: 'PUT',
              headers: { 'Content-Type': 'application/octet-stream' },
              body: bytes.slice().buffer,
            });
          } catch {
            // IndexedDB already persisted
          }
        }
      : undefined,
  });

  const authController: SqlJsDbController = await createSqlJsDb({
    locateFile: options.locateFile,
    useIndexedDb: useIdb,
    storageKey: 'nexo_auth_db',
    applyDomainMigrations: false,
    seedInitialData: false,
  });
  initAuthSchema(authController.db);
  await authController.flushNow();

  const mainPlatform = createBrowserPlatform({ diskBridge, defaultBackupDir: 'Backups ENEM' });
  const workspaces = new Map<string, BrowserWorkspace>([
    ['main', { controller: mainController, platform: mainPlatform }],
  ]);

  const getOrOpenWorkspace = async (dbKey: string, displayName?: string): Promise<BrowserWorkspace> => {
    const cleanKey = /^[a-zA-Z0-9_-]{3,64}$/.test(dbKey) ? dbKey : 'main';
    const existing = workspaces.get(cleanKey);
    if (existing) return existing;

    const wsBackupDir = `Backups ENEM/${cleanKey}`;
    const ctrl = await createSqlJsDb({
      locateFile: options.locateFile,
      useIndexedDb: useIdb,
      storageKey: `sqlite_db_${cleanKey}`,
      defaultBackupDir: wsBackupDir,
    });
    if (displayName && cleanKey !== 'main') {
      const existingNameRow = ctrl.db
        .prepare("SELECT value FROM settings WHERE key = 'studentName'")
        .get() as { value: string } | undefined;
      let currentName = '';
      try {
        currentName = existingNameRow ? String(JSON.parse(existingNameRow.value)) : '';
      } catch {
        currentName = '';
      }
      if (!currentName || currentName.toLowerCase() === 'estudante enem') {
        ctrl.db
          .prepare('INSERT OR REPLACE INTO settings (key, value, updated_at) VALUES (?, ?, ?)')
          .run('studentName', JSON.stringify(displayName), Date.now());
        await ctrl.flushNow();
      }
    }
    const plat = createBrowserPlatform({
      diskBridge: false,
      defaultBackupDir: wsBackupDir,
      namespace: cleanKey,
    });
    const entry: BrowserWorkspace = { controller: ctrl, platform: plat };
    workspaces.set(cleanKey, entry);
    return entry;
  };

  let activeWorkspace: BrowserWorkspace = workspaces.get('main')!;

  if (typeof window !== 'undefined') {
    window.addEventListener('pagehide', () => {
      void authController.flushNow();
      for (const ws of workspaces.values()) {
        void ws.controller.flushNow();
      }
    });
  }

  let activeSessionToken: string | null = useIdb
    ? await idbStore.getHandle<string>(ACTIVE_SESSION_HANDLE_KEY)
    : null;

  const authCrypto = createBrowserAuthCrypto(useIdb);

  const extractToken = (req: AppRequest): string | null => {
    const authHeader = req.headers?.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      return authHeader.slice(7).trim();
    }
    const cookieToken = parseCookieHeader(req.headers?.cookie, AUTH_COOKIE_NAME);
    if (cookieToken) return cookieToken;
    return activeSessionToken;
  };

  const getClientMetaFromAppReq = (req: AppRequest) => {
    const ua =
      req.headers?.['user-agent'] ||
      (typeof navigator !== 'undefined' ? navigator.userAgent : null);
    const ipRaw = req.headers?.['x-forwarded-for'] || req.ip || 'Dispositivo local';
    return {
      ipAddress: String(ipRaw).split(',')[0]?.trim() || 'Dispositivo local',
      deviceLabel: parseDeviceLabel(ua),
      userAgent: ua,
    };
  };

  const resolveAuthFromAppReq = (req: AppRequest): ResolvedAuthSession | null => {
    const token = extractToken(req);
    if (!token) return null;
    return resolveSessionByToken(authController.db, token, getClientMetaFromAppReq(req));
  };

  const scopedDbProxy: DbLike = {
    prepare(sql: string) {
      return activeWorkspace.controller.db.prepare(sql);
    },
    exec(sql: string) {
      return activeWorkspace.controller.db.exec(sql);
    },
    pragma(sql: string) {
      return activeWorkspace.controller.db.pragma(sql);
    },
    transaction<T extends (...args: any[]) => any>(fn: T): T {
      return ((...args: any[]) => activeWorkspace.controller.db.transaction(fn)(...args)) as T;
    },
  };

  const liveChannel =
    typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('nexo_live_studying') : null;

  const notifyLiveStudyingChanged = () => {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('nexo:live-studying-changed'));
    }
    try {
      liveChannel?.postMessage({ type: 'changed', ts: Date.now() });
    } catch {
      // ignore closed channel
    }
  };

  const scopedPlatformProxy: BackendPlatform = {
    engineName: 'local-browser',
    get defaultBackupDir() {
      return activeWorkspace.platform.defaultBackupDir;
    },
    getNetworkInfo: () => activeWorkspace.platform.getNetworkInfo(),
    readUploadedPayloadBytes: (file) => activeWorkspace.platform.readUploadedPayloadBytes(file),
    saveUploadedFile: (file, detectedMime) => activeWorkspace.platform.saveUploadedFile(file, detectedMime),
    readStoredFile: (storedName) => activeWorkspace.platform.readStoredFile(storedName),
    deleteStoredFile: (storedName) => activeWorkspace.platform.deleteStoredFile(storedName),
    listStoredFiles: () => activeWorkspace.platform.listStoredFiles(),
    clearStoredFiles: () => activeWorkspace.platform.clearStoredFiles(),
    saveBackupArchive: (backupDir, filename, data) =>
      activeWorkspace.platform.saveBackupArchive(backupDir, filename, data),
    readBackupArchive: (backupDir, filename) => activeWorkspace.platform.readBackupArchive(backupDir, filename),
    deleteBackupArchive: (backupDir, filename) => activeWorkspace.platform.deleteBackupArchive(backupDir, filename),
    sendBinary: (res, data, mime, filename, asDownload) =>
      activeWorkspace.platform.sendBinary(res, data, mime, filename, asDownload),
    onTimerChanged: notifyLiveStudyingChanged,
  };

  const routes: RouteEntry[] = [];

  const addRoute = (
    method: string,
    path: string,
    handler: RouteHandler,
    uploadField?: string,
    uploadMode?: 'array' | 'single'
  ) => {
    const { regex, paramNames } = compileRoutePattern(path);
    routes.push({ method, regex, paramNames, handler, uploadField, uploadMode });
  };

  const router: AppRouterLike = {
    get: (path, handler) => addRoute('GET', path, handler),
    post: (path, handler) => addRoute('POST', path, handler),
    postUpload: (path, fieldName, mode, _maxCount, handler) => addRoute('POST', path, handler, fieldName, mode),
    patch: (path, handler) => addRoute('PATCH', path, handler),
    put: (path, handler) => addRoute('PUT', path, handler),
    delete: (path, handler) => addRoute('DELETE', path, handler),
  };

  const authRuntime: AuthRouteRuntime = {
    authDb: authController.db,
    crypto: authCrypto,
    adminPasscode: options.adminPasscode ?? null,
    getClientMeta: getClientMetaFromAppReq,
    getCurrentAuth: resolveAuthFromAppReq,
    async onSessionIssued(_req, res, rawToken) {
      activeSessionToken = rawToken;
      res.setHeader('X-Nexo-Session-Token', rawToken);
      if (useIdb) {
        await idbStore.putHandle(ACTIVE_SESSION_HANDLE_KEY, rawToken);
      }
    },
    async onSessionCleared() {
      activeSessionToken = null;
      if (useIdb) {
        await idbStore.deleteHandle(ACTIVE_SESSION_HANDLE_KEY);
      }
    },
    async getWorkspaceDbIfExists(dbKey: string) {
      const ws = await getOrOpenWorkspace(dbKey);
      return ws.controller.db;
    },
    async flushWorkspaceIfExists(dbKey: string) {
      const cleanKey = /^[a-zA-Z0-9_-]{3,64}$/.test(dbKey) ? dbKey : 'main';
      const ws = workspaces.get(cleanKey);
      if (ws) {
        await ws.controller.flushNow();
      }
    },
    async syncWorkspaceProfile(user: AuthUserRow) {
      const ws = await getOrOpenWorkspace(user.db_key, user.display_name);
      if (user.db_key !== 'main') {
        ws.controller.db
          .prepare('INSERT OR REPLACE INTO settings (key, value, updated_at) VALUES (?, ?, ?)')
          .run('studentName', JSON.stringify(user.display_name), Date.now());
        await ws.controller.flushNow();
      }
    },
    onUsersOrTimersChanged: notifyLiveStudyingChanged,
  };

  registerAuthRoutes(router, authRuntime);
  registerStudyAndPlanRoutes(router, scopedDbProxy, scopedPlatformProxy);
  registerExamsEssaysBackupRoutes(router, scopedDbProxy, scopedPlatformProxy);
  registerCustomExamRoutes(router, scopedDbProxy, scopedPlatformProxy);
  registerStatsRoutes(router, scopedDbProxy, scopedPlatformProxy);
  registerYieldRoutes(router, scopedDbProxy, scopedPlatformProxy);
  registerReadingAndRepertoireRoutes(router, scopedDbProxy, scopedPlatformProxy);
  registerPracticeRoutes(router, scopedDbProxy, scopedPlatformProxy);
  registerReviewsAndFlashcardsRoutes(router, scopedDbProxy, scopedPlatformProxy);
  registerContentReviewsRoutes(router, scopedDbProxy, scopedPlatformProxy);
  registerStudyFrontsRoutes(router, scopedDbProxy, scopedPlatformProxy);
  registerPlannerRoutes(router, scopedDbProxy, scopedPlatformProxy);
  registerWeeklyScheduleRoutes(router, scopedDbProxy, scopedPlatformProxy);
  registerMentorRoutes(router, scopedDbProxy, scopedPlatformProxy);
  registerQuestionStreakRoutes(router, scopedDbProxy, scopedPlatformProxy);
  registerQuestionBankRoutes(router, scopedDbProxy, scopedPlatformProxy);
  registerRecapRoutes(router, {
    authDb: authController.db,
    getCurrentAuth: resolveAuthFromAppReq,
    getWorkspaceDbIfExists: authRuntime.getWorkspaceDbIfExists,
  });

  async function dispatch(
    method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE',
    rawPath: string,
    body?: unknown,
    rawHeaders?: Record<string, string | undefined>
  ): Promise<LocalDispatchResult> {
    const clean = rawPath.startsWith('/api') ? rawPath.slice(4) : rawPath;
    const [pathnameRaw, queryString] = clean.split('?');
    const pathname = pathnameRaw.startsWith('/') ? pathnameRaw : `/${pathnameRaw}`;

    const query: Record<string, string | undefined> = {};
    if (queryString) {
      const sp = new URLSearchParams(queryString);
      sp.forEach((value, key) => {
        query[key] = value;
      });
    }

    let matched: RouteEntry | null = null;
    const params: Record<string, string> = {};
    for (const r of routes) {
      if (r.method !== method) continue;
      const m = r.regex.exec(pathname);
      if (m) {
        matched = r;
        r.paramNames.forEach((name, idx) => {
          params[name] = decodeURIComponent(m[idx + 1] || '');
        });
        break;
      }
    }

    if (!matched) {
      return {
        status: 404,
        headers: {},
        data: { error: { code: 'NOT_FOUND', message: `Rota não encontrada: ${method} ${pathname}` } },
      };
    }

    let parsedBody: Record<string, unknown> = {};
    let uploadedFiles: UploadedFilePayload[] | undefined;
    let uploadedSingle: UploadedFilePayload | undefined;

    if (typeof FormData !== 'undefined' && body instanceof FormData) {
      const filesList: UploadedFilePayload[] = [];
      const entries = Array.from(body.entries());
      for (const [k, v] of entries) {
        if (typeof v === 'string') {
          parsedBody[k] = v;
        } else if (v && typeof v === 'object' && 'arrayBuffer' in v) {
          const blobFile = v as File;
          const bytes = new Uint8Array(await blobFile.arrayBuffer());
          const payload: UploadedFilePayload = {
            originalname: blobFile.name || 'arquivo',
            mimetype: blobFile.type || 'application/octet-stream',
            size: bytes.byteLength,
            buffer: bytes,
          };
          if (!matched.uploadField || k === matched.uploadField) {
            filesList.push(payload);
          }
        }
      }
      if (matched.uploadMode === 'single') {
        uploadedSingle = filesList[0];
      } else {
        uploadedFiles = filesList;
      }
    } else if (body && typeof body === 'object') {
      parsedBody = body as Record<string, unknown>;
    }

    const headersLower: Record<string, string | undefined> = {};
    if (rawHeaders) {
      for (const [k, v] of Object.entries(rawHeaders)) {
        headersLower[k.toLowerCase()] = v;
      }
    }

    const req: AppRequest = {
      params,
      query,
      body: parsedBody,
      headers: headersLower,
      ip: headersLower['x-forwarded-for'] || 'Dispositivo local',
      files: uploadedFiles,
      file: uploadedSingle,
    };

    const isPublicOrAuthRoute =
      pathname === '/health' || pathname.startsWith('/auth/') || pathname.startsWith('/admin/');

    if (!isPublicOrAuthRoute) {
      const resolved = resolveAuthFromAppReq(req);
      if (requireAuth && !resolved) {
        return {
          status: 401,
          headers: {},
          data: {
            error: {
              code: 'UNAUTHORIZED',
              message: 'Sessão não autenticada. Selecione seu perfil para entrar.',
            },
          },
        };
      }
      if (resolved) {
        activeWorkspace = await getOrOpenWorkspace(resolved.user.db_key, resolved.user.display_name);
      } else {
        activeWorkspace = workspaces.get('main')!;
      }
    }

    let statusCode = 200;
    const headers: Record<string, string> = {};
    let responseData: unknown = {};
    let binaryData: BinaryResponseMarker | undefined;

    const res: AppResponse = {
      status(code: number) {
        statusCode = code;
        return this;
      },
      json(data: unknown) {
        responseData = data;
      },
      setHeader(name: string, value: string) {
        headers[name] = value;
      },
      send(data: unknown) {
        if (data && typeof data === 'object' && '__binary' in data) {
          binaryData = data as BinaryResponseMarker;
        } else {
          responseData = data;
        }
      },
    };

    try {
      await matched.handler(req, res);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro interno no banco local';
      return {
        status: 500,
        headers,
        data: { error: { code: 'INTERNAL_ERROR', message: msg } },
      };
    }

    if (method !== 'GET') {
      await authController.flushNow();
      await activeWorkspace.controller.flushNow();
    }

    return {
      status: statusCode,
      headers,
      data: responseData,
      binary: binaryData,
    };
  }

  return {
    controller: mainController,
    authController,
    platform: scopedPlatformProxy,
    dispatch,
    close() {
      try {
        liveChannel?.close();
      } catch {
        // ignore channel close errors
      }
      authController.close();
      for (const ws of workspaces.values()) {
        ws.controller.close();
      }
      workspaces.clear();
    },
  };
}

