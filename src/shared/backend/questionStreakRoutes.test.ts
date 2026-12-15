import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createLocalBackend } from '../../lib/localBackend/browserRouter.ts';
import { computeStudyDay } from '../rules.ts';
import { createBackupArchive, commitBackupRestore } from './backup.ts';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { sha256Hex } from './sha256.ts';
import type { QuestionStreakPayload } from '../types.ts';

test('Question Streak routes, Timer accumulation, Simulados exclusion, removed /goals route, and backup restore compatibility', async () => {
  const wasmDir = path.resolve(process.cwd(), 'node_modules/sql.js/dist');
  const backend = await createLocalBackend({
    useIndexedDb: false,
    diskBridge: false,
    requireAuth: false,
    locateFile: (file) => path.join(wasmDir, file),
  });

  try {
    const todayIso = computeStudyDay(Date.now(), 5);
    const currentMonth = todayIso.slice(0, 7);

    // 1. Removed /goals endpoint must return 404
    const goalsGet = await backend.dispatch('GET', '/goals');
    assert.equal(goalsGet.status, 404);

    // 2. Default monthly goal is 20/day
    const initialRes = await backend.dispatch('GET', `/question-streak?month=${currentMonth}`);
    assert.equal(initialRes.status, 200);
    const initialPayload = initialRes.data as QuestionStreakPayload;
    assert.equal(initialPayload.summary.dailyGoal, 20);

    // 3. Update monthly daily goal
    const goalPut = await backend.dispatch('PUT', '/question-streak/goal', {
      month: currentMonth,
      daily_goal: 25,
    });
    assert.equal(goalPut.status, 200);
    const afterGoal = (goalPut.data as { payload: QuestionStreakPayload }).payload;
    assert.equal(afterGoal.summary.dailyGoal, 25);
    assert.equal(afterGoal.summary.hasExplicitGoal, true);

    // 4. Reject future dates
    const futurePut = await backend.dispatch('PUT', '/question-streak/day', {
      date: '2099-12-31',
      count: 30,
    });
    assert.equal(futurePut.status, 400);

    // 5. Timer integration accumulates questions onto todayIso across sessions
    const subjectsRes = await backend.dispatch('GET', '/subjects');
    const firstSubjectId = (subjectsRes.data as Array<{ id: number }>)[0].id;

    // Session 1: +15 questions -> below goal (15 < 25)
    await backend.dispatch('POST', '/timer/start', { subject_id: firstSubjectId, mode: 'stopwatch' });
    backend.controller.db
      .prepare('UPDATE running_timer SET started_at = ? WHERE id = 1')
      .run(Date.now() - 20_000);
    const stop1 = await backend.dispatch('POST', '/timer/stop', {
      note: 'Lista física',
      questions_done: 15,
    });
    assert.equal(stop1.status, 200);
    const stop1Data = stop1.data as { questionsAdded?: number; questionStreakSummary?: { todayQuestions: number; todayHit: boolean } };
    assert.equal(stop1Data.questionsAdded, 15);
    assert.equal(stop1Data.questionStreakSummary?.todayQuestions, 15);
    assert.equal(stop1Data.questionStreakSummary?.todayHit, false);

    // Session 2: +12 questions -> total 27 >= 25 (hit!)
    await backend.dispatch('POST', '/timer/start', { subject_id: firstSubjectId, mode: 'stopwatch' });
    backend.controller.db
      .prepare('UPDATE running_timer SET started_at = ? WHERE id = 1')
      .run(Date.now() - 20_000);
    const stop2 = await backend.dispatch('POST', '/timer/stop', {
      note: 'Lista matemática',
      questions_done: 12,
    });
    assert.equal(stop2.status, 200);
    const stop2Data = stop2.data as { questionsAdded?: number; questionStreakSummary?: { todayQuestions: number; todayHit: boolean; currentStreak: number } };
    assert.equal(stop2Data.questionsAdded, 12);
    assert.equal(stop2Data.questionStreakSummary?.todayQuestions, 27);
    assert.equal(stop2Data.questionStreakSummary?.todayHit, true);
    assert.equal(stop2Data.questionStreakSummary?.currentStreak, 1);

    // 6. CRITICAL EXCLUSION: Finishing a Simulado / Prova Anterior MUST NOT affect Question Streak
    const sessRes = await backend.dispatch('POST', '/exam-sessions', {
      name: 'Simulado Isolado',
      kind: 'personalizado',
    });
    assert.equal(sessRes.status, 201);
    const examSessionId = (sessRes.data as { id: number }).id;

    const examRes = await backend.dispatch('POST', '/exams', {
      session_id: examSessionId,
      name: 'Simulado ENEM Dia 1',
      date: todayIso,
      exam_board: 'ENEM',
      split_mode: 'area',
      areas: ['LC', 'CH'],
      questions_per_area: { LC: 45, CH: 45 },
    });
    assert.equal(examRes.status, 201);
    const examId = (examRes.data as { id: number }).id;

    await backend.dispatch('POST', `/exams/${examId}/timer/start`, {});
    const examFinishRes = await backend.dispatch('POST', `/exams/${examId}/timer/finish`, { elapsed_sec: 1200 });
    assert.equal(examFinishRes.status, 200);

    const afterExamStreakRes = await backend.dispatch('GET', `/question-streak?month=${currentMonth}`);
    const afterExamStreak = afterExamStreakRes.data as QuestionStreakPayload;
    assert.equal(afterExamStreak.summary.todayQuestions, 27);
    assert.equal(afterExamStreak.summary.todayTimerQuestions, 27);

    // 7. Manual day adjustment + clearing back to gray (count: null)
    const manualAdjust = await backend.dispatch('PUT', '/question-streak/day', {
      date: todayIso,
      count: 32,
      note: 'Ajuste manual',
      month: currentMonth,
    });
    assert.equal(manualAdjust.status, 200);
    assert.equal((manualAdjust.data as { payload: QuestionStreakPayload }).payload.summary.todayQuestions, 32);

    const clearDay = await backend.dispatch('PUT', '/question-streak/day', {
      date: todayIso,
      count: null,
      month: currentMonth,
    });
    assert.equal(clearDay.status, 200);
    const clearedPayload = (clearDay.data as { payload: QuestionStreakPayload }).payload;
    assert.equal(clearedPayload.summary.todayQuestions, 0);
    const todayTile = clearedPayload.days.find((d) => d.date === todayIso);
    assert.equal(todayTile?.status, 'empty');
    assert.equal(todayTile?.count, null);

    // 8. Re-populate a day and test backup creation + legacy goals backup restore tolerance
    await backend.dispatch('PUT', '/question-streak/day', { date: todayIso, count: 40, month: currentMonth });
    const created = await createBackupArchive(backend.controller.db, backend.platform, { kind: 'manual' });
    const archiveBytes = await backend.platform.readBackupArchive(backend.platform.defaultBackupDir, created.filename);
    assert.ok(archiveBytes);
    const entries = unzipSync(archiveBytes);
    const dataObj = JSON.parse(strFromU8(entries['data.json'])) as Record<string, unknown[]>;
    const checksumsObj = JSON.parse(strFromU8(entries['checksums.json'])) as Record<string, string>;

    assert.ok(Array.isArray(dataObj.question_streak_days) && dataObj.question_streak_days.length === 1);
    assert.ok(Array.isArray(dataObj.question_streak_goals) && dataObj.question_streak_goals.length === 1);

    // Inject a legacy 'goals' row as if from an older .enembackup and verify restore still works cleanly
    dataObj.goals = [
      {
        id: 1,
        title: 'Meta legada',
        kind: 'hours',
        target_value: 100,
        current_value: 50,
        unit: 'h',
        active: 1,
        deleted_at: null,
        created_at: Date.now(),
        updated_at: Date.now(),
      },
    ];
    const modifiedJson = strToU8(JSON.stringify(dataObj, null, 2));
    checksumsObj['data.json'] = sha256Hex(modifiedJson);
    const patchedArchive = zipSync({
      ...entries,
      'data.json': modifiedJson,
      'checksums.json': strToU8(JSON.stringify(checksumsObj, null, 2)),
    });

    await commitBackupRestore(backend.controller.db, backend.platform, patchedArchive, 'replace', 'RESTAURAR');
    const restoredRes = await backend.dispatch('GET', `/question-streak?month=${currentMonth}`);
    assert.equal(restoredRes.status, 200);
    assert.equal((restoredRes.data as QuestionStreakPayload).summary.todayQuestions, 40);
  } finally {
    backend.close();
  }
});
