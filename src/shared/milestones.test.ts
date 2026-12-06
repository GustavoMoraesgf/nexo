import test from 'node:test';
import assert from 'node:assert/strict';
import { MILESTONE_DEFINITIONS, computeMilestoneSummary } from './milestones';

test('MILESTONE_DEFINITIONS orders hour thresholds monotonically from 1h to 1000h', () => {
  assert.equal(MILESTONE_DEFINITIONS.length, 10);
  assert.equal(MILESTONE_DEFINITIONS[0].hoursThreshold, 1);
  assert.equal(MILESTONE_DEFINITIONS[MILESTONE_DEFINITIONS.length - 1].hoursThreshold, 1000);
  for (let i = 1; i < MILESTONE_DEFINITIONS.length; i++) {
    assert.ok(MILESTONE_DEFINITIONS[i].hoursThreshold > MILESTONE_DEFINITIONS[i - 1].hoursThreshold);
    assert.equal(MILESTONE_DEFINITIONS[i].secondsThreshold, MILESTONE_DEFINITIONS[i].hoursThreshold * 3600);
  }
});

test('computeMilestoneSummary handles 0 hours gracefully with next milestone 1h', () => {
  const res = computeMilestoneSummary({
    totalStudySec: 0,
    recent14dStudySec: 0,
    subjectTotals: [],
  });
  assert.equal(res.unlockedCount, 0);
  assert.equal(res.highestUnlocked, null);
  assert.equal(res.equippedMilestone, null);
  assert.equal(res.nextMilestone?.id, 'ms_1h');
  assert.equal(res.progressToNextPct, 0);
  assert.equal(res.remainingSecToNext, 3600);
  assert.equal(res.estimatedDaysToNext, null);
});

test('computeMilestoneSummary unlocks multiple milestones across subjects and computes share percentages', () => {
  // 20 hours total = 72000s (unlocks 1h, 5h, 15h; next is 30h)
  const res = computeMilestoneSummary({
    totalStudySec: 20 * 3600,
    recent14dStudySec: 28 * 3600, // 2h/day avg
    subjectTotals: [
      { subjectId: 1, name: 'Matemática', color: '#F59E0B', area: 'MT', seconds: 12 * 3600 },
      { subjectId: 2, name: 'Redação', color: '#8B5CF6', area: 'LC', seconds: 8 * 3600 },
      { subjectId: 3, name: 'Biologia', color: '#10B981', area: 'CN', seconds: 0 },
    ],
    seenMilestoneIds: ['ms_1h', 'ms_5h'],
  });

  assert.equal(res.unlockedCount, 3);
  assert.deepEqual(res.unlockedIds, ['ms_1h', 'ms_5h', 'ms_15h']);
  assert.deepEqual(res.newlyUnlockedIds, ['ms_15h']);
  assert.equal(res.highestUnlocked?.id, 'ms_15h');
  assert.equal(res.equippedMilestone?.id, 'ms_15h');
  assert.equal(res.nextMilestone?.id, 'ms_30h');
  // 20h out of [15h..30h] span => 5/15 => 33%
  assert.equal(res.progressToNextPct, 33);
  assert.equal(res.remainingSecToNext, 10 * 3600);
  // 10h remaining / 2h per day = 5 days
  assert.equal(res.estimatedDaysToNext, 5);
  assert.equal(res.subjectsTrackedCount, 2);
  assert.equal(res.subjectContributions[0].name, 'Matemática');
  assert.equal(res.subjectContributions[0].sharePct, 60);
  assert.equal(res.subjectContributions[1].sharePct, 40);
});

test('computeMilestoneSummary honors valid equippedMilestoneId, unequip ("none"), and guards locked IDs', () => {
  const withValid = computeMilestoneSummary({
    totalStudySec: 60 * 3600,
    equippedMilestoneId: 'ms_5h',
  });
  assert.equal(withValid.equippedMilestoneId, 'ms_5h');
  assert.equal(withValid.equippedMilestone?.id, 'ms_5h');

  const withLocked = computeMilestoneSummary({
    totalStudySec: 60 * 3600,
    equippedMilestoneId: 'ms_500h', // locked! falls back to highest unlocked (50h)
  });
  assert.equal(withLocked.equippedMilestoneId, 'ms_50h');

  const withNone = computeMilestoneSummary({
    totalStudySec: 60 * 3600,
    equippedMilestoneId: 'none',
  });
  assert.equal(withNone.equippedMilestoneId, null);
  assert.equal(withNone.equippedMilestone, null);
});

test('computeMilestoneSummary handles 1000h+ completion cleanly', () => {
  const res = computeMilestoneSummary({
    totalStudySec: 1200 * 3600,
  });
  assert.equal(res.unlockedCount, 10);
  assert.equal(res.nextMilestone, null);
  assert.equal(res.progressToNextPct, 100);
  assert.equal(res.highestUnlocked?.id, 'ms_1000h');
});
