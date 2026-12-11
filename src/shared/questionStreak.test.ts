import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_DAILY_QUESTION_GOAL,
  computeQuestionStreakSummary,
  getDaysInMonth,
  resolveDailyGoalForMonth,
  shiftMonthIso,
} from './questionStreak.ts';

test('getDaysInMonth handles 28, 29, 30 and 31 day months accurately', () => {
  assert.equal(getDaysInMonth('2025-02'), 28);
  assert.equal(getDaysInMonth('2024-02'), 29);
  assert.equal(getDaysInMonth('2026-04'), 30);
  assert.equal(getDaysInMonth('2026-12'), 31);
  assert.equal(shiftMonthIso('2026-01', -1), '2025-12');
  assert.equal(shiftMonthIso('2026-12', 1), '2027-01');
});

test('resolveDailyGoalForMonth falls back to 20, respects explicit month goal, and inherits nearest prior month', () => {
  assert.deepEqual(resolveDailyGoalForMonth('2026-03', []), {
    dailyGoal: DEFAULT_DAILY_QUESTION_GOAL,
    hasExplicitGoal: false,
    inheritedFromMonth: null,
  });

  const goals = [
    { month: '2026-01', daily_goal: 25 },
    { month: '2026-03', daily_goal: 40 },
  ];

  assert.deepEqual(resolveDailyGoalForMonth('2026-02', goals), {
    dailyGoal: 25,
    hasExplicitGoal: false,
    inheritedFromMonth: '2026-01',
  });
  assert.deepEqual(resolveDailyGoalForMonth('2026-03', goals), {
    dailyGoal: 40,
    hasExplicitGoal: true,
    inheritedFromMonth: null,
  });
  assert.deepEqual(resolveDailyGoalForMonth('2026-05', goals), {
    dailyGoal: 40,
    hasExplicitGoal: false,
    inheritedFromMonth: '2026-03',
  });
});

test('computeQuestionStreakSummary calculates grid statuses, active/best streaks, and monthly indicators', () => {
  const payload = computeQuestionStreakSummary({
    month: '2026-11',
    todayIso: '2026-11-10',
    monthGoals: [
      { month: '2026-10', daily_goal: 20 },
      { month: '2026-11', daily_goal: 30 },
    ],
    dayRecords: [
      // Historical best streak of 4 in Oct (using Oct goal 20)
      { date: '2026-10-20', count: 20 },
      { date: '2026-10-21', count: 25 },
      { date: '2026-10-22', count: 22 },
      { date: '2026-10-23', count: 30 },
      // November records (goal = 30)
      { date: '2026-11-05', count: 15 }, // below
      { date: '2026-11-08', count: 30 }, // hit
      { date: '2026-11-09', count: 35 }, // hit (yesterday -> streak 2 alive today!)
      { date: '2026-11-10', count: 10, timer_count: 10 }, // today below so far
    ],
  });

  assert.equal(payload.days.length, 30);
  assert.equal(payload.days[0].status, 'empty');
  assert.equal(payload.days[4].status, 'below'); // Nov 5
  assert.equal(payload.days[7].status, 'hit'); // Nov 8
  assert.equal(payload.days[9].isToday, true);
  assert.equal(payload.days[9].status, 'below'); // Nov 10 (10 < 30)
  assert.equal(payload.days[9].timerCount, 10);
  assert.equal(payload.days[10].status, 'future'); // Nov 11
  assert.equal(payload.days[10].isFuture, true);

  assert.equal(payload.summary.dailyGoal, 30);
  assert.equal(payload.summary.currentStreak, 2); // Nov 8 & Nov 9 kept alive while Nov 10 is in progress
  assert.equal(payload.summary.bestStreak, 4); // Oct 20-23
  assert.equal(payload.summary.totalQuestions, 90); // 15 + 30 + 35 + 10
  assert.equal(payload.summary.daysHit, 2);
  assert.equal(payload.summary.daysBelow, 2);
  assert.equal(payload.summary.daysEligible, 10);
  assert.equal(payload.summary.dailyAverage, 9);
  assert.equal(payload.summary.recordedAverage, 22.5);
  assert.equal(payload.summary.todayQuestions, 10);
  assert.equal(payload.summary.todayTimerQuestions, 10);
  assert.equal(payload.summary.todayHit, false);
  assert.equal(payload.summary.monthlyProgressPct, 10); // 90 / (30 * 30 = 900) = 10%
});
