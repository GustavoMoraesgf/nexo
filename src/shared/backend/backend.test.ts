import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import path from 'node:path';
import { unzipSync, zipSync, strToU8 } from 'fflate';
import { sha256Hex, detectMagicMime } from './sha256.ts';
import { createLocalBackend } from '../../lib/localBackend/browserRouter.ts';

test('sha256Hex matches Node native crypto for ASCII, UTF-8, and binary payloads', () => {
  const samples: Array<string | Uint8Array> = [
    '',
    'hello world',
    'Redação Nota 1000 — Nexo 📚',
    new Uint8Array([0, 1, 2, 255, 128, 64, 33, 99]),
  ];

  for (const s of samples) {
    const expected = crypto.createHash('sha256').update(s).digest('hex');
    assert.equal(sha256Hex(s), expected);
  }
});

test('detectMagicMime validates JPEG, PNG, PDF and rejects invalid headers', () => {
  assert.equal(detectMagicMime(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00])), 'image/jpeg');
  assert.equal(detectMagicMime(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), 'image/png');
  assert.equal(detectMagicMime(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e])), 'application/pdf');
  assert.equal(detectMagicMime(new Uint8Array([0x7b, 0x22, 0x6f, 0x6b, 0x22])), null);
});

test('sql.js local backend handles migrations, tasks, study sessions, stats/full, and backup integrity', async () => {
  const wasmDir = path.resolve(process.cwd(), 'node_modules/sql.js/dist');
  const backend = await createLocalBackend({
    useIndexedDb: false,
    diskBridge: false,
    locateFile: (file) => path.join(wasmDir, file),
  });

  try {
    const health = await backend.dispatch('GET', '/health');
    assert.equal(health.status, 200);
    assert.equal((health.data as { ok: boolean; engine: string }).ok, true);
    assert.equal((health.data as { engine: string }).engine, 'local-browser');

    const subjectsRes = await backend.dispatch('GET', '/subjects');
    assert.equal(subjectsRes.status, 200);
    const subjects = subjectsRes.data as Array<{ id: number; name: string }>;
    assert.ok(subjects.length >= 13);

    const subjId = subjects[0].id;
    const today = new Date().toISOString().slice(0, 10);

    // Create task and mark done
    const createdTask = await backend.dispatch('POST', '/tasks', {
      subject_id: subjId,
      title: 'Revisar geometria espacial',
      date: today,
      duration_min: 45,
      priority: 'high',
    });
    assert.equal(createdTask.status, 201);
    const taskId = (createdTask.data as { id: number }).id;

    const toggled = await backend.dispatch('POST', `/tasks/${taskId}/toggle`, { date: today });
    assert.equal(toggled.status, 200);
    assert.equal((toggled.data as { done: number }).done, 1);

    // Create manual study session (1h = 3600s)
    const endMs = Date.now();
    const startMs = endMs - 3600 * 1000;
    const sessRes = await backend.dispatch('POST', '/sessions', {
      subject_id: subjId,
      started_at: startMs,
      ended_at: endMs,
      note: 'Resolução ENEM 2023',
    });
    assert.equal(sessRes.status, 201);

    // Full stats aggregation
    const statsRes = await backend.dispatch('GET', '/stats/full?range=all');
    assert.equal(statsRes.status, 200);
    const statsPayload = statsRes.data as {
      overview: { studyTotalSec: number };
      study: { totalSec: number };
      habits: { tasks: { total: number; doneCount: number } };
    };
    assert.ok(statsPayload.overview.studyTotalSec >= 3600);
    assert.ok(statsPayload.study.totalSec >= 3600);
    assert.ok(statsPayload.habits.tasks.total >= 1);
    assert.ok(statsPayload.habits.tasks.doneCount >= 1);

    // Create & verify backup archive
    const backupCreate = await backend.dispatch('POST', '/backups', {
      name: 'TesteLocal',
      includeUploads: true,
      kind: 'manual',
    });
    assert.equal(backupCreate.status, 201);
    const backupId = (backupCreate.data as { id: number }).id;

    const verifyRes = await backend.dispatch('POST', `/backups/${backupId}/verify`);
    assert.equal(verifyRes.status, 200);
    assert.equal((verifyRes.data as { ok: boolean }).ok, true);

    const downloadRes = await backend.dispatch('GET', `/backups/${backupId}/download`);
    assert.equal(downloadRes.status, 200);
    assert.ok(downloadRes.binary);
    const zipEntries = unzipSync(downloadRes.binary!.data);
    assert.ok(zipEntries['manifest.json']);
    assert.ok(zipEntries['data.json']);

    // Tampered archive must be rejected
    const tamperedZip = zipSync({
      ...zipEntries,
      'data.json': strToU8('{"subjects":[]}'),
    });
    const form = new FormData();
    form.append('file', new File([tamperedZip.slice().buffer], 'corrupted.enembackup', { type: 'application/zip' }));
    const previewTampered = await backend.dispatch('POST', '/backups/import/preview', form);
    assert.equal(previewTampered.status, 400);
    assert.match(String((previewTampered.data as { error?: { message?: string } }).error?.message || ''), /integridade/i);

    // 3-minute cross-subject timer grace period
    const subjA = subjects[0].id;
    const subjB = subjects[1].id;

    const startA = await backend.dispatch('POST', '/timer/start', { subject_id: subjA, mode: 'stopwatch' });
    assert.equal(startA.status, 200);
    assert.equal((startA.data as { resumedFromGrace: boolean }).resumedFromGrace, false);

    // Backdate running_timer.started_at by 120 seconds so stopping produces a valid 120s session
    backend.controller.db.prepare('UPDATE running_timer SET started_at = ? WHERE id = 1').run(Date.now() - 120_000);

    const stopA = await backend.dispatch('POST', '/timer/stop', {});
    assert.equal(stopA.status, 200);
    const stopData = stopA.data as {
      discarded: boolean;
      totalSec: number;
      continuousGrace: { accumulatedSec: number; expiresAt: number } | null;
    };
    assert.equal(stopData.discarded, false);
    assert.ok(stopData.totalSec >= 119);
    assert.ok(stopData.continuousGrace);
    assert.equal(stopData.continuousGrace!.accumulatedSec, stopData.totalSec);

    const graceGet = await backend.dispatch('GET', '/timer/grace');
    assert.equal(graceGet.status, 200);
    assert.equal((graceGet.data as { accumulatedSec: number }).accumulatedSec, stopData.totalSec);

    // Settings response must not leak internal continuousGraceState key
    const cfgRes = await backend.dispatch('GET', '/settings');
    assert.equal(cfgRes.status, 200);
    assert.equal((cfgRes.data as { settings: Record<string, unknown> }).settings.continuousGraceState, undefined);

    // Starting a DIFFERENT subject within 3 minutes preserves continuousBaseSec
    const startB = await backend.dispatch('POST', '/timer/start', { subject_id: subjB, mode: 'stopwatch' });
    assert.equal(startB.status, 200);
    const startBData = startB.data as {
      resumedFromGrace: boolean;
      continuousBaseSec: number;
      timer: { continuous_base_sec: number; subject_id: number };
    };
    assert.equal(startBData.resumedFromGrace, true);
    assert.equal(startBData.continuousBaseSec, stopData.totalSec);
    assert.equal(startBData.timer.continuous_base_sec, stopData.totalSec);
    assert.equal(startBData.timer.subject_id, subjB);

    // Stop subjB after 60s and verify grace accumulates across subjects, then explicit /timer/grace/reset clears it
    backend.controller.db.prepare('UPDATE running_timer SET started_at = ? WHERE id = 1').run(Date.now() - 60_000);
    const stopB = await backend.dispatch('POST', '/timer/stop', {});
    assert.equal(stopB.status, 200);
    const stopBData = stopB.data as { continuousGrace: { accumulatedSec: number } | null; totalSec: number };
    assert.ok(stopBData.continuousGrace);
    assert.equal(stopBData.continuousGrace!.accumulatedSec, stopData.totalSec + stopBData.totalSec);

    const graceResetRes = await backend.dispatch('POST', '/timer/grace/reset');
    assert.equal(graceResetRes.status, 200);
    const graceAfterReset = await backend.dispatch('GET', '/timer/grace');
    assert.equal(graceAfterReset.data, null);

    // Start after reset begins at 0 continuousBaseSec, then discard clears running_timer
    const startAfterReset = await backend.dispatch('POST', '/timer/start', { subject_id: subjA, mode: 'stopwatch' });
    assert.equal((startAfterReset.data as { resumedFromGrace: boolean; continuousBaseSec: number }).resumedFromGrace, false);
    assert.equal((startAfterReset.data as { continuousBaseSec: number }).continuousBaseSec, 0);

    const discardRes = await backend.dispatch('POST', '/timer/discard');
    assert.equal(discardRes.status, 200);
    const graceAfterDiscard = await backend.dispatch('GET', '/timer/grace');
    assert.equal(graceAfterDiscard.data, null);

    // Dashboard payload always includes heatmap.month and kpis
    const dashRes = await backend.dispatch('GET', '/dashboard?range=week');
    assert.equal(dashRes.status, 200);
    const dashData = dashRes.data as { heatmap?: { month?: string; days?: Record<string, unknown> }; kpis?: Record<string, unknown> };
    assert.ok(dashData.kpis);
    assert.match(String(dashData.heatmap?.month || ''), /^\d{4}-\d{2}$/);
    assert.ok(dashData.heatmap?.days && typeof dashData.heatmap.days === 'object');

    // Custom exam creation: day mode ignores unused area keys; area mode and validation work cleanly
    const sessCreate = await backend.dispatch('POST', '/exam-sessions', { name: 'Simulados FTD', color: '#FF7A1F' });
    assert.equal(sessCreate.status, 201);
    const customSessionId = (sessCreate.data as { id: number }).id;

    const examDayRes = await backend.dispatch('POST', '/exams', {
      session_id: customSessionId,
      name: 'Simulado FTD 01',
      date: today,
      color: '#FF7A1F',
      delivery_mode: 'printed',
      split_mode: 'day',
      day_choice: '1',
      questions_per_area: { LC: 45, CH: 45, CN: 0, MT: 0 },
    });
    assert.equal(examDayRes.status, 201);
    const examDay = examDayRes.data as { blocks: Array<{ area: string; questions: number }> };
    assert.deepEqual(
      examDay.blocks.map((b) => [b.area, b.questions]),
      [
        ['LC', 45],
        ['CH', 45],
      ]
    );

    const examAreaRes = await backend.dispatch('POST', '/exams', {
      session_id: customSessionId,
      name: 'Lista MT Extra',
      date: today,
      color: '#4DA3FF',
      delivery_mode: 'digital',
      split_mode: 'area',
      areas: ['MT'],
      questions_per_area: { MT: 30 },
    });
    assert.equal(examAreaRes.status, 201);
    assert.equal((examAreaRes.data as { blocks: Array<{ questions: number }> }).blocks[0].questions, 30);

    const invalidNameRes = await backend.dispatch('POST', '/exams', {
      session_id: customSessionId,
      name: 'A',
      date: today,
    });
    assert.equal(invalidNameRes.status, 400);
    assert.match(
      String((invalidNameRes.data as { error?: { message?: string } }).error?.message || ''),
      /Dados do simulado inválidos/
    );

    // Yield analytics + check-in CRUD
    const checkinRes = await backend.dispatch('POST', '/yield/checkin', {
      date: today,
      sleep_hours: 6.2,
      sleep_quality: 3,
      energy_level: 3,
      fatigue_level: 4,
      bedtime: '00:45',
      wake_time: '06:57',
      caffeine_late: 1,
      notes: 'Teste sono curto',
    });
    assert.equal(checkinRes.status, 200);
    assert.equal((checkinRes.data as { sleep_hours: number }).sleep_hours, 6.2);

    const yieldRes = await backend.dispatch('GET', '/yield/full?range=all');
    assert.equal(yieldRes.status, 200);
    const yieldPayload = yieldRes.data as {
      kpis?: { checkinsCount?: number };
      byPrevDayZone?: unknown[];
      sleepImpact?: unknown[];
      trajectory?: unknown[];
    };
    assert.equal(yieldPayload.kpis?.checkinsCount, 1);
    assert.equal(yieldPayload.byPrevDayZone?.length, 5);
    assert.equal(yieldPayload.sleepImpact?.length, 3);
    assert.ok((yieldPayload.trajectory?.length ?? 0) >= 1);

    const delCheckinRes = await backend.dispatch('DELETE', `/yield/checkin/${today}`);
    assert.equal(delCheckinRes.status, 200);

    // Multi-vestibular: UniRV & UFG seeded editions, past exam creation, essays & isolated statistics
    const unirvPastRes = await backend.dispatch('GET', '/vestibular/past?board=UNIRV');
    assert.equal(unirvPastRes.status, 200);
    const unirvEditions = unirvPastRes.data as Array<{
      edition: string;
      exam: { blocks: Array<{ area: string; questions: number }> };
    }>;
    assert.ok(unirvEditions.some((e) => e.edition === '2026/01'));
    const unirvSeed = unirvEditions.find((e) => e.edition === '2026/01')!;
    assert.equal(unirvSeed.exam.blocks.length, 9);
    assert.equal(unirvSeed.exam.blocks.reduce((a, b) => a + b.questions, 0), 50);

    const ufgPastRes = await backend.dispatch('GET', '/vestibular/past?board=UFG');
    assert.equal(ufgPastRes.status, 200);
    const ufgEditions = ufgPastRes.data as Array<{
      edition: string;
      matutino: { foreign_language?: string | null; blocks: Array<{ area: string; start_question?: number }> } | null;
      vespertino: { booklet_color?: string | null; blocks: Array<{ area: string; start_question?: number }> } | null;
    }>;
    assert.ok(ufgEditions.some((e) => e.edition === '2026'));
    const ufgSeed = ufgEditions.find((e) => e.edition === '2026')!;
    assert.equal(ufgSeed.matutino?.blocks[0]?.area, 'UFG_L');
    assert.equal(ufgSeed.vespertino?.blocks[0]?.start_question, 25);

    const ufgCustomPast = await backend.dispatch('POST', '/vestibular/past', {
      board: 'UFG',
      edition: '2027 Teste',
      foreign_language: 'Espanhol',
      booklet_color: 'Tipo B',
    });
    assert.equal(ufgCustomPast.status, 201);

    // Create UniRV & UFG essays and confirm ENEM competency averages remain clean
    const unirvEssay = await backend.dispatch('POST', '/essays', {
      theme: 'A ética médica no Brasil',
      essay_title: 'Limites da tecnologia na saúde',
      exam_board: 'UNIRV',
      line_count: 23,
      done_date: today,
      status: 'graded',
      rubric_data: {
        board: 'UNIRV',
        theme_option: 'A',
        fuga_tema_proposta_plagio: false,
        menos_20_linhas: false,
        i_c_adequacao_tema: 0.3,
        i_d_letra_legivel: 0.3,
        i_e_margens: 0.2,
        i_f_rasuras: 0.2,
        ii_error_bracket: '0-3',
        iii_a_titulo: 0.4,
        iii_b_coesao: 0.8,
        iii_c_norma_vocabulario: 0.8,
        iii_d_coerencia: 1.0,
        iii_e_consistencia: 1.0,
        vi_penalidade_citacao_copia: false,
      },
    });
    assert.equal(unirvEssay.status, 201);
    assert.equal((unirvEssay.data as { total: number; max_score: number }).total, 8);
    assert.equal((unirvEssay.data as { max_score: number }).max_score, 8);

    const ufgEssay = await backend.dispatch('POST', '/essays', {
      theme: 'Os desafios da mobilidade urbana em Goiás',
      exam_board: 'UFG',
      line_count: 28,
      done_date: today,
      status: 'graded',
      rubric_data: {
        board: 'UFG',
        use_two_graders: false,
        criteria_1: { tema: 8, genero: 4, modalidade: 5, coesao_coerencia: 4 },
        criteria_2: null,
        elimination_reason: null,
      },
    });
    assert.equal(ufgEssay.status, 201);
    assert.equal((ufgEssay.data as { total: number; max_score: number }).total, 21);
    assert.equal((ufgEssay.data as { max_score: number }).max_score, 24);

    // Create FUVEST past edition (F1, D1, D2) + FUVEST essay (2 graders + 3rd discrepant)
    const fuvestPastCreate = await backend.dispatch('POST', '/vestibular/past', {
      board: 'FUVEST',
      edition: '2027',
      fuvest_format: 'v2027',
      fuvest_booklet: 'Caderno V1',
      day2_disciplines: [
        { area: 'FUVEST_D2_BIO', questions: 4 },
        { area: 'FUVEST_D2_QUI', questions: 4 },
        { area: 'FUVEST_D2_MAT', questions: 4 },
      ],
    });
    assert.equal(fuvestPastCreate.status, 201);

    const fuvestPastList = await backend.dispatch('GET', '/vestibular/past?board=FUVEST');
    assert.equal(fuvestPastList.status, 200);
    const fuvestEditions = fuvestPastList.data as Array<{
      edition: string;
      fase1: { id: number } | null;
      fase2_dia1: { id: number } | null;
      fase2_dia2: { id: number } | null;
    }>;
    const f2027 = fuvestEditions.find((e) => e.edition === '2027');
    assert.ok(f2027?.fase1?.id);
    assert.ok(f2027?.fase2_dia1?.id);
    assert.ok(f2027?.fase2_dia2?.id);

    // Save 2 discursive items on D1
    const d1Put = await backend.dispatch('PUT', `/exams/${f2027!.fase2_dia1!.id}/discursive-items`, {
      items: [
        { question_number: 1, area: 'FUVEST_D1_POR', max_points: 5, points: 4.5, my_answer: 'Resp 1', expected_answer: 'Esp 1' },
        { question_number: 2, area: 'FUVEST_D1_POR', max_points: 5, points: 3.5, discount_reason: 'interpretacao' },
      ],
    });
    assert.equal(d1Put.status, 200);

    const fuvestEssay = await backend.dispatch('POST', '/essays', {
      theme: 'O ser humano é mortal, mas suas criações, nem sempre.',
      exam_board: 'FUVEST',
      origin: 'fuvest_past',
      done_date: today,
      status: 'graded',
      rubric_data: {
        board: 'FUVEST',
        rubric_version: 'guia_2027',
        proposta: 1,
        genero: 'dissertativo_argumentativo',
        use_two_graders: true,
        criteria_1: { tema_coletanea_autoria: 4, tipo_genero: 4, coesao_coerencia: 4, norma_vocabulario: 4 },
        criteria_2: { tema_coletanea_autoria: 2, tipo_genero: 2, coesao_coerencia: 2, norma_vocabulario: 2 },
        criteria_3: { tema_coletanea_autoria: 3, tipo_genero: 3, coesao_coerencia: 3, norma_vocabulario: 3 },
        zero_reason: null,
      },
    });
    assert.equal(fuvestEssay.status, 201);
    assert.equal((fuvestEssay.data as { total: number; max_score: number }).total, 37.5);
    assert.equal((fuvestEssay.data as { max_score: number }).max_score, 50);

    const multiStatsRes = await backend.dispatch('GET', '/stats/full?range=all');
    assert.equal(multiStatsRes.status, 200);
    const multiStats = multiStatsRes.data as {
      essays: { count?: number; total: number; avgTotal: number | null; byBoard?: Array<{ board: string; count: number; avgPercent: number | null }> };
      vestibularComparison?: Array<{ board: string; essaysCount: number }>;
      unirvPast?: { byDiscipline: Array<{ area: string }> };
      ufgPast?: { byArea: Array<{ area: string }> };
      fuvestPast?: { editionsTotal: number; byDiscipline: Array<{ area: string }> };
    };
    assert.equal(multiStats.essays.total, 3);
    assert.equal(multiStats.essays.avgTotal, null); // No ENEM essay added -> ENEM avg remains null
    assert.ok(multiStats.essays.byBoard?.some((b) => b.board === 'UNIRV' && b.count === 1 && b.avgPercent === 100));
    assert.ok(multiStats.essays.byBoard?.some((b) => b.board === 'FUVEST' && b.count === 1 && b.avgPercent === 75));
    assert.equal(multiStats.vestibularComparison?.length, 4);
    assert.equal(multiStats.unirvPast?.byDiscipline.length, 9);
    assert.equal(multiStats.ufgPast?.byArea.length, 4);
    assert.ok((multiStats.fuvestPast?.editionsTotal ?? 0) >= 1);
  } finally {
    backend.close();
  }
});

