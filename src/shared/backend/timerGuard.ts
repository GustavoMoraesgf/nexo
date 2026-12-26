import type { DbLike } from './types.ts';
import { getSettingValue } from './backup.ts';
import { logActivity } from './schema.ts';
import {
  TIMER_DISCONNECT_GRACE_MS,
  TIMER_GRACE_PERIOD_MS,
  TIMER_STALE_TIMEOUT_MS,
  computeStudyDay,
  splitSessionAcrossRollover,
} from '../rules.ts';
import type {
  ContinuousGraceState,
  ReadingMedium,
  TimerAutoStopNotice,
  TimerAutoStopReason,
} from '../types.ts';

export const AUTO_STOP_NOTICE_KEY = 'lastAutoStoppedTimerNotice';

function parseJsonSafe<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export interface RunningTimerRow {
  subject_id: number;
  book_id: number | null;
  task_id: number | null;
  syllabus_key?: string | null;
  started_at: number;
  paused_total_sec: number;
  paused_at: number | null;
  continuous_base_sec?: number | null;
  last_heartbeat_at?: number | null;
  disconnected_at?: number | null;
  updated_at?: number | null;
}

export interface RunningTimerExpiration {
  reason: TimerAutoStopReason;
  maxEndMs: number;
}

/**
 * Determines whether a running or paused timer row has expired according to
 * day-rollover (paused timers) or disconnect/heartbeat limits (running timers).
 */
export function getRunningTimerExpiration(
  rt: Pick<RunningTimerRow, 'started_at' | 'paused_at' | 'last_heartbeat_at' | 'disconnected_at' | 'updated_at'>,
  rolloverHour: number,
  nowMs: number
): RunningTimerExpiration | null {
  if (rt.paused_at !== null && rt.paused_at !== undefined) {
    const pausedAt = Number(rt.paused_at);
    if (!Number.isFinite(pausedAt)) return null;
    const pausedDay = computeStudyDay(pausedAt, rolloverHour);
    const currentDay = computeStudyDay(nowMs, rolloverHour);
    if (pausedDay !== currentDay) {
      return {
        reason: 'paused_rollover',
        maxEndMs: Math.max(Number(rt.started_at), pausedAt),
      };
    }
    return null;
  }

  if (rt.disconnected_at !== null && rt.disconnected_at !== undefined) {
    const discAt = Number(rt.disconnected_at);
    if (Number.isFinite(discAt) && nowMs - discAt >= TIMER_DISCONNECT_GRACE_MS) {
      return {
        reason: 'disconnect',
        maxEndMs: Math.max(Number(rt.started_at), discAt),
      };
    }
  }

  const rawHeartbeat = rt.last_heartbeat_at ?? rt.updated_at ?? rt.started_at;
  const heartbeatAt = Number(rawHeartbeat);
  if (Number.isFinite(heartbeatAt) && nowMs - heartbeatAt >= TIMER_STALE_TIMEOUT_MS) {
    return {
      reason: 'stale',
      maxEndMs: Math.max(Number(rt.started_at), heartbeatAt),
    };
  }

  return null;
}

export function readTimerGraceState(db: DbLike, now: number): ContinuousGraceState | null {
  const row = db.prepare("SELECT value FROM settings WHERE key = 'continuousGraceState'").get() as
    | { value: string }
    | undefined;
  if (!row) return null;
  const parsed = parseJsonSafe<ContinuousGraceState | null>(row.value, null);
  if (!parsed || typeof parsed.expiresAt !== 'number' || typeof parsed.accumulatedSec !== 'number') {
    return null;
  }
  if (parsed.expiresAt <= now || parsed.accumulatedSec <= 0) {
    return null;
  }
  return parsed;
}

export function writeTimerGraceState(db: DbLike, state: ContinuousGraceState | null, now: number): void {
  if (!state) {
    db.prepare("DELETE FROM settings WHERE key = 'continuousGraceState'").run();
    return;
  }
  db.prepare(
    'INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at'
  ).run('continuousGraceState', JSON.stringify(state), now);
}

