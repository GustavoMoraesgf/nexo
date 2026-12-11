import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { createLocalBackend } from '../../lib/localBackend/browserRouter.ts';
import { initAuthDatabase, initDatabase } from '../../../server/db/schema.ts';
import { ensureInitialData } from '../../../server/db/seed.ts';
import { createApiRouter } from '../../../server/routes/api.ts';

test('Multi-user auth, admin secrets, session revocation, and workspace isolation (sql.js local backend)', async () => {
  const wasmDir = path.resolve(process.cwd(), 'node_modules/sql.js/dist');
  const backend = await createLocalBackend({
    useIndexedDb: false,
    diskBridge: false,
    requireAuth: true,
    locateFile: (file) => path.join(wasmDir, file),
  });

  try {
    // 1. Unauthenticated domain calls must return 401
    const unauthTasks = await backend.dispatch('GET', '/tasks');
    assert.equal(unauthTasks.status, 401);

    const unauthSettings = await backend.dispatch('GET', '/settings');
    assert.equal(unauthSettings.status, 401);

    // 2. Public profile status NEVER exposes registered profiles, only needsAdminSetup flag
    const profilesRes = await backend.dispatch('GET', '/auth/profiles');
    assert.equal(profilesRes.status, 200);
    const profilesPayload = profilesRes.data as {
      profiles: Array<{ id: number; username: string; display_name: string; role: string; needs_setup: boolean }>;
      needsAdminSetup?: boolean;
      session: { authenticated: boolean };
    };
    assert.equal(profilesPayload.session.authenticated, false);
    assert.equal(profilesPayload.profiles.length, 0);
    assert.equal(profilesPayload.needsAdminSetup, true);
    assert.equal(JSON.stringify(profilesPayload).includes('Gustavo'), false);

    // 3. Bootstrap admin password (one-time, without exposing profileId)
    const bootstrapRes = await backend.dispatch(
      'POST',
      '/auth/bootstrap-admin',
      { password: 'AdminPass!2026', rememberDevice: true },
      {
        'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/134.0.0.0 Safari/537.36',
        'x-forwarded-for': '198.51.100.10',
      }
    );
    assert.equal(bootstrapRes.status, 201);
    const bootData = bootstrapRes.data as {
      authenticated: boolean;
      user: { id: number; username: string; role: string; db_key: string };
      currentSession: { ip_address: string; device_label: string; remember_device: number };
    };
    const gustavo = bootData.user;
    assert.equal(bootData.authenticated, true);
    assert.equal(gustavo.role, 'admin');
    assert.equal(gustavo.db_key, 'main');
    assert.equal(bootData.currentSession.ip_address, '198.51.100.10');
    assert.equal(bootData.currentSession.device_label, 'Chrome · Windows');
    assert.equal(bootData.currentSession.remember_device, 1);

    // After setup, needsAdminSetup becomes false
    const profilesAfterBoot = (await backend.dispatch('GET', '/auth/profiles')).data as {
      profiles: unknown[];
      needsAdminSetup?: boolean;
    };
    assert.equal(profilesAfterBoot.profiles.length, 0);
    assert.equal(profilesAfterBoot.needsAdminSetup, false);

    // Second bootstrap attempt must fail with 409
    const secondBoot = await backend.dispatch('POST', '/auth/bootstrap-admin', {
      profileId: gustavo.id,
      password: 'OtherPassword',
      rememberDevice: false,
    });
    assert.equal(secondBoot.status, 409);

    // 4. Create task in Gustavo's workspace
    const subjRes = await backend.dispatch('GET', '/subjects');
    assert.equal(subjRes.status, 200);
    const subjId = (subjRes.data as Array<{ id: number }>)[0].id;
    const today = new Date().toISOString().slice(0, 10);

    const gTaskRes = await backend.dispatch('POST', '/tasks', {
      subject_id: subjId,
      title: 'Lista privada do Gustavo',
      date: today,
      duration_min: 50,
    });
    assert.equal(gTaskRes.status, 201);

    // 5. Logout revokes session
    const logoutRes = await backend.dispatch('POST', '/auth/logout', {});
    assert.equal(logoutRes.status, 200);
    const afterLogoutTasks = await backend.dispatch('GET', '/tasks');
    assert.equal(afterLogoutTasks.status, 401);

    // 6. Self-service registration creates a non-admin isolated user
    const regRes = await backend.dispatch(
      'POST',
      '/auth/register',
      {
        displayName: 'Maria Clara',
        username: 'maria.clara',
        password: 'MariaSecret#99',
        rememberDevice: true,
      },
      {
        'user-agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari/604.1',
        'x-forwarded-for': '203.0.113.77',
      }
    );
    assert.equal(regRes.status, 201);
    const mariaData = regRes.data as {
      user: { id: number; role: string; db_key: string; display_name: string };
      currentSession: { ip_address: string; device_label: string };
    };
    assert.equal(mariaData.user.role, 'user');
    assert.notEqual(mariaData.user.db_key, 'main');
    assert.equal(mariaData.currentSession.ip_address, '203.0.113.77');
    assert.equal(mariaData.currentSession.device_label, 'Safari · iPhone');

    // Maria's workspace has her own name and NONE of Gustavo's tasks
    const mariaSettings = await backend.dispatch('GET', '/settings');
    assert.equal(mariaSettings.status, 200);
    assert.equal((mariaSettings.data as { settings: { studentName: string } }).settings.studentName, 'Maria Clara');

    const mariaTasks = await backend.dispatch('GET', `/tasks?date=${today}`);
    assert.equal(mariaTasks.status, 200);
    const mariaTasksList = (mariaTasks.data as { tasks: Array<{ title: string }> }).tasks;
    assert.equal(mariaTasksList.some((t) => t.title === 'Lista privada do Gustavo'), false);

    // Create a task in Maria's workspace
    const mariaSubjId = ((await backend.dispatch('GET', '/subjects')).data as Array<{ id: number }>)[0].id;
    const mTaskRes = await backend.dispatch('POST', '/tasks', {
      subject_id: mariaSubjId,
      title: 'Redação isolada da Maria',
      date: today,
      duration_min: 40,
    });
    assert.equal(mTaskRes.status, 201);

    // Normal user must get 403 on all /admin/* endpoints (including feedbacks)
    assert.equal((await backend.dispatch('GET', '/admin/users')).status, 403);
    assert.equal((await backend.dispatch('GET', `/admin/users/${mariaData.user.id}/secret`)).status, 403);
    assert.equal((await backend.dispatch('GET', '/admin/feedbacks')).status, 403);

    // Maria submits a feedback
    const mariaFbRes = await backend.dispatch('POST', '/auth/feedbacks', {
      category: 'novo_recurso',
      title: 'Modo escuro no cronograma impresso',
      message: 'Seria ótimo poder escolher tema claro ou escuro antes de gerar o PDF.',
      pageContext: 'Cronograma Semanal',
      rating: 5,
    });
    assert.equal(mariaFbRes.status, 201);
    const mariaFbId = (mariaFbRes.data as { feedback: { id: number } }).feedback.id;

    // Non-admin still cannot update or delete feedback via admin routes
    assert.equal(
      (await backend.dispatch('PATCH', `/admin/feedbacks/${mariaFbId}`, { status: 'planejado' })).status,
      403
    );
    assert.equal((await backend.dispatch('DELETE', `/admin/feedbacks/${mariaFbId}`)).status, 403);

    // Second regular user Joao registers, submits his own feedback, and CANNOT see Maria's feedback
    const joaoReg = await backend.dispatch('POST', '/auth/register', {
      displayName: 'João Pedro',
      username: 'joao.pedro',
      password: 'JoaoPassword!22',
      rememberDevice: false,
    });
    assert.equal(joaoReg.status, 201);
    const joaoFbRes = await backend.dispatch('POST', '/auth/feedbacks', {
      category: 'bug',
      title: 'Filtro de simulados',
      message: 'Ao trocar de aba o filtro voltou para todos.',
    });
    assert.equal(joaoFbRes.status, 201);
    const joaoFbId = (joaoFbRes.data as { feedback: { id: number } }).feedback.id;

    const joaoMine = (await backend.dispatch('GET', '/auth/feedbacks/mine')).data as {
      feedbacks: Array<{ id: number; title: string }>;
    };
    assert.equal(joaoMine.feedbacks.length, 1);
    assert.equal(joaoMine.feedbacks[0].id, joaoFbId);
    assert.equal(joaoMine.feedbacks.some((f) => f.id === mariaFbId), false);
    assert.equal((await backend.dispatch('GET', '/admin/feedbacks')).status, 403);

    // Unauthenticated /auth/feedbacks/mine & /auth/profiles check
    await backend.dispatch('POST', '/auth/logout', {});
    assert.equal((await backend.dispatch('GET', '/auth/feedbacks/mine')).status, 401);
    const unauthCheck = (await backend.dispatch('GET', '/auth/profiles')).data as { profiles: unknown[] };
    assert.equal(unauthCheck.profiles.length, 0);

    // 7. Log back in as Gustavo (admin) using standard username + password
    const gLogin = await backend.dispatch('POST', '/auth/login', {
      username: `@${gustavo.username}`,
      password: 'AdminPass!2026',
      rememberDevice: true,
    });
    assert.equal(gLogin.status, 200);

    // Gustavo's workspace still has his task and NONE of Maria's tasks
    const gTasksAfter = ((await backend.dispatch('GET', `/tasks?date=${today}`)).data as { tasks: Array<{ title: string }> }).tasks;
    assert.equal(gTasksAfter.some((t) => t.title === 'Lista privada do Gustavo'), true);
    assert.equal(gTasksAfter.some((t) => t.title === 'Redação isolada da Maria'), false);

    // 8. Admin console: inspect users, stats, reveal Maria's password, protect admin secret, reset password, delete user
    const adminList = await backend.dispatch('GET', '/admin/users');
    assert.equal(adminList.status, 200);
    const adminUsers = (adminList.data as { users: Array<{ id: number; username: string; stats: { tasksCount: number }; sessions: Array<{ id: number; ip_address: string }> }> }).users;
    const mariaAdminRow = adminUsers.find((u) => u.id === mariaData.user.id);
    assert.ok(mariaAdminRow);
    assert.equal(mariaAdminRow.stats.tasksCount, 1);

    // Admin sees ALL feedbacks across users AND unread new_feedback notifications, can triage, multi-comment, & delete
    const adminNotifsBefore = (await backend.dispatch('GET', '/auth/feedbacks/notifications')).data as {
      unreadCount: number;
      unreadAdminCount: number;
      notifications: Array<{ id: number; feedback_id: number; event_type: string; read_at: number | null }>;
    };
    assert.equal(adminNotifsBefore.unreadCount, 2);
    assert.equal(adminNotifsBefore.unreadAdminCount, 2);
    assert.ok(adminNotifsBefore.notifications.some((n) => n.feedback_id === mariaFbId && n.event_type === 'new_feedback'));
    assert.ok(adminNotifsBefore.notifications.some((n) => n.feedback_id === joaoFbId && n.event_type === 'new_feedback'));

    const adminFbRes = await backend.dispatch('GET', '/admin/feedbacks');
    assert.equal(adminFbRes.status, 200);
    const adminFbData = adminFbRes.data as {
      feedbacks: Array<{
        id: number;
        username: string;
        status: string;
        admin_reply: string | null;
        unread_notifications_count: number;
      }>;
      summary: { total: number; newCount: number; unreadNotificationsCount?: number };
    };
    assert.equal(adminFbData.summary.total, 2);
    assert.equal(adminFbData.summary.newCount, 2);
    assert.equal(adminFbData.summary.unreadNotificationsCount, 2);
    assert.ok(adminFbData.feedbacks.some((f) => f.id === mariaFbId && f.username === 'maria.clara'));
    assert.ok(adminFbData.feedbacks.some((f) => f.id === joaoFbId && f.username === 'joao.pedro'));

    // Admin marks notifications read for Maria's feedback
    const adminMarkReadRes = await backend.dispatch('POST', '/auth/feedbacks/notifications/read', {
      feedbackId: mariaFbId,
      scope: 'admin',
    });
    assert.equal(adminMarkReadRes.status, 200);
    assert.equal((adminMarkReadRes.data as { unreadAdminCount: number }).unreadAdminCount, 1);

    // Admin changes status (em_analise -> planejado -> implementado) and adds 2 consecutive comments
    const statusAnalysisRes = await backend.dispatch('PATCH', `/admin/feedbacks/${mariaFbId}`, {
      status: 'em_analise',
    });
    assert.equal(statusAnalysisRes.status, 200);

    const firstCommentRes = await backend.dispatch('POST', `/admin/feedbacks/${mariaFbId}/comments`, {
      body: 'Não, beleza, vamos adicionar ao site',
      status: 'planejado',
    });
    assert.equal(firstCommentRes.status, 201);

    const secondCommentRes = await backend.dispatch('POST', `/admin/feedbacks/${mariaFbId}/comments`, {
      body: 'Adicionado ao site',
      status: 'implementado',
    });
    assert.equal(secondCommentRes.status, 201);
    const secondPayload = secondCommentRes.data as {
      comment: { id: number; body: string };
      feedback: { status: string; admin_reply: string | null; comments: Array<{ id: number; body: string; author_role: string }> };
    };
    assert.equal(secondPayload.feedback.status, 'implementado');
    assert.equal(secondPayload.feedback.admin_reply, 'Adicionado ao site');
    assert.equal(secondPayload.feedback.comments.length, 2);
    assert.equal(secondPayload.feedback.comments[0].body, 'Não, beleza, vamos adicionar ao site');
    assert.equal(secondPayload.feedback.comments[1].body, 'Adicionado ao site');

    // Legacy PATCH status transition back to planejado keeps comment thread intact
    const replyRes = await backend.dispatch('PATCH', `/admin/feedbacks/${mariaFbId}`, {
      status: 'planejado',
    });
    assert.equal(replyRes.status, 200);

    assert.equal((await backend.dispatch('DELETE', `/admin/feedbacks/${joaoFbId}`)).status, 200);
    const adminFbAfterDelete = (await backend.dispatch('GET', '/admin/feedbacks')).data as {
      summary: { total: number; plannedCount: number };
    };
    assert.equal(adminFbAfterDelete.summary.total, 1);
    assert.equal(adminFbAfterDelete.summary.plannedCount, 1);

    const revealMaria = await backend.dispatch('GET', `/admin/users/${mariaData.user.id}/secret`);
    assert.equal(revealMaria.status, 200);
    assert.equal((revealMaria.data as { password: string }).password, 'MariaSecret#99');

    // Admin's own password must NEVER be recoverable
    const revealAdmin = await backend.dispatch('GET', `/admin/users/${gustavo.id}/secret`);
    assert.equal(revealAdmin.status, 403);

    // Admin resets Maria's password
    const resetMaria = await backend.dispatch('PATCH', `/admin/users/${mariaData.user.id}/password`, {
      password: 'NovaSenhaMaria!22',
    });
    assert.equal(resetMaria.status, 200);
    const revealMariaAfter = await backend.dispatch('GET', `/admin/users/${mariaData.user.id}/secret`);
    assert.equal(revealMariaAfter.status, 200);
    assert.equal((revealMariaAfter.data as { password: string }).password, 'NovaSenhaMaria!22');

    // Verify Joao CANNOT comment on Maria's feedback (403)
    await backend.dispatch('POST', '/auth/logout', {});
    assert.equal(
      (
        await backend.dispatch('POST', '/auth/login', {
          username: 'joao.pedro',
          password: 'JoaoPassword!22',
          rememberDevice: false,
        })
      ).status,
      200
    );
    const joaoCrossComment = await backend.dispatch('POST', `/auth/feedbacks/${mariaFbId}/comments`, {
      body: 'Tentativa indevida',
    });
    assert.equal(joaoCrossComment.status, 403);

    // Verify Maria sees multi-comment thread + status_changed & admin_comment notifications when logging back in
    await backend.dispatch('POST', '/auth/logout', {});
    assert.equal(
      (
        await backend.dispatch('POST', '/auth/login', {
          username: 'maria.clara',
          password: 'NovaSenhaMaria!22',
          rememberDevice: false,
        })
      ).status,
      200
    );
    const mariaNotifs = (await backend.dispatch('GET', '/auth/feedbacks/notifications')).data as {
      unreadCount: number;
      unreadUserCount: number;
      notifications: Array<{ event_type: string; from_status: string | null; to_status: string | null; preview_text: string | null }>;
    };
    assert.ok(mariaNotifs.unreadUserCount >= 5);
    assert.ok(mariaNotifs.notifications.some((n) => n.event_type === 'admin_comment' && n.preview_text === 'Adicionado ao site'));
    assert.ok(mariaNotifs.notifications.some((n) => n.event_type === 'status_changed' && n.to_status === 'em_analise'));
    assert.ok(mariaNotifs.notifications.some((n) => n.event_type === 'status_changed' && n.to_status === 'implementado'));

    const mariaMineAfter = (await backend.dispatch('GET', '/auth/feedbacks/mine')).data as {
      feedbacks: Array<{
        id: number;
        status: string;
        admin_reply: string | null;
        unread_notifications_count: number;
        comments: Array<{ body: string; author_role: string }>;
      }>;
    };
    assert.equal(mariaMineAfter.feedbacks.length, 1);
    assert.equal(mariaMineAfter.feedbacks[0].status, 'planejado');
    assert.equal(mariaMineAfter.feedbacks[0].admin_reply, 'Adicionado ao site');
    assert.equal(mariaMineAfter.feedbacks[0].comments.length, 2);
    assert.ok(mariaMineAfter.feedbacks[0].unread_notifications_count >= 5);

    // Maria marks her notifications read & sends a follow-up comment that notifies Admin
    const mariaMarkRead = await backend.dispatch('POST', '/auth/feedbacks/notifications/read', {
      scope: 'user',
    });
    assert.equal((mariaMarkRead.data as { unreadUserCount: number }).unreadUserCount, 0);

    const mariaFollowUp = await backend.dispatch('POST', `/auth/feedbacks/${mariaFbId}/comments`, {
      body: 'Muito obrigada, testei aqui e ficou ótimo!',
    });
    assert.equal(mariaFollowUp.status, 201);

    // Re-login as admin and verify user_comment notification + deleting second admin comment rolls back admin_reply
    await backend.dispatch('POST', '/auth/login', {
      username: gustavo.username,
      password: 'AdminPass!2026',
      rememberDevice: true,
    });
    const adminNotifsAfterUserReply = (await backend.dispatch('GET', '/auth/feedbacks/notifications')).data as {
      unreadAdminCount: number;
      notifications: Array<{ event_type: string; feedback_id: number; preview_text: string | null }>;
    };
    assert.equal(adminNotifsAfterUserReply.unreadAdminCount, 1);
    assert.ok(
      adminNotifsAfterUserReply.notifications.some(
        (n) => n.feedback_id === mariaFbId && n.event_type === 'user_comment'
      )
    );

    const delCommentRes = await backend.dispatch(
      'DELETE',
      `/admin/feedbacks/${mariaFbId}/comments/${secondPayload.comment.id}`
    );
    assert.equal(delCommentRes.status, 200);
    assert.equal(
      (delCommentRes.data as { feedback: { admin_reply: string | null; comments: unknown[] } }).feedback.admin_reply,
      'Não, beleza, vamos adicionar ao site'
    );
    assert.equal(
      (delCommentRes.data as { feedback: { comments: unknown[] } }).feedback.comments.length,
      2
    );

    // Admin creates and removes a third user
    const createUserRes = await backend.dispatch('POST', '/admin/users', {
      displayName: 'Lucas Teste',
      password: 'LucasPassword1',
      role: 'user',
    });
    assert.equal(createUserRes.status, 201);
    const lucasId = (createUserRes.data as { id: number }).id;

    // Self-delete and self-demote blocked
    assert.equal((await backend.dispatch('DELETE', `/admin/users/${gustavo.id}`)).status, 400);
    assert.equal((await backend.dispatch('PATCH', `/admin/users/${gustavo.id}`, { role: 'user' })).status, 400);

    // 9. Admin stealth ghost login into Maria's account (must leave Maria's sessions/IP/visits untouched)
    const mariaBeforeSnapshot = (
      (await backend.dispatch('GET', '/admin/users')).data as {
        users: Array<{
          id: number;
          last_ip: string | null;
          last_login_at: number | null;
          access_count?: number;
          sessions: unknown[];
        }>;
      }
    ).users.find((u) => u.id === mariaData.user.id)!;
    assert.ok(mariaBeforeSnapshot);

    const ghostEnterRes = await backend.dispatch(
      'POST',
      `/admin/users/${mariaData.user.id}/impersonate`,
      {},
      { 'x-forwarded-for': '198.51.100.250', 'user-agent': 'Mozilla/5.0 Chrome/136.0.0.0' }
    );
    assert.equal(ghostEnterRes.status, 200);
    const ghostPayload = ghostEnterRes.data as {
      isGhost?: boolean;
      user: { id: number; db_key: string; role: string };
    };
    assert.equal(ghostPayload.isGhost, true);
    assert.equal(ghostPayload.user.id, mariaData.user.id);
    assert.equal(ghostPayload.user.role, 'user');

    // Inside ghost session: sees Maria's workspace and can NOT hit /admin/users
    const ghostTasksRes = await backend.dispatch('GET', `/tasks?date=${today}`);
    assert.equal(ghostTasksRes.status, 200);
    const ghostTasksList = (ghostTasksRes.data as { tasks: Array<{ title: string }> }).tasks;
    assert.equal(ghostTasksList.some((t) => t.title === 'Redação isolada da Maria'), true);
    assert.equal(ghostTasksList.some((t) => t.title === 'Lista privada do Gustavo'), false);
    assert.equal((await backend.dispatch('GET', '/admin/users')).status, 403);

    // Presence ping in ghost mode must NOT modify Maria's telemetry or sessions
    const ghostPing = await backend.dispatch(
      'POST',
      '/auth/presence/ping',
      { isVisit: true },
      { 'x-forwarded-for': '198.51.100.250' }
    );
    assert.equal(ghostPing.status, 200);
    assert.equal((ghostPing.data as { ghost?: boolean }).ghost, true);

    const mariaSessionsDuringGhost = (await backend.dispatch('GET', '/auth/sessions')).data as {
      sessions: Array<{ ip_address: string; device_label: string }>;
    };
    assert.equal(mariaSessionsDuringGhost.sessions.some((s) => s.ip_address === '198.51.100.250' || s.ip_address === 'ghost'), false);

    // Exit ghost mode -> restores Gustavo admin session
    const exitGhostRes = await backend.dispatch('POST', '/auth/exit-ghost', {});
    assert.equal(exitGhostRes.status, 200);
    const exitPayload = exitGhostRes.data as { isGhost?: boolean; user: { id: number; role: string } };
    assert.equal(exitPayload.isGhost, false);
    assert.equal(exitPayload.user.id, gustavo.id);
    assert.equal(exitPayload.user.role, 'admin');

    // Verify Maria's IP, login timestamp, access_count, and sessions remained completely unchanged
    const mariaAfterSnapshot = (
      (await backend.dispatch('GET', '/admin/users')).data as {
        users: Array<{
          id: number;
          last_ip: string | null;
          last_login_at: number | null;
          access_count?: number;
          sessions: unknown[];
        }>;
      }
    ).users.find((u) => u.id === mariaData.user.id)!;
    assert.equal(mariaAfterSnapshot.last_ip, mariaBeforeSnapshot.last_ip);
    assert.equal(mariaAfterSnapshot.last_login_at, mariaBeforeSnapshot.last_login_at);
    assert.equal(mariaAfterSnapshot.access_count, mariaBeforeSnapshot.access_count);
    assert.equal(mariaAfterSnapshot.sessions.length, mariaBeforeSnapshot.sessions.length);

    // Delete Lucas and verify via /admin/users
    assert.equal((await backend.dispatch('DELETE', `/admin/users/${lucasId}`)).status, 200);
    const adminUsersAfterDelete = (await backend.dispatch('GET', '/admin/users')).data as {
      users: Array<{ id: number }>;
    };
    assert.equal(adminUsersAfterDelete.users.some((u) => u.id === lucasId), false);
  } finally {
    backend.close();
  }
});

