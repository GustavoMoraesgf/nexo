import assert from 'node:assert/strict';
import test from 'node:test';
import Database from 'better-sqlite3';
import {
  buildCoverCopy,
  buildNextMonthGoal,
  buildSuperlatives,
  getAvailableClosedMonths,
  getMonthBoundsIso,
  getPreviousMonthKey,
  getSaoPauloTodayParts,
  isMonthOfficiallyClosed,
  isValidMonthKey,
  selectRecapPersonality,
} from './recap.ts';
import { initAuthSchema, type AuthUserRow } from './backend/auth.ts';
import { applyPendingMigrations } from './backend/schema.ts';
import { seedMonthlyRecapDemoData } from './backend/seed.ts';
import { buildMonthlyRecapPayload } from './backend/recapBuilder.ts';
import { buildUsersRankingPayload } from './backend/ranking.ts';
import { registerRecapRoutes } from './backend/routes/recapRoutes.ts';
import type { AppRequest, AppResponse, AppRouterLike, DbLike } from './backend/types.ts';

test('getPreviousMonthKey trata virada de ano corretamente', () => {
  assert.equal(getPreviousMonthKey('2026-01'), '2025-12');
  assert.equal(getPreviousMonthKey('2026-02'), '2026-01');
  assert.equal(getPreviousMonthKey('2027-01'), '2026-12');
  assert.equal(isValidMonthKey('2026-12'), true);
  assert.equal(isValidMonthKey('2026-13'), false);
  assert.equal(isValidMonthKey('2026-00'), false);
  assert.equal(isValidMonthKey('2026-1'), false);
});

test('getSaoPauloTodayParts respeita fuso America/Sao_Paulo na virada do mês', () => {
  // 2026-02-01T01:30:00Z is 2026-01-31 22:30 in America/Sao_Paulo (-03:00)
  const jan31Sp = Date.parse('2026-02-01T01:30:00Z');
  const spJan = getSaoPauloTodayParts(jan31Sp);
  assert.equal(spJan.todayIso, '2026-01-31');
  assert.equal(spJan.monthKey, '2026-01');

  // 2026-02-01T03:05:00Z is 2026-02-01 00:05 in America/Sao_Paulo (-03:00)
  const feb01Sp = Date.parse('2026-02-01T03:05:00Z');
  const spFeb = getSaoPauloTodayParts(feb01Sp);
  assert.equal(spFeb.todayIso, '2026-02-01');
  assert.equal(spFeb.monthKey, '2026-02');
  assert.equal(isMonthOfficiallyClosed('2026-01', feb01Sp), true);
  assert.equal(isMonthOfficiallyClosed('2026-02', feb01Sp), false);
});

test('getAvailableClosedMonths libera apenas meses fechados e trata janeiro→dezembro', () => {
  const jan1Sp = Date.parse('2027-01-01T12:00:00-03:00');
  const avail = getAvailableClosedMonths({
    nowMs: jan1Sp,
    earliestMonth: '2026-10',
  });
  assert.equal(avail.currentMonth, '2027-01');
  assert.equal(avail.latestReleasedMonth, '2026-12');
  assert.deepEqual(avail.months, ['2026-12', '2026-11', '2026-10']);

  const withForced = getAvailableClosedMonths({
    nowMs: jan1Sp,
    earliestMonth: '2026-12',
    forceLaunchMonth: '2027-01',
  });
  assert.deepEqual(withForced.months, ['2027-01', '2026-12']);
});

test('getMonthBoundsIso calcula dias de mês bissexto corretamente', () => {
  const feb2024 = getMonthBoundsIso('2024-02');
  assert.equal(feb2024.daysInMonth, 29);
  assert.equal(feb2024.to, '2024-02-29');

  const feb2026 = getMonthBoundsIso('2026-02');
  assert.equal(feb2026.daysInMonth, 28);
  assert.equal(feb2026.to, '2026-02-28');
});

