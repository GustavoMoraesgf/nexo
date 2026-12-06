import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeCutScoreProjection,
  computeTopicPriority,
  generateAdaptiveWeekPlan,
  getMondayOfIsoWeek,
} from './planner.ts';
import { ALL_SYLLABUS_TOPICS } from './syllabusData.ts';
import type { Subject, TopicMasteryResult } from './types.ts';

function makeMastery(overrides: Partial<TopicMasteryResult>): TopicMasteryResult {
  return {
    topicKey: 'k',
    mode: 'automatico',
    status: 'em_progresso',
    score: 40,
    bayesianAccuracyPct: 45,
    rawAccuracyPct: 45,
    confidence: 'media',
    retrievability: 0.7,
    isCooling: false,
    daysSinceLastPractice: 5,
    lastActivityDate: '2026-11-25',
    totalQuestions: 20,
    totalCorrect: 9,
    totalStudySec: 3600,
    unresolvedErrors: 0,
    resolvedErrors: 0,
    manualMastery: 'em_andamento',
    reasons: [],
    suggestedNextStep: { action: 'practice_questions', label: 'Praticar', reason: 'Teste' },
    ...overrides,
  };
}

test('computeCutScoreProjection enforces insufficient_data below 4 data points and projects regression >= 4 points', () => {
  const insuff = computeCutScoreProjection({
    board: 'ENEM',
    targetScore: 790,
    dataPoints: [
      { date: '2026-10-01', label: 'Sim 1', score: 680 },
      { date: '2026-10-15', label: 'Sim 2', score: 700 },
      { date: '2026-10-29', label: 'Sim 3', score: 715 },
    ],
    targetExamDate: '2026-12-15',
    todayIso: '2026-11-30',
  });
  assert.equal(insuff.status, 'insufficient_data');
  assert.equal(insuff.projectedScore, null);
  assert.equal(insuff.pointsCount, 3);
  assert.match(insuff.message, /Dados insuficientes/i);

  const okProj = computeCutScoreProjection({
    board: 'ENEM',
    targetScore: 780,
    dataPoints: [
      { date: '2026-10-01', label: 'Sim 1', score: 690 },
      { date: '2026-10-15', label: 'Sim 2', score: 710 },
      { date: '2026-10-29', label: 'Sim 3', score: 730 },
      { date: '2026-11-12', label: 'Sim 4', score: 750 },
    ],
    targetExamDate: '2026-12-10',
    todayIso: '2026-11-30',
  });
  assert.notEqual(okProj.status, 'insufficient_data');
  assert.ok(okProj.projectedScore !== null && okProj.projectedScore > 750);
  assert.ok(okProj.weeklyRate !== null && okProj.weeklyRate > 0);
  assert.ok(okProj.margin !== null && okProj.margin >= 8);
});

test('computeTopicPriority boosts cooling topics, unresolved errors, and high-weight areas', () => {
  const mtTopic = ALL_SYLLABUS_TOPICS.find((t) => t.board === 'ENEM' && t.area === 'MT')!;
  const base = computeTopicPriority({
    topic: mtTopic,
    mastery: makeMastery({ topicKey: mtTopic.key, score: 65, isCooling: false, unresolvedErrors: 0 }),
    weights: { LC: 1, CH: 1, CN: 2, MT: 3, RED: 3 },
  });
  const urgent = computeTopicPriority({
    topic: mtTopic,
    mastery: makeMastery({ topicKey: mtTopic.key, score: 35, isCooling: true, unresolvedErrors: 3 }),
    weights: { LC: 1, CH: 1, CN: 2, MT: 3, RED: 3 },
    areaAccuracyPct: 55,
    daysToExam: 20,
  });
  assert.ok(urgent.priorityScore > base.priorityScore * 2);
  assert.match(urgent.reason, /esfriando/i);
  assert.match(urgent.reason, /erro/i);
});

test('generateAdaptiveWeekPlan creates review, essay, and priority topic blocks respecting available days', () => {
  const weekStart = getMondayOfIsoWeek('2026-12-02');
  assert.equal(weekStart, '2026-11-30');

  const mtTopics = ALL_SYLLABUS_TOPICS.filter((t) => t.board === 'ENEM').slice(0, 6);
  const priorities = mtTopics.map((topic, i) =>
    computeTopicPriority({
      topic,
      mastery: makeMastery({ topicKey: topic.key, score: 30 + i * 5 }),
      weights: { LC: 1, CH: 1, CN: 2, MT: 2, RED: 3 },
    })
  );
  const subjects: Subject[] = [
    {
      id: 1,
      name: 'Matemática',
      color: '#B71C1C',
      icon: 'Calculator',
      area: 'MT',
      daily_goal_min: 0,
      weekly_goal_min: 180,
      position: 0,
      archived: 0,
      deleted_at: null,
      created_at: 0,
      updated_at: 0,
    },
    {
      id: 2,
      name: 'Redação',
      color: '#EC407A',
      icon: 'FileText',
      area: 'RED',
      daily_goal_min: 0,
      weekly_goal_min: 120,
      position: 1,
      archived: 0,
      deleted_at: null,
      created_at: 0,
      updated_at: 0,
    },
  ];

  const blocks = generateAdaptiveWeekPlan({
    weekStart,
    availableDays: ['seg', 'qua', 'sex'],
    weeklyHoursTarget: 9,
    board: 'ENEM',
    weights: { LC: 1, CH: 1, CN: 2, MT: 2, RED: 3 },
    dueReviewsCount: 5,
    priorities,
    subjects,
  });

  assert.ok(blocks.length >= 4);
  assert.ok(blocks.some((b) => b.kind === 'review'));
  assert.ok(blocks.some((b) => b.kind === 'essay'));
  assert.ok(blocks.some((b) => b.kind === 'topic' || b.kind === 'practice'));
  assert.ok(blocks.every((b) => b.week_start === '2026-11-30'));
});
