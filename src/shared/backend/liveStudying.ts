import type { DbLike } from './types.ts';
import type { LiveStudyingEntry, LiveStudyingPayload } from '../types.ts';
import { reconcileRunningTimer } from './timerGuard.ts';

interface LiveUserRow {
  id: number;
  username: string;
  display_name: string;
  avatar_color: string;
  avatar_url?: string | null;
  db_key: string;
}

interface LiveTimerRow {
  subject_id: number;
  book_id: number | null;
  started_at: number;
  paused_total_sec: number;
  paused_at: number | null;
  mode: string | null;
  continuous_base_sec: number | null;
  updated_at: number;
  subject_name: string | null;
  subject_color: string | null;
  subject_deleted_at: number | null;
  book_title: string | null;
  book_deleted_at: number | null;
}

export async function buildLiveStudyingPayload(params: {
  authDb: DbLike;
  currentUserId: number;
  getWorkspaceDbIfExists: (dbKey: string) => Promise<DbLike | null> | DbLike | null;
  nowMs?: number;
}): Promise<LiveStudyingPayload> {
  const { authDb, currentUserId, getWorkspaceDbIfExists } = params;
  const now = params.nowMs ?? Date.now();

  const userRows = authDb
    .prepare(
      `SELECT id, username, display_name, avatar_color, avatar_url, db_key
       FROM users
       WHERE deleted_at IS NULL AND disabled_at IS NULL AND COALESCE(is_demo, 0) = 0
       ORDER BY CASE WHEN role = 'admin' THEN 0 ELSE 1 END, created_at ASC, id ASC`
    )
    .all() as LiveUserRow[];

  const items: LiveStudyingEntry[] = [];

  for (const user of userRows) {
    const wsDb = await getWorkspaceDbIfExists(user.db_key);
    if (!wsDb) continue;

    try {
      reconcileRunningTimer(wsDb, now);
    } catch {
      // ignore reconciliation error during live snapshot read
    }

    let timerRow: LiveTimerRow | undefined;
    try {
      timerRow = wsDb
        .prepare(
          `SELECT rt.subject_id, rt.book_id, rt.started_at, rt.paused_total_sec, rt.paused_at,
                  rt.mode, rt.continuous_base_sec, rt.updated_at,
                  s.name as subject_name, s.color as subject_color, s.deleted_at as subject_deleted_at,
                  b.title as book_title, b.deleted_at as book_deleted_at
           FROM running_timer rt
           LEFT JOIN subjects s ON s.id = rt.subject_id
           LEFT JOIN books b ON b.id = rt.book_id
           WHERE rt.id = 1
           LIMIT 1`
        )
        .get() as LiveTimerRow | undefined;
    } catch {
      timerRow = undefined;
    }

    if (!timerRow || timerRow.subject_deleted_at) continue;

    const isPaused = timerRow.paused_at !== null && timerRow.paused_at !== undefined;
    const refEnd = isPaused ? Number(timerRow.paused_at) : now;
    const pausedTotalSec = Math.max(0, Number(timerRow.paused_total_sec ?? 0));
    const elapsedSec = Math.max(0, Math.floor((refEnd - Number(timerRow.started_at)) / 1000) - pausedTotalSec);
    const continuousSec = Math.max(0, Number(timerRow.continuous_base_sec ?? 0)) + elapsedSec;

    items.push({
      user_id: user.id,
      username: user.username,
      display_name: user.display_name,
      avatar_color: user.avatar_color,
      avatar_url: user.avatar_url ?? null,
      is_current_user: user.id === currentUserId,
      subject_id: Number(timerRow.subject_id),
      subject_name: timerRow.subject_name || 'Estudo',
      subject_color: timerRow.subject_color || '#FF7A1F',
      book_id: timerRow.book_id && !timerRow.book_deleted_at ? Number(timerRow.book_id) : null,
      book_title: timerRow.book_id && !timerRow.book_deleted_at ? timerRow.book_title ?? null : null,
      mode: timerRow.mode === 'pomodoro' ? 'pomodoro' : 'stopwatch',
      is_paused: isPaused,
      started_at: Number(timerRow.started_at),
      paused_total_sec: pausedTotalSec,
      paused_at: isPaused ? Number(timerRow.paused_at) : null,
      elapsed_sec: elapsedSec,
      continuous_sec: continuousSec,
      updated_at: Number(timerRow.updated_at),
    });
  }

  items.sort((a, b) => {
    if (a.is_paused !== b.is_paused) return a.is_paused ? 1 : -1;
    if (b.elapsed_sec !== a.elapsed_sec) return b.elapsed_sec - a.elapsed_sec;
    return a.display_name.localeCompare(b.display_name, 'pt-BR');
  });

  const activeCount = items.filter((i) => !i.is_paused).length;
  const pausedCount = items.length - activeCount;

  return {
    active_count: activeCount,
    paused_count: pausedCount,
    total_count: items.length,
    generated_at: now,
    items,
  };
}