test('cópia de mês vazio é curta e motivadora sem números zerados humilhantes', () => {
  const cover = buildCoverCopy({
    month: '2026-11',
    monthNamePt: 'novembro',
    tone: 'gentle',
    hasActivity: false,
    displayName: 'Maria Silva',
  });
  assert.equal(cover.headline, 'Mês de pausa. Vamos recomeçar?');
  const goal = buildNextMonthGoal({
    hasActivity: false,
    month: '2026-11',
    studyTime: {
      totalSec: 0,
      prevMonthSec: 0,
      deltaPct: null,
      sessionsCount: 0,
      avgPerStudiedDaySec: 0,
      longestSessionSec: 0,
      longestSessionSubject: null,
      longestSessionDay: null,
      topWeekdayIndex: null,
      topWeekdayLabel: null,
      topPeriodId: null,
      topPeriodLabel: null,
      periodDistribution: [],
      copy: '',
    },
    questions: {
      total: 0,
      correct: 0,
      accuracyPct: 0,
      prevMonthTotal: 0,
      prevMonthAccuracyPct: null,
      deltaTotalPct: null,
      deltaAccuracyPts: null,
      bestSubject: null,
      mostImprovedSubject: null,
      weeklySeries: [],
      copy: '',
    },
    subjects: { totalActiveSubjects: 0, ranking: [], topSubject: null, forgottenSubject: null, copy: '' },
    errors: { registered: 0, resolved: 0, resolutionPct: null, topReason: null, topReasonLabel: null, topReasonCount: 0, copy: '' },
  });
  assert.ok(goal.targetHours > 0);
  assert.ok(goal.targetQuestions > 0);
});

test('superlatives e personalidade são determinísticos e coerentes com os dados', () => {
  const mock = {
    month: '2026-11',
    hasActivity: true,
    studyTime: {
      totalSec: 70 * 3600,
      prevMonthSec: 50 * 3600,
      deltaPct: 40,
      sessionsCount: 35,
      avgPerStudiedDaySec: 3 * 3600,
      longestSessionSec: 3 * 3600,
      longestSessionSubject: 'Matemática',
      longestSessionDay: '2026-11-12',
      topWeekdayIndex: 2,
      topWeekdayLabel: 'Terça-feira',
      topPeriodId: 'noite' as const,
      topPeriodLabel: 'Noite (18h–23h)',
      periodDistribution: [
        { id: 'manha', label: 'Manhã', seconds: 10 * 3600, pct: 14 },
        { id: 'tarde', label: 'Tarde', seconds: 15 * 3600, pct: 21 },
        { id: 'noite', label: 'Noite', seconds: 45 * 3600, pct: 65 },
        { id: 'madrugada', label: 'Madrugada', seconds: 0, pct: 0 },
      ],
      copy: '',
    },
    consistency: {
      daysStudied: 23,
      daysInMonth: 30,
      bestStreakInMonth: 9,
      currentStreakDays: 4,
      mostProductiveDay: '2026-11-12',
      mostProductiveDaySec: 4 * 3600,
      heatmap: [],
      copy: '',
    },
    subjects: {
      totalActiveSubjects: 7,
      ranking: [{ subjectId: 1, name: 'Matemática', color: '#FF7A1F', area: 'MT', seconds: 25 * 3600, pct: 36 }],
      topSubject: { subjectId: 1, name: 'Matemática', color: '#FF7A1F', area: 'MT', seconds: 25 * 3600, pct: 36 },
      forgottenSubject: null,
      copy: '',
    },
    questions: {
      total: 180,
      correct: 144,
      accuracyPct: 80,
      prevMonthTotal: 120,
      prevMonthAccuracyPct: 72,
      deltaTotalPct: 50,
      deltaAccuracyPts: 8,
      bestSubject: { name: 'Matemática', accuracyPct: 84, total: 60 },
      mostImprovedSubject: { name: 'Física', deltaPts: 12, accuracyPct: 76 },
      weeklySeries: [],
      copy: '',
    },
    exams: {
      count: 2,
      totalQuestions: 270,
      totalCorrect: 210,
      avgAccuracyPct: 78,
      bestExamName: 'Simulado 02',
      bestExamAccuracyPct: 80,
      bestExamScoreLabel: 'TRI 740',
      prevMonthAvgAccuracyPct: 72,
      evolutionPts: 6,
      areaStats: [],
      copy: '',
    },
    essays: {
      count: 3,
      gradedCount: 3,
      avgScore: 880,
      bestScore: 920,
      bestTheme: 'Tema teste',
      prevMonthAvgScore: 820,
      deltaScore: 60,
      competencies: [],
      strongestComp: null,
      weakestComp: null,
      copy: '',
    },
    reviews: { contentReviewsDone: 10, flashcardReviewsDone: 25, recallRatePct: 88, masteredCount: 12, copy: '' },
    errors: { registered: 8, resolved: 6, resolutionPct: 75, topReason: 'lacuna', topReasonLabel: 'Lacuna', topReasonCount: 4, copy: '' },
    reading: { booksActive: 1, booksFinished: 1, pagesRead: 110, highlightsAdded: 4, repertoiresAdded: 3, copy: '' },
  };

  const personality = selectRecapPersonality(mock);
  assert.equal(personality.id, 'maratonista');

  const sups = buildSuperlatives(mock);
  assert.ok(sups.some((s) => s.id === 'maratonista'));
  assert.ok(sups.some((s) => s.id === 'metodico'));
  assert.ok(sups.some((s) => s.id === 'coruja'));
  assert.ok(sups.length <= 4);
});

