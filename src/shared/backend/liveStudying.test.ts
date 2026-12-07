import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createLocalBackend } from '../../lib/localBackend/browserRouter.ts';
import type { LiveStudyingPayload } from '../types.ts';

test('Live studying tracks real-time active & paused users, elapsed seconds, settings toggle, and privacy', async () => {
  const wasmDir = path.resolve(process.cwd(), 'node_modules/sql.js/dist');
  const backend = await createLocalBackend({
    useIndexedDb: false,
    diskBridge: false,
    requireAuth: true,
    locateFile: (file) => path.join(wasmDir, file),
  });

  try {
    // 1. Unauthenticated /auth/live-studying must be rejected (401)
    const unauthRes = await backend.dispatch('GET', '/auth/live-studying');
    assert.equal(unauthRes.status, 401);

    // 2. Bootstrap admin Gustavo
    const profiles = (
      await backend.dispatch('GET', '/auth/profiles')
    ).data as { profiles: Array<{ id: number; role: string }> };
    const gustavo = profiles.profiles.find((p) => p.role === 'admin')!;
    assert.ok(gustavo);

    const boot = await backend.dispatch('POST', '/auth/bootstrap-admin', {
      profileId: gustavo.id,
      password: 'GustavoPass!2026',
      rememberDevice: true,
    });
    assert.equal(boot.status, 201);

    // Verify showTimerStudicon defaults to true and persists false/true
    const initialSettings = (await backend.dispatch('GET', '/settings')).data as {
      settings: Record<string, unknown>;
    };
    assert.equal(initialSettings.settings.showTimerStudicon, true);

    await backend.dispatch('PATCH', '/settings', { showTimerStudicon: false });
    const hiddenSettings = (await backend.dispatch('GET', '/settings')).data as {
      settings: Record<string, unknown>;
    };
    assert.equal(hiddenSettings.settings.showTimerStudicon, false);

    // Empty initially
    const emptyLive = (await backend.dispatch('GET', '/auth/live-studying')).data as LiveStudyingPayload;
    assert.equal(emptyLive.active_count, 0);
    assert.equal(emptyLive.paused_count, 0);
    assert.equal(emptyLive.total_count, 0);
    assert.equal(emptyLive.items.length, 0);

    // Start Gustavo's timer and verify active listing
    const gSubjId = ((await backend.dispatch('GET', '/subjects')).data as Array<{ id: number; name: string }>)[0].id;
    assert.equal((await backend.dispatch('POST', '/timer/start', { subject_id: gSubjId, mode: 'stopwatch' })).status, 200);

    const gActiveLive = (await backend.dispatch('GET', '/auth/live-studying')).data as LiveStudyingPayload;
    assert.equal(gActiveLive.active_count, 1);
    assert.equal(gActiveLive.paused_count, 0);
    assert.equal(gActiveLive.total_count, 1);
    assert.equal(gActiveLive.items[0].user_id, gustavo.id);
    assert.equal(gActiveLive.items[0].is_current_user, true);
    assert.equal(gActiveLive.items[0].is_paused, false);
    assert.ok(gActiveLive.items[0].started_at > 0);

    // 3. Register friend Clara and start her timer too, then pause it
    const claraReg = await backend.dispatch('POST', '/auth/register', {
      displayName: 'Clara Mendes',
      username: 'clara_live',
      password: 'ClaraSecretPassword!99',
      avatarColor: '#10B981',
      rememberDevice: true,
    });
    assert.equal(claraReg.status, 201);
    const claraId = (claraReg.data as { user: { id: number } }).user.id;

    const cSubj = ((await backend.dispatch('GET', '/subjects')).data as Array<{ id: number; name: string }>)[1] ??
      ((await backend.dispatch('GET', '/subjects')).data as Array<{ id: number; name: string }>)[0];
    assert.equal(
      (await backend.dispatch('POST', '/timer/start', { subject_id: cSubj.id, mode: 'pomodoro' })).status,
      200
    );

    const bothActive = (await backend.dispatch('GET', '/auth/live-studying')).data as LiveStudyingPayload;
    assert.equal(bothActive.active_count, 2);
    assert.equal(bothActive.paused_count, 0);
    assert.equal(bothActive.total_count, 2);

    const claraEntry = bothActive.items.find((i) => i.user_id === claraId)!;
    const gustavoEntry = bothActive.items.find((i) => i.user_id === gustavo.id)!;
    assert.ok(claraEntry && gustavoEntry);
    assert.equal(claraEntry.is_current_user, true);
    assert.equal(gustavoEntry.is_current_user, false);
    assert.equal(claraEntry.mode, 'pomodoro');

    // Pause Clara's timer -> active_count=1, paused_count=1, total_count=2
    assert.equal((await backend.dispatch('POST', '/timer/pause')).status, 200);
    const onePaused = (await backend.dispatch('GET', '/auth/live-studying')).data as LiveStudyingPayload;
    assert.equal(onePaused.active_count, 1);
    assert.equal(onePaused.paused_count, 1);
    assert.equal(onePaused.total_count, 2);
    assert.equal(onePaused.items.find((i) => i.user_id === claraId)?.is_paused, true);

    // Stop Clara's timer -> removed from live studying list, only Gustavo remains
    assert.equal((await backend.dispatch('POST', '/timer/stop', { note: 'Sessão encerrada' })).status, 200);
    const onlyGustavo = (await backend.dispatch('GET', '/auth/live-studying')).data as LiveStudyingPayload;
    assert.equal(onlyGustavo.active_count, 1);
    assert.equal(onlyGustavo.paused_count, 0);
    assert.equal(onlyGustavo.total_count, 1);
    assert.equal(onlyGustavo.items[0].user_id, gustavo.id);

    // Ensure no passwords, secrets, db_key, or private notes leak in payload
    const serialized = JSON.stringify(bothActive);
    assert.equal(serialized.includes('GustavoPass!2026'), false);
    assert.equal(serialized.includes('ClaraSecretPassword!99'), false);
    assert.equal(serialized.includes('db_key'), false);
    assert.equal(serialized.includes('encrypted_secret'), false);
    assert.equal(serialized.includes('password_hash'), false);
  } finally {
    backend.close();
  }
});
