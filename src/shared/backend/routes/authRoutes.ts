import { z } from 'zod';
import {
  AUTH_PROFILE_COLORS,
  buildUniqueDbKey,
  createSessionRecord,
  normalizeIpAddress,
  normalizeUsername,
  parseDeviceType,
  readWorkspaceSummaryStats,
  sanitizeAvatarDataUrl,
  toAuthenticatedUser,
  toSessionInfo,
  type AuthCryptoAdapter,
  type AuthSessionRow,
  type AuthUserRow,
  type ResolvedAuthSession,
} from '../auth.ts';
import { buildUsersRankingPayload } from '../ranking.ts';
import { buildLiveStudyingPayload } from '../liveStudying.ts';
import type { AppRequest, AppResponse, AppRouterLike, DbLike } from '../types.ts';
import type {
  AdminFeedbacksPayload,
  AdminOnlineUserItem,
  AdminTopVisitorItem,
  AdminUserRecord,
  AppSurveyAdminResponseItem,
  AppSurveyMyResponse,
  AppSurveyOptionStat,
  AppSurveyRecord,
  AppUpdateCategory,
  AppUpdateDisplayMode,
  AppUpdateRecord,
  AppUpdatesPayload,
  FeedbackCategory,
  FeedbackStatus,
  SurveyQuestionType,
  UserFeedbackRecord,
  UserRole,
} from '../../types.ts';

export interface AuthRouteRuntime {
  authDb: DbLike;
  crypto: AuthCryptoAdapter;
  adminPasscode?: string | null;
  getClientMeta(req: AppRequest): {
    ipAddress: string;
    deviceLabel: string;
    userAgent: string | null;
  };
  getCurrentAuth(req: AppRequest): ResolvedAuthSession | null;
  onSessionIssued(
    req: AppRequest,
    res: AppResponse,
    rawToken: string,
    rememberDevice: boolean,
    expiresAt: number
  ): Promise<void> | void;
  onSessionCleared(req: AppRequest, res: AppResponse): Promise<void> | void;
  getWorkspaceDbIfExists(dbKey: string): Promise<DbLike | null> | DbLike | null;
  syncWorkspaceProfile?(user: AuthUserRow): Promise<void> | void;
  onUsersOrTimersChanged?(): void;
}

const colorRegex = /^#[0-9A-Fa-f]{6}$/;

