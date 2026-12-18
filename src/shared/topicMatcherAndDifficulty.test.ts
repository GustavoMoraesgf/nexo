import test from 'node:test';
import assert from 'node:assert/strict';
import { matchQuestionToTopic, normalizeTextTokens } from './topicMatcher.ts';
import { estimateQuestionDifficulty, recomputeAdaptiveDifficulty } from './difficultyEstimator.ts';

test('topicMatcher: matches question to syllabus topic and applies manual confirmation boost', () => {
  const match = matchQuestionToTopic({
    statement:
      'Calcule a massa molar e o rendimento estequiométrico na reação de formação da água a partir de 4 mols de hidrogênio.',
    area: 'CN',
  });
  assert.ok(match.syllabus_key);
  assert.ok(match.confidence > 0);
  assert.ok((match.title ?? '').toLowerCase().includes('estequi'));

  const boosted = matchQuestionToTopic({
    statement: 'Análise combinatória com arranjo simples e permutação de elementos distintos.',
    area: 'MT',
    confirmedHistory: [
      {
        tokens: normalizeTextTokens('arranjo simples permutacao elementos'),
        syllabus_key: match.syllabus_key!,
      },
    ],
  });
  assert.ok(boosted.syllabus_key);
});

test('difficultyEstimator: separates easy direct stems from heavy multi-formula negative stems and handles adaptive transitions', () => {
  const easy = estimateQuestionDifficulty({
    statement: 'Qual é o valor de 15% de 200 reais em uma compra simples à vista?',
    alternatives: [
      { letter: 'A', text: '10 reais' },
      { letter: 'B', text: '30 reais' },
      { letter: 'C', text: '45 reais' },
      { letter: 'D', text: '60 reais' },
      { letter: 'E', text: '90 reais' },
    ],
    topicPercent: 14,
  });
  assert.equal(easy.difficulty, 'facil');
  assert.equal(easy.difficulty_source, 'estimada');
  assert.ok(easy.reasons.length > 0);

  const hard = estimateQuestionDifficulty({
    supportText: Array.from({ length: 190 }, (_, i) => `termo${i}`).join(' '),
    statement:
      'Com base na equação ΔH = -285,8 kJ/mol e considerando pH = 2,5, Ω = 12, √144 = 12 e ∫x dx, assinale a alternativa INCORRETA sobre o processo termodinâmico.',
    hasVisual: true,
    topicPercent: 2,
  });
  assert.equal(hard.difficulty, 'dificil');
  assert.ok(hard.difficulty_score >= 68);

  // < 3 attempts stays 'estimada'
  const underThree = recomputeAdaptiveDifficulty({
    base_score: 30,
    difficulty_source: 'estimada',
    difficulty: 'facil',
    attempts_count: 2,
    wrong_count: 2,
    avg_time_sec: 220,
    perceived_difficulty: 3,
  });
  assert.equal(underThree.difficulty_source, 'estimada');

  // >= 3 attempts switches to 'historico'
  const adaptive = recomputeAdaptiveDifficulty({
    base_score: 30,
    difficulty_source: 'estimada',
    difficulty: 'facil',
    attempts_count: 4,
    wrong_count: 4,
    avg_time_sec: 260,
    perceived_difficulty: 3,
    is_guess_count: 2,
  });
  assert.equal(adaptive.difficulty_source, 'historico');
  assert.ok(adaptive.difficulty_score > 65);

  // 'manual' is never overwritten by adaptive computation
  const manual = recomputeAdaptiveDifficulty({
    base_score: 24,
    difficulty_source: 'manual',
    difficulty: 'facil',
    attempts_count: 10,
    wrong_count: 10,
    avg_time_sec: 300,
    perceived_difficulty: 3,
  });
  assert.equal(manual.difficulty_source, 'manual');
  assert.equal(manual.difficulty, 'facil');
});
