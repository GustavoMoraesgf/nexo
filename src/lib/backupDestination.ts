import { dispatchLocalBinary, getBackendEngine } from './api';
import { idbStore } from './localBackend/idbStore';

const BACKUP_DIR_HANDLE_KEY = 'backup_directory';

type PermissionStateLike = 'granted' | 'denied' | 'prompt';

interface DirectoryHandleWithPermission extends FileSystemDirectoryHandle {
  queryPermission?: (desc?: { mode?: 'read' | 'readwrite' }) => Promise<PermissionStateLike>;
  requestPermission?: (desc?: { mode?: 'read' | 'readwrite' }) => Promise<PermissionStateLike>;
}

interface WindowWithPickers extends Window {
  showDirectoryPicker?: (options?: {
    id?: string;
    mode?: 'read' | 'readwrite';
    startIn?: 'desktop' | 'documents' | 'downloads' | 'music' | 'pictures' | 'videos';
  }) => Promise<FileSystemDirectoryHandle>;
  showSaveFilePicker?: (options?: {
    suggestedName?: string;
    types?: Array<{ description?: string; accept: Record<string, string[]> }>;
  }) => Promise<FileSystemFileHandle>;
}

export function sanitizeSubpathSegments(rawPath: string): string[] {
  const parts = String(rawPath || '')
    .split(/[\\/]+/)
    .map((seg) => seg.trim())
    .filter((seg) => seg.length > 0 && seg !== '.' && seg !== '..' && !/^[A-Za-z]:$/.test(seg))
    .map((seg) => seg.replace(/[<>:"|?*\x00-\x1f]/g, '').trim())
    .filter((seg) => seg.length > 0);
  return parts.slice(0, 8);
}

export function formatSanitizedSubpath(rawPath: string): string {
  return sanitizeSubpathSegments(rawPath).join('/');
}

export function isDirectoryPickerSupported(): boolean {
  return typeof window !== 'undefined' && typeof (window as WindowWithPickers).showDirectoryPicker === 'function';
}

export function isSaveFilePickerSupported(): boolean {
  return typeof window !== 'undefined' && typeof (window as WindowWithPickers).showSaveFilePicker === 'function';
}

export function isInEmbeddedFrame(): boolean {
  try {
    return typeof window !== 'undefined' && window.self !== window.top;
  } catch {
    return true;
  }
}

export async function getStoredBackupDirectory(): Promise<{
  handle: FileSystemDirectoryHandle | null;
  name: string | null;
  permission: PermissionStateLike | 'unknown';
}> {
  const handle = await idbStore.getHandle<DirectoryHandleWithPermission>(BACKUP_DIR_HANDLE_KEY);
  if (!handle) {
    return { handle: null, name: null, permission: 'unknown' };
  }
  let permission: PermissionStateLike | 'unknown' = 'unknown';
  try {
    if (typeof handle.queryPermission === 'function') {
      permission = await handle.queryPermission({ mode: 'readwrite' });
    }
  } catch {
    permission = 'unknown';
  }
  return { handle, name: handle.name || null, permission };
}

export async function clearStoredBackupDirectory(): Promise<void> {
  await idbStore.deleteHandle(BACKUP_DIR_HANDLE_KEY);
}

export async function pickLocalBackupDirectory(): Promise<
  | { ok: true; handle: FileSystemDirectoryHandle; name: string }
  | {
      ok: false;
      cancelled?: boolean;
      reason: 'unsupported' | 'iframe_blocked' | 'error';
      message: string;
    }
> {
  if (!isDirectoryPickerSupported()) {
    return {
      ok: false,
      reason: 'unsupported',
      message:
        'Este navegador não suporta seleção direta de pasta local. Ao baixar, você pode escolher o local na janela do navegador ou usar Chrome/Edge.',
    };
  }
  try {
    const picker = (window as WindowWithPickers).showDirectoryPicker!;
    const handle = await picker({
      id: 'enemhub-backups',
      mode: 'readwrite',
      startIn: 'documents',
    });
    await idbStore.putHandle(BACKUP_DIR_HANDLE_KEY, handle);
    return { ok: true, handle, name: handle.name };
  } catch (err) {
    const name = err instanceof DOMException ? err.name : '';
    if (name === 'AbortError') {
      return { ok: false, cancelled: true, reason: 'error', message: 'Seleção cancelada.' };
    }
    if (name === 'SecurityError' || isInEmbeddedFrame()) {
      return {
        ok: false,
        reason: 'iframe_blocked',
        message:
          'O seletor direto de pastas é bloqueado dentro de visualização incorporada. Abra o app diretamente em uma guia própria do navegador ou use "Baixar" para salvar onde preferir.',
      };
    }
    return {
      ok: false,
      reason: 'error',
      message: err instanceof Error ? err.message : 'Não foi possível selecionar a pasta.',
    };
  }
}

export async function requestStoredDirectoryWriteAccess(): Promise<FileSystemDirectoryHandle | null> {
  const handle = await idbStore.getHandle<DirectoryHandleWithPermission>(BACKUP_DIR_HANDLE_KEY);
  if (!handle) return null;
  try {
    const current = typeof handle.queryPermission === 'function'
      ? await handle.queryPermission({ mode: 'readwrite' })
      : 'granted';
    if (current === 'granted') return handle;
    if (typeof handle.requestPermission === 'function') {
      const next = await handle.requestPermission({ mode: 'readwrite' });
      if (next === 'granted') return handle;
    }
  } catch {
    return null;
  }
  return null;
}

export async function writeBytesToChosenDirectory(
  filename: string,
  bytes: Uint8Array,
  subpath = ''
): Promise<{ saved: boolean; targetLabel?: string; reason?: 'no_handle' | 'permission_denied' | 'write_error' }> {
  const handle = await requestStoredDirectoryWriteAccess();
  if (!handle) {
    const existing = await idbStore.getHandle(BACKUP_DIR_HANDLE_KEY);
    return { saved: false, reason: existing ? 'permission_denied' : 'no_handle' };
  }
  try {
    let targetDir: FileSystemDirectoryHandle = handle;
    const segments = sanitizeSubpathSegments(subpath);
    for (const seg of segments) {
      targetDir = await targetDir.getDirectoryHandle(seg, { create: true });
    }
    const cleanFilename = filename.replace(/[\\/:*?"<>|]/g, '-');
    const fileHandle = await targetDir.getFileHandle(cleanFilename, { create: true });
    const writable = await fileHandle.createWritable();
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    await writable.write(copy.buffer);
    await writable.close();
    const label = segments.length > 0 ? `${handle.name}/${segments.join('/')}` : handle.name;
    return { saved: true, targetLabel: label };
  } catch {
    return { saved: false, reason: 'write_error' };
  }
}

async function fetchBackupBytes(apiPath: string): Promise<Uint8Array> {
  const engine = await getBackendEngine();
  if (engine === 'node') {
    const res = await fetch(apiPath, { cache: 'no-store' });
    if (!res.ok) {
      throw new Error('Não foi possível baixar o arquivo de backup.');
    }
    const buf = await res.arrayBuffer();
    return new Uint8Array(buf);
  }
  const bin = await dispatchLocalBinary(apiPath);
  if (!bin) {
    throw new Error('Arquivo de backup não encontrado localmente.');
  }
  return bin.data;
}

export async function saveBackupToUserDestination(
  apiPath: string,
  filename: string,
  options?: {
    subpath?: string;
    askWhereToSave?: boolean;
    preferDirectFolder?: boolean;
  }
): Promise<{
  method: 'directory' | 'save_picker' | 'browser_download';
  destinationLabel: string;
}> {
  const bytes = await fetchBackupBytes(apiPath);
  const preferDirect = options?.preferDirectFolder !== false;

  if (preferDirect) {
    const dirRes = await writeBytesToChosenDirectory(filename, bytes, options?.subpath || '');
    if (dirRes.saved && dirRes.targetLabel) {
      return {
        method: 'directory',
        destinationLabel: dirRes.targetLabel,
      };
    }
  }

  if (options?.askWhereToSave && isSaveFilePickerSupported()) {
    try {
      const savePicker = (window as WindowWithPickers).showSaveFilePicker!;
      const fileHandle = await savePicker({
        suggestedName: filename,
        types: [
          {
            description: 'Backup Nexo (.enembackup)',
            accept: { 'application/zip': ['.enembackup', '.zip'] },
          },
        ],
      });
      const writable = await fileHandle.createWritable();
      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);
      await writable.write(copy.buffer);
      await writable.close();
      return {
        method: 'save_picker',
        destinationLabel: fileHandle.name || filename,
      };
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        throw new Error('Download cancelado.');
      }
      // Fall through to standard browser download if blocked (e.g. iframe SecurityError)
    }
  }

  const blob = new Blob([bytes.slice().buffer], { type: 'application/zip' });
  const blobUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = blobUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(blobUrl), 2500);

  return {
    method: 'browser_download',
    destinationLabel: 'Pasta de Downloads do navegador',
  };
}