function constantTimeEquals(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function getValidatedAdminPasscode(runtime: AuthRouteRuntime): string | null {
  const raw = runtime.adminPasscode?.trim();
  return raw && raw.length >= 4 ? raw : null;
}

export function registerAuthRoutes(router: AppRouterLike, runtime: AuthRouteRuntime): void {
  const { authDb, crypto } = runtime;

  const requireAuth = (req: AppRequest, res: AppResponse): ResolvedAuthSession | null => {
    const resolved = runtime.getCurrentAuth(req);
    if (!resolved) {
      res.status(401).json({
        error: { code: 'UNAUTHORIZED', message: 'Faça login em um perfil para continuar.' },
      });
      return null;
    }
    return resolved;
  };

  const requireAdmin = (req: AppRequest, res: AppResponse): ResolvedAuthSession | null => {
    const resolved = requireAuth(req, res);
    if (!resolved) return null;
    if (resolved.user.role !== 'admin') {
      res.status(403).json({
        error: { code: 'FORBIDDEN', message: 'Apenas o administrador pode acessar esta área.' },
      });
      return null;
    }
    return resolved;
  };

  // Public auth status snapshot (never exposes registered profiles or usernames)
  router.get('/auth/profiles', (req, res) => {
    const hasAdminEnv = Boolean(getValidatedAdminPasscode(runtime));
    const needsAdminSetup =
      !hasAdminEnv &&
      Boolean(
        authDb
          .prepare("SELECT 1 FROM users WHERE role = 'admin' AND password_hash IS NULL AND deleted_at IS NULL LIMIT 1")
          .get()
      );

    const meta = runtime.getClientMeta(req);
    const resolved = runtime.getCurrentAuth(req);

    res.json({
      profiles: [],
      needsAdminSetup,
      session: {
        authenticated: Boolean(resolved),
        user: resolved ? toAuthenticatedUser(resolved.user, hasAdminEnv) : null,
        currentSession: resolved ? toSessionInfo(resolved.session, resolved.session.id) : null,
        clientIp: normalizeIpAddress(meta.ipAddress),
        clientDevice: meta.deviceLabel,
      },
    });
  });

  // Current session info
  router.get('/auth/me', (req, res) => {
    const hasAdminEnv = Boolean(getValidatedAdminPasscode(runtime));
    const meta = runtime.getClientMeta(req);
    const resolved = runtime.getCurrentAuth(req);

    res.json({
      authenticated: Boolean(resolved),
      user: resolved ? toAuthenticatedUser(resolved.user, hasAdminEnv) : null,
      currentSession: resolved ? toSessionInfo(resolved.session, resolved.session.id) : null,
      clientIp: normalizeIpAddress(meta.ipAddress),
      clientDevice: meta.deviceLabel,
    });
  });

  // First-run one-time admin password claim (locked permanently once password_hash is set)
  router.post('/auth/bootstrap-admin', async (req, res) => {
    const schema = z.object({
      profileId: z.number().int().positive().optional(),
      password: z.string().min(4, 'A senha deve ter pelo menos 4 caracteres').max(128),
      displayName: z.string().trim().min(2).max(40).optional(),
      rememberDevice: z.boolean().default(true),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: { code: 'VALIDATION', message: parsed.error.issues[0]?.message || 'Dados inválidos.' },
      });
      return;
    }

    if (getValidatedAdminPasscode(runtime)) {
      res.status(409).json({
        error: { code: 'ADMIN_ENV_LOCKED', message: 'A senha do administrador é controlada pelo servidor.' },
      });
      return;
    }

    const adminUser = (
      parsed.data.profileId
        ? authDb
            .prepare("SELECT * FROM users WHERE id = ? AND role = 'admin' AND deleted_at IS NULL")
            .get(parsed.data.profileId)
        : authDb
            .prepare("SELECT * FROM users WHERE role = 'admin' AND deleted_at IS NULL ORDER BY id ASC LIMIT 1")
            .get()
    ) as AuthUserRow | undefined;

    if (!adminUser) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Perfil administrador não encontrado.' } });
      return;
    }

    const passwordHash = await crypto.hashPassword(parsed.data.password);
    const now = Date.now();
    const nextDisplayName = parsed.data.displayName || adminUser.display_name;

    // Atomic conditional update so concurrent bootstrap requests cannot overwrite an already claimed password
    const claim = authDb
      .prepare(
        `UPDATE users
         SET password_hash = ?, encrypted_secret = NULL, display_name = ?, updated_at = ?
         WHERE id = ? AND password_hash IS NULL AND deleted_at IS NULL`
      )
      .run(passwordHash, nextDisplayName, now, adminUser.id);

    if (claim.changes === 0) {
      res.status(409).json({
        error: { code: 'ALREADY_CONFIGURED', message: 'A senha do administrador já foi configurada. Faça login.' },
      });
      return;
    }

    const updatedAdmin = authDb.prepare('SELECT * FROM users WHERE id = ?').get(adminUser.id) as AuthUserRow;
    const meta = runtime.getClientMeta(req);
    const { rawToken, session } = createSessionRecord(authDb, crypto, {
      userId: updatedAdmin.id,
      ipAddress: meta.ipAddress,
      deviceLabel: meta.deviceLabel,
      userAgent: meta.userAgent,
      rememberDevice: parsed.data.rememberDevice,
    });

    await runtime.onSessionIssued(req, res, rawToken, parsed.data.rememberDevice, session.expires_at);
    if (runtime.syncWorkspaceProfile) {
      await runtime.syncWorkspaceProfile(updatedAdmin);
    }

    const refreshedUser = authDb.prepare('SELECT * FROM users WHERE id = ?').get(updatedAdmin.id) as AuthUserRow;
    res.status(201).json({
      authenticated: true,
      user: toAuthenticatedUser(refreshedUser, false),
      currentSession: toSessionInfo(session, session.id),
      clientIp: session.ip_address,
      clientDevice: session.device_label,
    });
  });

  // Login to a profile (standard username + password login, no public profile list)
  router.post('/auth/login', async (req, res) => {
    const schema = z.object({
      profileId: z.number().int().positive().optional(),
      username: z.string().trim().min(2, 'Informe o usuário').max(40).optional(),
      password: z.string().min(1, 'Informe a senha').max(128),
      rememberDevice: z.boolean().default(true),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: { code: 'VALIDATION', message: parsed.error.issues[0]?.message || 'Preencha usuário e senha.' },
      });
      return;
    }

    const { profileId, username, password, rememberDevice } = parsed.data;
    const normalizedLogin = username ? normalizeUsername(username.replace(/^@+/, '')) : '';
    if (!profileId && normalizedLogin.length < 2) {
      res.status(400).json({
        error: { code: 'VALIDATION', message: 'Informe um nome de usuário válido.' },
      });
      return;
    }

    const user = (
      profileId
        ? authDb.prepare('SELECT * FROM users WHERE id = ? AND deleted_at IS NULL').get(profileId)
        : authDb
            .prepare('SELECT * FROM users WHERE LOWER(username) = LOWER(?) AND deleted_at IS NULL')
            .get(normalizedLogin)
    ) as AuthUserRow | undefined;

    if (!user) {
      res.status(401).json({ error: { code: 'INVALID_CREDENTIALS', message: 'Usuário ou senha inválidos.' } });
      return;
    }

    const adminPasscode = getValidatedAdminPasscode(runtime);
    if (!user.password_hash && !(user.role === 'admin' && adminPasscode)) {
      res.status(409).json({
        error: {
          code: 'NEEDS_SETUP',
          message: 'Defina a primeira senha de administrador para entrar.',
        },
      });
      return;
    }

    let ok = false;
    if (user.role === 'admin' && adminPasscode && constantTimeEquals(password, adminPasscode)) {
      ok = true;
    } else if (user.password_hash) {
      ok = await crypto.verifyPassword(password, user.password_hash);
    }

    if (!ok) {
      res.status(401).json({ error: { code: 'INVALID_CREDENTIALS', message: 'Usuário ou senha inválidos.' } });
      return;
    }

    const meta = runtime.getClientMeta(req);
    const { rawToken, session } = createSessionRecord(authDb, crypto, {
      userId: user.id,
      ipAddress: meta.ipAddress,
      deviceLabel: meta.deviceLabel,
      userAgent: meta.userAgent,
      rememberDevice,
    });

    await runtime.onSessionIssued(req, res, rawToken, rememberDevice, session.expires_at);
    if (runtime.syncWorkspaceProfile) {
      await runtime.syncWorkspaceProfile(user);
    }

    const refreshedUser = authDb.prepare('SELECT * FROM users WHERE id = ?').get(user.id) as AuthUserRow;
    res.json({
      authenticated: true,
      user: toAuthenticatedUser(refreshedUser, Boolean(adminPasscode)),
      currentSession: toSessionInfo(session, session.id),
      clientIp: session.ip_address,
      clientDevice: session.device_label,
    });
  });

  // Self-service profile creation (ALWAYS creates a standard 'user' with its own isolated workspace DB)
  router.post('/auth/register', async (req, res) => {
    const schema = z.object({
      displayName: z.string().trim().min(2, 'Informe o nome do perfil (mín. 2 caracteres)').max(40),
      username: z.string().trim().min(2, 'Informe um identificador (mín. 2 caracteres)').max(32).optional(),
      password: z.string().min(4, 'A senha deve ter pelo menos 4 caracteres').max(128),
      avatarColor: z.string().regex(colorRegex).optional(),
      bio: z.string().trim().max(120).nullable().optional(),
      rememberDevice: z.boolean().default(true),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: { code: 'VALIDATION', message: parsed.error.issues[0]?.message || 'Dados inválidos.' },
      });
      return;
    }

    const d = parsed.data;
    const baseUsername = normalizeUsername(d.username || d.displayName);
    if (baseUsername.length < 2) {
      res.status(400).json({
        error: { code: 'VALIDATION', message: 'Escolha um nome ou usuário válido (letras/números).' },
      });
      return;
    }

    const duplicate = authDb
      .prepare('SELECT id FROM users WHERE LOWER(username) = LOWER(?) AND deleted_at IS NULL')
      .get(baseUsername);
    if (duplicate) {
      res.status(409).json({
        error: { code: 'DUPLICATE_USERNAME', message: 'Já existe um perfil com esse usuário.' },
      });
      return;
    }

    const avatarColor =
      d.avatarColor || AUTH_PROFILE_COLORS[Math.floor(Math.random() * (AUTH_PROFILE_COLORS.length - 1)) + 1];
    const dbKey = buildUniqueDbKey(authDb, baseUsername);
    const passwordHash = await crypto.hashPassword(d.password);
    const encryptedSecret = await crypto.encryptSecret(d.password);
    const now = Date.now();

    const info = authDb
      .prepare(
        `INSERT INTO users
          (username, display_name, role, avatar_color, bio, db_key, password_hash, encrypted_secret, created_at, updated_at)
         VALUES (?, ?, 'user', ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        baseUsername,
        d.displayName,
        avatarColor,
        d.bio ?? null,
        dbKey,
        passwordHash,
        encryptedSecret,
        now,
        now
      );

    const user = authDb.prepare('SELECT * FROM users WHERE id = ?').get(Number(info.lastInsertRowid)) as AuthUserRow;
    const meta = runtime.getClientMeta(req);
    const { rawToken, session } = createSessionRecord(authDb, crypto, {
      userId: user.id,
      ipAddress: meta.ipAddress,
      deviceLabel: meta.deviceLabel,
      userAgent: meta.userAgent,
      rememberDevice: d.rememberDevice,
    });

    await runtime.onSessionIssued(req, res, rawToken, d.rememberDevice, session.expires_at);
    // Warm up isolated workspace immediately with the new user's name
    await runtime.getWorkspaceDbIfExists(user.db_key);
    if (runtime.syncWorkspaceProfile) {
      await runtime.syncWorkspaceProfile(user);
    }

    const refreshedUser = authDb.prepare('SELECT * FROM users WHERE id = ?').get(user.id) as AuthUserRow;
    res.status(201).json({
      authenticated: true,
      user: toAuthenticatedUser(refreshedUser, Boolean(getValidatedAdminPasscode(runtime))),
      currentSession: toSessionInfo(session, session.id),
      clientIp: session.ip_address,
      clientDevice: session.device_label,
    });
  });

  // Logout (revokes current session + clears cookie / local active session)
  router.post('/auth/logout', async (req, res) => {
    const resolved = runtime.getCurrentAuth(req);
    if (resolved) {
      authDb.prepare('UPDATE auth_sessions SET revoked_at = ? WHERE id = ?').run(Date.now(), resolved.session.id);
    }
    await runtime.onSessionCleared(req, res);
    res.json({ ok: true });
  });

  // Update current user's profile (display_name, avatar_color, avatar_url, bio)
  router.patch('/auth/me', async (req, res) => {
    const resolved = requireAuth(req, res);
    if (!resolved) return;

    const schema = z.object({
      displayName: z.string().trim().min(2).max(40).optional(),
      avatarColor: z.string().regex(colorRegex).optional(),
      avatarUrl: z.string().max(900_000).nullable().optional(),
      bio: z.string().trim().max(120).nullable().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION', message: 'Dados inválidos.' } });
      return;
    }

    let nextAvatarUrl = resolved.user.avatar_url ?? null;
    if (parsed.data.avatarUrl !== undefined) {
      try {
        nextAvatarUrl = sanitizeAvatarDataUrl(parsed.data.avatarUrl) ?? null;
      } catch (err) {
        res.status(400).json({ error: { code: 'VALIDATION', message: (err as Error).message } });
        return;
      }
    }

    const u = resolved.user;
    const now = Date.now();
    const nextDisplay = parsed.data.displayName ?? u.display_name;
    const nextColor = parsed.data.avatarColor ?? u.avatar_color;
    const nextBio = parsed.data.bio !== undefined ? parsed.data.bio : u.bio;

    authDb
      .prepare('UPDATE users SET display_name = ?, avatar_color = ?, avatar_url = ?, bio = ?, updated_at = ? WHERE id = ?')
      .run(nextDisplay, nextColor, nextAvatarUrl, nextBio, now, u.id);

    const updated = authDb.prepare('SELECT * FROM users WHERE id = ?').get(u.id) as AuthUserRow;
    if (runtime.syncWorkspaceProfile) {
      await runtime.syncWorkspaceProfile(updated);
    }
    runtime.onUsersOrTimersChanged?.();

    res.json({
      user: toAuthenticatedUser(updated, Boolean(getValidatedAdminPasscode(runtime))),
    });
  });

  // Live device presence heartbeat & access telemetry (PC vs Mobile)
  router.post('/auth/presence/ping', (req, res) => {
    const resolved = requireAuth(req, res);
    if (!resolved) return;

    const schema = z.object({
      isVisit: z.boolean().optional().default(false),
    });
    const parsed = schema.safeParse(req.body || {});
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION', message: 'Parâmetros inválidos.' } });
      return;
    }

    const now = Date.now();
    const meta = runtime.getClientMeta(req);
    const cleanIp = normalizeIpAddress(meta.ipAddress);
    const cleanDevice = (meta.deviceLabel || resolved.session.device_label || 'Navegador').slice(0, 120);
    const deviceType = parseDeviceType(meta.userAgent ?? resolved.session.user_agent);

    authDb
      .prepare('UPDATE auth_sessions SET last_seen_at = ?, ip_address = ?, device_label = ?, device_type = ? WHERE id = ?')
      .run(now, cleanIp, cleanDevice, deviceType, resolved.session.id);

    if (parsed.data.isVisit) {
      authDb
        .prepare(
          `UPDATE users
           SET last_seen_at = ?, last_ip = ?, last_device = ?, last_device_type = ?,
               access_count = COALESCE(access_count, 0) + 1,
               desktop_access_count = COALESCE(desktop_access_count, 0) + ?,
               mobile_access_count = COALESCE(mobile_access_count, 0) + ?
           WHERE id = ?`
        )
        .run(
          now,
          cleanIp,
          cleanDevice,
          deviceType,
          deviceType === 'desktop' ? 1 : 0,
          deviceType === 'mobile' ? 1 : 0,
          resolved.user.id
        );
    } else {
      authDb
        .prepare('UPDATE users SET last_seen_at = ?, last_ip = ?, last_device = ?, last_device_type = ? WHERE id = ?')
        .run(now, cleanIp, cleanDevice, deviceType, resolved.user.id);
    }

    res.json({ ok: true, deviceType, lastSeenAt: now });
  });

  // Change own password
  router.post('/auth/change-password', async (req, res) => {
    const resolved = requireAuth(req, res);
    if (!resolved) return;

    const schema = z.object({
      currentPassword: z.string().min(1, 'Informe a senha atual').max(128),
      newPassword: z.string().min(4, 'Nova senha deve ter no mínimo 4 caracteres').max(128),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: { code: 'VALIDATION', message: parsed.error.issues[0]?.message || 'Dados inválidos.' },
      });
      return;
    }

    const u = resolved.user;
    const adminPasscode = getValidatedAdminPasscode(runtime);
    let currentOk = false;
    if (u.role === 'admin' && adminPasscode && constantTimeEquals(parsed.data.currentPassword, adminPasscode)) {
      currentOk = true;
    } else if (u.password_hash) {
      currentOk = await crypto.verifyPassword(parsed.data.currentPassword, u.password_hash);
    }
    if (!currentOk) {
      res.status(401).json({ error: { code: 'INVALID_CREDENTIALS', message: 'Senha atual incorreta.' } });
      return;
    }

    const nextHash = await crypto.hashPassword(parsed.data.newPassword);
    // Keep admin passwords strictly non-recoverable; non-admin user passwords stay encrypted for admin support
    const nextSecret = u.role === 'admin' ? null : await crypto.encryptSecret(parsed.data.newPassword);
    authDb
      .prepare('UPDATE users SET password_hash = ?, encrypted_secret = ?, updated_at = ? WHERE id = ?')
      .run(nextHash, nextSecret, Date.now(), u.id);

    res.json({ ok: true });
  });

  // Authenticated user's own connected devices / IPs
  router.get('/auth/sessions', (req, res) => {
    const resolved = requireAuth(req, res);
    if (!resolved) return;

    const now = Date.now();
    const rows = authDb
      .prepare(
        `SELECT * FROM auth_sessions
         WHERE user_id = ? AND revoked_at IS NULL AND expires_at > ?
         ORDER BY last_seen_at DESC, id DESC`
      )
      .all(resolved.user.id, now) as AuthSessionRow[];

    res.json({
      sessions: rows.map((r) => toSessionInfo(r, resolved.session.id)),
    });
  });

  // Revoke one of the user's own device sessions
  router.delete('/auth/sessions/:id', async (req, res) => {
    const resolved = requireAuth(req, res);
    if (!resolved) return;

    const sessionId = Number(req.params.id);
    const target = authDb
      .prepare('SELECT * FROM auth_sessions WHERE id = ? AND user_id = ?')
      .get(sessionId, resolved.user.id) as AuthSessionRow | undefined;

    if (!target) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Sessão não encontrada.' } });
      return;
    }

    authDb.prepare('UPDATE auth_sessions SET revoked_at = ? WHERE id = ?').run(Date.now(), sessionId);
    const revokedCurrent = sessionId === resolved.session.id;
    if (revokedCurrent) {
      await runtime.onSessionCleared(req, res);
    }
    res.json({ ok: true, revokedCurrent });
  });

  // Cross-user study, essays & performance ranking (accessible to every authenticated profile)
  router.get('/auth/ranking', async (req, res) => {
    const resolved = requireAuth(req, res);
    if (!resolved) return;

    const period = typeof req.query.period === 'string' ? req.query.period : undefined;
    const offset = req.query.offset !== undefined ? Number(req.query.offset) : undefined;

    const payload = await buildUsersRankingPayload({
      authDb,
      currentUserId: resolved.user.id,
      getWorkspaceDbIfExists: runtime.getWorkspaceDbIfExists,
      period,
      offset,
    });
    res.json(payload);
  });

  // Real-time snapshot of users currently studying across the site
  router.get('/auth/live-studying', async (req, res) => {
    const resolved = requireAuth(req, res);
    if (!resolved) return;

    const payload = await buildLiveStudyingPayload({
      authDb,
      currentUserId: resolved.user.id,
      getWorkspaceDbIfExists: runtime.getWorkspaceDbIfExists,
    });
    res.json(payload);
  });

  // ==================== ADMIN MANAGEMENT ROUTES ====================

  router.get('/admin/users', async (req, res) => {
    const resolved = requireAdmin(req, res);
    if (!resolved) return;

    const now = Date.now();
    const ONLINE_WINDOW_MS = 90_000;
    const userRows = authDb
      .prepare(
        `SELECT * FROM users
         WHERE deleted_at IS NULL
         ORDER BY CASE WHEN role = 'admin' THEN 0 ELSE 1 END, created_at ASC, id ASC`
      )
      .all() as AuthUserRow[];

    const sessionRows = authDb
      .prepare(
        `SELECT * FROM auth_sessions
         WHERE revoked_at IS NULL AND expires_at > ?
         ORDER BY last_seen_at DESC, id DESC`
      )
      .all(now) as AuthSessionRow[];

    const sessionsByUser = new Map<number, AuthSessionRow[]>();
    for (const s of sessionRows) {
      const arr = sessionsByUser.get(s.user_id) || [];
      arr.push(s);
      sessionsByUser.set(s.user_id, arr);
    }

    const result: AdminUserRecord[] = [];
    const onlineNow: AdminOnlineUserItem[] = [];
    const topVisitors: AdminTopVisitorItem[] = [];

    for (const u of userRows) {
      const wsDb = await runtime.getWorkspaceDbIfExists(u.db_key);
      const stats = readWorkspaceSummaryStats(wsDb);
      const uSessions = (sessionsByUser.get(u.id) || []).map((s) => toSessionInfo(s, resolved.session.id));

      const activeOnlineSessions = uSessions.filter((s) => now - Number(s.last_seen_at || 0) <= ONLINE_WINDOW_MS);
      const userLastSeen = u.last_seen_at ? Number(u.last_seen_at) : null;
      const maxSessionSeen = uSessions.reduce((m, s) => Math.max(m, Number(s.last_seen_at || 0)), 0);
      const effectiveLastSeen = Math.max(userLastSeen ?? 0, maxSessionSeen) || null;

      const onlineDeviceTypesSet = new Set<'desktop' | 'mobile'>();
      for (const s of activeOnlineSessions) {
        onlineDeviceTypesSet.add(s.device_type === 'mobile' ? 'mobile' : 'desktop');
      }
      if (activeOnlineSessions.length === 0 && effectiveLastSeen && now - effectiveLastSeen <= ONLINE_WINDOW_MS) {
        onlineDeviceTypesSet.add(u.last_device_type === 'mobile' ? 'mobile' : 'desktop');
      }
      const isOnline = onlineDeviceTypesSet.size > 0;
      const onlineDeviceTypes = Array.from(onlineDeviceTypesSet);

      const accessCount = Math.max(0, Number(u.access_count ?? 0));
      const desktopAccessCount = Math.max(0, Number(u.desktop_access_count ?? 0));
      const mobileAccessCount = Math.max(0, Number(u.mobile_access_count ?? 0));
      const lastDeviceType: 'desktop' | 'mobile' | null =
        u.last_device_type === 'mobile' || u.last_device_type === 'desktop'
          ? u.last_device_type
          : uSessions[0]?.device_type ?? null;

      if (isOnline) {
        onlineNow.push({
          user_id: u.id,
          username: u.username,
          display_name: u.display_name,
          avatar_color: u.avatar_color,
          avatar_url: u.avatar_url ?? null,
          role: u.role,
          device_types: onlineDeviceTypes,
          devices:
            activeOnlineSessions.length > 0
              ? activeOnlineSessions.map((s) => ({
                  device_label: s.device_label,
                  device_type: s.device_type === 'mobile' ? 'mobile' : 'desktop',
                  last_seen_at: s.last_seen_at,
                }))
              : [
                  {
                    device_label: u.last_device || 'Navegador',
                    device_type: onlineDeviceTypes[0] ?? 'desktop',
                    last_seen_at: effectiveLastSeen || now,
                  },
                ],
          last_seen_at: effectiveLastSeen || now,
        });
      }

      topVisitors.push({
        user_id: u.id,
        username: u.username,
        display_name: u.display_name,
        avatar_color: u.avatar_color,
        avatar_url: u.avatar_url ?? null,
        role: u.role,
        access_count: accessCount,
        desktop_access_count: desktopAccessCount,
        mobile_access_count: mobileAccessCount,
        last_seen_at: effectiveLastSeen,
        last_device_type: lastDeviceType,
        is_online: isOnline,
      });

      result.push({
        id: u.id,
        username: u.username,
        display_name: u.display_name,
        role: u.role,
        avatar_color: u.avatar_color,
        avatar_url: u.avatar_url ?? null,
        bio: u.bio,
        db_key: u.db_key,
        has_password: Boolean(u.password_hash),
        has_recoverable_secret: u.role !== 'admin' && Boolean(u.encrypted_secret),
        created_at: u.created_at,
        updated_at: u.updated_at,
        last_login_at: u.last_login_at,
        last_ip: u.last_ip,
        last_device: u.last_device,
        access_count: accessCount,
        desktop_access_count: desktopAccessCount,
        mobile_access_count: mobileAccessCount,
        last_seen_at: effectiveLastSeen,
        last_device_type: lastDeviceType,
        is_online: isOnline,
        online_device_types: onlineDeviceTypes,
        sessions: uSessions,
        stats,
      });
    }

    onlineNow.sort((a, b) => b.last_seen_at - a.last_seen_at);
    topVisitors.sort(
      (a, b) =>
        b.access_count - a.access_count ||
        Number(b.is_online) - Number(a.is_online) ||
        (b.last_seen_at ?? 0) - (a.last_seen_at ?? 0)
    );

    res.json({ users: result, onlineNow, topVisitors });
  });

  router.post('/admin/users', async (req, res) => {
    const resolved = requireAdmin(req, res);
    if (!resolved) return;

    const schema = z.object({
      displayName: z.string().trim().min(2, 'Informe o nome').max(40),
      username: z.string().trim().min(2).max(32).optional(),
      password: z.string().min(4, 'Senha deve ter pelo menos 4 caracteres').max(128),
      role: z.enum(['admin', 'user']).default('user'),
      avatarColor: z.string().regex(colorRegex).optional(),
      bio: z.string().trim().max(120).nullable().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: { code: 'VALIDATION', message: parsed.error.issues[0]?.message || 'Dados inválidos.' },
      });
      return;
    }

    const d = parsed.data;
    const baseUsername = normalizeUsername(d.username || d.displayName);
    if (baseUsername.length < 2) {
      res.status(400).json({ error: { code: 'VALIDATION', message: 'Nome de usuário inválido.' } });
      return;
    }

    const dup = authDb
      .prepare('SELECT id FROM users WHERE LOWER(username) = LOWER(?) AND deleted_at IS NULL')
      .get(baseUsername);
    if (dup) {
      res.status(409).json({ error: { code: 'DUPLICATE_USERNAME', message: 'Já existe um perfil com esse usuário.' } });
      return;
    }

    const dbKey = buildUniqueDbKey(authDb, baseUsername);
    const avatarColor = d.avatarColor || AUTH_PROFILE_COLORS[Math.floor(Math.random() * AUTH_PROFILE_COLORS.length)];
    const passwordHash = await crypto.hashPassword(d.password);
    const encryptedSecret = d.role === 'admin' ? null : await crypto.encryptSecret(d.password);
    const now = Date.now();

    const info = authDb
      .prepare(
        `INSERT INTO users
          (username, display_name, role, avatar_color, bio, db_key, password_hash, encrypted_secret, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        baseUsername,
        d.displayName,
        d.role,
        avatarColor,
        d.bio ?? null,
        dbKey,
        passwordHash,
        encryptedSecret,
        now,
        now
      );

    const created = authDb.prepare('SELECT * FROM users WHERE id = ?').get(Number(info.lastInsertRowid)) as AuthUserRow;
    await runtime.getWorkspaceDbIfExists(created.db_key);
    if (runtime.syncWorkspaceProfile) {
      await runtime.syncWorkspaceProfile(created);
    }

    res.status(201).json({
      id: created.id,
      username: created.username,
      display_name: created.display_name,
      role: created.role,
      avatar_color: created.avatar_color,
      bio: created.bio,
      db_key: created.db_key,
    });
  });

  router.patch('/admin/users/:id', async (req, res) => {
    const resolved = requireAdmin(req, res);
    if (!resolved) return;

    const targetId = Number(req.params.id);
    const target = authDb.prepare('SELECT * FROM users WHERE id = ? AND deleted_at IS NULL').get(targetId) as
      | AuthUserRow
      | undefined;
    if (!target) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Usuário não encontrado.' } });
      return;
    }

    const schema = z.object({
      displayName: z.string().trim().min(2).max(40).optional(),
      username: z.string().trim().min(2).max(32).optional(),
      role: z.enum(['admin', 'user']).optional(),
      avatarColor: z.string().regex(colorRegex).optional(),
      avatarUrl: z.string().max(900_000).nullable().optional(),
      bio: z.string().trim().max(120).nullable().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION', message: 'Dados inválidos.' } });
      return;
    }

    const d = parsed.data;
    let nextAvatarUrl = target.avatar_url ?? null;
    if (d.avatarUrl !== undefined) {
      try {
        nextAvatarUrl = sanitizeAvatarDataUrl(d.avatarUrl) ?? null;
      } catch (err) {
        res.status(400).json({ error: { code: 'VALIDATION', message: (err as Error).message } });
        return;
      }
    }
    const nextRole: UserRole = d.role ?? target.role;
    if (target.role === 'admin' && nextRole !== 'admin') {
      if (target.id === resolved.user.id) {
        res.status(400).json({
          error: { code: 'SELF_DEMOTE', message: 'Você não pode remover seu próprio privilégio de administrador.' },
        });
        return;
      }
      const adminCount = Number(
        (authDb.prepare("SELECT COUNT(*) as c FROM users WHERE role = 'admin' AND deleted_at IS NULL").get() as { c: number })
          .c
      );
      if (adminCount <= 1) {
        res.status(400).json({
          error: { code: 'LAST_ADMIN', message: 'Deve existir pelo menos um administrador ativo.' },
        });
        return;
      }
    }

    let nextUsername = target.username;
    if (d.username !== undefined) {
      const normalized = normalizeUsername(d.username);
      if (normalized.length < 2) {
        res.status(400).json({ error: { code: 'VALIDATION', message: 'Nome de usuário inválido.' } });
        return;
      }
      const dup = authDb
        .prepare('SELECT id FROM users WHERE LOWER(username) = LOWER(?) AND id != ? AND deleted_at IS NULL')
        .get(normalized, targetId);
      if (dup) {
        res.status(409).json({ error: { code: 'DUPLICATE_USERNAME', message: 'Usuário já está em uso.' } });
        return;
      }
      nextUsername = normalized;
    }

    const nextDisplay = d.displayName ?? target.display_name;
    const nextColor = d.avatarColor ?? target.avatar_color;
    const nextBio = d.bio !== undefined ? d.bio : target.bio;
    const nextEncryptedSecret = nextRole === 'admin' ? null : target.encrypted_secret;
    const now = Date.now();

    authDb
      .prepare(
        `UPDATE users
         SET username = ?, display_name = ?, role = ?, avatar_color = ?, avatar_url = ?, bio = ?, encrypted_secret = ?, updated_at = ?
         WHERE id = ?`
      )
      .run(nextUsername, nextDisplay, nextRole, nextColor, nextAvatarUrl, nextBio, nextEncryptedSecret, now, targetId);

    const updated = authDb.prepare('SELECT * FROM users WHERE id = ?').get(targetId) as AuthUserRow;
    if (runtime.syncWorkspaceProfile) {
      await runtime.syncWorkspaceProfile(updated);
    }
    runtime.onUsersOrTimersChanged?.();

    res.json({ ok: true, user: toAuthenticatedUser(updated, Boolean(getValidatedAdminPasscode(runtime))) });
  });

  // Admin resets/sets a user's password
  router.patch('/admin/users/:id/password', async (req, res) => {
    const resolved = requireAdmin(req, res);
    if (!resolved) return;

    const targetId = Number(req.params.id);
    const target = authDb.prepare('SELECT * FROM users WHERE id = ? AND deleted_at IS NULL').get(targetId) as
      | AuthUserRow
      | undefined;
    if (!target) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Usuário não encontrado.' } });
      return;
    }

    const schema = z.object({
      password: z.string().min(4, 'A senha deve ter pelo menos 4 caracteres').max(128),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: { code: 'VALIDATION', message: parsed.error.issues[0]?.message || 'Senha inválida.' },
      });
      return;
    }

    const nextHash = await crypto.hashPassword(parsed.data.password);
    const nextSecret = target.role === 'admin' ? null : await crypto.encryptSecret(parsed.data.password);
    authDb
      .prepare('UPDATE users SET password_hash = ?, encrypted_secret = ?, updated_at = ? WHERE id = ?')
      .run(nextHash, nextSecret, Date.now(), targetId);

    res.json({ ok: true, has_recoverable_secret: Boolean(nextSecret) });
  });

  // Admin password reveal for managed non-admin users (never exposes admin's own password)
  router.get('/admin/users/:id/secret', async (req, res) => {
    const resolved = requireAdmin(req, res);
    if (!resolved) return;

    const targetId = Number(req.params.id);
    const target = authDb.prepare('SELECT * FROM users WHERE id = ? AND deleted_at IS NULL').get(targetId) as
      | AuthUserRow
      | undefined;
    if (!target) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Usuário não encontrado.' } });
      return;
    }

    if (target.role === 'admin') {
      res.status(403).json({
        error: {
          code: 'ADMIN_SECRET_PROTECTED',
          message: 'A senha de administradores é protegida por hash irreversível.',
        },
      });
      return;
    }

    if (!target.encrypted_secret) {
      res.status(404).json({
        error: {
          code: 'NO_RECOVERABLE_SECRET',
          message: 'Este perfil ainda não possui senha armazenada no cofre. Defina uma nova senha para habilitar.',
        },
      });
      return;
    }

    const password = await crypto.decryptSecret(target.encrypted_secret);
    if (password === null) {
      res.status(422).json({
        error: {
          code: 'DECRYPT_FAILED',
          message: 'Não foi possível descriptografar a senha com a chave atual. Redefina a senha do usuário.',
        },
      });
      return;
    }

    res.json({ id: target.id, username: target.username, password });
  });

  // Admin soft-deletes a user and revokes all active sessions
  router.delete('/admin/users/:id', (req, res) => {
    const resolved = requireAdmin(req, res);
    if (!resolved) return;

    const targetId = Number(req.params.id);
    if (targetId === resolved.user.id) {
      res.status(400).json({ error: { code: 'SELF_DELETE', message: 'Você não pode remover seu próprio perfil.' } });
      return;
    }

    const target = authDb.prepare('SELECT * FROM users WHERE id = ? AND deleted_at IS NULL').get(targetId) as
      | AuthUserRow
      | undefined;
    if (!target) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Usuário não encontrado.' } });
      return;
    }

    if (target.role === 'admin') {
      const adminCount = Number(
        (authDb.prepare("SELECT COUNT(*) as c FROM users WHERE role = 'admin' AND deleted_at IS NULL").get() as { c: number })
          .c
      );
      if (adminCount <= 1) {
        res.status(400).json({ error: { code: 'LAST_ADMIN', message: 'Não é possível remover o último administrador.' } });
        return;
      }
    }

    const now = Date.now();
    // Free up username gently so the same handle can be recreated later if desired
    const freedUsername = `${target.username}__deleted_${now}`;
    authDb
      .prepare('UPDATE users SET deleted_at = ?, username = ?, updated_at = ? WHERE id = ?')
      .run(now, freedUsername, now, targetId);
    authDb.prepare('UPDATE auth_sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL').run(now, targetId);
    runtime.onUsersOrTimersChanged?.();

    res.json({ ok: true });
  });

  // Admin revokes any device session across any user
  router.delete('/admin/sessions/:id', async (req, res) => {
    const resolved = requireAdmin(req, res);
    if (!resolved) return;

    const sessionId = Number(req.params.id);
    const target = authDb.prepare('SELECT * FROM auth_sessions WHERE id = ?').get(sessionId) as
      | AuthSessionRow
      | undefined;
    if (!target) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Sessão não encontrada.' } });
      return;
    }

    authDb.prepare('UPDATE auth_sessions SET revoked_at = ? WHERE id = ?').run(Date.now(), sessionId);
    const revokedCurrent = sessionId === resolved.session.id;
    if (revokedCurrent) {
      await runtime.onSessionCleared(req, res);
    }
    res.json({ ok: true, revokedCurrent });
  });

  // ==================== USER FEEDBACK SUBMISSION + ADMIN-ONLY INBOX ====================

  const mapFeedbackRow = (row: {
    id: number;
    user_id: number;
    username: string;
    display_name: string;
    avatar_color: string;
    avatar_url?: string | null;
    user_role: UserRole;
    category: string;
    title: string;
    message: string;
    page_context: string | null;
    rating: number | null;
    status: string;
    admin_reply: string | null;
    created_at: number;
    updated_at: number;
  }): UserFeedbackRecord => ({
    id: Number(row.id),
    user_id: Number(row.user_id),
    username: row.username,
    display_name: row.display_name,
    avatar_color: row.avatar_color,
    avatar_url: row.avatar_url ?? null,
    user_role: row.user_role,
    category: (row.category || 'melhoria') as FeedbackCategory,
    title: row.title,
    message: row.message,
    page_context: row.page_context ?? null,
    rating: row.rating !== null && row.rating !== undefined ? Number(row.rating) : null,
    status: (row.status || 'novo') as FeedbackStatus,
    admin_reply: row.admin_reply ?? null,
    created_at: Number(row.created_at),
    updated_at: Number(row.updated_at),
  });

  // Any signed-in user can submit feedback to the administrator
  router.post('/auth/feedbacks', (req, res) => {
    const resolved = requireAuth(req, res);
    if (!resolved) return;

    const schema = z.object({
      category: z.enum(['melhoria', 'novo_recurso', 'bug', 'outro']).default('melhoria'),
      title: z
        .string()
        .trim()
        .min(3, 'Informe um título (mín. 3 caracteres)')
        .max(120, 'Título muito longo (máx. 120 caracteres)'),
      message: z
        .string()
        .trim()
        .min(5, 'Descreva seu feedback (mín. 5 caracteres)')
        .max(2000, 'Mensagem muito longa (máx. 2000 caracteres)'),
      pageContext: z.string().trim().max(80).nullable().optional(),
      rating: z.number().int().min(1).max(5).nullable().optional(),
    });

    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: { code: 'VALIDATION', message: parsed.error.issues[0]?.message || 'Dados inválidos.' },
      });
      return;
    }

    const d = parsed.data;
    const now = Date.now();
    const info = authDb
      .prepare(
        `INSERT INTO user_feedbacks
          (user_id, category, title, message, page_context, rating, status, admin_reply, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 'novo', NULL, ?, ?)`
      )
      .run(
        resolved.user.id,
        d.category,
        d.title,
        d.message,
        d.pageContext ? d.pageContext : null,
        d.rating ?? null,
        now,
        now
      );

    const inserted = authDb
      .prepare(
        `SELECT f.*, u.username, u.display_name, u.avatar_color, u.avatar_url, u.role as user_role
         FROM user_feedbacks f
         JOIN users u ON u.id = f.user_id
         WHERE f.id = ?`
      )
      .get(Number(info.lastInsertRowid)) as Parameters<typeof mapFeedbackRow>[0] | undefined;

    res.status(201).json({
      feedback: inserted ? mapFeedbackRow(inserted) : null,
    });
  });

  // Each user can ONLY view their own sent feedbacks (never other users' feedbacks)
  router.get('/auth/feedbacks/mine', (req, res) => {
    const resolved = requireAuth(req, res);
    if (!resolved) return;

    const rows = authDb
      .prepare(
        `SELECT f.*, u.username, u.display_name, u.avatar_color, u.avatar_url, u.role as user_role
         FROM user_feedbacks f
         JOIN users u ON u.id = f.user_id
         WHERE f.user_id = ?
         ORDER BY f.created_at DESC, f.id DESC`
      )
      .all(resolved.user.id) as Array<Parameters<typeof mapFeedbackRow>[0]>;

    res.json({
      feedbacks: rows.map(mapFeedbackRow),
    });
  });

  // Strictly ADMIN-ONLY: read all feedbacks sent across the platform
  router.get('/admin/feedbacks', (req, res) => {
    const resolved = requireAdmin(req, res);
    if (!resolved) return;

    const rows = authDb
      .prepare(
        `SELECT f.*, u.username, u.display_name, u.avatar_color, u.avatar_url, u.role as user_role
         FROM user_feedbacks f
         JOIN users u ON u.id = f.user_id
         WHERE u.deleted_at IS NULL
         ORDER BY
           CASE
             WHEN f.status = 'novo' THEN 0
             WHEN f.status = 'em_analise' THEN 1
             WHEN f.status = 'planejado' THEN 2
             WHEN f.status = 'implementado' THEN 3
             ELSE 4
           END,
           f.created_at DESC,
           f.id DESC`
      )
      .all() as Array<Parameters<typeof mapFeedbackRow>[0]>;

    const feedbacks = rows.map(mapFeedbackRow);
    const payload: AdminFeedbacksPayload = {
      feedbacks,
      summary: {
        total: feedbacks.length,
        newCount: feedbacks.filter((f) => f.status === 'novo').length,
        inAnalysisCount: feedbacks.filter((f) => f.status === 'em_analise').length,
        plannedCount: feedbacks.filter((f) => f.status === 'planejado').length,
        implementedCount: feedbacks.filter((f) => f.status === 'implementado').length,
        archivedCount: feedbacks.filter((f) => f.status === 'arquivado').length,
      },
    };
    res.json(payload);
  });

  // Strictly ADMIN-ONLY: update feedback triage status and/or reply
  router.patch('/admin/feedbacks/:id', (req, res) => {
    const resolved = requireAdmin(req, res);
    if (!resolved) return;

    const feedbackId = Number(req.params.id);
    if (!Number.isInteger(feedbackId) || feedbackId <= 0) {
      res.status(400).json({ error: { code: 'VALIDATION', message: 'Identificador inválido.' } });
      return;
    }

    const existing = authDb
      .prepare('SELECT id, status, admin_reply FROM user_feedbacks WHERE id = ?')
      .get(feedbackId) as { id: number; status: string; admin_reply: string | null } | undefined;

    if (!existing) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Feedback não encontrado.' } });
      return;
    }

    const schema = z.object({
      status: z.enum(['novo', 'em_analise', 'planejado', 'implementado', 'arquivado']).optional(),
      adminReply: z.string().trim().max(1500).nullable().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: { code: 'VALIDATION', message: parsed.error.issues[0]?.message || 'Dados inválidos.' },
      });
      return;
    }

    const nextStatus = parsed.data.status ?? existing.status;
    const nextReply =
      parsed.data.adminReply !== undefined
        ? parsed.data.adminReply && parsed.data.adminReply.length > 0
          ? parsed.data.adminReply
          : null
        : existing.admin_reply;
    const now = Date.now();

    authDb
      .prepare('UPDATE user_feedbacks SET status = ?, admin_reply = ?, updated_at = ? WHERE id = ?')
      .run(nextStatus, nextReply, now, feedbackId);

    const updated = authDb
      .prepare(
        `SELECT f.*, u.username, u.display_name, u.avatar_color, u.avatar_url, u.role as user_role
         FROM user_feedbacks f
         JOIN users u ON u.id = f.user_id
         WHERE f.id = ?`
      )
      .get(feedbackId) as Parameters<typeof mapFeedbackRow>[0] | undefined;

    res.json({ feedback: updated ? mapFeedbackRow(updated) : null });
  });

  // Strictly ADMIN-ONLY: delete a feedback item
  router.delete('/admin/feedbacks/:id', (req, res) => {
    const resolved = requireAdmin(req, res);
    if (!resolved) return;

    const feedbackId = Number(req.params.id);
    if (!Number.isInteger(feedbackId) || feedbackId <= 0) {
      res.status(400).json({ error: { code: 'VALIDATION', message: 'Identificador inválido.' } });
      return;
    }

    const info = authDb.prepare('DELETE FROM user_feedbacks WHERE id = ?').run(feedbackId);
    if (info.changes === 0) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Feedback não encontrado.' } });
      return;
    }

    res.json({ ok: true });
  });

  // ==================== PLATFORM UPDATES & SURVEYS ("NOVIDADES E PESQUISAS") ====================

  const parseJsonStringArray = (raw: string | null | undefined): string[] => {
    try {
      const parsed = JSON.parse(raw || '[]');
      if (Array.isArray(parsed)) {
        return parsed.filter((x): x is string => typeof x === 'string' && x.trim().length > 0);
      }
    } catch {
      // ignore invalid json
    }
    return [];
  };

  const mapUpdateRow = (row: {
    id: number;
    slug: string;
    version_label: string | null;
    title: string;
    summary: string;
    highlights_json: string;
    category: string;
    display_mode?: string | null;
    created_by_user_id: number | null;
    created_by_name: string | null;
    published_at: number;
    created_at: number;
    seen_at: number | null;
  }): AppUpdateRecord => ({
    id: Number(row.id),
    slug: row.slug,
    version_label: row.version_label ?? null,
    title: row.title,
    summary: row.summary,
    highlights: parseJsonStringArray(row.highlights_json),
    category: (row.category || 'recurso') as AppUpdateCategory,
    display_mode: row.display_mode === 'text' ? ('text' as AppUpdateDisplayMode) : 'full',
    created_by_user_id:
      row.created_by_user_id !== null && row.created_by_user_id !== undefined
        ? Number(row.created_by_user_id)
        : null,
    created_by_name: row.created_by_name ?? null,
    published_at: Number(row.published_at),
    created_at: Number(row.created_at),
    seen: row.seen_at !== null && row.seen_at !== undefined,
    seen_at: row.seen_at !== null && row.seen_at !== undefined ? Number(row.seen_at) : null,
  });

  const buildUpdatesPayloadForUser = (userId: number, includeAdminDetails: boolean): AppUpdatesPayload => {
    const rows = authDb
      .prepare(
        `SELECT a.*, u.display_name as created_by_name, usu.seen_at
         FROM app_updates a
         LEFT JOIN users u ON u.id = a.created_by_user_id
         LEFT JOIN user_seen_updates usu ON usu.update_id = a.id AND usu.user_id = ?
         ORDER BY a.published_at DESC, a.id DESC`
      )
      .all(userId) as Array<Parameters<typeof mapUpdateRow>[0]>;

    const updates = rows.map(mapUpdateRow);
    const unreadUpdates = updates.filter((u) => !u.seen);

    const surveyRows = authDb
      .prepare(
        `SELECT s.*, u.display_name as created_by_name
         FROM app_surveys s
         LEFT JOIN users u ON u.id = s.created_by_user_id
         ${includeAdminDetails ? '' : 'WHERE s.active = 1'}
         ORDER BY s.active DESC, s.published_at DESC, s.id DESC`
      )
      .all() as Array<{
      id: number;
      slug: string;
      title: string;
      description: string | null;
      question_type: string;
      options_json: string;
      allow_custom_text: number;
      active: number;
      created_by_user_id: number | null;
      created_by_name: string | null;
      published_at: number;
      created_at: number;
      updated_at: number;
    }>;

    const myResponseRows = authDb
      .prepare('SELECT * FROM app_survey_responses WHERE user_id = ?')
      .all(userId) as Array<{
      survey_id: number;
      selected_options_json: string;
      text_answer: string | null;
      dismissed: number;
      updated_at: number;
    }>;
    const myResponseMap = new Map<number, AppSurveyMyResponse>();
    for (const r of myResponseRows) {
      const selectedOptions = parseJsonStringArray(r.selected_options_json);
      const textAnswer = r.text_answer && r.text_answer.trim().length > 0 ? r.text_answer.trim() : null;
      const answered = selectedOptions.length > 0 || textAnswer !== null;
      myResponseMap.set(Number(r.survey_id), {
        selected_options: selectedOptions,
        text_answer: textAnswer,
        dismissed: Boolean(r.dismissed) && !answered,
        answered,
        updated_at: Number(r.updated_at),
      });
    }

    const adminResponsesBySurvey = new Map<number, AppSurveyAdminResponseItem[]>();
    if (includeAdminDetails && surveyRows.length > 0) {
      const allRespRows = authDb
        .prepare(
          `SELECT r.id, r.survey_id, r.user_id, r.selected_options_json, r.text_answer, r.dismissed, r.updated_at,
                  u.display_name, u.username, u.avatar_color, u.avatar_url
           FROM app_survey_responses r
           JOIN users u ON u.id = r.user_id
           WHERE u.deleted_at IS NULL
           ORDER BY r.updated_at DESC, r.id DESC`
        )
        .all() as Array<{
        id: number;
        survey_id: number;
        user_id: number;
        selected_options_json: string;
        text_answer: string | null;
        dismissed: number;
        updated_at: number;
        display_name: string;
        username: string;
        avatar_color: string;
        avatar_url: string | null;
      }>;

      for (const rr of allRespRows) {
        const selectedOptions = parseJsonStringArray(rr.selected_options_json);
        const textAnswer = rr.text_answer && rr.text_answer.trim().length > 0 ? rr.text_answer.trim() : null;
        if (selectedOptions.length === 0 && textAnswer === null) continue;
        const sid = Number(rr.survey_id);
        const list = adminResponsesBySurvey.get(sid) ?? [];
        list.push({
          id: Number(rr.id),
          user_id: Number(rr.user_id),
          display_name: rr.display_name,
          username: rr.username,
          avatar_color: rr.avatar_color || '#8B5CF6',
          avatar_url: rr.avatar_url ?? null,
          selected_options: selectedOptions,
          text_answer: textAnswer,
          updated_at: Number(rr.updated_at),
        });
        adminResponsesBySurvey.set(sid, list);
      }
    }

    const surveys: AppSurveyRecord[] = surveyRows.map((row) => {
      const id = Number(row.id);
      const options = parseJsonStringArray(row.options_json);
      const questionType = (
        row.question_type === 'text' || row.question_type === 'multi_choice' ? row.question_type : 'single_choice'
      ) as SurveyQuestionType;

      const base: AppSurveyRecord = {
        id,
        slug: row.slug,
        title: row.title,
        description: row.description ?? null,
        question_type: questionType,
        options,
        allow_custom_text: Boolean(row.allow_custom_text),
        active: Boolean(row.active),
        created_by_user_id:
          row.created_by_user_id !== null && row.created_by_user_id !== undefined
            ? Number(row.created_by_user_id)
            : null,
        created_by_name: row.created_by_name ?? null,
        published_at: Number(row.published_at),
        created_at: Number(row.created_at),
        updated_at: Number(row.updated_at),
        myResponse: myResponseMap.get(id) ?? null,
      };

      if (includeAdminDetails) {
        const responses = adminResponsesBySurvey.get(id) ?? [];
        const totalResponses = responses.length;
        const optionCounts = new Map<string, number>();
        for (const opt of options) optionCounts.set(opt, 0);
        for (const resp of responses) {
          for (const chosen of resp.selected_options) {
            optionCounts.set(chosen, (optionCounts.get(chosen) ?? 0) + 1);
          }
        }
        const optionStats: AppSurveyOptionStat[] = options.map((opt) => {
          const count = optionCounts.get(opt) ?? 0;
          return {
            option: opt,
            count,
            pct: totalResponses > 0 ? Math.round((count / totalResponses) * 100) : 0,
          };
        });
        base.totalResponses = totalResponses;
        base.optionStats = optionStats;
        base.responses = responses;
      }

      return base;
    });

    const pendingSurveys = surveys.filter(
      (s) => s.active && (!s.myResponse || (!s.myResponse.answered && !s.myResponse.dismissed))
    );

    return {
      updates,
      unreadUpdates,
      latestUnread: unreadUpdates[0] ?? null,
      unreadCount: unreadUpdates.length,
      surveys,
      pendingSurveys,
      pendingSurveysCount: pendingSurveys.length,
    };
  };

  router.get('/auth/updates', (req, res) => {
    const resolved = requireAuth(req, res);
    if (!resolved) return;
    res.json(buildUpdatesPayloadForUser(resolved.user.id, resolved.user.role === 'admin'));
  });

  router.post('/auth/updates/mark-seen', (req, res) => {
    const resolved = requireAuth(req, res);
    if (!resolved) return;

    const schema = z.object({
      updateId: z.number().int().positive().optional(),
      markAll: z.boolean().optional(),
      dismissPendingSurveys: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body || {});
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION', message: 'Parâmetros inválidos.' } });
      return;
    }

    const now = Date.now();
    const { updateId, dismissPendingSurveys } = parsed.data;
    if (updateId) {
      authDb
        .prepare('INSERT OR IGNORE INTO user_seen_updates (user_id, update_id, seen_at) VALUES (?, ?, ?)')
        .run(resolved.user.id, updateId, now);
    } else {
      const allIds = authDb.prepare('SELECT id FROM app_updates').all() as Array<{ id: number }>;
      const stmt = authDb.prepare(
        'INSERT OR IGNORE INTO user_seen_updates (user_id, update_id, seen_at) VALUES (?, ?, ?)'
      );
      for (const row of allIds) {
        stmt.run(resolved.user.id, Number(row.id), now);
      }
    }

    if (dismissPendingSurveys) {
      const activeSurveys = authDb.prepare('SELECT id FROM app_surveys WHERE active = 1').all() as Array<{
        id: number;
      }>;
      const upsertDismiss = authDb.prepare(
        `INSERT INTO app_survey_responses (survey_id, user_id, selected_options_json, text_answer, dismissed, created_at, updated_at)
         VALUES (?, ?, '[]', NULL, 1, ?, ?)
         ON CONFLICT(survey_id, user_id) DO NOTHING`
      );
      for (const s of activeSurveys) {
        upsertDismiss.run(Number(s.id), resolved.user.id, now, now);
      }
    }

    res.json(buildUpdatesPayloadForUser(resolved.user.id, resolved.user.role === 'admin'));
  });

  // Respond to an active survey (any authenticated user)
  router.post('/auth/surveys/:id/respond', (req, res) => {
    const resolved = requireAuth(req, res);
    if (!resolved) return;

    const surveyId = Number(req.params.id);
    if (!Number.isInteger(surveyId) || surveyId <= 0) {
      res.status(400).json({ error: { code: 'VALIDATION', message: 'Pesquisa inválida.' } });
      return;
    }

    const surveyRow = authDb.prepare('SELECT * FROM app_surveys WHERE id = ?').get(surveyId) as
      | {
          id: number;
          question_type: string;
          options_json: string;
          allow_custom_text: number;
          active: number;
        }
      | undefined;

    if (!surveyRow) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Pesquisa não encontrada.' } });
      return;
    }
    if (!surveyRow.active) {
      res.status(400).json({ error: { code: 'CLOSED', message: 'Esta pesquisa já foi encerrada.' } });
      return;
    }

    const schema = z.object({
      selectedOptions: z.array(z.string().trim().min(1).max(200)).max(25).default([]),
      textAnswer: z.string().trim().max(2000).nullable().optional(),
    });
    const parsed = schema.safeParse(req.body || {});
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION', message: 'Dados da resposta inválidos.' } });
      return;
    }

    const allowedOptions = parseJsonStringArray(surveyRow.options_json);
    const allowedSet = new Set(allowedOptions);
    const dedupedSelected = Array.from(new Set(parsed.data.selectedOptions.filter((opt) => allowedSet.has(opt))));
    const textAnswer =
      parsed.data.textAnswer && parsed.data.textAnswer.trim().length > 0 ? parsed.data.textAnswer.trim() : null;

    if (surveyRow.question_type === 'text') {
      if (!textAnswer || textAnswer.length < 2) {
        res.status(400).json({ error: { code: 'VALIDATION', message: 'Escreva sua resposta antes de enviar.' } });
        return;
      }
    } else if (surveyRow.question_type === 'single_choice') {
      if (dedupedSelected.length !== 1 && !(surveyRow.allow_custom_text && textAnswer)) {
        res.status(400).json({ error: { code: 'VALIDATION', message: 'Selecione uma opção para responder.' } });
        return;
      }
    } else if (dedupedSelected.length === 0 && !(surveyRow.allow_custom_text && textAnswer)) {
      res.status(400).json({ error: { code: 'VALIDATION', message: 'Selecione ao menos uma opção.' } });
      return;
    }

    const finalSelected =
      surveyRow.question_type === 'text'
        ? []
        : surveyRow.question_type === 'single_choice'
          ? dedupedSelected.slice(0, 1)
          : dedupedSelected;

    const now = Date.now();
    authDb
      .prepare(
        `INSERT INTO app_survey_responses (survey_id, user_id, selected_options_json, text_answer, dismissed, created_at, updated_at)
         VALUES (?, ?, ?, ?, 0, ?, ?)
         ON CONFLICT(survey_id, user_id) DO UPDATE SET
           selected_options_json = excluded.selected_options_json,
           text_answer = excluded.text_answer,
           dismissed = 0,
           updated_at = excluded.updated_at`
      )
      .run(surveyId, resolved.user.id, JSON.stringify(finalSelected), textAnswer, now, now);

    res.json(buildUpdatesPayloadForUser(resolved.user.id, resolved.user.role === 'admin'));
  });

  // Dismiss a survey prompt without answering yet (stops auto-popup)
  router.post('/auth/surveys/:id/dismiss', (req, res) => {
    const resolved = requireAuth(req, res);
    if (!resolved) return;

    const surveyId = Number(req.params.id);
    if (!Number.isInteger(surveyId) || surveyId <= 0) {
      res.status(400).json({ error: { code: 'VALIDATION', message: 'Pesquisa inválida.' } });
      return;
    }

    const now = Date.now();
    authDb
      .prepare(
        `INSERT INTO app_survey_responses (survey_id, user_id, selected_options_json, text_answer, dismissed, created_at, updated_at)
         VALUES (?, ?, '[]', NULL, 1, ?, ?)
         ON CONFLICT(survey_id, user_id) DO NOTHING`
      )
      .run(surveyId, resolved.user.id, now, now);

    res.json(buildUpdatesPayloadForUser(resolved.user.id, resolved.user.role === 'admin'));
  });

  // Strictly ADMIN-ONLY: publish a new update announcement (full release note or text-only message)
  router.post('/admin/updates', (req, res) => {
    const resolved = requireAdmin(req, res);
    if (!resolved) return;

    const schema = z
      .object({
        displayMode: z.enum(['full', 'text']).default('full'),
        title: z.string().trim().max(140).optional().default(''),
        summary: z.string().trim().max(2000),
        highlights: z.array(z.string().trim().min(2).max(260)).max(10).default([]),
        versionLabel: z.string().trim().max(40).nullable().optional(),
        category: z.enum(['recurso', 'melhoria', 'correcao', 'aviso']).default('recurso'),
      })
      .superRefine((val, ctx) => {
        if (val.displayMode === 'text') {
          if (val.summary.trim().length < 2) {
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              message: 'Digite o texto do comunicado para publicar.',
              path: ['summary'],
            });
          }
        } else {
          if (val.title.trim().length < 3) {
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              message: 'Informe o título da atualização.',
              path: ['title'],
            });
          }
          if (val.summary.trim().length < 5) {
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              message: 'Descreva o resumo da atualização.',
              path: ['summary'],
            });
          }
        }
      });

    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: { code: 'VALIDATION', message: parsed.error.issues[0]?.message || 'Dados inválidos.' },
      });
      return;
    }

    const d = parsed.data;
    const now = Date.now();
    const slug = `update-${now.toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    const isTextMode = d.displayMode === 'text';

    const info = authDb
      .prepare(
        `INSERT INTO app_updates
          (slug, version_label, title, summary, highlights_json, category, display_mode, created_by_user_id, published_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        slug,
        isTextMode ? null : d.versionLabel || 'Nova atualização',
        d.title.trim(),
        d.summary.trim(),
        JSON.stringify(isTextMode ? [] : d.highlights),
        isTextMode ? 'aviso' : d.category,
        d.displayMode,
        resolved.user.id,
        now,
        now
      );

    const createdId = Number(info.lastInsertRowid);
    const payload = buildUpdatesPayloadForUser(resolved.user.id, true);
    const created = payload.updates.find((u) => u.id === createdId) ?? null;

    res.status(201).json({ update: created, payload });
  });

  router.delete('/admin/updates/:id', (req, res) => {
    const resolved = requireAdmin(req, res);
    if (!resolved) return;

    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: { code: 'VALIDATION', message: 'Identificador inválido.' } });
      return;
    }
    const info = authDb.prepare('DELETE FROM app_updates WHERE id = ?').run(id);
    if (info.changes === 0) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Atualização não encontrada.' } });
      return;
    }
    res.json({ ok: true, payload: buildUpdatesPayloadForUser(resolved.user.id, true) });
  });

  // Strictly ADMIN-ONLY: create, toggle, and delete user surveys ("Pesquisas")
  router.post('/admin/surveys', (req, res) => {
    const resolved = requireAdmin(req, res);
    if (!resolved) return;

    const schema = z
      .object({
        title: z.string().trim().min(3, 'Informe a pergunta ou título da pesquisa.').max(200),
        description: z.string().trim().max(600).nullable().optional(),
        questionType: z.enum(['text', 'single_choice', 'multi_choice']).default('single_choice'),
        options: z.array(z.string().trim().min(1).max(160)).max(15).default([]),
        allowCustomText: z.boolean().default(false),
      })
      .superRefine((val, ctx) => {
        if (val.questionType !== 'text') {
          const uniqueOpts = Array.from(new Set(val.options.map((o) => o.trim()).filter(Boolean)));
          if (uniqueOpts.length < 2) {
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              message: 'Adicione pelo menos 2 opções diferentes para seleção.',
              path: ['options'],
            });
          }
        }
      });

    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: { code: 'VALIDATION', message: parsed.error.issues[0]?.message || 'Dados da pesquisa inválidos.' },
      });
      return;
    }

    const d = parsed.data;
    const cleanOptions =
      d.questionType === 'text' ? [] : Array.from(new Set(d.options.map((o) => o.trim()).filter(Boolean)));
    const now = Date.now();
    const slug = `survey-${now.toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

    const info = authDb
      .prepare(
        `INSERT INTO app_surveys
          (slug, title, description, question_type, options_json, allow_custom_text, active, created_by_user_id, published_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?)`
      )
      .run(
        slug,
        d.title.trim(),
        d.description && d.description.trim().length > 0 ? d.description.trim() : null,
        d.questionType,
        JSON.stringify(cleanOptions),
        d.questionType !== 'text' && d.allowCustomText ? 1 : 0,
        resolved.user.id,
        now,
        now,
        now
      );

    const createdId = Number(info.lastInsertRowid);
    const payload = buildUpdatesPayloadForUser(resolved.user.id, true);
    const created = payload.surveys.find((s) => s.id === createdId) ?? null;

    res.status(201).json({ survey: created, payload });
  });

  router.patch('/admin/surveys/:id', (req, res) => {
    const resolved = requireAdmin(req, res);
    if (!resolved) return;

    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: { code: 'VALIDATION', message: 'Pesquisa inválida.' } });
      return;
    }

    const schema = z.object({
      active: z.boolean(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION', message: 'Parâmetro inválido.' } });
      return;
    }

    const info = authDb
      .prepare('UPDATE app_surveys SET active = ?, updated_at = ? WHERE id = ?')
      .run(parsed.data.active ? 1 : 0, Date.now(), id);
    if (info.changes === 0) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Pesquisa não encontrada.' } });
      return;
    }

    res.json({ payload: buildUpdatesPayloadForUser(resolved.user.id, true) });
  });

  router.delete('/admin/surveys/:id', (req, res) => {
    const resolved = requireAdmin(req, res);
    if (!resolved) return;

    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: { code: 'VALIDATION', message: 'Pesquisa inválida.' } });
      return;
    }

    const info = authDb.prepare('DELETE FROM app_surveys WHERE id = ?').run(id);
    if (info.changes === 0) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Pesquisa não encontrada.' } });
      return;
    }

    res.json({ ok: true, payload: buildUpdatesPayloadForUser(resolved.user.id, true) });
  });
}