export function readAndClearTimerAutoStopNotice(db: DbLike): TimerAutoStopNotice | null {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(AUTO_STOP_NOTICE_KEY) as
    | { value: string }
    | undefined;
  if (!row) return null;
  db.prepare('DELETE FROM settings WHERE key = ?').run(AUTO_STOP_NOTICE_KEY);
  const parsed = parseJsonSafe<TimerAutoStopNotice | null>(row.value, null);
  if (!parsed || typeof parsed.reason !== 'string' || typeof parsed.savedAt !== 'number') {
    return null;
  }
  return parsed;
}

export function writeTimerAutoStopNotice(db: DbLike, notice: TimerAutoStopNotice, now: number): void {
  db.prepare(
    'INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at'
  ).run(AUTO_STOP_NOTICE_KEY, JSON.stringify(notice), now);
}

export function formatShortDurationPt(totalSec: number): string {
  const sec = Math.max(0, Math.round(totalSec));
  if (sec < 60) return `${sec}s`;
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  if (h <= 0) return `${m} min`;
  return m > 0 ? `${h}h ${m}min` : `${h}h`;
}

export function formatTimerAutoStopMessage(notice: TimerAutoStopNotice): string {
  const dur = formatShortDurationPt(notice.totalSec);
  if (notice.reason === 'paused_rollover') {
    if (notice.discarded || notice.totalSec <= 0) {
      return `Timer pausado de ${notice.subjectName} expirou na virada do dia e foi removido.`;
    }
    return `Timer pausado de ${notice.subjectName} foi encerrado e salvo na virada do dia (${dur}).`;
  }
  if (notice.reason === 'disconnect') {
    if (notice.discarded || notice.totalSec <= 0) {
      return 'Timer encerrado automaticamente ao fechar o Nexo.';
    }
    return `Timer de ${notice.subjectName} encerrado e salvo ao fechar o Nexo (${dur}).`;
  }
  if (notice.reason === 'logout') {
    if (notice.discarded || notice.totalSec <= 0) {
      return 'Timer encerrado ao sair do perfil.';
    }
    return `Timer de ${notice.subjectName} encerrado e salvo ao sair do perfil (${dur}).`;
  }
  if (notice.discarded || notice.totalSec <= 0) {
    return 'Timer encerrado automaticamente por perda de conexão.';
  }
  return `Timer de ${notice.subjectName} encerrado e salvo por perda de conexão (${dur}).`;
}

function getAutoStopActivitySuffix(reason: TimerAutoStopReason): string {
  if (reason === 'paused_rollover') return 'encerrada automaticamente na virada do dia (timer pausado)';
  if (reason === 'disconnect') return 'encerrada automaticamente ao fechar o Nexo';
  if (reason === 'logout') return 'encerrada automaticamente ao sair do perfil';
  return 'encerrada automaticamente por perda de conexão';
}

export interface FinalizeReadingOpts {
  bookEndPage?: number | null;
  bookMedium?: ReadingMedium | null;
  bookFocus?: number | null;
  bookPlace?: string | null;
  bookNote?: string | null;
  bookHighlight?: string | null;
  saveToReadingSession?: boolean;
}

export interface FinalizeTimerResult {
  savedIds: number[];
  discarded: boolean;
  totalSec?: number;
  continuousGrace: ContinuousGraceState | null;
  subjectName?: string;
}

