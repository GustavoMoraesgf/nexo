import assert from 'node:assert/strict';
import test from 'node:test';
import { computeTopicMastery, rankCoolingTopics } from './mastery.ts';

test('computeTopicMastery marks untouched topic as nao_visto with insufficient confidence', () => {
  const res = computeTopicMastery({
    topicKey: 'enem:mt:razoes_proporcoes',
    todayIso: '2026-11-30',
  });
  assert.equal(res.status, 'nao_visto');
  assert.equal(res.score, 0);
  assert.equal(res.confidence, 'insuficiente');
  assert.equal(res.isCooling, false);
  assert.equal(res.bayesianAccuracyPct, null);
  assert.ok(res.reasons.some((r) => r.toLowerCase().includes('dados insuficientes')));
});

test('computeTopicMastery applies Bayesian prior smoothing on tiny sample (2/2 correct stays cautious)', () => {
  const res = computeTopicMastery({
    topicKey: 'enem:mt:razoes_proporcoes',
    todayIso: '2026-11-30',
    practiceLogs: [{ date: '2026-11-30', total: 2, correct: 2 }],
  });
  // (2 + 2.5) / (2 + 5) = 4.5 / 7 = 64%
  assert.equal(res.rawAccuracyPct, 100);
  assert.equal(res.bayesianAccuracyPct, 64);
  assert.equal(res.confidence, 'insuficiente');
  assert.notEqual(res.status, 'dominado');
});

test('computeTopicMastery reaches dominado with high volume and recent practice', () => {
  const res = computeTopicMastery({
    topicKey: 'enem:mt:porcentagem',
    todayIso: '2026-11-30',
    practiceLogs: [
      { date: '2026-11-26', total: 15, correct: 14 },
      { date: '2026-11-29', total: 18, correct: 16 },
    ],
    studySessions: [{ study_day: '2026-11-29', duration_sec: 3600 }],
  });
  assert.equal(res.status, 'dominado');
  assert.equal(res.confidence, 'alta');
  assert.ok(res.score >= 78);
  assert.ok(res.retrievability >= 90);
  assert.equal(res.isCooling, false);
});

test('computeTopicMastery detects cooling topic when practiced long ago and retrievability decays below 65%', () => {
  const res = computeTopicMastery({
    topicKey: 'enem:cn:estequiometria',
    todayIso: '2026-11-30',
    practiceLogs: [{ date: '2026-11-01', total: 15, correct: 13 }],
  });
  assert.equal(res.daysSinceLastPractice, 29);
  assert.ok(res.retrievability < 65);
  assert.equal(res.status, 'esfriando');
  assert.equal(res.isCooling, true);
  assert.equal(res.suggestedNextStep.action, 'practice_questions');
});

test('computeTopicMastery applies unresolved error penalty and recommends reviewing errors first', () => {
  const res = computeTopicMastery({
    topicKey: 'enem:cn:termoquimica',
    todayIso: '2026-11-30',
    practiceLogs: [{ date: '2026-11-30', total: 20, correct: 17 }],
    errors: [
      { error_date: '2026-11-29', resolved: 0, reviewed: 0 },
      { error_date: '2026-11-29', resolved: 0, reviewed: 0 },
      { error_date: '2026-11-29', resolved: 0, reviewed: 0 },
    ],
  });
  // Bayesian ~ (17+2.5)/25 = 78%, minus 12 penalty -> 66%
  assert.ok(res.score < 78);
  assert.equal(res.suggestedNextStep.action, 'review_errors');
  assert.ok(res.reasons.some((r) => r.includes('erro(s) ativo(s)')));
});

test('computeTopicMastery respects manual mastery mode override while preserving objective retrievability', () => {
  const res = computeTopicMastery({
    topicKey: 'enem:ch:era_vargas',
    todayIso: '2026-11-30',
    masteryMode: 'manual',
    manualRecord: { seen: 1, mastery: 'dominado', updated_at: Date.now() },
    practiceLogs: [{ date: '2026-11-30', total: 4, correct: 1 }],
  });
  assert.equal(res.mode, 'manual');
  assert.equal(res.status, 'dominado');
  assert.equal(res.score, 85);
  assert.equal(res.rawAccuracyPct, 25);
});

test('rankCoolingTopics orders most urgent lowest-retrievability topics first', () => {
  const coldOlder = computeTopicMastery({
    topicKey: 't1',
    todayIso: '2026-11-30',
    practiceLogs: [{ date: '2026-10-15', total: 10, correct: 8 }],
  });
  const coldNewer = computeTopicMastery({
    topicKey: 't2',
    todayIso: '2026-11-30',
    practiceLogs: [{ date: '2026-11-10', total: 10, correct: 8 }],
  });
  const warm = computeTopicMastery({
    topicKey: 't3',
    todayIso: '2026-11-30',
    practiceLogs: [{ date: '2026-11-29', total: 10, correct: 8 }],
  });

  const ranked = rankCoolingTopics([warm, coldNewer, coldOlder]);
  assert.equal(ranked.length, 2);
  assert.equal(ranked[0].topicKey, 't1');
  assert.equal(ranked[1].topicKey, 't2');
});
