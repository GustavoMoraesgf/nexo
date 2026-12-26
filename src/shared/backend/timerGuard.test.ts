import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createLocalBackend } from '../../lib/localBackend/browserRouter.ts';
import {
  TIMER_DISCONNECT_GRACE_MS,
  TIMER_STALE_TIMEOUT_MS,
} from '../rules.ts';
import { buildLiveStudyingPayload } from './liveStudying.ts';
import { reconcileRunningTimer } from './timerGuard.ts';

async function setupBackend() {
  const wasmDir = path.resolve(process.cwd(), 'node_modules/sql.js/dist');
  const backend = await createLocalBackend({
    useIndexedDb: false,
    diskBridge: false,
    locateFile: (file) => path.join(wasmDir, file),
  });
  const subjRes = await backend.dispatch('GET', '/subjects');
  const subjects = subjRes.data as Array<{ id: number; name: string }>;
  const subjectId = subjects[0].id;
  return { backend, subjectId };
}

test('running timer auto-stops & saves after disconnect grace, capped at disconnected_at', async () => {
  const { backend, subjectId } = await setupBackend();
  try {
    const db = backend.controller.db;

    const startRes = await backend.dispatch('POST', '/timer/start', { subject_id: subjectId, mode: 'stopwatch' });
    assert.equal(startRes.status, 200);

    const now = Date.now();
    const startedAt = now - 25 * 60 * 1000;
    const disconnectedAt = now - (TIMER_DISCONNECT_GRACE_MS + 5_000);
    db.prepare(
      'UPDATE running_timer SET started_at = ?, last_heartbeat_at = ?, disconnected_at = NULL WHERE id = 1'
    ).run(startedAt, now);

    // Within grace window it stays alive (protects F5 reload)
    await backend.dispatch('POST', '/timer/disconnect');
    const stillAlive = await backend.dispatch('GET', '/timer');
    assert.equal(stillAlive.status, 200);
    assert.ok(stillAlive.data, 'Timer should stay alive during short F5 grace window');

    // Heartbeat cancels disconnect
    await backend.dispatch('POST', '/timer/heartbeat');
    const rowAfterHb = db.prepare('SELECT disconnected_at FROM running_timer WHERE id = 1').get() as {
      disconnected_at: number | null;
    };
    assert.equal(rowAfterHb.disconnected_at, null);

    // Past disconnect grace window -> auto-stopped & saved capped at disconnected_at
    db.prepare('UPDATE running_timer SET disconnected_at = ?, last_heartbeat_at = ? WHERE id = 1').run(
      disconnectedAt,
      disconnectedAt
    );
    const afterGet = await backend.dispatch('GET', '/timer');
    assert.equal(afterGet.status, 200);
    assert.equal(afterGet.data, null);

    const noticeRes = await backend.dispatch('GET', '/timer/notice');
    const notice = (noticeRes.data as { notice: { reason: string; totalSec: number } | null }).notice;
    assert.ok(notice);
    assert.equal(notice.reason, 'disconnect');
    assert.ok(notice.totalSec >= 1400 && notice.totalSec <= 1520);

    // Notice is cleared after read
    const noticeRes2 = await backend.dispatch('GET', '/timer/notice');
    assert.equal((noticeRes2.data as { notice: unknown }).notice, null);

    // No 3-minute grace state created for auto-stopped timer
    const graceRes = await backend.dispatch('GET', '/timer/grace');
    assert.equal(graceRes.data, null);
  } finally {
    backend.close();
  }
});

test('running timer auto-stops & saves on stale heartbeat (PC shutdown / lost connection)', async () => {
  const { backend, subjectId } = await setupBackend();
  try {
    const db = backend.controller.db;

    await backend.dispatch('POST', '/timer/start', { subject_id: subjectId, mode: 'stopwatch' });
    const now = Date.now();
    const lastHb = now - (TIMER_STALE_TIMEOUT_MS + 60_000);
    const startedAt = lastHb - 15 * 60 * 1000;
    db.prepare('UPDATE running_timer SET started_at = ?, last_heartbeat_at = ?, updated_at = ? WHERE id = 1').run(
      startedAt,
      lastHb,
      lastHb
    );

    const recon = reconcileRunningTimer(db, now);
    assert.equal(recon.autoStopped, true);
    assert.equal(recon.notice?.reason, 'stale');
    // Duration must be capped at lastHb (~15 min), NOT including the 3 minutes offline
    assert.ok((recon.notice?.totalSec ?? 0) >= 890 && (recon.notice?.totalSec ?? 0) <= 910);

    const sessions = db.prepare('SELECT duration_sec FROM study_sessions WHERE deleted_at IS NULL').all() as Array<{
      duration_sec: number;
    }>;
    assert.equal(sessions.length, 1);
    assert.ok(sessions[0].duration_sec >= 890 && sessions[0].duration_sec <= 910);
  } finally {
    backend.close();
  }
});

