import type { AppResponse, BackendPlatform, UploadedFilePayload } from '../../shared/backend/types';
import { idbStore } from './idbStore';

export interface BrowserPlatformOptions {
  diskBridge?: boolean;
  defaultBackupDir?: string;
  namespace?: string;
}

export interface BinaryResponseMarker {
  __binary: true;
  data: Uint8Array;
  mime: string;
  filename: string;
  asDownload: boolean;
}

export function createBrowserPlatform(options: BrowserPlatformOptions = {}): BackendPlatform {
  const ns = options.namespace && options.namespace !== 'main' ? options.namespace : '';
  const diskBridge = Boolean(options.diskBridge) && !ns;
  const defaultBackupDir = options.defaultBackupDir ?? (ns ? `Backups ENEM/${ns}` : 'Backups ENEM');

  const safeName = (filename: string) => filename.split(/[\\/]/).pop() || filename;
  const scopedKey = (name: string) => (ns ? `${ns}::${safeName(name)}` : safeName(name));

  return {
    engineName: 'local-browser',
    defaultBackupDir,
    async getNetworkInfo() {
      if (diskBridge) {
        try {
          const res = await fetch('/api/__disk/network-info', { cache: 'no-store' });
          if (res.ok) {
            return (await res.json()) as { port: number; localUrls: string[] };
          }
        } catch {
          // fallback below
        }
      }
      const port = typeof window !== 'undefined' && window.location.port ? Number(window.location.port) : 3000;
      const origin = typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000';
      return {
        port,
        localUrls: [origin],
      };
    },
    async readUploadedPayloadBytes(file: UploadedFilePayload) {
      if (file.buffer) return file.buffer;
      return new Uint8Array();
    },
    async saveUploadedFile(file: UploadedFilePayload, detectedMime: string) {
      const ext =
        detectedMime === 'application/pdf'
          ? 'pdf'
          : detectedMime === 'image/png'
            ? 'png'
            : detectedMime === 'image/webp'
              ? 'webp'
              : 'jpg';
      const storedName = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}.${ext}`;
      const bytes = file.buffer ?? new Uint8Array();
      await idbStore.putUpload(scopedKey(storedName), bytes);
      if (diskBridge) {
        try {
          await fetch(`/api/__disk/uploads/${encodeURIComponent(storedName)}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/octet-stream' },
            body: bytes.slice().buffer,
          });
        } catch {
          // IndexedDB already holds the file safely
        }
      }
      return { storedName, size: bytes.byteLength || file.size };
    },
    async readStoredFile(storedName: string) {
      const clean = safeName(storedName);
      const cached = await idbStore.getUpload(scopedKey(clean));
      if (cached) return cached;
      if (diskBridge) {
        try {
          const res = await fetch(`/api/__disk/uploads/${encodeURIComponent(clean)}`, { cache: 'no-store' });
          if (res.ok) {
            const bytes = new Uint8Array(await res.arrayBuffer());
            await idbStore.putUpload(scopedKey(clean), bytes);
            return bytes;
          }
        } catch {
          // ignore
        }
      }
      return null;
    },
    async deleteStoredFile(storedName: string) {
      const clean = safeName(storedName);
      await idbStore.deleteUpload(scopedKey(clean));
      if (diskBridge) {
        try {
          await fetch(`/api/__disk/uploads/${encodeURIComponent(clean)}`, { method: 'DELETE' });
        } catch {
          // ignore
        }
      }
    },
    async listStoredFiles() {
      if (diskBridge) {
        try {
          const res = await fetch('/api/__disk/uploads', { cache: 'no-store' });
          if (res.ok) {
            const names = (await res.json()) as string[];
            for (const name of names) {
              const existing = await idbStore.getUpload(scopedKey(name));
              if (!existing) {
                const fileRes = await fetch(`/api/__disk/uploads/${encodeURIComponent(name)}`, { cache: 'no-store' });
                if (fileRes.ok) {
                  await idbStore.putUpload(scopedKey(name), new Uint8Array(await fileRes.arrayBuffer()));
                }
              }
            }
          }
        } catch {
          // fallback to IndexedDB list
        }
      }
      const all = await idbStore.listUploads();
      if (!ns) {
        return all.filter((item) => !item.name.includes('::'));
      }
      const prefix = `${ns}::`;
      return all
        .filter((item) => item.name.startsWith(prefix))
        .map((item) => ({ name: item.name.slice(prefix.length), data: item.data }));
    },
    async clearStoredFiles() {
      const items = await idbStore.listUploads();
      for (const item of items) {
        if (!ns && !item.name.includes('::')) {
          await idbStore.deleteUpload(item.name);
        } else if (ns && item.name.startsWith(`${ns}::`)) {
          await idbStore.deleteUpload(item.name);
        }
      }
      if (diskBridge) {
        try {
          await fetch('/api/__disk/uploads', { method: 'DELETE' });
        } catch {
          // ignore
        }
      }
    },
    async saveBackupArchive(backupDir: string, filename: string, data: Uint8Array) {
      const clean = safeName(filename);
      await idbStore.putBackup(scopedKey(clean), data);
      if (diskBridge) {
        try {
          await fetch(`/api/__disk/backups/${encodeURIComponent(clean)}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/octet-stream' },
            body: data.slice().buffer,
          });
        } catch {
          // IndexedDB already holds backup archive
        }
      }
      return `${backupDir || defaultBackupDir}/${clean}`;
    },
    async readBackupArchive(_backupDir: string, filename: string) {
      const clean = safeName(filename);
      const cached = await idbStore.getBackup(scopedKey(clean));
      if (cached) return cached;
      if (diskBridge) {
        try {
          const res = await fetch(`/api/__disk/backups/${encodeURIComponent(clean)}`, { cache: 'no-store' });
          if (res.ok) {
            const bytes = new Uint8Array(await res.arrayBuffer());
            await idbStore.putBackup(scopedKey(clean), bytes);
            return bytes;
          }
        } catch {
          // ignore
        }
      }
      return null;
    },
    async deleteBackupArchive(_backupDir: string, filename: string) {
      const clean = safeName(filename);
      await idbStore.deleteBackup(scopedKey(clean));
      if (diskBridge) {
        try {
          await fetch(`/api/__disk/backups/${encodeURIComponent(clean)}`, { method: 'DELETE' });
        } catch {
          // ignore
        }
      }
    },
    sendBinary(res: AppResponse, data: Uint8Array, mime: string, filename: string, asDownload: boolean) {
      const marker: BinaryResponseMarker = {
        __binary: true,
        data,
        mime,
        filename,
        asDownload,
      };
      res.send(marker);
    },
  };
}
