import type { AuthUserRow, ResolvedAuthSession } from '../auth.ts';
import { buildMonthlyRecapPayload, findEarliestActivityMonth } from '../recapBuilder.ts';
import { seedMonthlyRecapDemoData } from '../seed.ts';
import type { AppRequest, AppResponse, AppRouterLike, DbLike } from '../types.ts';
import {
  compareMonthKeys,
  getAvailableClosedMonths,
  getMonthBoundsIso,
  getPreviousMonthKey,
  getSaoPauloTodayParts,
  isMonthOfficiallyClosed,
  isValidMonthKey,
} from '../../recap.ts';
import type {
  MonthlyRecapAvailability,
  MonthlyRecapPayload,
  MonthlyRecapSummaryCard,
  RecapAdminStatusPayload,
} from '../../types.ts';

export interface RecapRouteRuntime {
  authDb: DbLike;
  getCurrentAuth: (req: AppRequest) => ResolvedAuthSession | null;
  getWorkspaceDbIfExists: (dbKey: string) => Promise<DbLike | null> | DbLike | null;
}

function getRecapSetting(authDb: DbLike, key: string): string | null {
  try {
    const row = authDb.prepare('SELECT value FROM recap_settings WHERE key = ?').get(key) as { value: string } | undefined;
    return row?.value ?? null;
  } catch {
    return null;
  }
}

