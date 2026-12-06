import { addDaysISO } from './rules.ts';
import type { SrsRating } from './types.ts';

export interface SrsState {
  easeFactor: number;
  intervalDays: number;
  repetitions: number;
  lapses: number;
}

export interface SrsScheduleResult extends SrsState {
  nextReviewDate: string;
}

export interface SrsRatingPreview {
  intervalDays: number;
  nextReviewDate: string;
  label: string;
}

export const MIN_EASE_FACTOR = 1.3;
export const DEFAULT_EASE_FACTOR = 2.5;
export const MAX_EASE_FACTOR = 3.0;

export function clampEaseFactor(ef: number): number {
  if (!Number.isFinite(ef)) return DEFAULT_EASE_FACTOR;
  return Number(Math.max(MIN_EASE_FACTOR, Math.min(MAX_EASE_FACTOR, ef)).toFixed(2));
}

export function formatIntervalPtBR(days: number): string {
  const safe = Math.max(1, Math.round(days));
  if (safe === 1) return '1 dia';
  if (safe < 14) return `${safe} dias`;
  if (safe < 30) {
    const weeks = Math.round(safe / 7);
    return weeks === 1 ? '1 sem.' : `${weeks} sem.`;
  }
  const months = Math.round(safe / 30);
  if (months < 12) return months === 1 ? '1 mês' : `${months} meses`;
  const years = Math.round(safe / 365);
  return years === 1 ? '1 ano' : `${years} anos`;
}

export function mapQualityToSrsRating(input: unknown): SrsRating {
  if (typeof input === 'number' && Number.isFinite(input)) {
    const rounded = Math.round(input);
    if (rounded <= 1) return 1;
    if (rounded === 2) return 2;
    if (rounded === 3) return 3;
    return 4;
  }
  const raw = String(input ?? '').trim().toLowerCase();
  if (raw === '1' || raw === 'again' || raw === 'errei' || raw === 'esqueci') return 1;
  if (raw === '2' || raw === 'hard' || raw === 'dificil' || raw === 'difícil') return 2;
  if (raw === '4' || raw === 'easy' || raw === 'facil' || raw === 'fácil') return 4;
  return 3;
}

/**
 * Algoritmo SM-2 calibrado para revisão diária de vestibulares:
 * - 1 (Errei): zera repetições, incrementa lapsos, intervalo = 1d, reduz facilidade (-0.20)
 * - 2 (Difícil): mantém/inicia repetições, intervalo = 1d (novo) ou round(intervalo * 1.2), reduz facilidade (-0.15)
 * - 3 (Bom): sequência 1d -> 6d -> round(intervalo * EF), incrementa repetições
 * - 4 (Fácil): sequência 4d -> 8d -> round(intervalo * EF * 1.3), incrementa repetições, aumenta facilidade (+0.15)
 */
export function computeSm2Next(
  state: Partial<SrsState> | null | undefined,
  rating: SrsRating,
  todayIso: string
): SrsScheduleResult {
  const ease = clampEaseFactor(Number(state?.easeFactor ?? DEFAULT_EASE_FACTOR));
  const prevInterval = Math.max(0, Math.round(Number(state?.intervalDays ?? 0)));
  const prevReps = Math.max(0, Math.round(Number(state?.repetitions ?? 0)));
  const prevLapses = Math.max(0, Math.round(Number(state?.lapses ?? 0)));

  let nextEase = ease;
  let nextInterval = 1;
  let nextReps = prevReps;
  let nextLapses = prevLapses;

  if (rating === 1) {
    nextReps = 0;
    nextLapses = prevLapses + 1;
    nextInterval = 1;
    nextEase = clampEaseFactor(ease - 0.2);
  } else if (rating === 2) {
    nextReps = Math.max(1, prevReps);
    nextInterval = prevReps === 0 || prevInterval <= 1 ? 1 : Math.max(2, Math.round(prevInterval * 1.2));
    nextEase = clampEaseFactor(ease - 0.15);
  } else if (rating === 3) {
    if (prevReps === 0 || prevInterval <= 0) {
      nextInterval = 1;
    } else if (prevReps === 1) {
      nextInterval = 6;
    } else {
      nextInterval = Math.max(6, Math.round(prevInterval * ease));
    }
    nextReps = prevReps + 1;
    nextEase = ease;
  } else {
    // rating === 4 (Fácil)
    if (prevReps === 0 || prevInterval <= 0) {
      nextInterval = 4;
    } else if (prevReps === 1) {
      nextInterval = 8;
    } else {
      nextInterval = Math.max(8, Math.round(prevInterval * ease * 1.3));
    }
    nextReps = prevReps + 1;
    nextEase = clampEaseFactor(ease + 0.15);
  }

  return {
    easeFactor: nextEase,
    intervalDays: nextInterval,
    repetitions: nextReps,
    lapses: nextLapses,
    nextReviewDate: addDaysISO(todayIso, nextInterval),
  };
}

export function previewSrsIntervals(
  state: Partial<SrsState> | null | undefined,
  todayIso: string
): Record<SrsRating, SrsRatingPreview> {
  const ratings: SrsRating[] = [1, 2, 3, 4];
  const out = {} as Record<SrsRating, SrsRatingPreview>;
  for (const r of ratings) {
    const res = computeSm2Next(state, r, todayIso);
    out[r] = {
      intervalDays: res.intervalDays,
      nextReviewDate: res.nextReviewDate,
      label: formatIntervalPtBR(res.intervalDays),
    };
  }
  return out;
}

export function daysBetweenIso(fromIso: string, toIso: string): number {
  const [fy, fm, fd] = fromIso.split('-').map(Number);
  const [ty, tm, td] = toIso.split('-').map(Number);
  if (!fy || !fm || !fd || !ty || !tm || !td) return 0;
  const fromUtc = Date.UTC(fy, fm - 1, fd);
  const toUtc = Date.UTC(ty, tm - 1, td);
  return Math.round((toUtc - fromUtc) / 86_400_000);
}

export function computeRetentionPercent(total: number, passed: number): number | null {
  if (!Number.isFinite(total) || total <= 0) return null;
  const clamped = Math.max(0, Math.min(total, passed));
  return Math.round((clamped / total) * 100);
}

export function rankUnifiedReviewItems<
  T extends { dueDate: string | null; lapses: number; kind: string; id: number },
>(items: T[], todayIso: string): T[] {
  const kindOrder = (k: string) => (k === 'error' ? 0 : k === 'flashcard' ? 1 : 2);
  return [...items].sort((a, b) => {
    const aDue = a.dueDate ?? todayIso;
    const bDue = b.dueDate ?? todayIso;
    const aOverdue = daysBetweenIso(aDue, todayIso);
    const bOverdue = daysBetweenIso(bDue, todayIso);
    if (bOverdue !== aOverdue) return bOverdue - aOverdue;
    if (b.lapses !== a.lapses) return b.lapses - a.lapses;
    const ka = kindOrder(a.kind);
    const kb = kindOrder(b.kind);
    if (ka !== kb) return ka - kb;
    return a.id - b.id;
  });
}