test('integração: builder, cache monthly_recaps, exclusão de teste.retro no ranking e 403 em rotas admin', async () => {
  const authDb = new Database(':memory:') as unknown as DbLike;
  initAuthSchema(authDb);

  const wsDb = new Database(':memory:') as unknown as DbLike;
  applyPendingMigrations(wsDb);
  seedMonthlyRecapDemoData(wsDb, ['2026-09', '2026-10', '2026-11'], Date.parse('2026-12-10T12:00:00-03:00'), false);

  const now = Date.now();
  // Real non-admin user
  authDb
    .prepare(
      `INSERT INTO users (username, display_name, role, avatar_color, db_key, password_hash, is_demo, created_at, updated_at)
       VALUES ('ana.real', 'Ana Real', 'user', '#0EA5E9', 'ws_ana', 'hash', 0, ?, ?)`
    )
    .run(now, now);
  // Demo admin user
  authDb
    .prepare(
      `INSERT INTO users (username, display_name, role, avatar_color, db_key, password_hash, is_demo, created_at, updated_at)
       VALUES ('teste.retro', 'Teste Retrospectiva', 'admin', '#8B5CF6', 'ws_demo', 'hash', 1, ?, ?)`
    )
    .run(now, now);

  const anaRow = authDb.prepare("SELECT * FROM users WHERE username = 'ana.real'").get() as AuthUserRow;
  const demoRow = authDb.prepare("SELECT * FROM users WHERE username = 'teste.retro'").get() as AuthUserRow;

  // Verify demo user excluded from public ranking
  const ranking = await buildUsersRankingPayload({
    authDb,
    currentUserId: anaRow.id,
    getWorkspaceDbIfExists: () => wsDb,
    period: 'month',
    offset: 0,
    referenceTodayIso: '2026-11-30',
  });
  assert.ok(!ranking.users.some((u) => u.username === 'teste.retro'));
  assert.ok(ranking.users.some((u) => u.username === 'ana.real'));

  // Build recap from seeded demo data
  const recap = await buildMonthlyRecapPayload({
    month: '2026-11',
    user: demoRow,
    workspaceDb: wsDb,
    authDb,
    getWorkspaceDbIfExists: () => wsDb,
    nowMs: Date.parse('2026-12-10T12:00:00-03:00'),
  });
  assert.equal(recap.hasActivity, true);
  assert.ok(recap.studyTime.totalSec > 0);
  assert.ok(recap.questions.total > 0);
  assert.ok(recap.exams.count >= 1);
  assert.ok(recap.essays.count >= 1);
  assert.ok(recap.availableSlideIds.includes('summary'));

  // Test route authorization: non-admin receives 403 on admin endpoints
  const handlers = new Map<string, (req: AppRequest, res: AppResponse) => unknown>();
  const mockRouter: AppRouterLike = {
    get: (p, h) => handlers.set(`GET ${p}`, h),
    post: (p, h) => handlers.set(`POST ${p}`, h),
    postUpload: (p, _f, _m, _mc, h) => handlers.set(`POST ${p}`, h),
    patch: (p, h) => handlers.set(`PATCH ${p}`, h),
    put: (p, h) => handlers.set(`PUT ${p}`, h),
    delete: (p, h) => handlers.set(`DELETE ${p}`, h),
  };

  let activeUser: AuthUserRow = anaRow;
  registerRecapRoutes(mockRouter, {
    authDb,
    getCurrentAuth: () => ({
      user: activeUser,
      session: {
        id: 1,
        user_id: activeUser.id,
        token_hash: 't',
        ip_address: '127.0.0.1',
        device_label: 'test',
        user_agent: null,
        remember_device: 1,
        created_at: now,
        last_seen_at: now,
        expires_at: now + 60_000,
        revoked_at: null,
      },
    }),
    getWorkspaceDbIfExists: () => wsDb,
  });

  const callRoute = async (key: string, params: Record<string, string> = {}, body: Record<string, unknown> = {}) => {
    const h = handlers.get(key);
    assert.ok(h, `handler missing: ${key}`);
    let status = 200;
    let payload: unknown = null;
    const res: AppResponse = {
      status(c) {
        status = c;
        return this;
      },
      json(d) {
        payload = d;
      },
      setHeader() {},
      send(d) {
        payload = d;
      },
    };
    await h({ params, query: {}, body, headers: {}, ip: '127.0.0.1' }, res);
    return { status, payload };
  };

  const forbidden = await callRoute('POST /admin/recap/force-launch', {}, { month: '2026-12' });
  assert.equal(forbidden.status, 403);

  const invalidMonth = await callRoute('GET /recap/:month', { month: '2026-99' });
  assert.equal(invalidMonth.status, 400);

  // Switch to admin: succeeds and caches closed month
  activeUser = demoRow;
  const adminStatus = await callRoute('GET /admin/recap/status');
  assert.equal(adminStatus.status, 200);

  const fetched = await callRoute('GET /recap/:month', { month: '2026-11' });
  assert.equal(fetched.status, 200);
  const cachedRow = authDb
    .prepare('SELECT month, seen_at FROM monthly_recaps WHERE user_id = ? AND month = ?')
    .get(demoRow.id, '2026-11') as { month: string; seen_at: number | null } | undefined;
  assert.equal(cachedRow?.month, '2026-11');
  assert.equal(cachedRow?.seen_at, null);

  await callRoute('POST /recap/:month/seen', { month: '2026-11' });
  const afterSeen = authDb
    .prepare('SELECT seen_at FROM monthly_recaps WHERE user_id = ? AND month = ?')
    .get(demoRow.id, '2026-11') as { seen_at: number | null } | undefined;
  assert.ok(afterSeen?.seen_at != null);

  await callRoute('POST /admin/recap/reset-seen', {}, { month: '2026-11' });
  const afterReset = authDb
    .prepare('SELECT seen_at FROM monthly_recaps WHERE user_id = ? AND month = ?')
    .get(demoRow.id, '2026-11') as { seen_at: number | null } | undefined;
  assert.equal(afterReset?.seen_at, null);
});