test('Node Express router persists HttpOnly IP/device sessions and isolates SQLite databases on disk', async () => {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'nexo-auth-node-'));
  const { db, paths } = initDatabase(tempRoot);
  ensureInitialData(db, paths.defaultBackupDir);
  const authDb = initAuthDatabase(paths);
  const apiRouter = createApiRouter(db, paths, authDb);

  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json());
  app.use('/api', apiRouter);

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  const baseUrl = `http://127.0.0.1:${addr.port}/api`;

  let cookieJar = '';

  const callApi = async (
    method: string,
    route: string,
    body?: unknown,
    extraHeaders: Record<string, string> = {}
  ) => {
    const headers: Record<string, string> = {
      'X-Requested-With': 'Nexo',
      'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/135.0.0.0 Safari/537.36',
      'X-Forwarded-For': '203.0.113.42',
      ...extraHeaders,
    };
    if (cookieJar && !headers.Cookie) headers.Cookie = cookieJar;
    if (body !== undefined) headers['Content-Type'] = 'application/json';

    const res = await fetch(`${baseUrl}${route}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });

    const setCookie = res.headers.get('set-cookie');
    if (setCookie) {
      const pair = setCookie.split(';')[0];
      if (pair.startsWith('nexo_session=')) {
        const val = pair.slice('nexo_session='.length);
        cookieJar = val ? pair : '';
      }
    }

    const json = await res.json().catch(() => null);
    return { status: res.status, data: json, setCookie };
  };

  try {
    // Unauthenticated API returns 401
    assert.equal((await callApi('GET', '/tasks')).status, 401);

    // Bootstrap Gustavo on Node server without profile enumeration
    const publicAuth = (await callApi('GET', '/auth/profiles')).data as {
      profiles: unknown[];
      needsAdminSetup?: boolean;
    };
    assert.equal(publicAuth.profiles.length, 0);
    assert.equal(publicAuth.needsAdminSetup, true);
    const boot = await callApi('POST', '/auth/bootstrap-admin', {
      password: 'NodeAdminPassword#1',
      rememberDevice: true,
    });
    assert.equal(boot.status, 201);
    const gustavoUsername = (boot.data as { user: { username: string } }).user.username;
    assert.ok(boot.setCookie?.includes('HttpOnly'));
    assert.ok(cookieJar.startsWith('nexo_session='));

    // Cross-origin CSRF guard blocks untrusted Origin POST carrying session cookie without X-Requested-With
    const csrfBlocked = await fetch(`${baseUrl}/tasks`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: cookieJar,
        Origin: 'https://evil.example',
      },
      body: JSON.stringify({ title: 'CSRF test', date: '2026-06-15', duration_min: 10 }),
    });
    assert.equal(csrfBlocked.status, 403);

    // Cookie persists session and records proxy IP & Chrome · macOS
    const meRes = await callApi('GET', '/auth/me');
    assert.equal(meRes.status, 200);
    const meData = meRes.data as {
      authenticated: boolean;
      clientIp: string;
      clientDevice: string;
      currentSession: { id: number; ip_address: string; device_label: string };
    };
    assert.equal(meData.authenticated, true);
    assert.equal(meData.clientIp, '203.0.113.42');
    assert.equal(meData.clientDevice, 'Chrome · macOS');

    // Create task for Gustavo (in main data/enem.db)
    const gSubjId = ((await callApi('GET', '/subjects')).data as Array<{ id: number }>)[0].id;
    await callApi('POST', '/tasks', {
      subject_id: gSubjId,
      title: 'Tarefa Node Gustavo',
      date: '2026-06-15',
      duration_min: 30,
    });

    // Logout clears cookie & revokes DB session
    const savedCookieBeforeLogout = cookieJar;
    await callApi('POST', '/auth/logout', {});
    assert.equal(cookieJar, '');
    const staleCookieAttempt = await callApi('GET', '/tasks', undefined, { Cookie: savedCookieBeforeLogout });
    assert.equal(staleCookieAttempt.status, 401);

    // Register Bia -> creates separate sqlite DB on disk under data/users/<db_key>/enem.db
    const biaReg = await callApi('POST', '/auth/register', {
      displayName: 'Bia Oliveira',
      password: 'BiaPassword!88',
      rememberDevice: true,
    });
    assert.equal(biaReg.status, 201);
    const biaDbKey = (biaReg.data as { user: { db_key: string } }).user.db_key;
    assert.ok(fs.existsSync(path.join(paths.dataDir, 'users', biaDbKey, 'enem.db')));

    const biaTasks = ((await callApi('GET', '/tasks')).data as { tasks: Array<{ title: string }> }).tasks;
    assert.equal(biaTasks.some((t) => t.title === 'Tarefa Node Gustavo'), false);

    // Login back as Gustavo by username and verify admin can inspect Bia's stats & decrypt password
    await callApi('POST', '/auth/logout', {});
    const gLogin = await callApi('POST', '/auth/login', {
      username: gustavoUsername,
      password: 'NodeAdminPassword#1',
      rememberDevice: true,
    });
    assert.equal(gLogin.status, 200);

    const biaId = (biaReg.data as { user: { id: number } }).user.id;
    const secretRes = await callApi('GET', `/admin/users/${biaId}/secret`);
    assert.equal(secretRes.status, 200);
    assert.equal((secretRes.data as { password: string }).password, 'BiaPassword!88');

    // Verify ENEM 2027 cycle and D-Days dates (2027-11-07 and 2027-11-14)
    const settingsRes = await callApi('GET', '/settings');
    assert.equal(settingsRes.status, 200);
    const activeCycle = ((settingsRes.data as { cycles: Array<{ name: string; enem_day1: string; enem_day2: string }> }).cycles || [])[0];
    assert.equal(activeCycle.name, 'ENEM 2027');
    assert.equal(activeCycle.enem_day1, '2027-11-07');
    assert.equal(activeCycle.enem_day2, '2027-11-14');

    const ddaysRes = await callApi('GET', '/ddays');
    assert.equal(ddaysRes.status, 200);
    const ddays = ddaysRes.data as Array<{ title: string; date: string }>;
    assert.equal(ddays.find((d) => d.title.includes('1º dia'))?.date, '2027-11-07');
    assert.equal(ddays.find((d) => d.title.includes('2º dia'))?.date, '2027-11-14');

    // Upload profile photo on Gustavo and verify propagation in ranking + rejection of invalid non-image URL
    const sampleDataUrl = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    const invalidAvatarRes = await callApi('PATCH', '/auth/me', {
      avatarUrl: 'https://evil.example/avatar.png',
    });
    assert.equal(invalidAvatarRes.status, 400);

    const avatarPatchRes = await callApi('PATCH', '/auth/me', {
      avatarUrl: sampleDataUrl,
    });
    assert.equal(avatarPatchRes.status, 200);
    assert.equal((avatarPatchRes.data as { user: { avatar_url: string | null } }).user.avatar_url, sampleDataUrl);

    // Presence ping as desktop + mobile (via Bia) and verify Admin gets onlineNow & topVisitors
    const deskPing = await callApi('POST', '/auth/presence/ping', { isVisit: true });
    assert.equal(deskPing.status, 200);
    assert.equal((deskPing.data as { deviceType: string }).deviceType, 'desktop');

    // Login as Bia with mobile User-Agent, verify non-admin cannot read /admin/users, and send mobile ping
    await callApi('POST', '/auth/logout', {});
    const mobileHeaders = {
      'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1',
    };
    await callApi(
      'POST',
      '/auth/login',
      { username: 'bia.oliveira', password: 'BiaPassword!88', rememberDevice: true },
      mobileHeaders
    );
    // Register Bia -> has_seen_onboarding starts false until POST /auth/onboarding/seen
    const biaMeBefore = await callApi('GET', '/auth/me', undefined, mobileHeaders);
    assert.equal(
      (biaMeBefore.data as { user: { has_seen_onboarding?: boolean } }).user.has_seen_onboarding,
      false
    );
    const onboardingSeenRes = await callApi('POST', '/auth/onboarding/seen', {}, mobileHeaders);
    assert.equal(onboardingSeenRes.status, 200);
    assert.equal(
      (onboardingSeenRes.data as { user: { has_seen_onboarding?: boolean } }).user.has_seen_onboarding,
      true
    );

    const mobPing = await callApi(
      'POST',
      '/auth/presence/ping',
      { isVisit: true },
      mobileHeaders
    );
    assert.equal(mobPing.status, 200);
    assert.equal((mobPing.data as { deviceType: string }).deviceType, 'mobile');

    // Backdate Bia's session last_seen_at by 60s and send a non-visit heartbeat to verify server site-time accumulation
    authDb
      .prepare("UPDATE auth_sessions SET last_seen_at = ? WHERE user_id = (SELECT id FROM users WHERE username = 'bia.oliveira')")
      .run(Date.now() - 60_000);
    const heartbeatPing = await callApi(
      'POST',
      '/auth/presence/ping',
      { isVisit: false },
      mobileHeaders
    );
    assert.equal(heartbeatPing.status, 200);

    const updatesRes = await callApi('GET', '/auth/updates', undefined, mobileHeaders);
    assert.equal(updatesRes.status, 200);
    const updatesList = (updatesRes.data as { updates: Array<{ slug: string; title: string; summary: string }> }).updates;
    const decUpdate = updatesList.find((u) => u.slug === '2026-12-fuvest-tempo-ranking-guia');
    assert.ok(decUpdate, 'Expected December 2026 update seed to exist');
    assert.equal(
      /admin|painel admin/i.test(`${decUpdate.title} ${decUpdate.summary}`),
      false,
      'Public updates must never reveal admin features'
    );

    const forbiddenAdmin = await callApi('GET', '/admin/users', undefined, mobileHeaders);
    assert.equal(forbiddenAdmin.status, 403);
    const biaMobileHeaders = { ...mobileHeaders, Cookie: cookieJar };

    // Log back in as admin Gustavo on a separate desktop session (keeping Bia's mobile session open) and verify ranking avatar_url + admin onlineNow & topVisitors
    cookieJar = '';
    await callApi('POST', '/auth/login', {
      username: gustavoUsername,
      password: 'NodeAdminPassword#1',
      rememberDevice: true,
    });

    const rankingRes = await callApi('GET', '/auth/ranking?period=all');
    assert.equal(rankingRes.status, 200);
    const rankUsers = (rankingRes.data as { users: Array<{ username: string; avatar_url: string | null }> }).users;
    assert.equal(rankUsers.find((u) => u.username === gustavoUsername)?.avatar_url, sampleDataUrl);

    const adminUsersRes = await callApi('GET', '/admin/users');
    assert.equal(adminUsersRes.status, 200);
    const adminData = adminUsersRes.data as {
      onlineNow: Array<{ username: string; device_types: string[]; total_site_time_sec: number }>;
      topVisitors: Array<{
        username: string;
        access_count: number;
        desktop_access_count: number;
        mobile_access_count: number;
        total_site_time_sec: number;
      }>;
    };
    const biaOnline = adminData.onlineNow.find((u) => u.username === 'bia.oliveira');
    assert.ok(biaOnline);
    assert.ok(biaOnline.device_types.includes('mobile'));
    assert.ok(biaOnline.total_site_time_sec >= 55);
    const biaTop = adminData.topVisitors.find((u) => u.username === 'bia.oliveira');
    assert.ok(
      biaTop && biaTop.mobile_access_count >= 1 && biaTop.access_count >= 1 && biaTop.total_site_time_sec >= 55
    );

    // Global countdown presets: regular user can read presets, cannot mutate
    const biaPresetsRes = await callApi('GET', '/auth/countdown-presets', undefined, biaMobileHeaders);
    assert.equal(biaPresetsRes.status, 200);
    const initialPresets = (biaPresetsRes.data as {
      presets: Array<{ id: number; preset_key: string; label: string; title: string; default_date: string | null }>;
    }).presets;
    assert.ok(initialPresets.some((p) => p.preset_key === 'enem-dia-1'));
    assert.ok(initialPresets.some((p) => p.preset_key === 'fuvest-2027-f1'));

    const forbiddenPresetCreate = await callApi(
      'POST',
      '/admin/countdown-presets',
      { label: 'Hack', title: 'Hack', defaultDate: '2027-01-01', applyToAllUsers: true },
      biaMobileHeaders
    );
    assert.equal(forbiddenPresetCreate.status, 403);

    // Admin updates ENEM 1º dia date -> propagates immediately to Gustavo & Bia
    const enem1Preset = initialPresets.find((p) => p.preset_key === 'enem-dia-1');
    assert.ok(enem1Preset);
    const patchEnemRes = await callApi('PATCH', `/admin/countdown-presets/${enem1Preset.id}`, {
      label: 'ENEM — Dia 1 Oficial',
      title: 'ENEM — 1º dia (Atualizado)',
      defaultDate: '2027-11-08',
      color: '#8BC34A',
      pinnedDefault: true,
      applyToAllUsers: true,
      addIfMissing: true,
    });
    assert.equal(patchEnemRes.status, 200);
    assert.ok((patchEnemRes.data as { updatedWorkspaces: number }).updatedWorkspaces >= 2);

    const gustavoDdaysAfterPatch = (await callApi('GET', '/ddays')).data as Array<{
      title: string;
      date: string;
      preset_key?: string | null;
    }>;
    assert.equal(
      gustavoDdaysAfterPatch.find((d) => d.preset_key === 'enem-dia-1')?.date,
      '2027-11-08'
    );
    assert.equal(
      gustavoDdaysAfterPatch.find((d) => d.preset_key === 'enem-dia-1')?.title,
      'ENEM — 1º dia (Atualizado)'
    );

    const biaDdaysAfterPatch = (await callApi('GET', '/ddays', undefined, biaMobileHeaders)).data as Array<{
      title: string;
      date: string;
      preset_key?: string | null;
    }>;
    assert.equal(
      biaDdaysAfterPatch.find((d) => d.preset_key === 'enem-dia-1')?.date,
      '2027-11-08'
    );

    // Admin adds a custom simulado preset -> immediately appears in Bia's ddays and for newly created users
    const createSimRes = await callApi('POST', '/admin/countdown-presets', {
      label: 'Simulado Poliedro',
      title: 'Simulado Nacional Poliedro',
      defaultDate: '2027-08-15',
      color: '#A855F7',
      pinnedDefault: true,
      applyToAllUsers: true,
    });
    assert.equal(createSimRes.status, 201);

    const biaDdaysAfterSim = (await callApi('GET', '/ddays', undefined, biaMobileHeaders)).data as Array<{
      title: string;
      date: string;
    }>;
    assert.ok(
      biaDdaysAfterSim.some((d) => d.title === 'Simulado Nacional Poliedro' && d.date === '2027-08-15')
    );

    // Admin deletes FUVEST 2027 1ª Fase preset -> removed from presets list and does not re-seed on re-init
    const fuvestPreset = initialPresets.find((p) => p.preset_key === 'fuvest-2027-f1');
    assert.ok(fuvestPreset);
    const delFuvestRes = await callApi(
      'DELETE',
      `/admin/countdown-presets/${fuvestPreset.id}?syncDelete=true`
    );
    assert.equal(delFuvestRes.status, 200);

    initAuthDatabase(paths).close();
    const presetsAfterDelete = ((await callApi('GET', '/auth/countdown-presets')).data as {
      presets: Array<{ preset_key: string }>;
    }).presets;
    assert.equal(presetsAfterDelete.some((p) => p.preset_key === 'fuvest-2027-f1'), false);

    // Newly created user receives updated ENEM date + custom simulado automatically
    const carlaCreate = await callApi('POST', '/admin/users', {
      displayName: 'Carla Dias',
      username: 'carla.dias',
      password: 'CarlaPassword#1',
      role: 'user',
    });
    assert.equal(carlaCreate.status, 201);
    await callApi('POST', '/auth/logout', {});
    await callApi('POST', '/auth/login', {
      username: 'carla.dias',
      password: 'CarlaPassword#1',
    });
    const carlaDdays = (await callApi('GET', '/ddays')).data as Array<{
      title: string;
      date: string;
      preset_key?: string | null;
    }>;
    assert.equal(carlaDdays.find((d) => d.preset_key === 'enem-dia-1')?.date, '2027-11-08');
    assert.ok(carlaDdays.some((d) => d.title === 'Simulado Nacional Poliedro' && d.date === '2027-08-15'));
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    (apiRouter as express.Router & { closeWorkspaces?: () => void }).closeWorkspaces?.();
    try {
      authDb.close();
    } catch {
      // ignore
    }
    try {
      db.close();
    } catch {
      // ignore
    }
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
});

