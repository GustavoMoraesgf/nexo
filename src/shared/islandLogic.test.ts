import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildIslandItemOrder,
  findUpcomingScheduleAlert,
  parseTimeToMinutes,
} from './islandLogic.ts';
import type { WeeklyScheduleEntry } from './types.ts';

function makeEntry(overrides: Partial<WeeklyScheduleEntry> = {}): WeeklyScheduleEntry {
  return {
    id: 1,
    week_start: '2026-12-21',
    entry_date: '2026-12-25',
    template_id: null,
    day_of_week: 5,
    start_time: '14:00',
    end_time: '15:00',
    title: 'Matemática',
    block_type: 'study',
    subject_id: 2,
    subject_name: 'Matemática',
    subject_color: '#3B82F6',
    syllabus_key: null,
    color: '#3B82F6',
    notes: null,
    priority: 'normal',
    status: 'pending',
    rescheduled_from_id: null,
    rescheduled_from_day: null,
    rescheduled_to_entry_id: null,
    feedback_focus: null,
    feedback_fatigue: null,
    feedback_note: null,
    actual_minutes: null,
    deleted_at: null,
    created_at: 0,
    updated_at: 0,
    ...overrides,
  };
}

test('parseTimeToMinutes parses valid HH:MM strings and rejects invalid ones', () => {
  assert.equal(parseTimeToMinutes('08:30'), 510);
  assert.equal(parseTimeToMinutes('00:00'), 0);
  assert.equal(parseTimeToMinutes('23:59'), 1439);
  assert.equal(parseTimeToMinutes('25:00'), null);
  assert.equal(parseTimeToMinutes('abc'), null);
});

test('findUpcomingScheduleAlert alerts at 10 min and 5 min thresholds and ignores done blocks', () => {
  const entries = [
    makeEntry({ id: 1, start_time: '14:00', status: 'done' }),
    makeEntry({ id: 2, start_time: '14:09', subject_name: 'Física' }),
  ];
  const alert10 = findUpcomingScheduleAlert(entries, '2026-12-25', 14 * 60);
  assert.ok(alert10);
  assert.equal(alert10.entryId, 2);
  assert.equal(alert10.threshold, 10);
  assert.equal(alert10.minutesUntil, 9);

  const alert5 = findUpcomingScheduleAlert(entries, '2026-12-25', 14 * 60 + 4);
  assert.ok(alert5);
  assert.equal(alert5.threshold, 5);
  assert.equal(alert5.minutesUntil, 5);

  const tooEarly = findUpcomingScheduleAlert(entries, '2026-12-25', 13 * 60 + 40);
  assert.equal(tooEarly, null);
});

test('buildIslandItemOrder enforces priority, daily-once, and exam/focus suppression', () => {
  const base = {
    hasTimer: true,
    hasNoise: true,
    hasUpload: true,
    hasSchedule: true,
    hasReviews: true,
    hasDailyGoal: true,
    isExamOrFocus: false,
    settings: {
      islandEnabled: true,
      islandTimer: true,
      islandNoise: true,
      islandUploads: true,
      islandSchedule: true,
      islandReviews: true,
      islandDailyGoal: true,
    },
    seenReviewsToday: false,
    seenDailyGoalToday: false,
    dismissedScheduleAlertKey: null,
    currentScheduleAlertKey: '2-10',
  };

  assert.deepEqual(buildIslandItemOrder(base), [
    'timer',
    'noise',
    'upload',
    'schedule',
    'reviews',
    'daily_goal',
  ]);

  // Exam or Focus hides reviews and daily goal
  assert.deepEqual(buildIslandItemOrder({ ...base, isExamOrFocus: true }), [
    'timer',
    'noise',
    'upload',
    'schedule',
  ]);

  // Daily-once flags hide already seen reminders
  assert.deepEqual(
    buildIslandItemOrder({ ...base, seenReviewsToday: true, seenDailyGoalToday: true, dismissedScheduleAlertKey: '2-10' }),
    ['timer', 'noise', 'upload']
  );

  // Disabled island returns empty list (fallback control renders separately)
  assert.deepEqual(
    buildIslandItemOrder({ ...base, settings: { ...base.settings, islandEnabled: false } }),
    []
  );
});
