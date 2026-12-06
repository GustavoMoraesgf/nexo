import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeRetentionPercent,
  computeSm2Next,
  daysBetweenIso,
  formatIntervalPtBR,
  mapQualityToSrsRating,
  previewSrsIntervals,
  rankUnifiedReviewItems,
} from './srs.ts';

test('SM-2 progresses intervals cleanly across ratings 1..4 and clamps ease factor', () => {
  const today = '2026-12-01';

  // Brand new card with Bom (3): 1d -> 6d -> round(6 * 2.5)=15d
  const step1 = computeSm2Next(null, 3, today);
  assert.equal(step1.intervalDays, 1);
  assert.equal(step1.repetitions, 1);
  assert.equal(step1.nextReviewDate, '2026-12-02');
  assert.equal(step1.easeFactor, 2.5);

  const step2 = computeSm2Next(step1, 3, '2026-12-02');
  assert.equal(step2.intervalDays, 6);
  assert.equal(step2.repetitions, 2);
  assert.equal(step2.nextReviewDate, '2026-12-08');

  const step3 = computeSm2Next(step2, 3, '2026-12-08');
  assert.equal(step3.intervalDays, 15);
  assert.equal(step3.repetitions, 3);

  // Fácil (4) accelerates and raises ease up to 3.0 cap
  const easy = computeSm2Next(step2, 4, '2026-12-08');
  assert.ok(easy.intervalDays > step3.intervalDays);
  assert.equal(easy.easeFactor, 2.65);

  // Errei (1) resets repetitions, increments lapses, sets interval = 1, reduces ease (clamped >= 1.3)
  const again = computeSm2Next({ easeFactor: 1.35, intervalDays: 20, repetitions: 4, lapses: 1 }, 1, today);
  assert.equal(again.repetitions, 0);
  assert.equal(again.lapses, 2);
  assert.equal(again.intervalDays, 1);
  assert.equal(again.easeFactor, 1.3);
  assert.equal(again.nextReviewDate, '2026-12-02');
});

test('previewSrsIntervals returns all 4 ratings with Portuguese interval labels', () => {
  const previews = previewSrsIntervals({ easeFactor: 2.5, intervalDays: 6, repetitions: 2, lapses: 0 }, '2026-12-01');
  assert.equal(previews[1].intervalDays, 1);
  assert.equal(previews[1].label, '1 dia');
  assert.ok(previews[2].intervalDays >= 6);
  assert.equal(previews[3].intervalDays, 15);
  assert.ok(previews[4].intervalDays >= 18);
  assert.equal(formatIntervalPtBR(30), '1 mês');
});

test('mapQualityToSrsRating, retention, daysBetweenIso, and unified queue ordering work deterministically', () => {
  assert.equal(mapQualityToSrsRating('hard'), 2);
  assert.equal(mapQualityToSrsRating('good'), 3);
  assert.equal(mapQualityToSrsRating('easy'), 4);
  assert.equal(mapQualityToSrsRating(1), 1);

  assert.equal(computeRetentionPercent(10, 8), 80);
  assert.equal(computeRetentionPercent(0, 0), null);
  assert.equal(daysBetweenIso('2026-11-28', '2026-12-01'), 3);

  const ranked = rankUnifiedReviewItems(
    [
      { kind: 'repertoire', id: 2, dueDate: '2026-12-01', lapses: 0 },
      { kind: 'flashcard', id: 5, dueDate: '2026-11-27', lapses: 1 },
      { kind: 'error', id: 3, dueDate: '2026-11-27', lapses: 3 },
    ],
    '2026-12-01'
  );
  assert.deepEqual(
    ranked.map((r) => `${r.kind}:${r.id}`),
    ['error:3', 'flashcard:5', 'repertoire:2']
  );
});
