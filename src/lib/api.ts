import { createLocalBackend, type LocalDispatchResult } from './localBackend/browserRouter';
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

let enginePromise: Promise<{ engine: BackendEngine; diskBridge: boolean }> | null = null;
let localBackendPromise: ReturnType<typeof createLocalBackend> | null = null;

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
    localBackendPromise = createLocalBackend({ diskBridge });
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
  async upload<T>(path: string, formData: FormData): Promise<T> {
    const engine = await getBackendEngine();
    if (engine === 'node') {
      const res = await fetch(`/api${path}`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'X-Requested-With': 'Nexo' },
        body: formData,
      });
      return handleFetchResponse<T>(res, path);
    }
    const backend = await getLocalBackend();
    return handleLocalResult<T>(await backend.dispatch('POST', path, formData), path);
  },
};
