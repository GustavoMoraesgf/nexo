import type { LocalDispatchResult } from './localBackend/browserRouter';
import type { BinaryResponseMarker } from './localBackend/browserPlatform';

export class ApiError extends Error {
  code: string;
  status: number;
  payload?: unknown;

  constructor(message: string, code = 'ERROR', status = 400, payload?: unknown) {
    super(message);
    this.code = code;
    this.status = status;
    this.payload = payload;
  }
}

type BackendEngine = 'node' | 'local-browser';
type LocalBackendInstance = ReturnType<
  typeof import('./localBackend/browserRouter').createLocalBackend
>;

let enginePromise: Promise<{ engine: BackendEngine; diskBridge: boolean }> | null = null;
let localBackendPromise: LocalBackendInstance | null = null;

async function detectEngine(): Promise<{ engine: BackendEngine; diskBridge: boolean }> {
  try {
    const res = await fetch('/api/health', { cache: 'no-store' });
    const ct = res.headers.get('content-type') || '';
    if (res.ok && ct.includes('application/json')) {
      const json = (await res.json()) as { ok?: boolean; engine?: string };
      if (json?.ok && json.engine === 'node') {
        return { engine: 'node', diskBridge: false };
      }
      if (json?.ok && json.engine === 'local-static') {
        return { engine: 'local-browser', diskBridge: true };
      }
    }
  } catch {
    // Offline or static file server without /api/health
  }
  return { engine: 'local-browser', diskBridge: false };
}

export function getBackendEngine(): Promise<BackendEngine> {
  if (!enginePromise) {
    enginePromise = detectEngine();
  }
  return enginePromise.then((r) => r.engine);
}

async function getLocalBackend() {
  if (!enginePromise) {
    enginePromise = detectEngine();
  }
  const { diskBridge } = await enginePromise;
  if (!localBackendPromise) {
    localBackendPromise = import('./localBackend/browserRouter').then(({ createLocalBackend }) =>
      createLocalBackend({ diskBridge })
    );
  }
  return localBackendPromise;
}

type UnauthorizedListener = () => void;
const unauthorizedListeners = new Set<UnauthorizedListener>();

export function onApiUnauthorized(listener: UnauthorizedListener): () => void {
  unauthorizedListeners.add(listener);
  return () => unauthorizedListeners.delete(listener);
}

export async function clearClientApiCaches(): Promise<void> {
  if (typeof caches !== 'undefined') {
    try {
      await caches.delete('nexo-api-cache');
    } catch {
      // ignore cache cleanup errors
    }
  }
}

function notifyIfUnauthorized(status: number, path: string) {
  if (status === 401 && !path.startsWith('/auth/')) {
    for (const cb of unauthorizedListeners) {
      try {
        cb();
      } catch {
        // ignore listener failure
      }
    }
  }
}

async function handleFetchResponse<T>(res: Response, path: string): Promise<T> {
  const text = await res.text();
  let data: Record<string, unknown> = {};
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      if (res.ok) {
        throw new ApiError('Resposta inválida do servidor.', 'INVALID_RESPONSE', res.status);
      }
      data = {};
    }
  }
  if (!res.ok) {
    notifyIfUnauthorized(res.status, path);
    const errObj = data.error as { message?: string; code?: string } | undefined;
    throw new ApiError(errObj?.message || `Erro ${res.status}`, errObj?.code || 'HTTP_ERROR', res.status, data);
  }
  return data as T;
}

function handleLocalResult<T>(res: LocalDispatchResult, path: string): T {
  const dataObj = (res.data && typeof res.data === 'object' ? res.data : {}) as Record<string, unknown>;
  if (res.status < 200 || res.status >= 300) {
    notifyIfUnauthorized(res.status, path);
    const errObj = dataObj.error as { message?: string; code?: string } | undefined;
    throw new ApiError(errObj?.message || `Erro ${res.status}`, errObj?.code || 'HTTP_ERROR', res.status, res.data);
  }
  return res.data as T;
}

export async function dispatchLocalBinary(apiPath: string): Promise<BinaryResponseMarker | null> {
  const backend = await getLocalBackend();
  const res = await backend.dispatch('GET', apiPath);
  if (res.status < 200 || res.status >= 300 || !res.binary) {
    return null;
  }
  return res.binary;
}

