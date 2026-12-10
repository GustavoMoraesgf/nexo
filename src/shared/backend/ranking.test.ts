import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createLocalBackend } from '../../lib/localBackend/browserRouter.ts';
import {
  addDaysISO,
  computeStudyDay,
  createDefaultUniRvRubric,
  formatDateISO,
  getWeekBounds,
  parseDateISO,
} from '../rules.ts';
import type { UsersRankingPayload } from '../types.ts';

test('Users ranking aggregates weekly, monthly, 30d, yearly, all-time, and offset periods while preserving privacy', async () => {
  const wasmDir = path.resolve(process.cwd(), 'node_modules/sql.js/dist');
  const backend = await createLocalBackend({
    useIndexedDb: false,
    diskBridge: false,
    requireAuth: true,
    locateFile: (file) => path.join(wasmDir, file),
  });

  try {
    // 1. Unauthenticated access to /auth/ranking must be rejected (401)
    const unauthRanking = await backend.dispatch('GET', '/auth/ranking?period=month');
    assert.equal(unauthRanking.status, 401);

    // 2. Bootstrap admin Gustavo directly (no profile enumeration on /auth/profiles)
    const boot = await backend.dispatch('POST', '/auth/bootstrap-admin', {
      password: 'GustavoPass!2026',
      rememberDevice: true,
    });
    assert.equal(boot.status, 201);
    const gustavo = (boot.data as { user: { id: number; role: string } }).user;
    assert.equal(gustavo.role, 'admin');

    const todayIso = computeStudyDay(Date.now(), 5);
    const todayDt = parseDateISO(todayIso);
    const week = getWeekBounds(todayIso);

    // Pick a deterministic day in the previous month (15th of previous month) and previous year (June 15 of prev year)
    const prevMonthDt = new Date(todayDt.getFullYear(), todayDt.getMonth() - 1, 15, 12);
    const prevMonthIso = formatDateISO(prevMonthDt);
    const prevYearIso = `${todayDt.getFullYear() - 1}-06-15`;

    const todayNoonMs = parseDateISO(todayIso).getTime();
    const prevMonthNoonMs = parseDateISO(prevMonthIso).getTime();
    const prevYearNoonMs = parseDateISO(prevYearIso).getTime();

    const gSubjId = ((await backend.dispatch('GET', '/subjects')).data as Array<{ id: number }>)[0].id;

    // Gustavo logs: 2h today, 3h in previous month, and 5h in previous year
    assert.equal(
      (
        await backend.dispatch('POST', '/sessions', {
          subject_id: gSubjId,
          started_at: todayNoonMs - 7200 * 1000,
          ended_at: todayNoonMs,
        })
      ).status,
      201
    );

    assert.equal(
      (
        await backend.dispatch('POST', '/sessions', {
          subject_id: gSubjId,
          started_at: prevMonthNoonMs - 10800 * 1000,
          ended_at: prevMonthNoonMs,
        })
      ).status,
      201
    );

    assert.equal(
      (
        await backend.dispatch('POST', '/sessions', {
          subject_id: gSubjId,
          started_at: prevYearNoonMs - 18000 * 1000,
          ended_at: prevYearNoonMs,
        })
      ).status,
      201
    );

    // Gustavo writes 1 ENEM essay today (920 pts) and 1 ENEM essay in previous year (800 pts)
    const gEssayRes = await backend.dispatch('POST', '/essays', {
      theme: 'TEMA PRIVADO DO GUSTAVO NAO EXPOR',
      done_date: todayIso,
      exam_board: 'ENEM',
      c1: 160,
      c2: 200,
      c3: 200,
      c4: 160,
      c5: 200,
      status: 'graded',
    });
    assert.equal(gEssayRes.status, 201, JSON.stringify(gEssayRes.data));

    const gPrevYearEssayRes = await backend.dispatch('POST', '/essays', {
      theme: 'TEMA PRIVADO ANO ANTERIOR',
      done_date: prevYearIso,
      exam_board: 'ENEM',
      c1: 160,
      c2: 160,
      c3: 160,
      c4: 160,
      c5: 160,
      status: 'graded',
    });
    assert.equal(gPrevYearEssayRes.status, 201, JSON.stringify(gPrevYearEssayRes.data));

    // 3. Logout and create/sign in as Clara
    await backend.dispatch('POST', '/auth/logout', {});
    const claraReg = await backend.dispatch(
      'POST',
      '/auth/register',
      {
        displayName: 'Clara Mendes',
        username: 'clara.mendes',
        password: 'ClaraSecret#2026',
        rememberDevice: true,
      },
      {
        'x-forwarded-for': '198.51.100.88',
        'user-agent': 'Mozilla/5.0 (Windows NT 10.0) Chrome/134.0.0.0',
      }
    );
    assert.equal(claraReg.status, 201, JSON.stringify(claraReg.data));

    const cSubjId = ((await backend.dispatch('GET', '/subjects')).data as Array<{ id: number }>)[0].id;

    // Clara logs 4h today + 2 essays today (ENEM 960 + UniRV 6.4/8 = 80%)
    assert.equal(
      (
        await backend.dispatch('POST', '/sessions', {
          subject_id: cSubjId,
          started_at: todayNoonMs - 14400 * 1000,
          ended_at: todayNoonMs,
        })
      ).status,
      201
    );

    const cEnemEssayRes = await backend.dispatch('POST', '/essays', {
      theme: 'TEMA PRIVADO DA CLARA SECRETO',
      done_date: todayIso,
      exam_board: 'ENEM',
      c1: 200,
      c2: 200,
      c3: 200,
      c4: 160,
      c5: 200,
      status: 'graded',
    });
    assert.equal(cEnemEssayRes.status, 201, JSON.stringify(cEnemEssayRes.data));

    const uniru = {
      ...createDefaultUniRvRubric(),
      i_c_adequacao_tema: 0.2,
      i_d_letra_legivel: 0.2,
      i_e_margens: 0.2,
      i_f_rasuras: 0.2,
      ii_error_bracket: '4-7' as const,
      iii_e_consistencia: 0.6,
    }; // 0.8 + 2.0 + 3.6 = 6.4 / 8.0 (80%)
    const cUnirvEssayRes = await backend.dispatch('POST', '/essays', {
      theme: 'OUTRO TEMA PRIVADO UNIRV',
      done_date: todayIso,
      exam_board: 'UNIRV',
      essay_title: 'Título exemplo UniRV',
      line_count: 23,
      rubric_data: uniru,
      status: 'graded',
    });
    assert.equal(cUnirvEssayRes.status, 201, JSON.stringify(cUnirvEssayRes.data));

    // 4a. Weekly ranking (default)
    const weekRes = await backend.dispatch('GET', '/auth/ranking');
    assert.equal(weekRes.status, 200);
    const weekRanking = weekRes.data as UsersRankingPayload;
    assert.equal(weekRanking.period, 'week');
    assert.equal(weekRanking.period_from, week.from);
    assert.equal(weekRanking.period_to, week.to);
    assert.equal(weekRanking.users[0].username, 'clara.mendes');
    assert.equal(weekRanking.users[0].period_study_sec, 14400);
    assert.equal(weekRanking.users[0].period_essays_total, 2);
    assert.equal(weekRanking.users[0].period_series.length, 7);

    const gWeek = weekRanking.users.find((u) => u.role === 'admin')!;
    assert.equal(gWeek.period_study_sec, 7200);
    assert.equal(gWeek.period_essays_total, 1);
    assert.equal(gWeek.period_essay_avg_enem_score, 920);
    // Gustavo has 92% normalized avg in the week vs Clara's 88% (avg of 96% + 80%)
    assert.equal(weekRanking.leaders.periodStudyUserId, weekRanking.users[0].id);
    assert.equal(weekRanking.leaders.periodEssaysCountUserId, weekRanking.users[0].id);
    assert.equal(weekRanking.leaders.periodEssayScoreUserId, gWeek.id);

    // 4b. Monthly ranking (current month vs previous month)
    const monthRes = await backend.dispatch('GET', '/auth/ranking?period=month');
    assert.equal(monthRes.status, 200);
    const monthRanking = monthRes.data as UsersRankingPayload;
    assert.equal(monthRanking.period, 'month');
    assert.equal(monthRanking.users[0].username, 'clara.mendes');
    assert.equal(monthRanking.users[0].period_study_sec, 14400);
    assert.ok(monthRanking.users[0].period_series.length >= 4);

    const prevMonthRes = await backend.dispatch('GET', '/auth/ranking?period=month&offset=-1');
    assert.equal(prevMonthRes.status, 200);
    const prevMonthRanking = prevMonthRes.data as UsersRankingPayload;
    assert.equal(prevMonthRanking.period, 'month');
    assert.equal(prevMonthRanking.period_offset, -1);
    // In previous month, only Gustavo logged 3h (10800s)
    assert.equal(prevMonthRanking.users[0].role, 'admin');
    assert.equal(prevMonthRanking.users[0].period_study_sec, 10800);
    assert.equal(prevMonthRanking.totals.totalPeriodStudySec, 10800);

    // 4c. Yearly ranking (current year vs previous year)
    const yearRes = await backend.dispatch('GET', '/auth/ranking?period=year');
    assert.equal(yearRes.status, 200);
    const yearRanking = yearRes.data as UsersRankingPayload;
    assert.equal(yearRanking.period, 'year');
    assert.equal(yearRanking.users[0].period_series.length, 12);

    const prevYearRes = await backend.dispatch('GET', '/auth/ranking?period=year&offset=-1');
    assert.equal(prevYearRes.status, 200);
    const prevYearRanking = prevYearRes.data as UsersRankingPayload;
    assert.equal(prevYearRanking.period, 'year');
    assert.equal(prevYearRanking.users[0].role, 'admin');
    assert.equal(prevYearRanking.users[0].period_study_sec, 18000);
    assert.equal(prevYearRanking.users[0].period_essays_total, 1);
    assert.equal(prevYearRanking.users[0].period_essay_avg_enem_score, 800);

    // 4d. All-time ranking ('all') — Gustavo has 2h + 3h + 5h = 10h (36000s) vs Clara's 4h (14400s)
    const allRes = await backend.dispatch('GET', '/auth/ranking?period=all');
    assert.equal(allRes.status, 200);
    const allRanking = allRes.data as UsersRankingPayload;
    assert.equal(allRanking.period, 'all');
    assert.equal(allRanking.period_from, null);
    assert.equal(allRanking.period_to, null);
    assert.equal(allRanking.users[0].role, 'admin');
    assert.equal(allRanking.users[0].period_study_sec, 36000);
    assert.equal(allRanking.users[0].total_study_sec, 36000);
    assert.equal(allRanking.users[0].essays_total, 2);
    assert.equal(allRanking.users[0].period_essays_total, 2);
    assert.equal(allRanking.users[0].period_essay_avg_enem_score, 860); // avg(920, 800)
    assert.equal(allRanking.totals.totalAllTimeStudySec, 36000 + 14400);
    assert.equal(allRanking.totals.totalPeriodStudySec, 36000 + 14400);
    assert.equal(allRanking.totals.totalEssaysCount, 4);
    assert.ok(allRanking.leaders.xpUserId !== null);
    assert.ok(allRanking.users[0].gamification_total_xp > 0);
    assert.ok(allRanking.users[0].gamification_level >= 1);
    assert.ok(allRanking.users[0].gamification_rank_title.length > 0);
    assert.equal(allRanking.users[0].gamification_pillars.length, 6);

    // 4e. Today & 30d periods respond cleanly
    const todayRes = await backend.dispatch('GET', '/auth/ranking?period=today');
    assert.equal(todayRes.status, 200);
    const todayRanking = todayRes.data as UsersRankingPayload;
    assert.equal(todayRanking.period, 'today');
    assert.equal(todayRanking.users[0].period_series.length, 6);
    assert.equal(todayRanking.users[0].period_study_sec, 14400);

    const thirtyRes = await backend.dispatch('GET', '/auth/ranking?period=30d');
    assert.equal(thirtyRes.status, 200);
    const thirtyRanking = thirtyRes.data as UsersRankingPayload;
    assert.equal(thirtyRanking.period, '30d');
    assert.equal(thirtyRanking.users[0].period_series.length, 5);

    // 5. Privacy guarantee: serialized JSON must NEVER contain secrets, IPs, db_keys, or private essay themes
    const rawJson = JSON.stringify({ weekRanking, monthRanking, yearRanking, allRanking });
    assert.equal(rawJson.includes('password_hash'), false);
    assert.equal(rawJson.includes('encrypted_secret'), false);
    assert.equal(rawJson.includes('db_key'), false);
    assert.equal(rawJson.includes('198.51.100.88'), false);
    assert.equal(rawJson.includes('TEMA PRIVADO'), false);
    assert.equal(rawJson.includes('GustavoPass'), false);
    assert.equal(rawJson.includes('ClaraSecret'), false);
  } finally {
    backend.close();
  }
});
