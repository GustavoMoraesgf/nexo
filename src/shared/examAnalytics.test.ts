import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildExamDiagnostics,
  computeCalibrationStats,
  computeSplitsPaceSegments,
} from './examAnalytics.ts';
import type { ErrorNote, Exam } from './types.ts';

function makeDoneExam(overrides: Partial<Exam> = {}): Exam {
  return {
    id: 1,
    session_id: 1,
    name: 'Simulado ENEM 01',
    date: '2026-05-10',
    status: 'done',
    color: '#FF7A1F',
    split_mode: 'day',
    exam_board: 'ENEM',
    enem_year: null,
    enem_day: 1,
    application_type: null,
    delivery_mode: 'printed',
    booklet_color: null,
    notes: null,
    duration_sec: 16200,
    predicted_percent: null,
    predicted_score: null,
    perceived_fatigue: null,
    calibration_note: null,
    essay_id: null,
    percent: 70,
    blocks: [
      { id: 1, exam_id: 1, area: 'LC', questions: 45, correct: 36, blank: 0, annulled: 0, tri_score: 680, time_sec: 0 },
      { id: 2, exam_id: 1, area: 'CH', questions: 45, correct: 27, blank: 0, annulled: 0, tri_score: 640, time_sec: 0 },
    ],
    splits: [
      { id: 1, exam_id: 1, label: 'Linguagens', at_sec: 7200 },
      { id: 2, exam_id: 1, label: 'Humanas', at_sec: 16200 },
    ],
    deleted_at: null,
    created_at: 1000,
    updated_at: 1000,
    ...overrides,
  };
}

test('computeSplitsPaceSegments calculates segment delta seconds, sec/question, and slow bottleneck status', () => {
  const exam = makeDoneExam();
  const segments = computeSplitsPaceSegments(exam.splits ?? [], exam.blocks ?? [], 'ENEM', exam.duration_sec);
  assert.equal(segments.length, 2);
  assert.equal(segments[0].deltaSec, 7200);
  assert.equal(segments[0].estimatedQuestions, 45);
  assert.equal(segments[0].secPerQuestion, 160);
  assert.equal(segments[0].status, 'ideal');

  // Humanas took 9000s / 45 = 200s (> 180 * 1.15 = 207 -> ideal, let's test slow)
  const slowSegs = computeSplitsPaceSegments(
    [
      { label: 'Linguagens', at_sec: 6000 },
      { label: 'Humanas', at_sec: 18000 },
    ],
    exam.blocks ?? [],
    'ENEM',
    18000
  );
  assert.equal(slowSegs[1].deltaSec, 12000);
  assert.equal(slowSegs[1].secPerQuestion, 267);
  assert.equal(slowSegs[1].status, 'lento');
});

test('computeCalibrationStats detects optimistic vs calibrated prediction bias accurately', () => {
  const optimistic = [
    makeDoneExam({ id: 1, date: '2026-04-01', predicted_percent: 82, percent: 68 }),
    makeDoneExam({ id: 2, date: '2026-04-15', predicted_percent: 80, percent: 70 }),
  ];
  const stats = computeCalibrationStats(optimistic);
  assert.equal(stats.count, 2);
  assert.equal(stats.biasLabel, 'otimista');
  assert.equal(stats.biasPercent, -12);
  assert.equal(stats.maePercent, 12);

  const calibrated = [
    makeDoneExam({ id: 3, date: '2026-05-01', predicted_percent: 72, percent: 74 }),
  ];
  assert.equal(computeCalibrationStats(calibrated).biasLabel, 'calibrado');
});

test('buildExamDiagnostics detects fatigue drop and careless errors and avoids NaN on empty data', () => {
  const empty = buildExamDiagnostics([], []);
  assert.equal(empty.status, 'insufficient_data');
  assert.equal(empty.fatigue.fatigueDetected, false);

  const exam = makeDoneExam({
    perceived_fatigue: 4,
    predicted_percent: 78,
    percent: 70,
  });
  const errors: ErrorNote[] = [
    {
      id: 1,
      origin: exam.name,
      exam_id: 1,
      area: 'CH',
      subject_id: null,
      topic: 'Q.60',
      reason: 'tempo',
      question_note: null,
      resolution: null,
      is_careless_easy: 1,
      reviewed: 0,
      next_review_date: null,
      review_interval_days: 1,
      deleted_at: null,
      created_at: 1000,
      updated_at: 1000,
    },
  ];
  const diag = buildExamDiagnostics([exam], errors);
  assert.equal(diag.status, 'ok');
  assert.equal(diag.fatigue.fatigueDetected, true);
  assert.equal(diag.fatigue.avgDropPct, -20); // 60% - 80%
  assert.equal(diag.fatigue.items[0].carelessCount, 1);
  assert.equal(diag.calibration.biasLabel, 'otimista');
});
