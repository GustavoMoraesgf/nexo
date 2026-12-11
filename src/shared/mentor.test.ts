import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MENTOR_PREREQUISITES,
  MENTOR_SUB_REASONS,
  MENTOR_TOPIC_TRAPS,
  buildCorrectionSummary,
  buildProtocol,
  computeGlobalPriorities,
  computeMentorLevel,
  computeRetestDates,
  diagnoseFromAnswers,
  getPrerequisitesForTopic,
  getSubReasonLabel,
} from './mentor.ts';
import { DISCIPLINE_ID_TO_FAMILY, getDisciplinePlaybook } from './mentorPlaybooks.ts';
import { ALL_SYLLABUS_TOPICS } from './syllabusData.ts';
import { computeStudyDay } from './rules.ts';
import type { ErrorNote, MentorFragileHit, MentorReason, MentorRetest } from './types.ts';

function makeError(partial: Partial<ErrorNote> = {}): ErrorNote {
  const now = partial.created_at ?? Date.now();
  return {
    id: partial.id ?? Math.floor(Math.random() * 100000),
    origin: partial.origin ?? 'Simulado ENEM',
    exam_id: partial.exam_id ?? null,
    question_number: partial.question_number ?? 1,
    area: partial.area ?? 'MT',
    subject_id: partial.subject_id ?? null,
    topic: partial.topic ?? 'Razão e Proporção',
    syllabus_key: partial.syllabus_key ?? 'enem:mt:basica:razao_proporcao',
    reason: partial.reason ?? 'lacuna',
    sub_reason: partial.sub_reason ?? 'nao_apliquei',
    question_note: partial.question_note ?? null,
    resolution: partial.resolution ?? null,
    error_date: partial.error_date ?? computeStudyDay(now),
    reviewed: 0,
    next_review_date: null,
    review_interval_days: 1,
    deleted_at: null,
    created_at: now,
    updated_at: now,
    ...partial,
  };
}

test('diagnoseFromAnswers covers all branches of the 3-question decision tree', () => {
  // 1. Acertou com dica -> lacuna / esqueci
  const dica = diagnoseFromAnswers({ redoResult: 'acertei_com_dica' });
  assert.equal(dica.reason, 'lacuna');
  assert.equal(dica.sub_reason, 'esqueci');

  // 2. Acertou sozinho -> investiga o que houve na prova
  assert.deepEqual(
    (() => {
      const r = diagnoseFromAnswers({ redoResult: 'acertei_sozinho', whatHappenedInExam: 'comando' });
      return [r.reason, r.sub_reason];
    })(),
    ['desatencao', 'comando']
  );
  assert.deepEqual(
    (() => {
      const r = diagnoseFromAnswers({ redoResult: 'acertei_sozinho', whatHappenedInExam: 'unidade' });
      return [r.reason, r.sub_reason];
    })(),
    ['desatencao', 'unidade']
  );
  assert.deepEqual(
    (() => {
      const r = diagnoseFromAnswers({ redoResult: 'acertei_sozinho', whatHappenedInExam: 'marcacao' });
      return [r.reason, r.sub_reason];
    })(),
    ['desatencao', 'marcacao']
  );
  assert.deepEqual(
    (() => {
      const r = diagnoseFromAnswers({ redoResult: 'acertei_sozinho', whatHappenedInExam: 'chute_tempo' });
      return [r.reason, r.sub_reason];
    })(),
    ['tempo', 'chute_tempo']
  );
  assert.deepEqual(
    (() => {
      const r = diagnoseFromAnswers({ redoResult: 'acertei_sozinho', whatHappenedInExam: 'distrator' });
      return [r.reason, r.sub_reason];
    })(),
    ['interpretacao', 'distrator']
  );

  // 3. Não conseguiu -> leu resolução
  assert.deepEqual(
    (() => {
      const r = diagnoseFromAnswers({ redoResult: 'nao_consegui', afterReadingSolution: 'nao_estudado' });
      return [r.reason, r.sub_reason];
    })(),
    ['lacuna', 'nao_estudado']
  );
  assert.deepEqual(
    (() => {
      const r = diagnoseFromAnswers({ redoResult: 'nao_consegui', afterReadingSolution: 'nao_apliquei' });
      return [r.reason, r.sub_reason];
    })(),
    ['lacuna', 'nao_apliquei']
  );
  assert.deepEqual(
    (() => {
      const r = diagnoseFromAnswers({ redoResult: 'nao_consegui', afterReadingSolution: 'base_fraca' });
      return [r.reason, r.sub_reason];
    })(),
    ['lacuna', 'base_fraca']
  );
  assert.deepEqual(
    (() => {
      const r = diagnoseFromAnswers({ redoResult: 'nao_consegui', afterReadingSolution: 'grafico_tabela' });
      return [r.reason, r.sub_reason];
    })(),
    ['interpretacao', 'grafico_tabela']
  );
});

