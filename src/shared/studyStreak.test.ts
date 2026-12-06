import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  STREAK_MULTIPLIER_TIERS,
  computeStudyStreakSummary,
  getStreakMultiplierForDays,
} from './studyStreak.ts';
import { addDaysISO } from './rules.ts';

describe('studyStreak engine', () => {
  it('maps streak days monotonically to multiplier tiers and Studicon boost levels', () => {
    assert.equal(STREAK_MULTIPLIER_TIERS.length, 6);
    assert.equal(getStreakMultiplierForDays(0).multiplier, 1.0);
    assert.equal(getStreakMultiplierForDays(0).studiconBoostLevel, 0);

    assert.equal(getStreakMultiplierForDays(1).multiplier, 1.15);
    assert.equal(getStreakMultiplierForDays(2).multiplier, 1.15);
    assert.equal(getStreakMultiplierForDays(3).multiplier, 1.3);
    assert.equal(getStreakMultiplierForDays(7).multiplier, 1.5);
    assert.equal(getStreakMultiplierForDays(14).multiplier, 1.75);
    assert.equal(getStreakMultiplierForDays(30).multiplier, 2.0);
    assert.equal(getStreakMultiplierForDays(45).studiconBoostLevel, 5);
  });

  it('computes current streak, best streak, day-off bridging, and 14-day history deterministically', () => {
    const today = '2026-11-27';
    // Studied 7 qualified days, with a Day Off bridging day -3
    const dayTotals = [
      { study_day: addDaysISO(today, -8), total_sec: 30 * 60 },
      { study_day: addDaysISO(today, -7), total_sec: 25 * 60 },
      { study_day: addDaysISO(today, -6), total_sec: 45 * 60 },
      { study_day: addDaysISO(today, -5), total_sec: 20 * 60 },
      { study_day: addDaysISO(today, -4), total_sec: 60 * 60 },
      // day -3 is a Day Off
      { study_day: addDaysISO(today, -2), total_sec: 35 * 60 },
      { study_day: addDaysISO(today, -1), total_sec: 50 * 60 },
      // today has 10 minutes (< 15 min minimum)
      { study_day: today, total_sec: 10 * 60 },
    ];
    const summary = computeStudyStreakSummary({
      todayIso: today,
      minStreakMinutes: 15,
      dayTotals,
      dayOffDates: [addDaysISO(today, -3)],
    });

    assert.equal(summary.currentStreak, 7);
    assert.equal(summary.bestStreak, 7);
    assert.equal(summary.todayQualified, false);
    assert.equal(summary.remainingMinutesToday, 5);
    assert.equal(summary.streakAtRisk, true);
    assert.equal(summary.currentTier.id, 'flame');
    assert.equal(summary.currentTier.multiplier, 1.5);
    assert.equal(summary.nextTier?.id, 'sacred');
    assert.equal(summary.daysToNextTier, 7);
    assert.equal(summary.recentDays.length, 14);
    assert.equal(summary.activeDaysLast14, 7);
    assert.equal(summary.recentDays[summary.recentDays.length - 1].isToday, true);
    assert.equal(summary.recentDays.find((d) => d.date === addDaysISO(today, -3))?.isDayOff, true);
  });

  it('recognizes today as qualified and not at risk once minStreakMinutes is met', () => {
    const today = '2026-11-27';
    const summary = computeStudyStreakSummary({
      todayIso: today,
      minStreakMinutes: 20,
      dayTotals: [
        { study_day: addDaysISO(today, -2), total_sec: 25 * 60 },
        { study_day: addDaysISO(today, -1), total_sec: 30 * 60 },
        { study_day: today, total_sec: 22 * 60 },
      ],
      dayOffDates: [],
    });

    assert.equal(summary.currentStreak, 3);
    assert.equal(summary.todayQualified, true);
    assert.equal(summary.remainingMinutesToday, 0);
    assert.equal(summary.streakAtRisk, false);
    assert.equal(summary.currentTier.multiplier, 1.3);
  });
});
