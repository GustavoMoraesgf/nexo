export type UploadStage = 'enviando' | 'processando' | 'concluido' | 'erro';

export interface UploadTask {
  id: string;
  filename: string;
  /** 0..100 when real byte progress is known, null for indeterminate bar. */
  progress: number | null;
  stage: UploadStage;
  error?: string;
  createdAt: number;
  updatedAt: number;
  retry?: () => void;
}

type Listener = (tasks: UploadTask[]) => void;

const tasks = new Map<string, UploadTask>();
const listeners = new Set<Listener>();
const dismissTimers = new Map<string, number>();

let seq = 0;

function emit() {
  const snapshot = Array.from(tasks.values()).sort((a, b) => b.createdAt - a.createdAt);
  for (const listener of listeners) {
    listener(snapshot);
  }
}

function clearDismissTimer(id: string) {
  const tid = dismissTimers.get(id);
  if (tid !== undefined) {
    window.clearTimeout(tid);
    dismissTimers.delete(id);
  }
}

export function startUploadTask(filename: string, retry?: () => void): string {
  const id = `upl-${Date.now()}-${++seq}`;
  const now = Date.now();
  tasks.set(id, {
    id,
    filename: filename || 'Arquivo',
    progress: 0,
    stage: 'enviando',
    createdAt: now,
    updatedAt: now,
    retry,
  });
  emit();
  return id;
}

export function updateUploadTask(
  id: string,
  patch: Partial<Pick<UploadTask, 'progress' | 'stage' | 'error' | 'filename' | 'retry'>>
): void {
  const current = tasks.get(id);
  if (!current) return;
  const next: UploadTask = {
    ...current,
    ...patch,
    updatedAt: Date.now(),
  };
  tasks.set(id, next);
  clearDismissTimer(id);
  if (next.stage === 'concluido' && typeof window !== 'undefined') {
    const tid = window.setTimeout(() => {
      dismissUploadTask(id);
    }, 3500);
    dismissTimers.set(id, tid);
  }
  emit();
}

export function dismissUploadTask(id: string): void {
  clearDismissTimer(id);
  if (tasks.delete(id)) {
    emit();
  }
}

export function getUploadTasksSnapshot(): UploadTask[] {
  return Array.from(tasks.values()).sort((a, b) => b.createdAt - a.createdAt);
}

export function subscribeUploadTasks(listener: Listener): () => void {
  listeners.add(listener);
  listener(getUploadTasksSnapshot());
  return () => {
    listeners.delete(listener);
  };
}

export function extractFormDataFilename(formData: FormData): string {
  for (const [, value] of formData.entries()) {
    if (typeof File !== 'undefined' && value instanceof File && value.name) {
      return value.name;
    }
  }
  return 'Arquivo';
}
