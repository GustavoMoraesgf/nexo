import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createLocalBackend } from '../../lib/localBackend/browserRouter.ts';
import type {
  MentorCorrectionDetailPayload,
  MentorOverviewPayload,
  MentorTopicProtocolPayload,
} from '../types.ts';

test('Mentor routes: overview, correction wizard lifecycle, fragile hits isolation, retests, relapse, and rules reinforcement', async () => {
  const wasmDir = path.resolve(process.cwd(), 'node_modules/sql.js/dist');
  const backend = await createLocalBackend({
    useIndexedDb: false,
    diskBridge: false,
    requireAuth: false,
    locateFile: (file) => path.join(wasmDir, file),
  });

  try {
    // 1. Create a session + ENEM exam with 2 wrong and 2 correct answers
    const sessRes = await backend.dispatch('POST', '/exam-sessions', {
      name: 'Simulado Mentor Test',
      kind: 'personalizado',
    });
    assert.equal(sessRes.status, 201);
    const sessionId = (sessRes.data as { id: number }).id;

    const today = new Date().toISOString().slice(0, 10);
    const examRes = await backend.dispatch('POST', '/exams', {
      session_id: sessionId,
      name: 'Simulado ENEM Abril',
      date: today,
      exam_board: 'ENEM',
      split_mode: 'area',
      areas: ['MT'],
      questions_per_area: { MT: 45 },
    });
    assert.equal(examRes.status, 201);
    const exam = examRes.data as { id: number; blocks: Array<{ id: number; area: string }> };
    const mtBlockId = exam.blocks[0].id;

    const answersJson = JSON.stringify({
      '1': { choice: 'A', status: 'correct' },
      '2': { choice: 'B', status: 'correct' },
      '3': { choice: 'C', status: 'wrong' },
      '4': { choice: 'D', status: 'wrong' },
    });

    const putRes = await backend.dispatch('PUT', `/exams/${exam.id}/blocks`, {
      status: 'done',
      blocks: [
        {
          id: mtBlockId,
          area: 'MT',
          questions: 45,
          correct: 2,
          blank: 41,
          annulled: 0,
          answers_json: answersJson,
        },
      ],
    });
    assert.equal(putRes.status, 200);

    // 2. Overview lists this exam as pending correction
    const ov1 = await backend.dispatch('GET', '/mentor/overview');
    assert.equal(ov1.status, 200);
    const ovData1 = ov1.data as MentorOverviewPayload;
    const pendingCard = ovData1.pendingCorrections.find((p) => p.exam_id === exam.id);
    assert.ok(pendingCard);
    assert.equal(pendingCard.wrong_count, 2);
    assert.equal(pendingCard.correction_status, 'not_started');

    // 3. Get/start correction session
    const corrDetailRes = await backend.dispatch('GET', `/mentor/corrections/${exam.id}`);
    assert.equal(corrDetailRes.status, 200);
    const detail = corrDetailRes.data as MentorCorrectionDetailPayload;
    assert.equal(detail.wrongItems.length, 2);
    assert.equal(detail.correctHits.length, 2);

    // 4. Mark Q.02 as fragile hit ('chute') and verify isolation from /errors
    const fragileRes = await backend.dispatch('POST', `/mentor/corrections/${detail.correction.id}/fragile-hits`, {
      items: [
        {
          area: 'MT',
          question_number: 2,
          item_label: 'Q.02',
          confidence: 'chute',
          topic: 'Porcentagem',
          syllabus_key: 'enem:mt:basica:porcentagem',
        },
      ],
    });
    assert.equal(fragileRes.status, 200);

    const errsBeforeItems = await backend.dispatch('GET', '/errors');
    assert.equal((errsBeforeItems.data as unknown[]).length, 0, 'Fragile hit must never enter errors table');

    // 5. Save batch diagnosed items: Q.03 (lacuna/esqueci) and Q.04 (desatencao/marcacao)
    const saveItemsRes = await backend.dispatch('POST', `/mentor/corrections/${detail.correction.id}/items`, {
      items: [
        {
          area: 'MT',
          question_number: 3,
          item_label: 'Q.03',
          topic: 'Probabilidade',
          syllabus_key: 'enem:mt:comb:probabilidade',
          reason: 'lacuna',
          sub_reason: 'esqueci',
          redo_result: 'acertei_com_dica',
          why_wrong: 'Usei multiplicação sem restringir espaço amostral.',
          key_insight: 'Checar "dado que" antes de montar o denominador.',
        },
        {
          area: 'MT',
          question_number: 4,
          item_label: 'Q.04',
          topic: 'Razão e Proporção',
          syllabus_key: 'enem:mt:basica:razao_proporcao',
          reason: 'desatencao',
          sub_reason: 'marcacao',
          redo_result: 'acertei_sozinho',
        },
      ],
    });
    assert.equal(saveItemsRes.status, 200);
    const savedItems = (saveItemsRes.data as { items: Array<{ id: number; mentor_level: number }> }).items;
    assert.equal(savedItems.length, 2);
    const probErrorId = savedItems[0].id;

    // 6. Create a rule twice -> times_reinforced increments
    const rule1 = await backend.dispatch('POST', '/mentor/rules', {
      text: 'Circule o comando antes de ler as alternativas.',
      reason: 'desatencao',
      sub_reason: 'comando',
      source_error_id: probErrorId,
    });
    assert.equal(rule1.status, 201);
    assert.equal((rule1.data as { times_reinforced: number }).times_reinforced, 1);

    const rule2 = await backend.dispatch('POST', '/mentor/rules', {
      text: 'Circule o comando e palavras EXCETO antes das letras.',
      reason: 'desatencao',
      sub_reason: 'comando',
      source_error_id: probErrorId,
    });
    assert.equal(rule2.status, 200);
    assert.equal((rule2.data as { times_reinforced: number; reinforced: boolean }).times_reinforced, 2);
    assert.equal((rule2.data as { reinforced: boolean }).reinforced, true);

    // 7. Finish correction -> D+3/D+10/D+30 created only for probErrorId (NOT for desatencao/marcacao)
    const finishRes = await backend.dispatch('POST', `/mentor/corrections/${detail.correction.id}/finish`, {});
    assert.equal(finishRes.status, 200);
    const finished = finishRes.data as {
      correction: { status: string; summary: { recoverablePointsCount: number } };
      retestsScheduledCount: number;
    };
    assert.equal(finished.correction.status, 'done');
    assert.equal(finished.retestsScheduledCount, 3);
    assert.equal(finished.correction.summary.recoverablePointsCount, 1);

    // 8. Overview no longer shows finished exam in pendingCorrections
    const ov2 = await backend.dispatch('GET', '/mentor/overview');
    const ovData2 = ov2.data as MentorOverviewPayload;
    assert.equal(ovData2.pendingCorrections.some((p) => p.exam_id === exam.id), false);
    assert.equal(ovData2.unreviewedFragileCount, 1);

    // 9. Complete retests step 2 and step 3 as 'acertei' -> suggestResolve becomes true
    const retestsRes = await backend.dispatch('GET', '/mentor/retests?scope=all');
    const retests = (retestsRes.data as { retests: Array<{ id: number; step: number }> }).retests;
    assert.equal(retests.length, 3);
    const step2 = retests.find((r) => r.step === 2)!;
    const step3 = retests.find((r) => r.step === 3)!;

    const c2 = await backend.dispatch('POST', `/mentor/retests/${step2.id}/complete`, { result: 'acertei' });
    assert.equal(c2.status, 200);
    assert.equal((c2.data as { suggestResolve: boolean }).suggestResolve, false);

    const c3 = await backend.dispatch('POST', `/mentor/retests/${step3.id}/complete`, { result: 'acertei' });
    assert.equal(c3.status, 200);
    assert.equal((c3.data as { suggestResolve: boolean }).suggestResolve, true);

    // 10. Failing a retest triggers relapse: resets resolved=0, bumps mentor_level >= 2, adds new D+3 retest
    const step1 = retests.find((r) => r.step === 1)!;
    const cFail = await backend.dispatch('POST', `/mentor/retests/${step1.id}/complete`, { result: 'errei' });
    assert.equal(cFail.status, 200);
    const failPayload = cFail.data as {
      relapsed: boolean;
      error: { resolved: number; mentor_level: number };
      newRetest: { id: number; step: number; status: string };
    };
    assert.equal(failPayload.relapsed, true);
    assert.equal(failPayload.error.resolved, 0);
    assert.ok(failPayload.error.mentor_level >= 2);
    assert.equal(failPayload.newRetest.step, 1);
    assert.equal(failPayload.newRetest.status, 'pending');

    // 11. Topic protocol endpoint works for active topic & preventive topic
    const topicProtoRes = await backend.dispatch(
      'GET',
      `/mentor/protocol/topic/${encodeURIComponent('enem:mt:comb:probabilidade')}`
    );
    assert.equal(topicProtoRes.status, 200);
    const topicProto = topicProtoRes.data as MentorTopicProtocolPayload;
    assert.equal(topicProto.isPreventive, false);
    assert.equal(topicProto.activeErrors.length, 1);

    const prevProtoRes = await backend.dispatch(
      'GET',
      `/mentor/protocol/topic/${encodeURIComponent('enem:bio:ecologia:geral')}`
    );
    assert.equal(prevProtoRes.status, 200);
    assert.equal((prevProtoRes.data as MentorTopicProtocolPayload).isPreventive, true);
  } finally {
    backend.close();
  }
});
