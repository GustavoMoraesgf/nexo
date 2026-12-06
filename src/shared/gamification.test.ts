import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeGamificationSummary,
  computeLevelFromXp,
  xpThresholdForLevel,
  type GamificationComputeInput,
} from './gamification.ts';

function emptyInput(overrides: Partial<GamificationComputeInput> = {}): GamificationComputeInput {
  return {
    totalStudySec: 0,
    todayStudySec: 0,
    weekStudySec: 0,
    subjectsTrackedCount: 0,
    streakDays: 0,
    weekActiveDays: 0,
    pagesReadTotal: 0,
    todayPagesRead: 0,
    weekPagesRead: 0,
    booksDoneCount: 0,
    highlightsCount: 0,
    readingStreakDays: 0,
    essaysGradedCount: 0,
    weekEssaysCount: 0,
    bestEssayNormalizedPct: 0,
    essayBoardsPracticedCount: 0,
    essayRepertoireLinksCount: 0,
    essaysWithRepertoireCount: 0,
    examsDoneCount: 0,
    weekExamsCount: 0,
    totalCorrectAnswers: 0,
    bestExamAccuracyPct: 0,
    avgExamAccuracyPct: null,
    repertoiresCount: 0,
    repertoireReviewsCount: 0,
    errorsReviewedCount: 0,
    weekReviewsCount: 0,
    tasksDoneCount: 0,
    todayTasksDoneCount: 0,
    goalsCompletedCount: 0,
    goalsAvgPct: 0,
    checkinsCount: 0,
    todayHasCheckin: false,
    ...overrides,
  };
}

describe('gamification engine', () => {
  it('progresses levels monotonically with increasing XP', () => {
    assert.equal(xpThresholdForLevel(1), 0);
    assert.ok(xpThresholdForLevel(2) > xpThresholdForLevel(1));
    assert.ok(xpThresholdForLevel(5) > xpThresholdForLevel(4));

    const lv1 = computeLevelFromXp(0);
    assert.equal(lv1.level, 1);
    assert.equal(lv1.rankTitle, 'Explorador Curioso');

    const lvAt2 = computeLevelFromXp(xpThresholdForLevel(2));
    assert.equal(lvAt2.level, 2);

    const lvMid = computeLevelFromXp(xpThresholdForLevel(22));
    assert.equal(lvMid.level, 22);
    assert.equal(lvMid.rankTitle, 'Mestre Multidisciplinar');

    const lvHigh = computeLevelFromXp(xpThresholdForLevel(32));
    assert.equal(lvHigh.level, 32);
    assert.equal(lvHigh.rankTitle, 'Lenda da Aprovação');
  });

  it('returns clean zero state when no records exist', () => {
    const res = computeGamificationSummary(emptyInput());
    assert.equal(res.totalXp, 0);
    assert.equal(res.level, 1);
    assert.equal(res.unlockedAchievementsCount, 0);
    assert.equal(res.completedDailyQuestsCount, 0);
    assert.equal(res.pillars.length, 6);
    assert.equal(res.achievements.length, 20);
    assert.equal(res.quests.length, 7);
  });

  it('accumulates XP, unlocks multi-module achievements and daily/weekly quests', () => {
    const res = computeGamificationSummary(
      emptyInput({
        totalStudySec: 120 * 3600,
        todayStudySec: 50 * 60,
        weekStudySec: 12 * 3600,
        subjectsTrackedCount: 6,
        streakDays: 8,
        weekActiveDays: 5,
        pagesReadTotal: 520,
        todayPagesRead: 20,
        weekPagesRead: 95,
        booksDoneCount: 2,
        highlightsCount: 12,
        readingStreakDays: 4,
        essaysGradedCount: 5,
        weekEssaysCount: 1,
        bestEssayNormalizedPct: 88,
        essayBoardsPracticedCount: 2,
        essayRepertoireLinksCount: 6,
        essaysWithRepertoireCount: 4,
        examsDoneCount: 3,
        weekExamsCount: 1,
        totalCorrectAnswers: 195,
        bestExamAccuracyPct: 80,
        avgExamAccuracyPct: 74,
        repertoiresCount: 11,
        repertoireReviewsCount: 8,
        errorsReviewedCount: 6,
        weekReviewsCount: 6,
        tasksDoneCount: 30,
        todayTasksDoneCount: 2,
        goalsCompletedCount: 1,
        goalsAvgPct: 85,
        checkinsCount: 9,
        todayHasCheckin: true,
      })
    );

    assert.ok(res.level >= 15);
    assert.ok(res.totalXp > res.actionXp);
    assert.equal(res.completedDailyQuestsCount, res.totalDailyQuestsCount);
    assert.equal(res.completedWeeklyQuestsCount, res.totalWeeklyQuestsCount);
    assert.ok(res.unlockedAchievementsCount >= 18);
    assert.ok(res.todayXp > 0);
    assert.ok(res.weekXp > res.todayXp);
    assert.ok(res.pillars.every((p) => p.xpEarned > 0 && p.masteryScore > 0));
  });
});