test('buildProtocol generates specific actionable steps for every reason and sub_reason', () => {
  const reasons = Object.keys(MENTOR_SUB_REASONS) as MentorReason[];
  for (const reason of reasons) {
    for (const sub of MENTOR_SUB_REASONS[reason]) {
      const proto = buildProtocol(
        {
          area: 'MT',
          topic: 'Probabilidade',
          syllabus_key: 'enem:mt:comb:probabilidade',
          reason,
          sub_reason: sub.id,
        },
        [],
        []
      );
      assert.ok(proto.title.length > 5, `Title missing for ${reason}/${sub.id}`);
      assert.ok(proto.why.length > 10, `Why missing for ${reason}/${sub.id}`);
      assert.ok(proto.steps.length >= 2, `Expected >=2 steps for ${reason}/${sub.id}`);
      assert.equal(proto.sub_reason, sub.id);
      assert.equal(proto.sub_reason_label, getSubReasonLabel(reason, sub.id));
      assert.equal(proto.playbook.family, 'matematica');
      assert.ok(proto.prerequisites.length >= 1, 'Probabilidade must resolve prerequisites');
    }
  }
});

test('computeMentorLevel escalates 1 -> 2 -> 3 by 60-day recurrence, failed retests, and desatencao sub_reason', () => {
  const now = new Date(2026, 9, 20, 14, 0, 0).getTime(); // 2026-10-20
  const key = 'enem:mt:basica:porcentagem';

  // 1 erro em 60d -> Nível 1
  const oneErr = [makeError({ id: 1, syllabus_key: key, created_at: now })];
  const lv1 = computeMentorLevel(key, oneErr, [], 'lacuna', 'nao_apliquei', now);
  assert.equal(lv1.level, 1);

  // 2 erros em 60d -> Nível 2
  const twoErrs = [
    makeError({ id: 1, syllabus_key: key, created_at: now }),
    makeError({ id: 2, syllabus_key: key, created_at: now - 5 * 86400_000 }),
  ];
  const lv2 = computeMentorLevel(key, twoErrs, [], 'lacuna', 'nao_apliquei', now);
  assert.equal(lv2.level, 2);

  // Protocolo nível 2 dobra bateria de questões
  const protoL1 = buildProtocol({ area: 'MT', syllabus_key: key, reason: 'lacuna', sub_reason: 'esqueci' }, oneErr, [], ALL_SYLLABUS_TOPICS, now);
  const protoL2 = buildProtocol({ area: 'MT', syllabus_key: key, reason: 'lacuna', sub_reason: 'esqueci' }, twoErrs, [], ALL_SYLLABUS_TOPICS, now);
  const practiceL1 = protoL1.steps.find((s) => s.kind === 'practice')?.suggestedQuestions ?? 0;
  const practiceL2 = protoL2.steps.find((s) => s.kind === 'practice')?.suggestedQuestions ?? 0;
  assert.equal(practiceL2, practiceL1 * 2);

  // 1 reteste falhado em 1 erro -> Nível 2
  const oneFailedRetest: MentorRetest[] = [
    {
      id: 10,
      error_id: 1,
      step: 1,
      due_date: '2026-10-23',
      status: 'done',
      result: 'errei',
      time_sec: 120,
      note: null,
      done_at: now,
      created_at: now,
      updated_at: now,
    },
  ];
  assert.equal(computeMentorLevel(key, oneErr, oneFailedRetest, 'lacuna', 'nao_apliquei', now).level, 2);

  // 2 retestes falhados -> Nível 3
  const twoFailedRetests: MentorRetest[] = [
    ...oneFailedRetest,
    { ...oneFailedRetest[0], id: 11, step: 2 },
  ];
  assert.equal(computeMentorLevel(key, oneErr, twoFailedRetests, 'lacuna', 'nao_apliquei', now).level, 3);

  // 4 erros recentes -> Nível 3
  const fourErrs = [
    makeError({ id: 1, syllabus_key: key, created_at: now }),
    makeError({ id: 2, syllabus_key: key, created_at: now - 3 * 86400_000 }),
    makeError({ id: 3, syllabus_key: key, created_at: now - 10 * 86400_000 }),
    makeError({ id: 4, syllabus_key: key, created_at: now - 20 * 86400_000 }),
  ];
  assert.equal(computeMentorLevel(key, fourErrs, [], 'lacuna', 'nao_apliquei', now).level, 3);

  // Erro antigo (>60 dias) não entra na conta recente
  const staleErrs = [
    makeError({ id: 1, syllabus_key: key, created_at: now }),
    makeError({ id: 2, syllabus_key: key, created_at: now - 90 * 86400_000 }),
    makeError({ id: 3, syllabus_key: key, created_at: now - 100 * 86400_000 }),
  ];
  assert.equal(computeMentorLevel(key, staleErrs, [], 'lacuna', 'nao_apliquei', now).level, 1);

  // Desatenção escala por subcausa (independente do tópico), 3x = Nível 3
  const carelessRepeat = [
    makeError({ id: 21, syllabus_key: 'enem:mt:basica:porcentagem', reason: 'desatencao', sub_reason: 'comando', created_at: now }),
    makeError({ id: 22, syllabus_key: 'enem:bio:ecologia:geral', reason: 'desatencao', sub_reason: 'comando', created_at: now - 4 * 86400_000 }),
    makeError({ id: 23, syllabus_key: 'enem:his:br:republica', reason: 'desatencao', sub_reason: 'comando', created_at: now - 8 * 86400_000 }),
  ];
  const lvDes = computeMentorLevel('enem:lin:comunicacao', carelessRepeat, [], 'desatencao', 'comando', now);
  assert.equal(lvDes.level, 3);
  assert.equal(lvDes.repeatedSubReasonCount, 3);
});