export function finalizeRunningTimerRecord(
  db: DbLike,
  now: number,
  note?: string,
  completeTask?: boolean,
  readingOpts?: FinalizeReadingOpts,
  autoOpts?: {
    maxEndMs?: number;
    skipGrace?: boolean;
    reason?: TimerAutoStopReason;
    recordNotice?: boolean;
  }
): FinalizeTimerResult {
  const rt = db.prepare('SELECT * FROM running_timer WHERE id = 1').get() as RunningTimerRow | undefined;
  if (!rt) return { savedIds: [], discarded: false, continuousGrace: readTimerGraceState(db, now) };

  const baseEnd = rt.paused_at ?? now;
  const effectiveEnd =
    autoOpts?.maxEndMs !== undefined
      ? Math.max(Number(rt.started_at), Math.min(baseEnd, autoOpts.maxEndMs))
      : baseEnd;

  const rollover = getSettingValue<number>(db, 'rolloverHour', 5);
  const segments = splitSessionAcrossRollover(rt.started_at, effectiveEnd, rollover, rt.paused_total_sec);
  const existingBase = Math.max(0, Number(rt.continuous_base_sec ?? 0));
  const sub = db.prepare('SELECT name FROM subjects WHERE id = ?').get(rt.subject_id) as { name: string } | undefined;
  const subjectName = sub?.name ?? 'Estudo';

  db.prepare('DELETE FROM running_timer WHERE id = 1').run();

  if (segments.length === 0) {
    let grace: ContinuousGraceState | null = null;
    if (autoOpts?.skipGrace) {
      writeTimerGraceState(db, null, now);
    } else if (existingBase > 0) {
      grace = {
        accumulatedSec: existingBase,
        expiresAt: now + TIMER_GRACE_PERIOD_MS,
        lastSubjectName: null,
        updatedAt: now,
      };
      writeTimerGraceState(db, grace, now);
    }
    if (autoOpts?.reason && autoOpts.recordNotice !== false) {
      writeTimerAutoStopNotice(
        db,
        {
          reason: autoOpts.reason,
          subjectName,
          totalSec: 0,
          discarded: true,
          savedAt: now,
        },
        now
      );
    }
    return { savedIds: [], discarded: true, totalSec: 0, continuousGrace: grace, subjectName };
  }

  const effectiveNote = readingOpts?.bookNote?.trim() ? readingOpts.bookNote.trim() : (note ?? null);
  const savedIds: number[] = [];
  const insertStmt = db.prepare(
    'INSERT INTO study_sessions (subject_id, book_id, task_id, syllabus_key, started_at, ended_at, duration_sec, study_day, note, source, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  );
  for (const seg of segments) {
    const info = insertStmt.run(
      rt.subject_id,
      rt.book_id,
      rt.task_id,
      rt.syllabus_key ?? null,
      seg.startedAt,
      seg.endedAt,
      seg.durationSec,
      seg.studyDay,
      effectiveNote,
      'timer',
      now,
      now
    );
    savedIds.push(Number(info.lastInsertRowid));
  }

  if (rt.book_id && savedIds.length > 0 && readingOpts?.saveToReadingSession !== false) {
    const bookRow = db
      .prepare('SELECT id, title, current_page, total_pages, status, medium FROM books WHERE id = ? AND deleted_at IS NULL')
      .get(rt.book_id) as
      | { id: number; title: string; current_page: number; total_pages: number; status: string; medium: string | null }
      | undefined;

    if (bookRow) {
      const countsForStudyGoal = getSettingValue<boolean>(db, 'readingCountsTowardStudyGoal', true) ? 1 : 0;
      const startPage = Math.max(0, Number(bookRow.current_page ?? 0));
      const endPageRaw = readingOpts?.bookEndPage;
      const endPage =
        typeof endPageRaw === 'number' && Number.isFinite(endPageRaw)
          ? Math.max(0, Math.min(Math.max(1, Number(bookRow.total_pages)), Math.round(endPageRaw)))
          : startPage;
      const pagesRead = Math.max(0, endPage - startPage);
      const medium = (readingOpts?.bookMedium || bookRow.medium || 'fisico') as ReadingMedium;
      const primarySessionId = savedIds[0];

      const insDetail = db.prepare(
        `INSERT OR REPLACE INTO reading_session_details
         (session_id, book_id, start_page, end_page, pages_read, medium, focus_rating, place, counts_for_study_goal, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      savedIds.forEach((sid, idx) => {
        insDetail.run(
          sid,
          bookRow.id,
          idx === 0 ? startPage : endPage,
          endPage,
          idx === 0 ? pagesRead : 0,
          medium,
          readingOpts?.bookFocus ?? null,
          readingOpts?.bookPlace?.trim() || null,
          countsForStudyGoal,
          now
        );
      });

      if (endPage !== startPage || readingOpts?.bookEndPage !== undefined) {
        const nextStatus =
          endPage >= Number(bookRow.total_pages)
            ? 'done'
            : bookRow.status === 'want'
              ? 'reading'
              : bookRow.status;
        db.prepare('UPDATE books SET current_page = ?, status = ?, medium = COALESCE(?, medium), updated_at = ? WHERE id = ?').run(
          endPage,
          nextStatus,
          readingOpts?.bookMedium ?? null,
          now,
          bookRow.id
        );
        if (pagesRead !== 0) {
          db.prepare(
            'INSERT INTO book_progress_events (book_id, event_date, from_page, to_page, delta_pages, medium, session_id, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
          ).run(
            bookRow.id,
            segments[0].studyDay,
            startPage,
            endPage,
            pagesRead,
            medium,
            primarySessionId,
            effectiveNote || 'Sessão cronometrada de leitura',
            now
          );
        }
      }

      if (readingOpts?.bookHighlight && readingOpts.bookHighlight.trim().length >= 3) {
        db.prepare(
          'INSERT INTO book_highlights (book_id, page, quote, comment, tags_json, axes_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
        ).run(
          bookRow.id,
          endPage > 0 ? endPage : null,
          readingOpts.bookHighlight.trim(),
          effectiveNote,
          '[]',
          '[]',
          now,
          now
        );
      }
    }
  }

  if (completeTask && rt.task_id) {
    db.prepare('UPDATE tasks SET done = 1, done_at = ?, updated_at = ? WHERE id = ?').run(now, now, rt.task_id);
  }

  const totalSec = segments.reduce((a, b) => a + b.durationSec, 0);
  const min = Math.round(totalSec / 60);
  const activityText = autoOpts?.reason
    ? `Sessão de ${subjectName} (${min} min) ${getAutoStopActivitySuffix(autoOpts.reason)}`
    : `Sessão de ${subjectName} (${min} min) registrada pelo timer`;
  logActivity(db, 'study_session', savedIds[0], 'create', activityText);

  let grace: ContinuousGraceState | null = null;
  if (autoOpts?.skipGrace) {
    writeTimerGraceState(db, null, now);
  } else {
    grace = {
      accumulatedSec: existingBase + totalSec,
      expiresAt: now + TIMER_GRACE_PERIOD_MS,
      lastSubjectName: subjectName,
      updatedAt: now,
    };
    writeTimerGraceState(db, grace, now);
  }

  if (autoOpts?.reason && autoOpts.recordNotice !== false) {
    writeTimerAutoStopNotice(
      db,
      {
        reason: autoOpts.reason,
        subjectName,
        totalSec,
        discarded: false,
        savedAt: now,
      },
      now
    );
  }

  return { savedIds, discarded: false, totalSec, continuousGrace: grace, subjectName };
}

/**
 * Checks if the workspace's running_timer has expired due to day-rollover (when paused),
 * tab disconnect past grace, or missing heartbeat (PC shutdown / crash / offline).
 * If expired, automatically stops & saves it inside a transaction.
 */
export function reconcileRunningTimer(
  db: DbLike,
  nowMs = Date.now()
): { autoStopped: boolean; notice: TimerAutoStopNotice | null } {
  let rt: RunningTimerRow | undefined;
  try {
    rt = db.prepare('SELECT * FROM running_timer WHERE id = 1').get() as RunningTimerRow | undefined;
  } catch {
    return { autoStopped: false, notice: null };
  }
  if (!rt) return { autoStopped: false, notice: null };

  const rollover = getSettingValue<number>(db, 'rolloverHour', 5);
  const expiration = getRunningTimerExpiration(rt, rollover, nowMs);
  if (!expiration) return { autoStopped: false, notice: null };

  const tx = db.transaction(() => {
    const fresh = db.prepare('SELECT * FROM running_timer WHERE id = 1').get() as RunningTimerRow | undefined;
    if (!fresh) return null;
    const exp = getRunningTimerExpiration(fresh, rollover, nowMs);
    if (!exp) return null;
    const res = finalizeRunningTimerRecord(db, nowMs, undefined, false, { saveToReadingSession: true }, {
      maxEndMs: exp.maxEndMs,
      skipGrace: true,
      reason: exp.reason,
      recordNotice: true,
    });
    const notice: TimerAutoStopNotice = {
      reason: exp.reason,
      subjectName: res.subjectName ?? 'Estudo',
      totalSec: res.totalSec ?? 0,
      discarded: res.discarded,
      savedAt: nowMs,
    };
    return notice;
  });

  const notice = tx();
  return { autoStopped: Boolean(notice), notice };
}
