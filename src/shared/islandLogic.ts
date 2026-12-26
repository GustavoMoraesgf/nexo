import type { WeeklyScheduleEntry } from './types';

export type IslandItemKind = 'timer' | 'noise' | 'upload' | 'schedule' | 'reviews' | 'daily_goal';

export interface IslandScheduleAlert {
  entryId: number;
  title: string;
  subjectId: number | null;
  subjectName: string | null;
  subjectColor: string;
  startTime: string;
  endTime: string;
  minutesUntil: number;
  threshold: 10 | 5;
}

export interface IslandCandidateFlags {
  hasTimer: boolean;
  hasNoise: boolean;
  hasUpload: boolean;
  hasSchedule: boolean;
  hasReviews: boolean;
  hasDailyGoal: boolean;
  isExamOrFocus: boolean;
  settings: {
    islandEnabled: boolean;
    islandTimer: boolean;
    islandNoise: boolean;
    islandUploads: boolean;
    islandSchedule: boolean;
    islandReviews: boolean;
    islandDailyGoal: boolean;
  };
  seenReviewsToday: boolean;
  seenDailyGoalToday: boolean;
  dismissedScheduleAlertKey: string | null;
  currentScheduleAlertKey: string | null;
}

export function parseTimeToMinutes(hhmm: string): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec((hhmm || '').trim());
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (!Number.isFinite(h) || !Number.isFinite(m) || h < 0 || h > 23 || m < 0 || m > 59) return null;
  return h * 60 + m;
}

/**
 * Finds the next scheduled block today starting within 10 minutes (alert buckets: 10 min and 5 min).
 */
export function findUpcomingScheduleAlert(
  entries: WeeklyScheduleEntry[],
  todayIso: string,
  nowMinutes: number
): IslandScheduleAlert | null {
  const activeToday = entries
    .filter((e) => {
      if (e.entry_date !== todayIso) return false;
      if (e.status === 'done' || e.status === 'missed') return false;
      return true;
    })
    .map((e) => ({ entry: e, startMin: parseTimeToMinutes(e.start_time) }))
    .filter((item): item is { entry: WeeklyScheduleEntry; startMin: number } => item.startMin !== null)
    .sort((a, b) => a.startMin - b.startMin);

  for (const { entry, startMin } of activeToday) {
    const diff = startMin - nowMinutes;
    if (diff > 0 && diff <= 10) {
      const threshold: 10 | 5 = diff <= 5 ? 5 : 10;
      return {
        entryId: entry.id,
        title: entry.subject_name || entry.title || 'Bloco de estudo',
        subjectId: entry.subject_id ?? null,
        subjectName: entry.subject_name ?? null,
        subjectColor: entry.subject_color || entry.color || '#FF7A1F',
        startTime: entry.start_time,
        endTime: entry.end_time,
        minutesUntil: Math.ceil(diff),
        threshold,
      };
    }
  }
  return null;
}

/**
 * Returns the ordered priority queue of items that should appear in Ilha do Nexo.
 * Priority:
 * 1) Primary: timer, noise, upload
 * 2) Schedule alert (10 min / 5 min before next block)
 * 3) Daily reminders (reviews, daily goal) — max 1x/day each, NEVER during exam/simulado/focus mode.
 */
export function buildIslandItemOrder(flags: IslandCandidateFlags): IslandItemKind[] {
  if (!flags.settings.islandEnabled) return [];
  const items: IslandItemKind[] = [];

  if (flags.settings.islandTimer && flags.hasTimer) items.push('timer');
  if (flags.settings.islandNoise && flags.hasNoise) items.push('noise');
  if (flags.settings.islandUploads && flags.hasUpload) items.push('upload');

  if (
    flags.settings.islandSchedule &&
    flags.hasSchedule &&
    flags.currentScheduleAlertKey &&
    flags.currentScheduleAlertKey !== flags.dismissedScheduleAlertKey
  ) {
    items.push('schedule');
  }

  if (!flags.isExamOrFocus) {
    if (flags.settings.islandReviews && flags.hasReviews && !flags.seenReviewsToday) {
      items.push('reviews');
    }
    if (flags.settings.islandDailyGoal && flags.hasDailyGoal && !flags.seenDailyGoalToday) {
      items.push('daily_goal');
    }
  }

  return items;
}

export function getMondayIso(date: Date = new Date()): string {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const day = d.getDay(); // 0=Sun .. 6=Sat
  const diff = day === 0 ? -6 : 1 - day;
  d.setDate(d.getDate() + diff);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const dt = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${dt}`;
}

export function getTodayIsoLocal(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const dt = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${dt}`;
}