test('computeRetestDates creates D+3, D+10 and D+30 using 05:00 study day rollover', () => {
  // 03:30 da manhã do dia 10/11 pertence ao dia de estudo 09/11
  const lateNightTs = new Date(2026, 10, 10, 3, 30, 0).getTime();
  const baseDay = computeStudyDay(lateNightTs);
  assert.equal(baseDay, '2026-11-09');
  const dates = computeRetestDates(baseDay);
  assert.deepEqual(dates, [
    { step: 1, due_date: '2026-11-12' },
    { step: 2, due_date: '2026-11-19' },
    { step: 3, due_date: '2026-12-09' },
  ]);
});

test('priority ranking prioritizes high-incidence topics and repeated levels, while ignoring fragile hits in error counts', () => {
  const now = Date.now();
  const errors: ErrorNote[] = [
    // Tópico essencial com alta incidência (Razão e Proporção, 51% / essencial) - 2 erros
    makeError({ id: 1, exam_id: 99, area: 'MT', syllabus_key: 'enem:mt:basica:razao_proporcao', topic: 'Razão e Proporção', reason: 'lacuna', sub_reason: 'nao_apliquei', created_at: now }),
    makeError({ id: 2, exam_id: 99, area: 'MT', syllabus_key: 'enem:mt:basica:razao_proporcao', topic: 'Razão e Proporção', reason: 'interpretacao', sub_reason: 'texto_base', created_at: now }),
    // Tópico complementar (Conjuntos, media / 22%) - 1 erro
    makeError({ id: 3, exam_id: 99, area: 'MT', syllabus_key: 'enem:mt:out:conjuntos', topic: 'Conjuntos (Diagrama de Venn)', reason: 'lacuna', sub_reason: 'esqueci', created_at: now }),
    // Erro recuperável por desatenção
    makeError({ id: 4, exam_id: 99, area: 'LC', syllabus_key: 'enem:lin:comunicacao', topic: 'Funções da Linguagem', reason: 'desatencao', sub_reason: 'comando', created_at: now }),
  ];

  const fragileHits: MentorFragileHit[] = [
    {
      id: 101,
      exam_id: 99,
      correction_id: 1,
      area: 'CN',
      question_number: 95,
      item_label: 'Q95',
      confidence: 'chute',
      topic: 'Ecologia Geral',
      syllabus_key: 'enem:bio:ecologia:geral',
      note: null,
      reviewed: 0,
      deleted_at: null,
      created_at: now,
      updated_at: now,
    },
    {
      id: 102,
      exam_id: 99,
      correction_id: 1,
      area: 'CN',
      question_number: 96,
      item_label: 'Q96',
      confidence: 'duvida',
      topic: 'Bioenergética',
      syllabus_key: 'enem:bio:bioenergetica',
      note: null,
      reviewed: 0,
      deleted_at: null,
      created_at: now,
      updated_at: now,
    },
  ];

  const globalTop = computeGlobalPriorities(errors, [], ALL_SYLLABUS_TOPICS, 5);
  assert.equal(globalTop[0].key, 'enem:mt:basica:razao_proporcao');
  assert.ok(globalTop[0].score > globalTop[1].score);

  const summary = buildCorrectionSummary(
    { id: 99, name: 'Simulado ENEM #5', date: '2026-10-20', exam_board: 'ENEM' },
    errors,
    fragileHits,
    errors,
    ALL_SYLLABUS_TOPICS,
    { newRulesCount: 1, reinforcedRulesCount: 0, retestsScheduledCount: 9 }
  );

  // Acertos frágeis não entram em totalErrors nem em recoverablePointsCount
  assert.equal(summary.totalErrors, 4);
  assert.equal(summary.fragileHitsCount, 2);
  assert.equal(summary.recoverablePointsCount, 1);
  assert.equal(summary.topPriorities[0].key, 'enem:mt:basica:razao_proporcao');
  assert.equal(summary.suggestedGoals.length, 3);
});

