import { z } from 'zod';
import {
  AUTH_PROFILE_COLORS,
  buildUniqueDbKey,
  createSessionRecord,
  getSaoPauloDateIso,
  getSaoPauloDateIsoDaysAgo,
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
  AdminAuditLogItem,
  AdminFeedbacksPayload,
  AdminOnlineUserItem,
  AdminRecentActivityItem,
  AdminStatsPeriod,
  AdminTopVisitorItem,
  AdminUserDailyPresencePoint,
  AdminUserRecord,
  AppSurveyAdminResponseItem,
  AppSurveyMyResponse,
  AppSurveyOptionStat,
  AppSurveyRecord,
  AppUpdateCategory,
  AppUpdateDisplayMode,
  AppUpdateRecord,
  AppUpdatesPayload,
  CountdownPresetRecord,
  FeedbackCategory,
  FeedbackCommentAuthorRole,
  FeedbackCommentRecord,
  FeedbackNotificationEventType,
  FeedbackNotificationRecord,
  FeedbackNotificationsPayload,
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
  flushWorkspaceIfExists?(dbKey: string): Promise<void> | void;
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

  const logAdminAction = (
    adminUserId: number | null,
    targetUserId: number | null,
    action: string,
    details?: string | null
  ): void => {
    try {
      authDb
        .prepare(
          `INSERT INTO admin_audit_logs (admin_user_id, target_user_id, action, details, created_at)
           VALUES (?, ?, ?, ?, ?)`
        )
        .run(adminUserId, targetUserId, action, details ? details.slice(0, 280) : null, Date.now());
    } catch {
      // ignore audit write errors so primary operation succeeds
    }
  };

  type RawCountdownPresetRow = {
    id: number;
    preset_key: string;
    label: string;
    title: string;
    default_date: string | null;
    color: string;
    pinned_default: number;
    position: number;
    sync_to_users: number;
    deleted_at: number | null;
    created_at: number;
    updated_at: number;
  };

  const mapCountdownPresetRow = (row: RawCountdownPresetRow): CountdownPresetRecord => ({
    id: Number(row.id),
    preset_key: row.preset_key,
    label: row.label,
    title: row.title,
    default_date: row.default_date ?? null,
    color: row.color || '#FF7A1F',
    pinned_default: Number(row.pinned_default ?? 1),
    position: Number(row.position ?? 0),
    sync_to_users: Number(row.sync_to_users ?? 0),
    created_at: Number(row.created_at),
    updated_at: Number(row.updated_at),
  });

  const listActiveCountdownPresets = (): CountdownPresetRecord[] => {
    const rows = authDb
      .prepare(
        `SELECT * FROM countdown_presets
         WHERE deleted_at IS NULL
         ORDER BY position ASC, id ASC`
      )
      .all() as RawCountdownPresetRow[];
    return rows.map(mapCountdownPresetRow);
  };

  const ensureDdaysPresetKeyColumn = (wsDb: DbLike): void => {
    const cols = wsDb.prepare('PRAGMA table_info(ddays)').all() as Array<{ name: string }>;
    if (!cols.some((c) => c.name === 'preset_key')) {
      wsDb.exec('ALTER TABLE ddays ADD COLUMN preset_key TEXT');
      wsDb.exec('CREATE INDEX IF NOT EXISTS idx_ddays_preset_key ON ddays(preset_key)');
    }
  };

  const findMatchingWorkspaceDdays = (
    wsDb: DbLike,
    presetKey: string,
    matchTitles: string[]
  ): Array<{ id: number; title: string; date: string; color: string; pinned: number; preset_key: string | null }> => {
    ensureDdaysPresetKeyColumn(wsDb);
    const normalizedTitles = Array.from(
      new Set(matchTitles.map((t) => t.trim().toLowerCase()).filter((t) => t.length > 0))
    );
    const clauses: string[] = ['preset_key = ?'];
    const params: unknown[] = [presetKey];

    if (normalizedTitles.length > 0) {
      clauses.push(`LOWER(TRIM(title)) IN (${normalizedTitles.map(() => '?').join(',')})`);
      params.push(...normalizedTitles);
    }

    if (presetKey === 'enem-dia-1') {
      clauses.push("(LOWER(title) LIKE '%enem%1º dia%' OR LOWER(title) LIKE '%enem%1o dia%' OR LOWER(title) LIKE '%enem — 1%')");
    } else if (presetKey === 'enem-dia-2') {
      clauses.push("(LOWER(title) LIKE '%enem%2º dia%' OR LOWER(title) LIKE '%enem%2o dia%' OR LOWER(title) LIKE '%enem — 2%')");
    }

    return wsDb
      .prepare(
        `SELECT id, title, date, color, pinned, preset_key
         FROM ddays
         WHERE deleted_at IS NULL AND (${clauses.join(' OR ')})`
      )
      .all(...params) as Array<{
      id: number;
      title: string;
      date: string;
      color: string;
      pinned: number;
      preset_key: string | null;
    }>;
  };

  const syncPresetToSingleWorkspace = (
    wsDb: DbLike,
    opts: {
      presetKey: string;
      title: string;
      defaultDate: string | null;
      color: string;
      pinnedDefault: number;
      matchTitles: string[];
      mode: 'upsert' | 'update_only' | 'delete';
      updatePinned?: boolean;
    },
    now: number
  ): boolean => {
    const matched = findMatchingWorkspaceDdays(wsDb, opts.presetKey, opts.matchTitles);

    if (opts.mode === 'delete') {
      if (matched.length === 0) return false;
      const stmt = wsDb.prepare('UPDATE ddays SET deleted_at = ?, updated_at = ? WHERE id = ?');
      for (const row of matched) {
        stmt.run(now, now, row.id);
      }
      return true;
    }

    let changed = false;
    if (matched.length > 0) {
      const updateStmt = wsDb.prepare(
        'UPDATE ddays SET title = ?, date = ?, color = ?, pinned = ?, archived = 0, preset_key = ?, updated_at = ? WHERE id = ?'
      );
      for (const row of matched) {
        const nextDate = opts.defaultDate ?? row.date;
        const nextPinned = opts.updatePinned ? (opts.pinnedDefault ? 1 : 0) : Number(row.pinned);
        updateStmt.run(opts.title, nextDate, opts.color, nextPinned, opts.presetKey, now, row.id);
        changed = true;
      }
    } else if (opts.mode === 'upsert' && opts.defaultDate) {
      wsDb
        .prepare(
          'INSERT INTO ddays (title, date, color, pinned, archived, preset_key, created_at, updated_at) VALUES (?, ?, ?, ?, 0, ?, ?, ?)'
        )
        .run(opts.title, opts.defaultDate, opts.color, opts.pinnedDefault ? 1 : 0, opts.presetKey, now, now);
      changed = true;
    }

    if (opts.defaultDate) {
      if (opts.presetKey === 'enem-dia-1') {
        wsDb
          .prepare('UPDATE cycles SET enem_day1 = ?, updated_at = ? WHERE deleted_at IS NULL AND active = 1')
          .run(opts.defaultDate, now);
      } else if (opts.presetKey === 'enem-dia-2') {
        wsDb
          .prepare('UPDATE cycles SET enem_day2 = ?, updated_at = ? WHERE deleted_at IS NULL AND active = 1')
          .run(opts.defaultDate, now);
      }
    }

    return changed;
  };

  const syncAllSyncedPresetsToWorkspace = async (dbKey: string): Promise<void> => {
    const wsDb = await runtime.getWorkspaceDbIfExists(dbKey);
    if (!wsDb) return;
    const now = Date.now();
    const rows = authDb
      .prepare('SELECT * FROM countdown_presets WHERE sync_to_users = 1 ORDER BY position ASC, id ASC')
      .all() as RawCountdownPresetRow[];

    let changed = false;
    for (const row of rows) {
      const didChange = syncPresetToSingleWorkspace(
        wsDb,
        {
          presetKey: row.preset_key,
          title: row.title,
          defaultDate: row.default_date ?? null,
          color: row.color || '#FF7A1F',
          pinnedDefault: Number(row.pinned_default ?? 1),
          matchTitles: [row.title, row.label],
          mode: row.deleted_at !== null ? 'delete' : 'upsert',
        },
        now
      );
      if (didChange) changed = true;
    }
    if (changed && runtime.flushWorkspaceIfExists) {
      await runtime.flushWorkspaceIfExists(dbKey);
    }
  };

  const propagatePresetAcrossAllWorkspaces = async (opts: {
    presetKey: string;
    title: string;
    defaultDate: string | null;
    color: string;
    pinnedDefault: number;
    matchTitles: string[];
    mode: 'upsert' | 'update_only' | 'delete';
    updatePinned?: boolean;
  }): Promise<number> => {
    const userRows = authDb
      .prepare('SELECT id, db_key FROM users WHERE deleted_at IS NULL')
      .all() as Array<{ id: number; db_key: string }>;
    const now = Date.now();
    let updatedWorkspaces = 0;
    for (const u of userRows) {
      const wsDb = await runtime.getWorkspaceDbIfExists(u.db_key);
      if (!wsDb) continue;
      const didChange = syncPresetToSingleWorkspace(wsDb, opts, now);
      if (didChange) {
        updatedWorkspaces += 1;
        if (runtime.flushWorkspaceIfExists) {
          await runtime.flushWorkspaceIfExists(u.db_key);
        }
      }
    }
    return updatedWorkspaces;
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
        isGhost: Boolean(resolved && Number(resolved.session.is_ghost ?? 0) === 1),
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
      isGhost: Boolean(resolved && Number(resolved.session.is_ghost ?? 0) === 1),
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
    await syncAllSyncedPresetsToWorkspace(updatedAdmin.db_key);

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
      reactivate: z.boolean().optional().default(false),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: { code: 'VALIDATION', message: parsed.error.issues[0]?.message || 'Preencha usuário e senha.' },
      });
      return;
    }

    const { profileId, username, password, rememberDevice, reactivate } = parsed.data;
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

    // Only disclose disabled status AFTER verifying credentials (prevents account enumeration)
    if (user.disabled_at) {
      if (!reactivate) {
        res.status(403).json({
          error: {
            code: 'ACCOUNT_DISABLED',
            message: 'Esta conta foi desativada por inatividade. Você pode reativá-la agora.',
            details: {
              disabledAt: Number(user.disabled_at),
              disabledReason: user.disabled_reason || 'Inatividade',
              displayName: user.display_name,
              username: user.username,
            },
          },
        });
        return;
      }
      authDb
        .prepare(
          'UPDATE users SET disabled_at = NULL, disabled_reason = NULL, disabled_by_user_id = NULL, updated_at = ? WHERE id = ?'
        )
        .run(Date.now(), user.id);
      logAdminAction(user.id, user.id, 'user_self_reactivated', `Conta @${user.username} reativada pelo próprio usuário`);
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
    await syncAllSyncedPresetsToWorkspace(user.db_key);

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

    // Ghost impersonation is completely invisible: do not record IPs, devices, visits, or site time
    if (Number(resolved.session.is_ghost ?? 0) === 1) {
      res.json({ ok: true, ghost: true });
      return;
    }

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

    const prevSessionSeenAt = Number(resolved.session.last_seen_at || 0);
    const prevUserSeenAt = Number(resolved.user.last_seen_at || 0);
    const todayIso = getSaoPauloDateIso(now);

    authDb
      .prepare('UPDATE auth_sessions SET last_seen_at = ?, ip_address = ?, device_label = ?, device_type = ? WHERE id = ?')
      .run(now, cleanIp, cleanDevice, deviceType, resolved.session.id);

    const existingDaily = authDb
      .prepare('SELECT open_count FROM user_presence_daily WHERE user_id = ? AND date_iso = ?')
      .get(resolved.user.id, todayIso) as { open_count: number } | undefined;

    const reopenedAfterIdle = prevUserSeenAt > 0 && now - prevUserSeenAt > 15 * 60_000;
    const shouldCountOpen = Boolean(parsed.data.isVisit) || !existingDaily || reopenedAfterIdle;
    const openInc = shouldCountOpen ? 1 : 0;
    const deskOpenInc = shouldCountOpen && deviceType === 'desktop' ? 1 : 0;
    const mobOpenInc = shouldCountOpen && deviceType === 'mobile' ? 1 : 0;

    let addSec = 0;
    if (!parsed.data.isVisit) {
      const deltaMs = prevSessionSeenAt > 0 ? now - prevSessionSeenAt : 0;
      addSec = deltaMs > 0 && deltaMs <= 120_000 ? Math.round(deltaMs / 1000) : 0;
    }

    authDb
      .prepare(
        `INSERT INTO user_presence_daily
          (user_id, date_iso, open_count, desktop_open_count, mobile_open_count, site_time_sec, desktop_time_sec, mobile_time_sec, last_seen_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(user_id, date_iso) DO UPDATE SET
           open_count = open_count + excluded.open_count,
           desktop_open_count = desktop_open_count + excluded.desktop_open_count,
           mobile_open_count = mobile_open_count + excluded.mobile_open_count,
           site_time_sec = site_time_sec + excluded.site_time_sec,
           desktop_time_sec = desktop_time_sec + excluded.desktop_time_sec,
           mobile_time_sec = mobile_time_sec + excluded.mobile_time_sec,
           last_seen_at = excluded.last_seen_at`
      )
      .run(
        resolved.user.id,
        todayIso,
        openInc,
        deskOpenInc,
        mobOpenInc,
        addSec,
        deviceType === 'desktop' ? addSec : 0,
        deviceType === 'mobile' ? addSec : 0,
        now
      );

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
        .prepare(
          `UPDATE users
           SET last_seen_at = ?, last_ip = ?, last_device = ?, last_device_type = ?,
               total_site_time_sec = COALESCE(total_site_time_sec, 0) + ?
           WHERE id = ?`
        )
        .run(now, cleanIp, cleanDevice, deviceType, addSec, resolved.user.id);
    }

    res.json({ ok: true, deviceType, lastSeenAt: now });
  });

  // Mark one-time onboarding welcome guide as seen for the current user
  router.post('/auth/onboarding/seen', (req, res) => {
    const resolved = requireAuth(req, res);
    if (!resolved) return;

    if (Number(resolved.session.is_ghost ?? 0) === 1) {
      res.json({
        ok: true,
        user: toAuthenticatedUser(resolved.user, Boolean(getValidatedAdminPasscode(runtime))),
      });
      return;
    }

    const now = Date.now();
    authDb
      .prepare('UPDATE users SET onboarding_seen_at = COALESCE(onboarding_seen_at, ?), updated_at = ? WHERE id = ?')
      .run(now, now, resolved.user.id);

    const updated = authDb.prepare('SELECT * FROM users WHERE id = ?').get(resolved.user.id) as AuthUserRow;
    res.json({
      ok: true,
      user: toAuthenticatedUser(updated, Boolean(getValidatedAdminPasscode(runtime))),
    });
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

  // Authenticated user's own connected devices / IPs (never includes admin ghost sessions)
  router.get('/auth/sessions', (req, res) => {
    const resolved = requireAuth(req, res);
    if (!resolved) return;

    const now = Date.now();
    const rows = authDb
      .prepare(
        `SELECT * FROM auth_sessions
         WHERE user_id = ? AND COALESCE(is_ghost, 0) = 0 AND revoked_at IS NULL AND expires_at > ?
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

    const rawPeriod = typeof req.query.period === 'string' ? req.query.period : 'all';
    const period: AdminStatsPeriod = rawPeriod === '7d' || rawPeriod === '30d' ? rawPeriod : 'all';
    const cutoffIso =
      period === '7d'
        ? getSaoPauloDateIsoDaysAgo(6)
        : period === '30d'
          ? getSaoPauloDateIsoDaysAgo(29)
          : null;
    const chartCutoffIso = getSaoPauloDateIsoDaysAgo(13);

    const now = Date.now();
    const ONLINE_WINDOW_MS = 90_000;
    const userRows = authDb
      .prepare(
        `SELECT * FROM users
         WHERE deleted_at IS NULL
         ORDER BY CASE WHEN disabled_at IS NOT NULL THEN 2 WHEN role = 'admin' THEN 0 ELSE 1 END, created_at ASC, id ASC`
      )
      .all() as AuthUserRow[];

    const sessionRows = authDb
      .prepare(
        `SELECT * FROM auth_sessions
         WHERE COALESCE(is_ghost, 0) = 0 AND revoked_at IS NULL AND expires_at > ?
         ORDER BY last_seen_at DESC, id DESC`
      )
      .all(now) as AuthSessionRow[];

    const sessionsByUser = new Map<number, AuthSessionRow[]>();
    for (const s of sessionRows) {
      const arr = sessionsByUser.get(s.user_id) || [];
      arr.push(s);
      sessionsByUser.set(s.user_id, arr);
    }

    // Aggregate daily presence for the selected period + 14-day series per user
    type DailyRow = {
      user_id: number;
      date_iso: string;
      open_count: number;
      desktop_open_count: number;
      mobile_open_count: number;
      site_time_sec: number;
      desktop_time_sec: number;
      mobile_time_sec: number;
    };
    const dailyRows = (
      cutoffIso
        ? authDb
            .prepare(
              `SELECT user_id, date_iso, open_count, desktop_open_count, mobile_open_count, site_time_sec, desktop_time_sec, mobile_time_sec
               FROM user_presence_daily
               WHERE date_iso >= ?`
            )
            .all(cutoffIso < chartCutoffIso ? cutoffIso : chartCutoffIso)
        : authDb
            .prepare(
              `SELECT user_id, date_iso, open_count, desktop_open_count, mobile_open_count, site_time_sec, desktop_time_sec, mobile_time_sec
               FROM user_presence_daily`
            )
            .all()
    ) as DailyRow[];

    const periodAggByUser = new Map<
      number,
      {
        open_count: number;
        desktop_open_count: number;
        mobile_open_count: number;
        site_time_sec: number;
        desktop_time_sec: number;
        mobile_time_sec: number;
        active_days: number;
      }
    >();
    const seriesByUser = new Map<number, AdminUserDailyPresencePoint[]>();

    for (const row of dailyRows) {
      const uid = Number(row.user_id);
      if (!cutoffIso || row.date_iso >= cutoffIso) {
        const cur = periodAggByUser.get(uid) || {
          open_count: 0,
          desktop_open_count: 0,
          mobile_open_count: 0,
          site_time_sec: 0,
          desktop_time_sec: 0,
          mobile_time_sec: 0,
          active_days: 0,
        };
        cur.open_count += Number(row.open_count || 0);
        cur.desktop_open_count += Number(row.desktop_open_count || 0);
        cur.mobile_open_count += Number(row.mobile_open_count || 0);
        cur.site_time_sec += Number(row.site_time_sec || 0);
        cur.desktop_time_sec += Number(row.desktop_time_sec || 0);
        cur.mobile_time_sec += Number(row.mobile_time_sec || 0);
        if (Number(row.open_count || 0) > 0 || Number(row.site_time_sec || 0) > 0) {
          cur.active_days += 1;
        }
        periodAggByUser.set(uid, cur);
      }

      if (row.date_iso >= chartCutoffIso) {
        const list = seriesByUser.get(uid) || [];
        list.push({
          date_iso: row.date_iso,
          open_count: Number(row.open_count || 0),
          site_time_sec: Number(row.site_time_sec || 0),
          desktop_time_sec: Number(row.desktop_time_sec || 0),
          mobile_time_sec: Number(row.mobile_time_sec || 0),
        });
        seriesByUser.set(uid, list);
      }
    }

    const result: AdminUserRecord[] = [];
    const onlineNow: AdminOnlineUserItem[] = [];
    const topVisitors: AdminTopVisitorItem[] = [];
    const recentActivity: AdminRecentActivityItem[] = [];

    let activeUsersCount = 0;
    let disabledUsersCount = 0;
    let inactive30dCount = 0;
    let periodSiteTimeSecSum = 0;
    let periodOpenCountSum = 0;
    let totalStudyHoursSum = 0;
    let recentStudyHoursSum = 0;
    let recentEssaysSum = 0;
    let recentExamsSum = 0;
    let recentQuestionsSum = 0;

    for (const u of userRows) {
      const wsDb = await runtime.getWorkspaceDbIfExists(u.db_key);
      const stats = readWorkspaceSummaryStats(wsDb, cutoffIso);
      const uSessions = (sessionsByUser.get(u.id) || []).map((s) => toSessionInfo(s, resolved.session.id));
      const isDisabled = Boolean(u.disabled_at);
      const isDemoUser = Number(u.is_demo ?? 0) === 1;

      const activeOnlineSessions = isDisabled
        ? []
        : uSessions.filter((s) => now - Number(s.last_seen_at || 0) <= ONLINE_WINDOW_MS);
      const userLastSeen = u.last_seen_at ? Number(u.last_seen_at) : null;
      const maxSessionSeen = uSessions.reduce((m, s) => Math.max(m, Number(s.last_seen_at || 0)), 0);
      const effectiveLastSeen = Math.max(userLastSeen ?? 0, maxSessionSeen, Number(stats.lastActivityAt ?? 0)) || null;
      const inactiveDays =
        effectiveLastSeen !== null
          ? Math.max(0, Math.floor((now - effectiveLastSeen) / 86_400_000))
          : Math.max(0, Math.floor((now - Number(u.created_at || now)) / 86_400_000));

      const onlineDeviceTypesSet = new Set<'desktop' | 'mobile'>();
      if (!isDisabled) {
        for (const s of activeOnlineSessions) {
          onlineDeviceTypesSet.add(s.device_type === 'mobile' ? 'mobile' : 'desktop');
        }
        if (activeOnlineSessions.length === 0 && effectiveLastSeen && now - effectiveLastSeen <= ONLINE_WINDOW_MS) {
          onlineDeviceTypesSet.add(u.last_device_type === 'mobile' ? 'mobile' : 'desktop');
        }
      }
      const isOnline = onlineDeviceTypesSet.size > 0;
      const onlineDeviceTypes = Array.from(onlineDeviceTypesSet);

      const legacyAccessCount = Math.max(0, Number(u.access_count ?? 0));
      const legacyDeskCount = Math.max(0, Number(u.desktop_access_count ?? 0));
      const legacyMobCount = Math.max(0, Number(u.mobile_access_count ?? 0));
      const legacySiteTimeSec = Math.max(0, Number(u.total_site_time_sec ?? 0));

      const pAgg = periodAggByUser.get(u.id);
      const periodOpenCount =
        period === 'all'
          ? Math.max(pAgg?.open_count ?? 0, legacyAccessCount)
          : pAgg?.open_count ?? 0;
      const periodDeskOpenCount =
        period === 'all'
          ? Math.max(pAgg?.desktop_open_count ?? 0, legacyDeskCount)
          : pAgg?.desktop_open_count ?? 0;
      const periodMobOpenCount =
        period === 'all'
          ? Math.max(pAgg?.mobile_open_count ?? 0, legacyMobCount)
          : pAgg?.mobile_open_count ?? 0;
      const periodSiteTimeSec =
        period === 'all'
          ? Math.max(pAgg?.site_time_sec ?? 0, legacySiteTimeSec)
          : pAgg?.site_time_sec ?? 0;
      const periodDeskTimeSec = pAgg?.desktop_time_sec ?? 0;
      const periodMobTimeSec = pAgg?.mobile_time_sec ?? 0;
      const periodActiveDays = pAgg?.active_days ?? (periodOpenCount > 0 ? 1 : 0);

      const lastDeviceType: 'desktop' | 'mobile' | null =
        u.last_device_type === 'mobile' || u.last_device_type === 'desktop'
          ? u.last_device_type
          : uSessions[0]?.device_type ?? null;

      if (isDisabled) {
        disabledUsersCount += 1;
      } else {
        activeUsersCount += 1;
        if (!isDemoUser && u.role !== 'admin' && inactiveDays >= 30) {
          inactive30dCount += 1;
        }
        if (!isDemoUser) {
          periodSiteTimeSecSum += periodSiteTimeSec;
          periodOpenCountSum += periodOpenCount;
          totalStudyHoursSum += stats.studyHours || 0;
          recentStudyHoursSum += stats.recentStudyHours || 0;
          recentEssaysSum += stats.recentEssaysCount || 0;
          recentExamsSum += stats.recentExamsCount || 0;
          recentQuestionsSum += stats.recentQuestionsCount || 0;
        }
      }

      if (isOnline && !isDemoUser && !isDisabled) {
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
          total_site_time_sec: legacySiteTimeSec,
        });
      }

      if (!isDemoUser && !isDisabled) {
        topVisitors.push({
          user_id: u.id,
          username: u.username,
          display_name: u.display_name,
          avatar_color: u.avatar_color,
          avatar_url: u.avatar_url ?? null,
          role: u.role,
          access_count: periodOpenCount,
          desktop_access_count: periodDeskOpenCount,
          mobile_access_count: periodMobOpenCount,
          open_count: periodOpenCount,
          desktop_open_count: periodDeskOpenCount,
          mobile_open_count: periodMobOpenCount,
          total_site_time_sec: periodSiteTimeSec,
          desktop_time_sec: periodDeskTimeSec,
          mobile_time_sec: periodMobTimeSec,
          active_days: periodActiveDays,
          last_seen_at: effectiveLastSeen,
          last_device_type: lastDeviceType,
          is_online: isOnline,
        });

        // Collect lightweight recent activity feed across users (essays, exams, study sessions)
        if (wsDb) {
          try {
            const essaysRows = wsDb
              .prepare(
                `SELECT id, theme, status, total, done_date, created_at
                 FROM essays WHERE deleted_at IS NULL
                 ORDER BY created_at DESC LIMIT 3`
              )
              .all() as Array<{
              id: number;
              theme: string;
              status: string;
              total: number | null;
              done_date: string;
              created_at: number;
            }>;
            for (const e of essaysRows) {
              const scoreLabel = e.total !== null && e.total !== undefined ? `${e.total} pts` : e.status === 'waiting' ? 'aguardando correção' : 'rascunho';
              recentActivity.push({
                id: `essay-${u.id}-${e.id}`,
                user_id: u.id,
                username: u.username,
                display_name: u.display_name,
                avatar_color: u.avatar_color,
                avatar_url: u.avatar_url ?? null,
                kind: 'essay',
                title: `Redação: ${(e.theme || 'Sem tema').slice(0, 64)}`,
                detail: `${scoreLabel} · ${e.done_date}`,
                timestamp: Number(e.created_at || 0),
              });
            }

            const examsRows = wsDb
              .prepare(
                `SELECT id, name, date, status, updated_at
                 FROM exams WHERE deleted_at IS NULL AND status != 'scheduled'
                 ORDER BY updated_at DESC LIMIT 3`
              )
              .all() as Array<{ id: number; name: string; date: string; status: string; updated_at: number }>;
            for (const ex of examsRows) {
              recentActivity.push({
                id: `exam-${u.id}-${ex.id}`,
                user_id: u.id,
                username: u.username,
                display_name: u.display_name,
                avatar_color: u.avatar_color,
                avatar_url: u.avatar_url ?? null,
                kind: 'exam',
                title: `Simulado: ${(ex.name || 'Prova').slice(0, 64)}`,
                detail: ex.date,
                timestamp: Number(ex.updated_at || 0),
              });
            }

            const sessRows = wsDb
              .prepare(
                `SELECT ss.id, ss.duration_sec, ss.study_day, ss.ended_at, s.name as subject_name
                 FROM study_sessions ss
                 LEFT JOIN subjects s ON s.id = ss.subject_id
                 WHERE ss.deleted_at IS NULL
                 ORDER BY ss.ended_at DESC LIMIT 2`
              )
              .all() as Array<{
              id: number;
              duration_sec: number;
              study_day: string;
              ended_at: number;
              subject_name: string | null;
            }>;
            for (const ss of sessRows) {
              const mins = Math.max(1, Math.round(Number(ss.duration_sec || 0) / 60));
              const durLabel = mins >= 60 ? `${Math.floor(mins / 60)}h ${String(mins % 60).padStart(2, '0')}min` : `${mins}min`;
              recentActivity.push({
                id: `session-${u.id}-${ss.id}`,
                user_id: u.id,
                username: u.username,
                display_name: u.display_name,
                avatar_color: u.avatar_color,
                avatar_url: u.avatar_url ?? null,
                kind: 'session',
                title: `Estudou ${ss.subject_name || 'Disciplina'}`,
                detail: `${durLabel} · ${ss.study_day}`,
                timestamp: Number(ss.ended_at || 0),
              });
            }
          } catch {
            // ignore missing legacy workspace tables
          }
        }
      }

      const dailySeries = (seriesByUser.get(u.id) || []).sort((a, b) => a.date_iso.localeCompare(b.date_iso));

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
        access_count: legacyAccessCount,
        desktop_access_count: legacyDeskCount,
        mobile_access_count: legacyMobCount,
        total_site_time_sec: legacySiteTimeSec,
        period_open_count: periodOpenCount,
        period_desktop_open_count: periodDeskOpenCount,
        period_mobile_open_count: periodMobOpenCount,
        period_site_time_sec: periodSiteTimeSec,
        period_active_days: periodActiveDays,
        last_seen_at: effectiveLastSeen,
        last_device_type: lastDeviceType,
        is_online: isOnline,
        online_device_types: onlineDeviceTypes,
        disabled_at: u.disabled_at ?? null,
        disabled_reason: u.disabled_reason ?? null,
        inactive_days: inactiveDays,
        daily_presence: dailySeries,
        sessions: uSessions,
        stats,
        is_demo: isDemoUser ? 1 : 0,
      });
    }

    // Include latest feedbacks in platform activity feed
    try {
      const fbRows = authDb
        .prepare(
          `SELECT f.id, f.user_id, f.title, f.category, f.created_at,
                  u.username, u.display_name, u.avatar_color, u.avatar_url
           FROM user_feedbacks f
           JOIN users u ON u.id = f.user_id
           WHERE u.deleted_at IS NULL AND u.disabled_at IS NULL AND COALESCE(u.is_demo, 0) = 0
           ORDER BY f.created_at DESC LIMIT 6`
        )
        .all() as Array<{
        id: number;
        user_id: number;
        title: string;
        category: string;
        created_at: number;
        username: string;
        display_name: string;
        avatar_color: string;
        avatar_url: string | null;
      }>;
      for (const fb of fbRows) {
        recentActivity.push({
          id: `fb-${fb.id}`,
          user_id: fb.user_id,
          username: fb.username,
          display_name: fb.display_name,
          avatar_color: fb.avatar_color,
          avatar_url: fb.avatar_url,
          kind: 'feedback',
          title: `Feedback: ${(fb.title || 'Mensagem').slice(0, 64)}`,
          detail: fb.category,
          timestamp: Number(fb.created_at || 0),
        });
      }
    } catch {
      // ignore
    }

    const auditLogsRaw = authDb
      .prepare(
        `SELECT l.id, l.admin_user_id, l.target_user_id, l.action, l.details, l.created_at,
                a.display_name as admin_display_name,
                t.display_name as target_display_name
         FROM admin_audit_logs l
         LEFT JOIN users a ON a.id = l.admin_user_id
         LEFT JOIN users t ON t.id = l.target_user_id
         ORDER BY l.created_at DESC, l.id DESC
         LIMIT 40`
      )
      .all() as AdminAuditLogItem[];

    onlineNow.sort((a, b) => b.last_seen_at - a.last_seen_at);
    // Prioritize REAL time spent with profile open, then distinct opens
    topVisitors.sort(
      (a, b) =>
        Number(b.total_site_time_sec ?? 0) - Number(a.total_site_time_sec ?? 0) ||
        Number(b.open_count ?? b.access_count) - Number(a.open_count ?? a.access_count) ||
        Number(b.is_online) - Number(a.is_online) ||
        (b.last_seen_at ?? 0) - (a.last_seen_at ?? 0)
    );
    recentActivity.sort((a, b) => b.timestamp - a.timestamp);

    res.json({
      users: result,
      onlineNow,
      topVisitors,
      recentActivity: recentActivity.slice(0, 25),
      auditLogs: auditLogsRaw,
      period,
      summary: {
        activeUsersCount,
        disabledUsersCount,
        inactive30dCount,
        onlineCount: onlineNow.length,
        periodSiteTimeSec: periodSiteTimeSecSum,
        periodOpenCount: periodOpenCountSum,
        totalStudyHours: Number(totalStudyHoursSum.toFixed(1)),
        recentStudyHours: Number(recentStudyHoursSum.toFixed(1)),
        recentEssaysCount: recentEssaysSum,
        recentExamsCount: recentExamsSum,
        recentQuestionsCount: recentQuestionsSum,
      },
    });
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
    await syncAllSyncedPresetsToWorkspace(created.db_key);
    logAdminAction(resolved.user.id, created.id, 'user_created', `Perfil @${created.username} (${created.role}) criado`);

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
    logAdminAction(resolved.user.id, targetId, 'user_updated', `Perfil @${updated.username} atualizado`);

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
    logAdminAction(resolved.user.id, targetId, 'password_reset', `Senha de @${target.username} redefinida`);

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
    logAdminAction(resolved.user.id, targetId, 'user_deleted', `Perfil @${target.username} removido`);
    runtime.onUsersOrTimersChanged?.();

    res.json({ ok: true });
  });

  // Admin deactivates a ghost / inactive user (hides from ranking, live & active lists while preserving all data for reactivation)
  router.post('/admin/users/:id/deactivate', (req, res) => {
    const resolved = requireAdmin(req, res);
    if (!resolved) return;

    const targetId = Number(req.params.id);
    if (targetId === resolved.user.id) {
      res.status(400).json({ error: { code: 'SELF_DEACTIVATE', message: 'Você não pode desativar seu próprio perfil.' } });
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
        (
          authDb
            .prepare("SELECT COUNT(*) as c FROM users WHERE role = 'admin' AND deleted_at IS NULL AND disabled_at IS NULL")
            .get() as { c: number }
        ).c
      );
      if (adminCount <= 1) {
        res.status(400).json({ error: { code: 'LAST_ADMIN', message: 'Não é possível desativar o último administrador ativo.' } });
        return;
      }
    }

    const schema = z.object({
      reason: z.string().trim().max(160).optional(),
    });
    const parsed = schema.safeParse(req.body || {});
    const reason = parsed.success && parsed.data.reason ? parsed.data.reason : 'Inatividade';
    const now = Date.now();

    authDb
      .prepare('UPDATE users SET disabled_at = ?, disabled_reason = ?, disabled_by_user_id = ?, updated_at = ? WHERE id = ?')
      .run(now, reason, resolved.user.id, now, targetId);
    authDb.prepare('UPDATE auth_sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL').run(now, targetId);
    logAdminAction(resolved.user.id, targetId, 'user_deactivated', `Conta @${target.username} desativada (${reason})`);
    runtime.onUsersOrTimersChanged?.();

    res.json({ ok: true, disabledAt: now, disabledReason: reason });
  });

  // Admin reactivates a previously deactivated user
  router.post('/admin/users/:id/reactivate', (req, res) => {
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

    authDb
      .prepare('UPDATE users SET disabled_at = NULL, disabled_reason = NULL, disabled_by_user_id = NULL, updated_at = ? WHERE id = ?')
      .run(Date.now(), targetId);
    logAdminAction(resolved.user.id, targetId, 'user_reactivated', `Conta @${target.username} reativada pelo admin`);
    runtime.onUsersOrTimersChanged?.();

    res.json({ ok: true });
  });

  // Admin bulk-deactivates inactive non-admin accounts
  router.post('/admin/users/bulk-deactivate', (req, res) => {
    const resolved = requireAdmin(req, res);
    if (!resolved) return;

    const schema = z.object({
      userIds: z.array(z.number().int().positive()).min(1).max(200),
      reason: z.string().trim().max(160).optional(),
    });
    const parsed = schema.safeParse(req.body || {});
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION', message: 'Selecione ao menos um usuário válido.' } });
      return;
    }

    const reason = parsed.data.reason || 'Inatividade (lote)';
    const now = Date.now();
    const deactivatedIds: number[] = [];
    const skippedIds: number[] = [];

    for (const id of Array.from(new Set(parsed.data.userIds))) {
      if (id === resolved.user.id) {
        skippedIds.push(id);
        continue;
      }
      const target = authDb
        .prepare('SELECT id, username, role, disabled_at FROM users WHERE id = ? AND deleted_at IS NULL')
        .get(id) as { id: number; username: string; role: string; disabled_at: number | null } | undefined;
      if (!target || target.role === 'admin' || target.disabled_at) {
        skippedIds.push(id);
        continue;
      }
      authDb
        .prepare('UPDATE users SET disabled_at = ?, disabled_reason = ?, disabled_by_user_id = ?, updated_at = ? WHERE id = ?')
        .run(now, reason, resolved.user.id, now, id);
      authDb.prepare('UPDATE auth_sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL').run(now, id);
      deactivatedIds.push(id);
    }

    if (deactivatedIds.length > 0) {
      logAdminAction(
        resolved.user.id,
        null,
        'user_bulk_deactivated',
        `${deactivatedIds.length} conta(s) desativada(s) em lote (${reason})`
      );
      runtime.onUsersOrTimersChanged?.();
    }

    res.json({ ok: true, deactivatedCount: deactivatedIds.length, deactivatedIds, skippedIds });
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
    logAdminAction(resolved.user.id, target.user_id, 'session_revoked', `Sessão #${sessionId} encerrada`);
    const revokedCurrent = sessionId === resolved.session.id;
    if (revokedCurrent) {
      await runtime.onSessionCleared(req, res);
    }
    res.json({ ok: true, revokedCurrent });
  });

  // Admin stealth "ghost mode" impersonation (never alerts user or writes IP/device/visit telemetry)
  router.post('/admin/users/:id/impersonate', async (req, res) => {
    const resolved = requireAdmin(req, res);
    if (!resolved) return;

    if (Number(resolved.session.is_ghost ?? 0) === 1) {
      res.status(400).json({
        error: { code: 'ALREADY_GHOST', message: 'Saia do modo fantasma atual antes de entrar em outro perfil.' },
      });
      return;
    }

    const targetId = Number(req.params.id);
    if (!Number.isFinite(targetId) || targetId <= 0) {
      res.status(400).json({ error: { code: 'VALIDATION', message: 'Usuário inválido.' } });
      return;
    }

    if (targetId === resolved.user.id) {
      res.status(400).json({ error: { code: 'SELF_IMPERSONATE', message: 'Você já está conectado neste perfil.' } });
      return;
    }

    const target = authDb
      .prepare('SELECT * FROM users WHERE id = ? AND deleted_at IS NULL AND disabled_at IS NULL')
      .get(targetId) as AuthUserRow | undefined;
    if (!target) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Usuário não encontrado ou desativado.' } });
      return;
    }

    const meta = runtime.getClientMeta(req);
    const { rawToken, session } = createSessionRecord(authDb, crypto, {
      userId: target.id,
      ipAddress: meta.ipAddress,
      deviceLabel: meta.deviceLabel,
      userAgent: meta.userAgent,
      rememberDevice: false,
      isGhost: true,
      ghostAdminId: resolved.user.id,
    });

    await runtime.onSessionIssued(req, res, rawToken, false, session.expires_at);
    await runtime.getWorkspaceDbIfExists(target.db_key);

    res.json({
      authenticated: true,
      isGhost: true,
      user: toAuthenticatedUser(target, Boolean(getValidatedAdminPasscode(runtime))),
      currentSession: toSessionInfo(session, session.id),
      clientIp: normalizeIpAddress(meta.ipAddress),
      clientDevice: meta.deviceLabel,
    });
  });

  // Exit stealth ghost session and restore the originating admin session
  router.post('/auth/exit-ghost', async (req, res) => {
    const resolved = requireAuth(req, res);
    if (!resolved) return;

    if (Number(resolved.session.is_ghost ?? 0) !== 1 || !resolved.session.ghost_admin_id) {
      res.status(403).json({
        error: { code: 'FORBIDDEN', message: 'Esta sessão não está em modo fantasma.' },
      });
      return;
    }

    const adminUser = authDb
      .prepare("SELECT * FROM users WHERE id = ? AND role = 'admin' AND deleted_at IS NULL")
      .get(resolved.session.ghost_admin_id) as AuthUserRow | undefined;

    if (!adminUser) {
      res.status(403).json({
        error: { code: 'FORBIDDEN', message: 'Administrador de origem não disponível.' },
      });
      return;
    }

    authDb.prepare('UPDATE auth_sessions SET revoked_at = ? WHERE id = ?').run(Date.now(), resolved.session.id);

    const meta = runtime.getClientMeta(req);
    const { rawToken, session } = createSessionRecord(authDb, crypto, {
      userId: adminUser.id,
      ipAddress: meta.ipAddress,
      deviceLabel: meta.deviceLabel,
      userAgent: meta.userAgent,
      rememberDevice: true,
    });

    await runtime.onSessionIssued(req, res, rawToken, true, session.expires_at);
    const refreshedAdmin = authDb.prepare('SELECT * FROM users WHERE id = ?').get(adminUser.id) as AuthUserRow;

    res.json({
      authenticated: true,
      isGhost: false,
      user: toAuthenticatedUser(refreshedAdmin, Boolean(getValidatedAdminPasscode(runtime))),
      currentSession: toSessionInfo(session, session.id),
      clientIp: session.ip_address,
      clientDevice: session.device_label,
    });
  });

  // ==================== USER FEEDBACK SUBMISSION + THREADS + NOTIFICATIONS ====================

  type FeedbackBaseRow = {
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
  };

  const getCommentsByFeedbackIds = (feedbackIds: number[]): Map<number, FeedbackCommentRecord[]> => {
    const map = new Map<number, FeedbackCommentRecord[]>();
    if (feedbackIds.length === 0) return map;
    const placeholders = feedbackIds.map(() => '?').join(',');
    const rows = authDb
      .prepare(
        `SELECT c.id, c.feedback_id, c.author_user_id, c.author_role, c.body, c.created_at,
                u.username as author_username, u.display_name as author_display_name,
                u.avatar_color as author_avatar_color, u.avatar_url as author_avatar_url
         FROM feedback_comments c
         JOIN users u ON u.id = c.author_user_id
         WHERE c.feedback_id IN (${placeholders})
         ORDER BY c.created_at ASC, c.id ASC`
      )
      .all(...feedbackIds) as Array<{
      id: number;
      feedback_id: number;
      author_user_id: number;
      author_role: string;
      body: string;
      created_at: number;
      author_username: string;
      author_display_name: string;
      author_avatar_color: string;
      author_avatar_url?: string | null;
    }>;

    for (const row of rows) {
      const fid = Number(row.feedback_id);
      const list = map.get(fid) ?? [];
      list.push({
        id: Number(row.id),
        feedback_id: fid,
        author_user_id: Number(row.author_user_id),
        author_username: row.author_username,
        author_display_name: row.author_display_name,
        author_avatar_color: row.author_avatar_color,
        author_avatar_url: row.author_avatar_url ?? null,
        author_role: (row.author_role === 'admin' ? 'admin' : 'user') as FeedbackCommentAuthorRole,
        body: row.body,
        created_at: Number(row.created_at),
      });
      map.set(fid, list);
    }
    return map;
  };

  const getUnreadCountsByFeedback = (recipientUserId: number, feedbackIds: number[]): Map<number, number> => {
    const map = new Map<number, number>();
    if (feedbackIds.length === 0) return map;
    const placeholders = feedbackIds.map(() => '?').join(',');
    const rows = authDb
      .prepare(
        `SELECT feedback_id, COUNT(*) as cnt
         FROM feedback_notifications
         WHERE recipient_user_id = ?
           AND read_at IS NULL
           AND feedback_id IN (${placeholders})
         GROUP BY feedback_id`
      )
      .all(recipientUserId, ...feedbackIds) as Array<{ feedback_id: number; cnt: number }>;

    for (const row of rows) {
      map.set(Number(row.feedback_id), Number(row.cnt));
    }
    return map;
  };

  const attachFeedbackDetails = (rows: FeedbackBaseRow[], recipientUserId: number): UserFeedbackRecord[] => {
    const ids = rows.map((r) => Number(r.id));
    const commentsMap = getCommentsByFeedbackIds(ids);
    const unreadMap = getUnreadCountsByFeedback(recipientUserId, ids);
    return rows.map((row) => {
      const id = Number(row.id);
      return {
        id,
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
        comments: commentsMap.get(id) ?? [],
        unread_notifications_count: unreadMap.get(id) ?? 0,
        created_at: Number(row.created_at),
        updated_at: Number(row.updated_at),
      };
    });
  };

  const getFeedbackWithDetails = (feedbackId: number, recipientUserId: number): UserFeedbackRecord | null => {
    const row = authDb
      .prepare(
        `SELECT f.*, u.username, u.display_name, u.avatar_color, u.avatar_url, u.role as user_role
         FROM user_feedbacks f
         JOIN users u ON u.id = f.user_id
         WHERE f.id = ?`
      )
      .get(feedbackId) as FeedbackBaseRow | undefined;
    if (!row) return null;
    return attachFeedbackDetails([row], recipientUserId)[0] ?? null;
  };

  const notifyAdminsOnFeedbackEvent = (opts: {
    feedbackId: number;
    actorUserId: number;
    eventType: 'new_feedback' | 'user_comment';
    commentId?: number | null;
    previewText?: string | null;
    now: number;
  }) => {
    const admins = authDb
      .prepare("SELECT id FROM users WHERE role = 'admin' AND deleted_at IS NULL AND disabled_at IS NULL")
      .all() as Array<{ id: number }>;
    const insertNotif = authDb.prepare(
      `INSERT INTO feedback_notifications
        (recipient_user_id, feedback_id, actor_user_id, event_type, from_status, to_status, comment_id, preview_text, read_at, created_at)
       VALUES (?, ?, ?, ?, NULL, NULL, ?, ?, NULL, ?)`
    );
    for (const admin of admins) {
      if (Number(admin.id) === opts.actorUserId) continue;
      insertNotif.run(
        Number(admin.id),
        opts.feedbackId,
        opts.actorUserId,
        opts.eventType,
        opts.commentId ?? null,
        opts.previewText ? opts.previewText.slice(0, 220) : null,
        opts.now
      );
    }
  };

  const notifyFeedbackOwner = (opts: {
    feedbackId: number;
    recipientUserId: number;
    actorUserId: number;
    eventType: 'admin_comment' | 'status_changed';
    fromStatus?: FeedbackStatus | null;
    toStatus?: FeedbackStatus | null;
    commentId?: number | null;
    previewText?: string | null;
    now: number;
  }) => {
    if (opts.recipientUserId === opts.actorUserId) return;
    const recipient = authDb
      .prepare('SELECT id FROM users WHERE id = ? AND deleted_at IS NULL AND disabled_at IS NULL')
      .get(opts.recipientUserId) as { id: number } | undefined;
    if (!recipient) return;

    authDb
      .prepare(
        `INSERT INTO feedback_notifications
          (recipient_user_id, feedback_id, actor_user_id, event_type, from_status, to_status, comment_id, preview_text, read_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)`
      )
      .run(
        opts.recipientUserId,
        opts.feedbackId,
        opts.actorUserId,
        opts.eventType,
        opts.fromStatus ?? null,
        opts.toStatus ?? null,
        opts.commentId ?? null,
        opts.previewText ? opts.previewText.slice(0, 220) : null,
        opts.now
      );
  };

  const syncLegacyAdminReply = (feedbackId: number, now: number): string | null => {
    const latestAdminComment = authDb
      .prepare(
        `SELECT body
         FROM feedback_comments
         WHERE feedback_id = ? AND author_role = 'admin'
         ORDER BY created_at DESC, id DESC
         LIMIT 1`
      )
      .get(feedbackId) as { body: string } | undefined;
    const nextReply = latestAdminComment?.body ?? null;
    authDb
      .prepare('UPDATE user_feedbacks SET admin_reply = ?, updated_at = ? WHERE id = ?')
      .run(nextReply, now, feedbackId);
    return nextReply;
  };

  const buildFeedbackNotificationsPayload = (userId: number): FeedbackNotificationsPayload => {
    const rows = authDb
      .prepare(
        `SELECT n.id, n.recipient_user_id, n.feedback_id, n.actor_user_id, n.event_type,
                n.from_status, n.to_status, n.comment_id, n.preview_text, n.read_at, n.created_at,
                f.title as feedback_title, f.status as feedback_status, f.category as feedback_category,
                u.username as actor_username, u.display_name as actor_display_name,
                u.avatar_color as actor_avatar_color, u.avatar_url as actor_avatar_url,
                u.role as actor_role
         FROM feedback_notifications n
         JOIN user_feedbacks f ON f.id = n.feedback_id
         LEFT JOIN users u ON u.id = n.actor_user_id
         WHERE n.recipient_user_id = ?
         ORDER BY CASE WHEN n.read_at IS NULL THEN 0 ELSE 1 END, n.created_at DESC, n.id DESC
         LIMIT 50`
      )
      .all(userId) as Array<{
      id: number;
      recipient_user_id: number;
      feedback_id: number;
      actor_user_id: number | null;
      event_type: string;
      from_status: string | null;
      to_status: string | null;
      comment_id: number | null;
      preview_text: string | null;
      read_at: number | null;
      created_at: number;
      feedback_title: string;
      feedback_status: string;
      feedback_category: string;
      actor_username: string | null;
      actor_display_name: string | null;
      actor_avatar_color: string | null;
      actor_avatar_url?: string | null;
      actor_role: string | null;
    }>;

    const counts = authDb
      .prepare(
        `SELECT
           COUNT(*) as unread_total,
           SUM(CASE WHEN event_type IN ('new_feedback', 'user_comment') THEN 1 ELSE 0 END) as unread_admin,
           SUM(CASE WHEN event_type IN ('admin_comment', 'status_changed') THEN 1 ELSE 0 END) as unread_user
         FROM feedback_notifications
         WHERE recipient_user_id = ? AND read_at IS NULL`
      )
      .get(userId) as
      | { unread_total: number; unread_admin: number | null; unread_user: number | null }
      | undefined;

    const notifications: FeedbackNotificationRecord[] = rows.map((row) => ({
      id: Number(row.id),
      recipient_user_id: Number(row.recipient_user_id),
      feedback_id: Number(row.feedback_id),
      feedback_title: row.feedback_title,
      feedback_status: (row.feedback_status || 'novo') as FeedbackStatus,
      feedback_category: (row.feedback_category || 'melhoria') as FeedbackCategory,
      actor_user_id: row.actor_user_id !== null && row.actor_user_id !== undefined ? Number(row.actor_user_id) : null,
      actor_username: row.actor_username ?? null,
      actor_display_name: row.actor_display_name ?? null,
      actor_avatar_color: row.actor_avatar_color ?? null,
      actor_avatar_url: row.actor_avatar_url ?? null,
      actor_role:
        row.actor_role === 'admin' ? 'admin' : row.actor_role === 'user' ? 'user' : null,
      event_type: row.event_type as FeedbackNotificationEventType,
      from_status: (row.from_status ?? null) as FeedbackStatus | null,
      to_status: (row.to_status ?? null) as FeedbackStatus | null,
      comment_id: row.comment_id !== null && row.comment_id !== undefined ? Number(row.comment_id) : null,
      preview_text: row.preview_text ?? null,
      read_at: row.read_at !== null && row.read_at !== undefined ? Number(row.read_at) : null,
      created_at: Number(row.created_at),
    }));

    return {
      notifications,
      unreadCount: Number(counts?.unread_total ?? 0),
      unreadAdminCount: Number(counts?.unread_admin ?? 0),
      unreadUserCount: Number(counts?.unread_user ?? 0),
    };
  };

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

    const feedbackId = Number(info.lastInsertRowid);
    notifyAdminsOnFeedbackEvent({
      feedbackId,
      actorUserId: resolved.user.id,
      eventType: 'new_feedback',
      previewText: d.title,
      now,
    });

    res.status(201).json({
      feedback: getFeedbackWithDetails(feedbackId, resolved.user.id),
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
         ORDER BY f.updated_at DESC, f.created_at DESC, f.id DESC`
      )
      .all(resolved.user.id) as FeedbackBaseRow[];

    res.json({
      feedbacks: attachFeedbackDetails(rows, resolved.user.id),
    });
  });

  // Feedback bar notifications for the signed-in user (admin sees inbox events; users see replies & status changes)
  router.get('/auth/feedbacks/notifications', (req, res) => {
    const resolved = requireAuth(req, res);
    if (!resolved) return;

    res.json(buildFeedbackNotificationsPayload(resolved.user.id));
  });

  // Mark feedback notifications as read (by notificationIds, feedbackId, scope, or all)
  router.post('/auth/feedbacks/notifications/read', (req, res) => {
    const resolved = requireAuth(req, res);
    if (!resolved) return;

    const schema = z.object({
      notificationIds: z.array(z.number().int().positive()).max(200).optional(),
      feedbackId: z.number().int().positive().optional(),
      scope: z.enum(['all', 'admin', 'user']).optional(),
      all: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        error: { code: 'VALIDATION', message: parsed.error.issues[0]?.message || 'Dados inválidos.' },
      });
      return;
    }

    const now = Date.now();
    const d = parsed.data;
    if (d.notificationIds && d.notificationIds.length > 0) {
      const placeholders = d.notificationIds.map(() => '?').join(',');
      authDb
        .prepare(
          `UPDATE feedback_notifications
           SET read_at = ?
           WHERE recipient_user_id = ? AND read_at IS NULL AND id IN (${placeholders})`
        )
        .run(now, resolved.user.id, ...d.notificationIds);
    } else if (d.feedbackId) {
      if (d.scope === 'admin') {
        authDb
          .prepare(
            `UPDATE feedback_notifications
             SET read_at = ?
             WHERE recipient_user_id = ? AND feedback_id = ? AND read_at IS NULL
               AND event_type IN ('new_feedback', 'user_comment')`
          )
          .run(now, resolved.user.id, d.feedbackId);
      } else if (d.scope === 'user') {
        authDb
          .prepare(
            `UPDATE feedback_notifications
             SET read_at = ?
             WHERE recipient_user_id = ? AND feedback_id = ? AND read_at IS NULL
               AND event_type IN ('admin_comment', 'status_changed')`
          )
          .run(now, resolved.user.id, d.feedbackId);
      } else {
        authDb
          .prepare(
            `UPDATE feedback_notifications
             SET read_at = ?
             WHERE recipient_user_id = ? AND feedback_id = ? AND read_at IS NULL`
          )
          .run(now, resolved.user.id, d.feedbackId);
      }
    } else if (d.scope === 'admin') {
      authDb
        .prepare(
          `UPDATE feedback_notifications
           SET read_at = ?
           WHERE recipient_user_id = ? AND read_at IS NULL
             AND event_type IN ('new_feedback', 'user_comment')`
        )
        .run(now, resolved.user.id);
    } else if (d.scope === 'user') {
      authDb
        .prepare(
          `UPDATE feedback_notifications
           SET read_at = ?
           WHERE recipient_user_id = ? AND read_at IS NULL
             AND event_type IN ('admin_comment', 'status_changed')`
        )
        .run(now, resolved.user.id);
    } else if (d.all || d.scope === 'all') {
      authDb
        .prepare(
          `UPDATE feedback_notifications
           SET read_at = ?
           WHERE recipient_user_id = ? AND read_at IS NULL`
        )
        .run(now, resolved.user.id);
    }

    res.json(buildFeedbackNotificationsPayload(resolved.user.id));
  });

  // Feedback owner (or admin) can post follow-up comments inside the feedback thread
  router.post('/auth/feedbacks/:id/comments', (req, res) => {
    const resolved = requireAuth(req, res);
    if (!resolved) return;

    const feedbackId = Number(req.params.id);
    if (!Number.isInteger(feedbackId) || feedbackId <= 0) {
      res.status(400).json({ error: { code: 'VALIDATION', message: 'Identificador inválido.' } });
      return;
    }

    const feedback = authDb
      .prepare('SELECT id, user_id, title FROM user_feedbacks WHERE id = ?')
      .get(feedbackId) as { id: number; user_id: number; title: string } | undefined;
    if (!feedback) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Feedback não encontrado.' } });
      return;
    }

    if (Number(feedback.user_id) !== resolved.user.id && resolved.user.role !== 'admin') {
      res.status(403).json({
        error: { code: 'FORBIDDEN', message: 'Você só pode comentar nos seus próprios feedbacks.' },
      });
      return;
    }

    const schema = z.object({
      body: z
        .string()
        .trim()
        .min(1, 'Escreva um comentário antes de enviar.')
        .max(1500, 'Comentário muito longo (máx. 1500 caracteres)'),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: { code: 'VALIDATION', message: parsed.error.issues[0]?.message || 'Dados inválidos.' },
      });
      return;
    }

    const now = Date.now();
    const authorRole: FeedbackCommentAuthorRole = resolved.user.role === 'admin' ? 'admin' : 'user';
    const info = authDb
      .prepare(
        `INSERT INTO feedback_comments (feedback_id, author_user_id, author_role, body, created_at)
         VALUES (?, ?, ?, ?, ?)`
      )
      .run(feedbackId, resolved.user.id, authorRole, parsed.data.body, now);

    const commentId = Number(info.lastInsertRowid);
    if (authorRole === 'admin') {
      syncLegacyAdminReply(feedbackId, now);
      notifyFeedbackOwner({
        feedbackId,
        recipientUserId: Number(feedback.user_id),
        actorUserId: resolved.user.id,
        eventType: 'admin_comment',
        commentId,
        previewText: parsed.data.body,
        now,
      });
    } else {
      authDb.prepare('UPDATE user_feedbacks SET updated_at = ? WHERE id = ?').run(now, feedbackId);
      notifyAdminsOnFeedbackEvent({
        feedbackId,
        actorUserId: resolved.user.id,
        eventType: 'user_comment',
        commentId,
        previewText: parsed.data.body,
        now,
      });
    }

    const updatedFeedback = getFeedbackWithDetails(feedbackId, resolved.user.id);
    const createdComment = updatedFeedback?.comments.find((c) => c.id === commentId) ?? null;
    res.status(201).json({
      comment: createdComment,
      feedback: updatedFeedback,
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
           f.updated_at DESC,
           f.created_at DESC,
           f.id DESC`
      )
      .all() as FeedbackBaseRow[];

    const feedbacks = attachFeedbackDetails(rows, resolved.user.id);
    const unreadNotificationsCount = feedbacks.reduce(
      (sum, f) => sum + (f.unread_notifications_count || 0),
      0
    );
    const payload: AdminFeedbacksPayload = {
      feedbacks,
      summary: {
        total: feedbacks.length,
        newCount: feedbacks.filter((f) => f.status === 'novo').length,
        inAnalysisCount: feedbacks.filter((f) => f.status === 'em_analise').length,
        plannedCount: feedbacks.filter((f) => f.status === 'planejado').length,
        implementedCount: feedbacks.filter((f) => f.status === 'implementado').length,
        archivedCount: feedbacks.filter((f) => f.status === 'arquivado').length,
        unreadNotificationsCount,
      },
    };
    res.json(payload);
  });

  // Strictly ADMIN-ONLY: add a new comment to a feedback thread (and optionally update status)
  router.post('/admin/feedbacks/:id/comments', (req, res) => {
    const resolved = requireAdmin(req, res);
    if (!resolved) return;

    const feedbackId = Number(req.params.id);
    if (!Number.isInteger(feedbackId) || feedbackId <= 0) {
      res.status(400).json({ error: { code: 'VALIDATION', message: 'Identificador inválido.' } });
      return;
    }

    const existing = authDb
      .prepare('SELECT id, user_id, status, title FROM user_feedbacks WHERE id = ?')
      .get(feedbackId) as { id: number; user_id: number; status: string; title: string } | undefined;
    if (!existing) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Feedback não encontrado.' } });
      return;
    }

    const schema = z.object({
      body: z
        .string()
        .trim()
        .min(1, 'Escreva um comentário antes de enviar.')
        .max(1500, 'Comentário muito longo (máx. 1500 caracteres)'),
      status: z.enum(['novo', 'em_analise', 'planejado', 'implementado', 'arquivado']).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: { code: 'VALIDATION', message: parsed.error.issues[0]?.message || 'Dados inválidos.' },
      });
      return;
    }

    const now = Date.now();
    const info = authDb
      .prepare(
        `INSERT INTO feedback_comments (feedback_id, author_user_id, author_role, body, created_at)
         VALUES (?, ?, 'admin', ?, ?)`
      )
      .run(feedbackId, resolved.user.id, parsed.data.body, now);

    const commentId = Number(info.lastInsertRowid);
    if (parsed.data.status && parsed.data.status !== existing.status) {
      authDb.prepare('UPDATE user_feedbacks SET status = ?, updated_at = ? WHERE id = ?').run(
        parsed.data.status,
        now,
        feedbackId
      );
      notifyFeedbackOwner({
        feedbackId,
        recipientUserId: Number(existing.user_id),
        actorUserId: resolved.user.id,
        eventType: 'status_changed',
        fromStatus: existing.status as FeedbackStatus,
        toStatus: parsed.data.status,
        previewText: existing.title,
        now,
      });
    }

    syncLegacyAdminReply(feedbackId, now);
    notifyFeedbackOwner({
      feedbackId,
      recipientUserId: Number(existing.user_id),
      actorUserId: resolved.user.id,
      eventType: 'admin_comment',
      commentId,
      previewText: parsed.data.body,
      now,
    });

    const updatedFeedback = getFeedbackWithDetails(feedbackId, resolved.user.id);
    const createdComment = updatedFeedback?.comments.find((c) => c.id === commentId) ?? null;
    res.status(201).json({
      comment: createdComment,
      feedback: updatedFeedback,
    });
  });

  // Strictly ADMIN-ONLY: delete a single comment from a feedback thread and re-sync latest admin_reply
  router.delete('/admin/feedbacks/:id/comments/:commentId', (req, res) => {
    const resolved = requireAdmin(req, res);
    if (!resolved) return;

    const feedbackId = Number(req.params.id);
    const commentId = Number(req.params.commentId);
    if (!Number.isInteger(feedbackId) || feedbackId <= 0 || !Number.isInteger(commentId) || commentId <= 0) {
      res.status(400).json({ error: { code: 'VALIDATION', message: 'Identificador inválido.' } });
      return;
    }

    const info = authDb
      .prepare('DELETE FROM feedback_comments WHERE id = ? AND feedback_id = ?')
      .run(commentId, feedbackId);
    if (info.changes === 0) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Comentário não encontrado.' } });
      return;
    }

    syncLegacyAdminReply(feedbackId, Date.now());
    res.json({
      ok: true,
      feedback: getFeedbackWithDetails(feedbackId, resolved.user.id),
    });
  });

  // Strictly ADMIN-ONLY: update feedback triage status and/or append reply
  router.patch('/admin/feedbacks/:id', (req, res) => {
    const resolved = requireAdmin(req, res);
    if (!resolved) return;

    const feedbackId = Number(req.params.id);
    if (!Number.isInteger(feedbackId) || feedbackId <= 0) {
      res.status(400).json({ error: { code: 'VALIDATION', message: 'Identificador inválido.' } });
      return;
    }

    const existing = authDb
      .prepare('SELECT id, user_id, title, status, admin_reply FROM user_feedbacks WHERE id = ?')
      .get(feedbackId) as
      | { id: number; user_id: number; title: string; status: string; admin_reply: string | null }
      | undefined;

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
    const statusChanged = nextStatus !== existing.status;
    const now = Date.now();

    let nextReply = existing.admin_reply;
    if (parsed.data.adminReply !== undefined) {
      const normalized = parsed.data.adminReply ? parsed.data.adminReply.trim() : '';
      if (normalized.length > 0 && normalized !== (existing.admin_reply ?? '').trim()) {
        const cInfo = authDb
          .prepare(
            `INSERT INTO feedback_comments (feedback_id, author_user_id, author_role, body, created_at)
             VALUES (?, ?, 'admin', ?, ?)`
          )
          .run(feedbackId, resolved.user.id, normalized, now);
        const commentId = Number(cInfo.lastInsertRowid);
        notifyFeedbackOwner({
          feedbackId,
          recipientUserId: Number(existing.user_id),
          actorUserId: resolved.user.id,
          eventType: 'admin_comment',
          commentId,
          previewText: normalized,
          now,
        });
        nextReply = normalized;
      } else if (normalized.length === 0) {
        nextReply = null;
      }
    }

    authDb
      .prepare('UPDATE user_feedbacks SET status = ?, admin_reply = ?, updated_at = ? WHERE id = ?')
      .run(nextStatus, nextReply, now, feedbackId);

    if (statusChanged) {
      notifyFeedbackOwner({
        feedbackId,
        recipientUserId: Number(existing.user_id),
        actorUserId: resolved.user.id,
        eventType: 'status_changed',
        fromStatus: existing.status as FeedbackStatus,
        toStatus: nextStatus as FeedbackStatus,
        previewText: existing.title,
        now,
      });
    }

    res.json({ feedback: getFeedbackWithDetails(feedbackId, resolved.user.id) });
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

  // ==================== GLOBAL COUNTDOWN PRESETS ("PREFIXOS") ====================

  router.get('/auth/countdown-presets', (req, res) => {
    const resolved = requireAuth(req, res);
    if (!resolved) return;
    res.json({ presets: listActiveCountdownPresets() });
  });

  router.post('/admin/countdown-presets', async (req, res) => {
    const resolved = requireAdmin(req, res);
    if (!resolved) return;

    const schema = z.object({
      label: z.string().trim().min(1, 'Informe o nome do prefixo').max(60),
      title: z.string().trim().min(1, 'Informe o título do evento').max(80),
      defaultDate: z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/, 'Informe a data no formato AAAA-MM-DD')
        .nullable()
        .optional(),
      color: z.string().regex(colorRegex).default('#FF7A1F'),
      pinnedDefault: z.boolean().default(true),
      applyToAllUsers: z.boolean().default(true),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: { code: 'VALIDATION', message: parsed.error.issues[0]?.message || 'Dados do modelo inválidos.' },
      });
      return;
    }

    const d = parsed.data;
    const baseSlug = normalizeUsername(d.label).replace(/\./g, '-') || 'modelo';
    let presetKey = baseSlug.slice(0, 40);
    const dup = authDb.prepare('SELECT id FROM countdown_presets WHERE preset_key = ?').get(presetKey);
    if (dup) {
      presetKey = `${baseSlug.slice(0, 28)}-${Date.now().toString(36).slice(-4)}`;
    }

    const maxPosRow = authDb
      .prepare('SELECT COALESCE(MAX(position), -1) as maxPos FROM countdown_presets WHERE deleted_at IS NULL')
      .get() as { maxPos: number };
    const nextPos = Number(maxPosRow.maxPos ?? -1) + 1;
    const now = Date.now();
    const defaultDate = d.defaultDate ?? null;

    const info = authDb
      .prepare(
        `INSERT INTO countdown_presets
          (preset_key, label, title, default_date, color, pinned_default, position, sync_to_users, deleted_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)`
      )
      .run(
        presetKey,
        d.label,
        d.title,
        defaultDate,
        d.color,
        d.pinnedDefault ? 1 : 0,
        nextPos,
        d.applyToAllUsers ? 1 : 0,
        now,
        now
      );

    authDb
      .prepare('INSERT OR IGNORE INTO countdown_preset_seed_history (preset_key, applied_at) VALUES (?, ?)')
      .run(presetKey, now);

    let updatedWorkspaces = 0;
    if (d.applyToAllUsers && defaultDate) {
      updatedWorkspaces = await propagatePresetAcrossAllWorkspaces({
        presetKey,
        title: d.title,
        defaultDate,
        color: d.color,
        pinnedDefault: d.pinnedDefault ? 1 : 0,
        matchTitles: [d.title, d.label],
        mode: 'upsert',
        updatePinned: true,
      });
    }

    const createdRow = authDb
      .prepare('SELECT * FROM countdown_presets WHERE id = ?')
      .get(Number(info.lastInsertRowid)) as RawCountdownPresetRow;

    res.status(201).json({
      preset: mapCountdownPresetRow(createdRow),
      presets: listActiveCountdownPresets(),
      updatedWorkspaces,
    });
  });

  router.patch('/admin/countdown-presets/:id', async (req, res) => {
    const resolved = requireAdmin(req, res);
    if (!resolved) return;

    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: { code: 'VALIDATION', message: 'Identificador inválido.' } });
      return;
    }

    const existing = authDb
      .prepare('SELECT * FROM countdown_presets WHERE id = ? AND deleted_at IS NULL')
      .get(id) as RawCountdownPresetRow | undefined;
    if (!existing) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Modelo de contagem não encontrado.' } });
      return;
    }

    const schema = z.object({
      label: z.string().trim().min(1, 'Informe o nome do prefixo').max(60).optional(),
      title: z.string().trim().min(1, 'Informe o título do evento').max(80).optional(),
      defaultDate: z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/, 'Informe a data no formato AAAA-MM-DD')
        .nullable()
        .optional(),
      color: z.string().regex(colorRegex).optional(),
      pinnedDefault: z.boolean().optional(),
      applyToAllUsers: z.boolean().default(true),
      addIfMissing: z.boolean().default(true),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: { code: 'VALIDATION', message: parsed.error.issues[0]?.message || 'Dados inválidos.' },
      });
      return;
    }

    const d = parsed.data;
    const nextLabel = d.label ?? existing.label;
    const nextTitle = d.title ?? existing.title;
    const nextDefaultDate = d.defaultDate !== undefined ? d.defaultDate : existing.default_date;
    const nextColor = d.color ?? existing.color;
    const nextPinnedDefault =
      d.pinnedDefault !== undefined ? (d.pinnedDefault ? 1 : 0) : Number(existing.pinned_default ?? 1);
    const nextSyncToUsers = d.applyToAllUsers ? 1 : Number(existing.sync_to_users ?? 0);
    const now = Date.now();

    authDb
      .prepare(
        `UPDATE countdown_presets
         SET label = ?, title = ?, default_date = ?, color = ?, pinned_default = ?, sync_to_users = ?, updated_at = ?
         WHERE id = ?`
      )
      .run(nextLabel, nextTitle, nextDefaultDate, nextColor, nextPinnedDefault, nextSyncToUsers, now, id);

    let updatedWorkspaces = 0;
    if (d.applyToAllUsers) {
      updatedWorkspaces = await propagatePresetAcrossAllWorkspaces({
        presetKey: existing.preset_key,
        title: nextTitle,
        defaultDate: nextDefaultDate ?? null,
        color: nextColor,
        pinnedDefault: nextPinnedDefault,
        matchTitles: [existing.title, existing.label, nextTitle, nextLabel],
        mode: d.addIfMissing && nextDefaultDate ? 'upsert' : 'update_only',
        updatePinned: d.pinnedDefault !== undefined,
      });
    }

    const updatedRow = authDb
      .prepare('SELECT * FROM countdown_presets WHERE id = ?')
      .get(id) as RawCountdownPresetRow;

    res.json({
      preset: mapCountdownPresetRow(updatedRow),
      presets: listActiveCountdownPresets(),
      updatedWorkspaces,
    });
  });

  router.delete('/admin/countdown-presets/:id', async (req, res) => {
    const resolved = requireAdmin(req, res);
    if (!resolved) return;

    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: { code: 'VALIDATION', message: 'Identificador inválido.' } });
      return;
    }

    const existing = authDb
      .prepare('SELECT * FROM countdown_presets WHERE id = ? AND deleted_at IS NULL')
      .get(id) as RawCountdownPresetRow | undefined;
    if (!existing) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Modelo de contagem não encontrado.' } });
      return;
    }

    const syncDeleteParam = req.query.syncDelete;
    const applyToAllUsers =
      syncDeleteParam !== undefined
        ? syncDeleteParam !== 'false' && syncDeleteParam !== '0'
        : req.body?.applyToAllUsers !== false;

    const now = Date.now();
    authDb
      .prepare(
        'UPDATE countdown_presets SET deleted_at = ?, sync_to_users = ?, updated_at = ? WHERE id = ?'
      )
      .run(now, applyToAllUsers ? 1 : Number(existing.sync_to_users ?? 0), now, id);

    let updatedWorkspaces = 0;
    if (applyToAllUsers) {
      updatedWorkspaces = await propagatePresetAcrossAllWorkspaces({
        presetKey: existing.preset_key,
        title: existing.title,
        defaultDate: existing.default_date ?? null,
        color: existing.color,
        pinnedDefault: Number(existing.pinned_default ?? 1),
        matchTitles: [existing.title, existing.label],
        mode: 'delete',
      });
    }

    res.json({
      ok: true,
      presets: listActiveCountdownPresets(),
      updatedWorkspaces,
    });
  });
}