export const api = {
  async get<T>(path: string): Promise<T> {
    const engine = await getBackendEngine();
    if (engine === 'node') {
      const res = await fetch(`/api${path}`, {
        cache: 'no-store',
        credentials: 'same-origin',
        headers: { 'X-Requested-With': 'Nexo' },
      });
      return handleFetchResponse<T>(res, path);
    }
    const backend = await getLocalBackend();
    return handleLocalResult<T>(await backend.dispatch('GET', path), path);
  },
  async post<T>(path: string, body?: unknown): Promise<T> {
    const engine = await getBackendEngine();
    if (engine === 'node') {
      const res = await fetch(`/api${path}`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'Nexo' },
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
      return handleFetchResponse<T>(res, path);
    }
    const backend = await getLocalBackend();
    return handleLocalResult<T>(await backend.dispatch('POST', path, body), path);
  },
  async patch<T>(path: string, body: unknown): Promise<T> {
    const engine = await getBackendEngine();
    if (engine === 'node') {
      const res = await fetch(`/api${path}`, {
        method: 'PATCH',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'Nexo' },
        body: JSON.stringify(body),
      });
      return handleFetchResponse<T>(res, path);
    }
    const backend = await getLocalBackend();
    return handleLocalResult<T>(await backend.dispatch('PATCH', path, body), path);
  },
  async put<T>(path: string, body: unknown): Promise<T> {
    const engine = await getBackendEngine();
    if (engine === 'node') {
      const res = await fetch(`/api${path}`, {
        method: 'PUT',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'Nexo' },
        body: JSON.stringify(body),
      });
      return handleFetchResponse<T>(res, path);
    }
    const backend = await getLocalBackend();
    return handleLocalResult<T>(await backend.dispatch('PUT', path, body), path);
  },
  async del<T>(path: string): Promise<T> {
    const engine = await getBackendEngine();
    if (engine === 'node') {
      const res = await fetch(`/api${path}`, {
        method: 'DELETE',
        credentials: 'same-origin',
        headers: { 'X-Requested-With': 'Nexo' },
      });
      return handleFetchResponse<T>(res, path);
    }
    const backend = await getLocalBackend();
    return handleLocalResult<T>(await backend.dispatch('DELETE', path), path);
  },
  async upload<T>(
    path: string,
    formData: FormData,
    opts?: { filename?: string; track?: boolean }
  ): Promise<T> {
    const {
      extractFormDataFilename,
      startUploadTask,
      updateUploadTask,
    } = await import('./uploadTracker');
    const shouldTrack = opts?.track !== false;
    const filename = opts?.filename ?? extractFormDataFilename(formData);
    const taskId = shouldTrack
      ? startUploadTask(filename, () => {
          void api.upload<T>(path, formData, opts).catch(() => {});
        })
      : null;

    try {
      const engine = await getBackendEngine();
      if (engine === 'node') {
        if (typeof XMLHttpRequest !== 'undefined') {
          const data = await new Promise<T>((resolve, reject) => {
            const xhr = new XMLHttpRequest();
            xhr.open('POST', `/api${path}`, true);
            xhr.withCredentials = true;
            xhr.setRequestHeader('X-Requested-With', 'Nexo');

            xhr.upload.onprogress = (ev) => {
              if (!taskId) return;
              if (ev.lengthComputable && ev.total > 0) {
                const pct = Math.min(99, Math.round((ev.loaded / ev.total) * 100));
                updateUploadTask(taskId, { stage: 'enviando', progress: pct });
              } else {
                updateUploadTask(taskId, { stage: 'enviando', progress: null });
              }
            };
            xhr.upload.onload = () => {
              if (taskId) {
                updateUploadTask(taskId, { stage: 'processando', progress: null });
              }
            };
            xhr.onload = () => {
              const contentType = xhr.getResponseHeader('content-type') || '';
              let parsed: unknown = null;
              if (contentType.includes('application/json') && xhr.responseText) {
                try {
                  parsed = JSON.parse(xhr.responseText);
                } catch {
                  parsed = null;
                }
              }
              if (xhr.status >= 200 && xhr.status < 300) {
                resolve(parsed as T);
                return;
              }
              const errMsg =
                parsed && typeof parsed === 'object' && 'error' in parsed && typeof (parsed as { error?: unknown }).error === 'string'
                  ? (parsed as { error: string }).error
                  : `Erro HTTP ${xhr.status}`;
              const err = new Error(errMsg) as Error & { status?: number };
              err.status = xhr.status;
              reject(err);
            };
            xhr.onerror = () => reject(new Error('Falha de conexão durante o envio.'));
            xhr.onabort = () => reject(new Error('Envio cancelado.'));
            xhr.send(formData);
          });
          if (taskId) updateUploadTask(taskId, { stage: 'concluido', progress: 100 });
          return data;
        }
        const res = await fetch(`/api${path}`, {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'X-Requested-With': 'Nexo' },
          body: formData,
        });
        if (taskId) updateUploadTask(taskId, { stage: 'processando', progress: null });
        const data = await handleFetchResponse<T>(res, path);
        if (taskId) updateUploadTask(taskId, { stage: 'concluido', progress: 100 });
        return data;
      }

      if (taskId) updateUploadTask(taskId, { stage: 'processando', progress: null });
      const backend = await getLocalBackend();
      const data = await handleLocalResult<T>(await backend.dispatch('POST', path, formData), path);
      if (taskId) updateUploadTask(taskId, { stage: 'concluido', progress: 100 });
      return data;
    } catch (err) {
      if (taskId) {
        updateUploadTask(taskId, {
          stage: 'erro',
          error: err instanceof Error ? err.message : 'Não foi possível enviar o arquivo.',
        });
      }
      throw err;
    }
  },
};
