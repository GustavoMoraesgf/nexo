export interface DbRunResult {
  changes: number;
  lastInsertRowid: number | bigint;
}

export interface DbStatement {
  get(...params: unknown[]): unknown;
  all(...params: unknown[]): unknown[];
  run(...params: unknown[]): DbRunResult;
}

export interface DbLike {
  prepare(sql: string): DbStatement;
  exec(sql: string): unknown;
  pragma(sql: string): unknown;
  transaction<T extends (...args: any[]) => any>(fn: T): T;
}

export interface UploadedFilePayload {
  originalname: string;
  mimetype: string;
  size: number;
  filename?: string;
  buffer?: Uint8Array;
  path?: string;
}

export interface AppRequest {
  params: Record<string, string>;
  query: Record<string, string | undefined>;
  body: any;
  headers?: Record<string, string | undefined>;
  ip?: string;
  files?: UploadedFilePayload[];
  file?: UploadedFilePayload;
}

export interface AppResponse {
  status(code: number): AppResponse;
  json(data: unknown): void;
  setHeader(name: string, value: string): void;
  send(data: unknown): void;
}

export type RouteHandler = (req: AppRequest, res: AppResponse) => void | Promise<void>;

export interface AppRouterLike {
  get(path: string, handler: RouteHandler): void;
  post(path: string, handler: RouteHandler): void;
  postUpload?(path: string, fieldName: string, mode: 'array' | 'single', maxCount: number, handler: RouteHandler): void;
  patch(path: string, handler: RouteHandler): void;
  put(path: string, handler: RouteHandler): void;
  delete(path: string, handler: RouteHandler): void;
}

export interface BackendPlatform {
  engineName: 'node' | 'local-browser';
  defaultBackupDir: string;
  getNetworkInfo(): Promise<{ port: number; localUrls: string[] }>;
  // File uploads & attachments
  readUploadedPayloadBytes(file: UploadedFilePayload): Promise<Uint8Array>;
  saveUploadedFile(
    file: UploadedFilePayload,
    detectedMime: string
  ): Promise<{ storedName: string; size: number; mime?: string }>;
  readStoredFile(storedName: string): Promise<Uint8Array | null>;
  deleteStoredFile(storedName: string): Promise<void>;
  listStoredFiles(): Promise<Array<{ name: string; data: Uint8Array }>>;
  listStoredFileNames?(): Promise<string[]>;
  clearStoredFiles(): Promise<void>;
  // Backups (.enembackup archives)
  saveBackupArchive(backupDir: string, filename: string, data: Uint8Array): Promise<string>;
  readBackupArchive(backupDir: string, filename: string): Promise<Uint8Array | null>;
  deleteBackupArchive(backupDir: string, filename: string): Promise<void>;
  // Binary downloads / previews
  sendBinary(res: AppResponse, data: Uint8Array, mime: string, filename: string, asDownload: boolean): void;
  // Real-time live studying presence hook
  onTimerChanged?: () => void;
  // Question Bank Gemini AI transcription queue hooks (Node engine)
  startQuestionTranscription?: (params: {
    targetKind: 'exam_file' | 'practice_file';
    targetId: number;
    reprocess?: boolean;
    foreignLanguage?: string | null;
    onlyNumbers?: number[] | null;
    mode?: 'auto' | 'prova' | 'gabarito';
  }) => Promise<{ jobId: number; status: string; skippedCache?: boolean }>;
  getQuestionTranscriptionStatus?: (params: {
    targetKind: 'exam_file' | 'practice_file';
    targetId: number;
  }) => { job: Record<string, unknown> | null; queuePosition: number | null };
}