function setRecapSetting(authDb: DbLike, key: string, value: string | null): void {
  const now = Date.now();
  if (value === null || value === '') {
    authDb.prepare('DELETE FROM recap_settings WHERE key = ?').run(key);
  } else {
    authDb
      .prepare(
        `INSERT INTO recap_settings (key, value, updated_at) VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
      )
      .run(key, value, now);
  }
}

interface CachedRecapRow {
  user_id: number;
  month: string;
  json: string;
  generated_at: number;
  seen_at: number | null;
  completed_at: number | null;
}

function summarizePayload(payload: MonthlyRecapPayload, seenAt: number | null, completedAt: number | null): MonthlyRecapSummaryCard {
  return {
    month: payload.month,
    year: payload.year,
    monthNumber: payload.monthNumber,
    monthNamePt: payload.monthNamePt,
    monthLabelPt: payload.monthLabelPt,
    hasActivity: payload.hasActivity,
    totalHours: Math.round((payload.studyTime.totalSec / 3600) * 10) / 10,
    daysStudied: payload.consistency.daysStudied,
    questionsTotal: payload.questions.total,
    personalityTitle: payload.personality.title,
    personalityAccentHex: payload.personality.accentHex,
    seenAt,
    completedAt,
    isOfficialClosed: payload.isOfficialClosed,
  };
}

export function registerRecapRoutes(router: AppRouterLike, runtime: RecapRouteRuntime) {
  const requireAuth = (req: AppRequest, res: AppResponse): ResolvedAuthSession | null => {
    const resolved = runtime.getCurrentAuth(req);
    if (!resolved) {
      res.status(401).json({
        error: { code: 'UNAUTHORIZED', message: 'Faça login para acessar sua retrospectiva mensal.' },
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
        error: { code: 'FORBIDDEN', message: 'Acesso restrito a administradores.' },
      });
      return null;
    }
    return resolved;
  };

  const getOrBuildRecap = async (
    user: AuthUserRow,
    month: string,
    forceRegenerate = false
  ): Promise<{ payload: MonthlyRecapPayload; row: CachedRecapRow | null }> => {
    const existing = runtime.authDb
      .prepare('SELECT * FROM monthly_recaps WHERE user_id = ? AND month = ?')
      .get(user.id, month) as CachedRecapRow | undefined;

    const closed = isMonthOfficiallyClosed(month);

    if (existing && closed && !forceRegenerate) {
      try {
        const parsed = JSON.parse(existing.json) as MonthlyRecapPayload;
        parsed.seenAt = existing.seen_at ?? null;
        parsed.completedAt = existing.completed_at ?? null;
        return { payload: parsed, row: existing };
      } catch {
        // Corrupted cache row — fall through and rebuild
      }
    }

    const wsDb = await runtime.getWorkspaceDbIfExists(user.db_key);
    if (!wsDb) {
      throw new Error('Banco de dados do usuário indisponível.');
    }

    const payload = await buildMonthlyRecapPayload({
      month,
      user,
      workspaceDb: wsDb,
      authDb: runtime.authDb,
      getWorkspaceDbIfExists: runtime.getWorkspaceDbIfExists,
      seenAt: existing?.seen_at ?? null,
      completedAt: existing?.completed_at ?? null,
    });

    // Only cache permanently when the month is closed (or force-regenerated for admin test preview)
    if (closed || forceRegenerate) {
      const now = Date.now();
      runtime.authDb
        .prepare(
          `INSERT INTO monthly_recaps (user_id, month, json, generated_at, seen_at, completed_at)
           VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT(user_id, month) DO UPDATE SET
             json = excluded.json,
             generated_at = excluded.generated_at`
        )
        .run(
          user.id,
          month,
          JSON.stringify(payload),
          now,
          existing?.seen_at ?? null,
          existing?.completed_at ?? null
        );
    }

    return { payload, row: existing ?? null };
  };

  router.get('/recap/available', async (req, res) => {
    const resolved = requireAuth(req, res);
    if (!resolved) return;

    const wsDb = await runtime.getWorkspaceDbIfExists(resolved.user.db_key);
    const earliestMonth = wsDb ? findEarliestActivityMonth(wsDb) : null;
    const forceLaunchRaw = getRecapSetting(runtime.authDb, 'force_launch_month');
    const forceLaunchMonth = isValidMonthKey(forceLaunchRaw) ? forceLaunchRaw : null;

    const avail = getAvailableClosedMonths({
      earliestMonth,
      forceLaunchMonth,
      maxMonths: 24,
    });

    const cachedRows = runtime.authDb
      .prepare('SELECT * FROM monthly_recaps WHERE user_id = ? ORDER BY month DESC')
      .all(resolved.user.id) as CachedRecapRow[];
    const cacheByMonth = new Map(cachedRows.map((r) => [r.month, r]));

    const summaries: MonthlyRecapSummaryCard[] = [];
    for (const m of avail.months) {
      try {
        const cached = cacheByMonth.get(m);
        if (cached && isMonthOfficiallyClosed(m)) {
          const parsed = JSON.parse(cached.json) as MonthlyRecapPayload;
          summaries.push(summarizePayload(parsed, cached.seen_at ?? null, cached.completed_at ?? null));
        } else {
          const { payload, row } = await getOrBuildRecap(resolved.user, m, false);
          // For older months with zero activity, keep only latestReleasedMonth & forceLaunchMonth & months with activity
          if (!payload.hasActivity && m !== avail.latestReleasedMonth && m !== forceLaunchMonth) {
            continue;
          }
          summaries.push(summarizePayload(payload, row?.seen_at ?? payload.seenAt, row?.completed_at ?? payload.completedAt));
        }
      } catch {
        // skip broken month safely
      }
    }

    // Banner eligibility: prefer force-launched month if unseen, otherwise latestReleasedMonth if unseen
    const bannerCandidateMonth =
      forceLaunchMonth && summaries.some((s) => s.month === forceLaunchMonth && !s.seenAt)
        ? forceLaunchMonth
        : summaries.find((s) => s.month === avail.latestReleasedMonth && !s.seenAt)?.month ?? null;

    const bannerCard = bannerCandidateMonth ? summaries.find((s) => s.month === bannerCandidateMonth) ?? null : null;

    const response: MonthlyRecapAvailability = {
      todaySaoPaulo: avail.todaySaoPaulo,
      currentMonth: avail.currentMonth,
      latestReleasedMonth: avail.latestReleasedMonth,
      forceLaunchMonth,
      showBanner: Boolean(bannerCard),
      bannerMonth: bannerCard?.month ?? null,
      bannerMonthNamePt: bannerCard?.monthNamePt ?? null,
      bannerHeadline: bannerCard
        ? bannerCard.hasActivity
          ? `Seu ${bannerCard.monthNamePt} chegou. Veja como foi.`
          : `Seu resumo de ${bannerCard.monthNamePt} está pronto.`
        : null,
      months: summaries,
    };

    res.json(response);
  });

  router.get('/recap/:month', async (req, res) => {
    const resolved = requireAuth(req, res);
    if (!resolved) return;

    const month = String(req.params.month || '').trim();
    if (!isValidMonthKey(month)) {
      res.status(400).json({
        error: { code: 'INVALID_MONTH', message: 'Formato de mês inválido. Use AAAA-MM.' },
      });
      return;
    }

    const sp = getSaoPauloTodayParts();
    const forceLaunchMonth = getRecapSetting(runtime.authDb, 'force_launch_month');
    const isAdmin = resolved.user.role === 'admin';
    const isAllowedFutureOrOpen =
      compareMonthKeys(month, sp.monthKey) < 0 ||
      month === forceLaunchMonth ||
      isAdmin;

    if (!isAllowedFutureOrOpen) {
      res.status(403).json({
        error: {
          code: 'MONTH_NOT_RELEASED',
          message: 'A retrospectiva deste mês ainda está em andamento e será liberada no dia 1º do próximo mês.',
        },
      });
      return;
    }

    try {
      const { payload } = await getOrBuildRecap(resolved.user, month, false);
      res.json(payload);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Falha ao montar a retrospectiva mensal.';
      res.status(500).json({ error: { code: 'RECAP_ERROR', message } });
    }
  });

  router.post('/recap/:month/seen', (req, res) => {
    const resolved = requireAuth(req, res);
    if (!resolved) return;

    const month = String(req.params.month || '').trim();
    if (!isValidMonthKey(month)) {
      res.status(400).json({
        error: { code: 'INVALID_MONTH', message: 'Formato de mês inválido. Use AAAA-MM.' },
      });
      return;
    }

    const now = Date.now();
    const existing = runtime.authDb
      .prepare('SELECT seen_at FROM monthly_recaps WHERE user_id = ? AND month = ?')
      .get(resolved.user.id, month) as { seen_at: number | null } | undefined;

    if (existing) {
      if (!existing.seen_at) {
        runtime.authDb
          .prepare('UPDATE monthly_recaps SET seen_at = ? WHERE user_id = ? AND month = ?')
          .run(now, resolved.user.id, month);
      }
    } else {
      // Minimal stub so seen_at is remembered even if open month was previewed via force-launch
      runtime.authDb
        .prepare(
          'INSERT INTO monthly_recaps (user_id, month, json, generated_at, seen_at, completed_at) VALUES (?, ?, ?, ?, ?, NULL)'
        )
        .run(resolved.user.id, month, '{}', now, now);
    }

    res.json({ ok: true, month, seenAt: existing?.seen_at ?? now });
  });

  router.post('/recap/:month/complete', (req, res) => {
    const resolved = requireAuth(req, res);
    if (!resolved) return;

    const month = String(req.params.month || '').trim();
    if (!isValidMonthKey(month)) {
      res.status(400).json({
        error: { code: 'INVALID_MONTH', message: 'Formato de mês inválido. Use AAAA-MM.' },
      });
      return;
    }

    const now = Date.now();
    const existing = runtime.authDb
      .prepare('SELECT seen_at, completed_at FROM monthly_recaps WHERE user_id = ? AND month = ?')
      .get(resolved.user.id, month) as { seen_at: number | null; completed_at: number | null } | undefined;

    if (existing) {
      runtime.authDb
        .prepare(
          'UPDATE monthly_recaps SET seen_at = COALESCE(seen_at, ?), completed_at = COALESCE(completed_at, ?) WHERE user_id = ? AND month = ?'
        )
        .run(now, now, resolved.user.id, month);
    } else {
      runtime.authDb
        .prepare(
          'INSERT INTO monthly_recaps (user_id, month, json, generated_at, seen_at, completed_at) VALUES (?, ?, ?, ?, ?, ?)'
        )
        .run(resolved.user.id, month, '{}', now, now, now);
    }

    res.json({ ok: true, month, completedAt: existing?.completed_at ?? now });
  });

  // Reset seen/completed flags strictly for the logged-in user (replay first-access flow)
  router.post('/recap/reset-mine', (req, res) => {
    const resolved = requireAuth(req, res);
    if (!resolved) return;

    runtime.authDb
      .prepare('UPDATE monthly_recaps SET seen_at = NULL, completed_at = NULL WHERE user_id = ?')
      .run(resolved.user.id);

    res.json({ ok: true, userId: resolved.user.id });
  });

  // ── Admin-only test mode endpoints ─────────────────────────────────────────
  router.get('/admin/recap/status', async (req, res) => {
    const resolved = requireAdmin(req, res);
    if (!resolved) return;

    const sp = getSaoPauloTodayParts();
    const latestReleasedMonth = getPreviousMonthKey(sp.monthKey);
    const forceLaunchRaw = getRecapSetting(runtime.authDb, 'force_launch_month');
    const forceLaunchMonth = isValidMonthKey(forceLaunchRaw) ? forceLaunchRaw : null;

    const cachedRows = runtime.authDb
      .prepare('SELECT month, seen_at FROM monthly_recaps WHERE user_id = ?')
      .all(resolved.user.id) as Array<{ month: string; seen_at: number | null }>;
    const cacheMap = new Map(cachedRows.map((r) => [r.month, r]));

    const testMonths: RecapAdminStatusPayload['testMonths'] = [];
    let cursor = sp.monthKey;
    for (let i = 0; i < 6; i++) {
      const b = getMonthBoundsIso(cursor);
      const cached = cacheMap.get(cursor);
      testMonths.push({
        month: cursor,
        label: b.monthLabelPt,
        hasCache: Boolean(cached),
        seenAt: cached?.seen_at ?? null,
      });
      cursor = getPreviousMonthKey(cursor);
    }

    const demoRow = runtime.authDb
      .prepare("SELECT id, username, display_name, db_key FROM users WHERE LOWER(username) = 'teste.retro' AND deleted_at IS NULL LIMIT 1")
      .get() as { id: number; username: string; display_name: string; db_key: string } | undefined;

    let demoSessionsCount = 0;
    if (demoRow) {
      const demoWs = await runtime.getWorkspaceDbIfExists(demoRow.db_key);
      if (demoWs) {
        try {
          const r = demoWs
            .prepare('SELECT COUNT(*) as c FROM study_sessions WHERE deleted_at IS NULL')
            .get() as { c: number } | undefined;
          demoSessionsCount = Number(r?.c ?? 0);
        } catch {
          demoSessionsCount = 0;
        }
      }
    }

    const payload: RecapAdminStatusPayload = {
      currentMonth: sp.monthKey,
      latestReleasedMonth,
      forceLaunchMonth,
      testMonths,
      demoUser: demoRow
        ? {
            id: demoRow.id,
            username: demoRow.username,
            displayName: demoRow.display_name,
            exists: true,
            sessionsCount: demoSessionsCount,
          }
        : null,
    };

    res.json(payload);
  });

  router.post('/admin/recap/force-launch', (req, res) => {
    const resolved = requireAdmin(req, res);
    if (!resolved) return;

    const rawMonth = req.body?.month;
    if (rawMonth === null || rawMonth === '' || rawMonth === undefined) {
      setRecapSetting(runtime.authDb, 'force_launch_month', null);
      res.json({ ok: true, forceLaunchMonth: null });
      return;
    }

    const month = String(rawMonth).trim();
    if (!isValidMonthKey(month)) {
      res.status(400).json({
        error: { code: 'INVALID_MONTH', message: 'Mês inválido para lançamento forçado. Use AAAA-MM.' },
      });
      return;
    }

    setRecapSetting(runtime.authDb, 'force_launch_month', month);
    res.json({ ok: true, forceLaunchMonth: month });
  });

  router.post('/admin/recap/reset-seen', (req, res) => {
    const resolved = requireAdmin(req, res);
    if (!resolved) return;

    const rawMonth = req.body?.month ? String(req.body.month).trim() : null;
    if (rawMonth && !isValidMonthKey(rawMonth)) {
      res.status(400).json({
        error: { code: 'INVALID_MONTH', message: 'Mês inválido. Use AAAA-MM.' },
      });
      return;
    }

    if (rawMonth) {
      runtime.authDb
        .prepare('UPDATE monthly_recaps SET seen_at = NULL, completed_at = NULL WHERE user_id = ? AND month = ?')
        .run(resolved.user.id, rawMonth);
    } else {
      runtime.authDb
        .prepare('UPDATE monthly_recaps SET seen_at = NULL, completed_at = NULL WHERE user_id = ?')
        .run(resolved.user.id);
    }

    res.json({ ok: true, month: rawMonth });
  });

  router.post('/admin/recap/regenerate', async (req, res) => {
    const resolved = requireAdmin(req, res);
    if (!resolved) return;

    const month = String(req.body?.month || getPreviousMonthKey(getSaoPauloTodayParts().monthKey)).trim();
    if (!isValidMonthKey(month)) {
      res.status(400).json({
        error: { code: 'INVALID_MONTH', message: 'Mês inválido. Use AAAA-MM.' },
      });
      return;
    }

    try {
      const { payload } = await getOrBuildRecap(resolved.user, month, true);
      res.json({ ok: true, month, recap: payload });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Falha ao regenerar retrospectiva.';
      res.status(500).json({ error: { code: 'RECAP_ERROR', message } });
    }
  });

  router.post('/admin/recap/reseed-demo', async (req, res) => {
    const resolved = requireAdmin(req, res);
    if (!resolved) return;

    const demoRow = runtime.authDb
      .prepare("SELECT id, db_key, display_name FROM users WHERE LOWER(username) = 'teste.retro' AND deleted_at IS NULL LIMIT 1")
      .get() as { id: number; db_key: string; display_name: string } | undefined;

    if (!demoRow) {
      res.status(404).json({
        error: { code: 'DEMO_NOT_FOUND', message: 'Conta de demonstração teste.retro não encontrada.' },
      });
      return;
    }

    const demoWs = await runtime.getWorkspaceDbIfExists(demoRow.db_key);
    if (!demoWs) {
      res.status(500).json({
        error: { code: 'WORKSPACE_UNAVAILABLE', message: 'Workspace da conta de teste indisponível.' },
      });
      return;
    }

    const sp = getSaoPauloTodayParts();
    const m1 = getPreviousMonthKey(sp.monthKey);
    const m2 = getPreviousMonthKey(m1);
    const m3 = getPreviousMonthKey(m2);

    seedMonthlyRecapDemoData(demoWs, [m3, m2, m1], Date.now(), true);
    runtime.authDb.prepare('DELETE FROM monthly_recaps WHERE user_id = ?').run(demoRow.id);

    res.json({ ok: true, months: [m3, m2, m1] });
  });
}