test('every key in MENTOR_PREREQUISITES, MENTOR_TOPIC_TRAPS and all syllabus disciplineIds are valid', () => {
  const validKeys = new Set(ALL_SYLLABUS_TOPICS.map((t) => t.key));

  for (const [topicKey, prereqs] of Object.entries(MENTOR_PREREQUISITES)) {
    assert.ok(validKeys.has(topicKey), `Invalid prerequisite source key: ${topicKey}`);
    assert.ok(prereqs.length > 0, `Prerequisite list empty for ${topicKey}`);
    for (const pKey of prereqs) {
      assert.ok(validKeys.has(pKey), `Invalid prerequisite target key: ${pKey} (for ${topicKey})`);
      assert.notEqual(pKey, topicKey, `Self prerequisite on ${topicKey}`);
    }
  }

  for (const [topicKey, trapText] of Object.entries(MENTOR_TOPIC_TRAPS)) {
    assert.ok(validKeys.has(topicKey), `Invalid trap topic key: ${topicKey}`);
    assert.ok(trapText.trim().length > 15, `Trap text too short for ${topicKey}`);
  }

  // Fallback de pré-requisitos por macroTopic também funciona
  const fallbackPrereqs = getPrerequisitesForTopic('enem:mt:basica:mmc_mdc');
  assert.ok(fallbackPrereqs.length >= 1);
  assert.equal(fallbackPrereqs[0].key, 'enem:mt:basica:razao_proporcao');

  // Todas as disciplinas presentes em ALL_SYLLABUS_TOPICS possuem mapeamento de estratégia
  const syllabusDiscIds = new Set(ALL_SYLLABUS_TOPICS.map((t) => t.disciplineId));
  for (const dId of syllabusDiscIds) {
    assert.ok(dId in DISCIPLINE_ID_TO_FAMILY, `Missing playbook mapping for disciplineId: ${dId}`);
    const pb = getDisciplinePlaybook(dId);
    assert.ok(pb.howToCorrect.length > 20);
    assert.equal(pb.activeReviewIdeas.length, 3);
  }
});
