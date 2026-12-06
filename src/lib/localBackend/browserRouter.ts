import { registerExamsEssaysBackupRoutes } from '../../shared/backend/routes/examsEssaysBackupRoutes';
import { registerReadingAndRepertoireRoutes } from '../../shared/backend/routes/readingAndRepertoireRoutes';
import { registerStatsRoutes } from '../../shared/backend/routes/statsRoutes';
import { registerStudyAndPlanRoutes } from '../../shared/backend/routes/studyAndPlanRoutes';
import { registerYieldRoutes } from '../../shared/backend/routes/yieldRoutes';
import { registerPracticeRoutes } from '../../shared/backend/routes/practiceRoutes';
import { registerReviewsAndFlashcardsRoutes } from '../../shared/backend/routes/reviewsAndFlashcardsRoutes';
import { registerPlannerRoutes } from '../../shared/backend/routes/plannerRoutes';
import { registerWeeklyScheduleRoutes } from '../../shared/backend/routes/weeklyScheduleRoutes';
import type {
  AppRequest,
  AppResponse,
  AppRouterLike,
  RouteHandler,
  UploadedFilePayload,
} from '../../shared/backend/types';
import { createBrowserPlatform, type BinaryResponseMarker } from './browserPlatform';
import { createSqlJsDb, type SqlJsDbController } from './sqljsAdapter';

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
}

export async function createLocalBackend(options: CreateLocalBackendOptions = {}) {
  const diskBridge = Boolean(options.diskBridge);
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

  const controller: SqlJsDbController = await createSqlJsDb({
    locateFile: options.locateFile,
    initialBytes,
    useIndexedDb: options.useIndexedDb,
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

  if (typeof window !== 'undefined') {
    window.addEventListener('pagehide', () => {
      void controller.flushNow();
    });
  }

  const platform = createBrowserPlatform({ diskBridge, defaultBackupDir: 'Backups ENEM' });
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

  registerStudyAndPlanRoutes(router, controller.db, platform);
  registerExamsEssaysBackupRoutes(router, controller.db, platform);
  registerStatsRoutes(router, controller.db, platform);
  registerYieldRoutes(router, controller.db, platform);
  registerReadingAndRepertoireRoutes(router, controller.db, platform);
  registerPracticeRoutes(router, controller.db, platform);
  registerReviewsAndFlashcardsRoutes(router, controller.db, platform);
  registerPlannerRoutes(router, controller.db, platform);
  registerWeeklyScheduleRoutes(router, controller.db, platform);

  async function dispatch(
    method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE',
    rawPath: string,
    body?: unknown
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

    const req: AppRequest = {
      params,
      query,
      body: parsedBody,
      files: uploadedFiles,
      file: uploadedSingle,
    };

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
      await controller.flushNow();
    }

    return {
      status: statusCode,
      headers,
      data: responseData,
      binary: binaryData,
    };
  }

  return {
    controller,
    platform,
    dispatch,
    close() {
      controller.close();
    },
  };
}