test('paused timer stays available on same day but auto-saves and disappears after day rollover', async () => {
  const { backend, subjectId } = await setupBackend();
  try {
    const db = backend.controller.db;

    await backend.dispatch('POST', '/timer/start', { subject_id: subjectId, mode: 'stopwatch' });
    await backend.dispatch('POST', '/timer/pause');

    // Closing the tab while paused does NOT set disconnected_at
    await backend.dispatch('POST', '/timer/disconnect');
    const rowAfterDisc = db.prepare('SELECT disconnected_at, paused_at FROM running_timer WHERE id = 1').get() as {
      disconnected_at: number | null;
      paused_at: number | null;
    };
    assert.equal(rowAfterDisc.disconnected_at, null);
    assert.ok(rowAfterDisc.paused_at !== null);

    // Move paused timer back 2 days (well past rolloverHour)
    const twoDaysAgo = Date.now() - 2 * 24 * 60 * 60 * 1000;
    const startedTwoDaysAgo = twoDaysAgo - 30 * 60 * 1000;
    db.prepare(
      'UPDATE running_timer SET started_at = ?, paused_at = ?, last_heartbeat_at = ?, updated_at = ? WHERE id = 1'
    ).run(startedTwoDaysAgo, twoDaysAgo, twoDaysAgo, twoDaysAgo);

    // Attempting to resume must fail cleanly with TIMER_EXPIRED and save the session
    const resumeRes = await backend.dispatch('POST', '/timer/resume');
    assert.equal(resumeRes.status, 409);
    const errData = resumeRes.data as { error: { code: string }; notice?: { reason: string; totalSec: number } };
    assert.equal(errData.error.code, 'TIMER_EXPIRED');
    assert.equal(errData.notice?.reason, 'paused_rollover');
    assert.ok((errData.notice?.totalSec ?? 0) >= 1790 && (errData.notice?.totalSec ?? 0) <= 1810);

    // running_timer is completely cleared
    const activeAfter = await backend.dispatch('GET', '/timer');
    assert.equal(activeAfter.data, null);

    // Session saved to study_sessions with exact paused duration
    const sessions = db.prepare('SELECT duration_sec FROM study_sessions WHERE deleted_at IS NULL').all() as Array<{
      duration_sec: number;
    }>;
    assert.equal(sessions.length, 1);
    assert.ok(sessions[0].duration_sec >= 1790 && sessions[0].duration_sec <= 1810);
  } finally {
    backend.close();
  }
});

test('logout stop saves running timer immediately with no grace period', async () => {
  const { backend, subjectId } = await setupBackend();
  try {
    const db = backend.controller.db;

    await backend.dispatch('POST', '/timer/start', { subject_id: subjectId, mode: 'stopwatch' });
    db.prepare('UPDATE running_timer SET started_at = ? WHERE id = 1').run(Date.now() - 10 * 60 * 1000);

    const stopRes = await backend.dispatch('POST', '/timer/stop', { reason: 'logout' });
    assert.equal(stopRes.status, 200);
    const data = stopRes.data as { discarded: boolean; continuousGrace: unknown; totalSec: number };
    assert.equal(data.discarded, false);
    assert.equal(data.continuousGrace, null);
    assert.ok(data.totalSec >= 590);

    const active = await backend.dispatch('GET', '/timer');
    assert.equal(active.data, null);
  } finally {
    backend.close();
  }
});

test('buildLiveStudyingPayload reconciles stale and rolled-over paused timers out of live list', async () => {
  const { backend, subjectId } = await setupBackend();
  try {
    const db = backend.controller.db;

    await backend.dispatch('POST', '/timer/start', { subject_id: subjectId, mode: 'stopwatch' });
    await backend.dispatch('POST', '/timer/pause');

    const yesterday = Date.now() - 2 * 24 * 60 * 60 * 1000;
    db.prepare('UPDATE running_timer SET started_at = ?, paused_at = ? WHERE id = 1').run(
      yesterday - 600_000,
      yesterday
    );

    const fakeAuthDb = {
      prepare: () => ({
        all: () => [
          {
            id: 1,
            username: 'ana',
            display_name: 'Ana',
            avatar_color: '#FF7A1F',
            avatar_url: null,
            db_key: 'main',
          },
        ],
        get: () => undefined,
        run: () => ({ changes: 0, lastInsertRowid: 0 }),
      }),
      exec: () => {},
      pragma: () => undefined,
      transaction: <T extends (...args: unknown[]) => unknown>(fn: T) => fn,
    };

    const live = await buildLiveStudyingPayload({
      authDb: fakeAuthDb,
      currentUserId: 1,
      getWorkspaceDbIfExists: () => db,
    });

    assert.equal(live.total_count, 0);
    assert.equal(live.paused_count, 0);
    assert.equal(live.active_count, 0);
  } finally {
    backend.close();
  }
});
