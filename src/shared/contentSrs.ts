import { addDaysISO } from './rules.ts';
import { daysBetweenIso, DEFAULT_EASE_FACTOR } from './srs.ts';
import {
  computeBlockDurationMinutes,
  getDayOfWeekMonSun,
  getMondayOfWeekISO,
  minutesToTimeStr,
  parseTimeToMinutes,
  WEEKLY_DAYS_META,
} from './weeklySchedule.ts';
import type {
  ContentFeeling,
  ContentReviewAlgorithmPreview,
  ContentReviewScheduleSuggestion,
  WeeklyScheduleEntry,
  WeeklyScheduleTemplate,
  WeeklyTimeSlotRow,
} from './types.ts';

export interface ContentSrsState {
  easeFactor: number;
  difficultyScore: number; // 1.0 .. 10.0 (FSRS-inspired)
  stabilityDays: number; // Days at which retrievability ~ 90%
  intervalDays: number;
  repetitions: number;
  lapses: number;
}

export interface ContentSrsInput {
  totalQuestions: number;
  correctQuestions: number;
  feeling: ContentFeeling;
  todayIso: string;
  editalPercent?: number | null;
  state?: Partial<ContentSrsState> | null;
}

export interface ContentSrsOutput extends ContentSrsState {
  accuracyPct: number;
  wrongQuestions: number;
  performanceTier: 'critico' | 'consolidacao' | 'bom' | 'alto' | 'gabaritado';
  nextReviewDate: string;
  retrievabilityAfter: number;
  algorithmReason: string;
  priorityScore: number;
}

export const CONTENT_FEELING_META: Record<
  ContentFeeling,
  {
    label: string;
    shortLabel: string;
    description: string;
    multiplier: number;
    difficultyDelta: number;
    easeDelta: number;
    toneClass: string;
  }
> = {
  muito_dificil: {
    label: 'Muito difícil',
    shortLabel: 'Muito difícil',
    description: 'Muita dúvida na teoria ou resolução travada',
    multiplier: 0.62,
    difficultyDelta: 1.0,
    easeDelta: -0.15,
    toneClass: 'text-[#EF4444] border-[#EF4444]/35 bg-[#EF4444]/10',
  },
  dificil: {
    label: 'Difícil',
    shortLabel: 'Difícil',
    description: 'Exigiu esforço alto ou consulta frequente',
    multiplier: 0.82,
    difficultyDelta: 0.4,
    easeDelta: -0.06,
    toneClass: 'text-[#F59E0B] border-[#F59E0B]/35 bg-[#F59E0B]/10',
  },
  bom: {
    label: 'Equilibrado',
    shortLabel: 'Equilibrado',
    description: 'Bom entendimento, apenas ajustes pontuais',
    multiplier: 1.0,
    difficultyDelta: -0.1,
    easeDelta: 0.02,
    toneClass: 'text-[var(--accent)] border-[var(--accent)]/35 bg-[var(--accent-soft)]',
  },
  facil: {
    label: 'Fácil',
    shortLabel: 'Fácil',
    description: 'Resolução fluida e conceitos bem seguros',
    multiplier: 1.24,
    difficultyDelta: -0.45,
    easeDelta: 0.08,
    toneClass: 'text-[#22C55E] border-[#22C55E]/35 bg-[#22C55E]/10',
  },
  dominado: {
    label: 'Dominado',
    shortLabel: 'Dominado',
    description: 'Domínio completo, pronto para espaçamento longo',
    multiplier: 1.45,
    difficultyDelta: -0.9,
    easeDelta: 0.14,
    toneClass: 'text-[#10B981] border-[#10B981]/35 bg-[#10B981]/10',
  },
};

export function clampContentEase(ef: number): number {
  if (!Number.isFinite(ef)) return DEFAULT_EASE_FACTOR;
  return Number(Math.max(1.3, Math.min(3.2, ef)).toFixed(2));
}

export function clampDifficulty(d: number): number {
  if (!Number.isFinite(d)) return 5.0;
  return Number(Math.max(1.0, Math.min(10.0, d)).toFixed(2));
}

export function clampStability(s: number): number {
  if (!Number.isFinite(s) || s < 0.5) return 0.5;
  return Number(Math.min(365, s).toFixed(2));
}

/**
 * FSRS power-law forgetting curve:
 * At elapsedDays = stabilityDays -> R = 90%.
 * At elapsedDays = 0 -> R = 100%.
 */
export function computeContentRetrievability(elapsedDays: number, stabilityDays: number): number {
  const s = Math.max(0.5, stabilityDays || 1);
  const t = Math.max(0, elapsedDays);
  if (t === 0) return 100;
  const r = Math.pow(1 + (19 / 81) * (t / s), -0.5);
  return Math.max(1, Math.min(100, Math.round(r * 100)));
}

/**
 * Multi-algorithm spaced repetition engine for topic/content practice lists:
 * Combines:
 * 1) Objective Question Accuracy Tier (<50%, 50-69%, 70-89%, 90-99%, 100%)
 * 2) SM-2 Ease Factor progression & lapse control
 * 3) FSRS-inspired Stability (S) & Difficulty (D 1..10)
 * 4) Subjective Feeling ("O que achou do conteúdo?")
 * 5) Optional Edital Incidence weight (high-yield ENEM/UniRV/UFG topics tighten ceilings slightly)
 */
export function computeContentSrsNext(input: ContentSrsInput): ContentSrsOutput {
  const total = Math.max(1, Math.round(Number(input.totalQuestions || 1)));
  const correct = Math.max(0, Math.min(total, Math.round(Number(input.correctQuestions || 0))));
  const wrong = Math.max(0, total - correct);
  const accuracyPct = Number(((correct / total) * 100).toFixed(1));
  const feelingMeta = CONTENT_FEELING_META[input.feeling] ?? CONTENT_FEELING_META.bom;

  const prevEase = clampContentEase(Number(input.state?.easeFactor ?? DEFAULT_EASE_FACTOR));
  const prevDiff = clampDifficulty(Number(input.state?.difficultyScore ?? 5.0));
  const prevStab = Math.max(0, Number(input.state?.stabilityDays ?? 0));
  const prevInterval = Math.max(0, Math.round(Number(input.state?.intervalDays ?? 0)));
  const prevReps = Math.max(0, Math.round(Number(input.state?.repetitions ?? 0)));
  const prevLapses = Math.max(0, Math.round(Number(input.state?.lapses ?? 0)));

  // High-volume lists convey stronger statistical confidence than a 2-question check
  const sampleConfidence = total >= 20 ? 1.08 : total >= 10 ? 1.0 : total >= 5 ? 0.92 : 0.84;

  // High-incidence edital topics tighten overly long spacing slightly so key exam pillars stay fresh
  const editalPct = Number(input.editalPercent ?? 0);
  const incidenceFactor = editalPct >= 10 ? 0.88 : editalPct >= 5 ? 0.94 : 1.0;

  let performanceTier: ContentSrsOutput['performanceTier'];
  let nextEase = prevEase;
  let nextDiff = prevDiff;
  let nextStab = prevStab;
  let nextReps = prevReps;
  let nextLapses = prevLapses;
  let baseInterval = 1;
  let reasonLead = '';

  if (accuracyPct < 50) {
    performanceTier = 'critico';
    nextReps = 0;
    nextLapses = prevLapses + 1;
    nextEase = clampContentEase(prevEase - 0.25 + feelingMeta.easeDelta * 0.5);
    nextDiff = clampDifficulty(prevDiff + 1.6 + feelingMeta.difficultyDelta * 0.6);
    nextStab = clampStability(prevStab > 0 ? Math.max(0.8, prevStab * 0.35) : 1.0);
    baseInterval = accuracyPct < 25 ? 1 : prevLapses === 0 && input.feeling === 'facil' ? 2 : 1;
    reasonLead = `Acurácia crítica (${Math.round(accuracyPct)}%, errou ${wrong}/${total}): revisão imediata para reconstruir a base antes de avançar.`;
  } else if (accuracyPct < 70) {
    performanceTier = 'consolidacao';
    nextReps = Math.max(1, prevReps);
    nextEase = clampContentEase(prevEase - 0.1 + feelingMeta.easeDelta * 0.7);
    nextDiff = clampDifficulty(prevDiff + 0.55 + feelingMeta.difficultyDelta * 0.7);
    const growth = 1.25 + (10 - nextDiff) * 0.03;
    nextStab = clampStability(prevStab > 0 ? prevStab * growth : 2.8);
    baseInterval =
      prevInterval <= 1
        ? 3
        : Math.max(2, Math.min(10, Math.round(prevInterval * 1.28 * feelingMeta.multiplier)));
    reasonLead = `Acurácia intermediária (${Math.round(accuracyPct)}%, ${correct}/${total}): ciclo curto de consolidação para fechar lacunas.`;
  } else if (accuracyPct < 90) {
    performanceTier = 'bom';
    nextReps = prevReps + 1;
    nextEase = clampContentEase(prevEase + 0.02 + feelingMeta.easeDelta);
    nextDiff = clampDifficulty(prevDiff - 0.15 + feelingMeta.difficultyDelta);
    const difficultyBonus = 1 + 0.42 * ((11 - nextDiff) / 10);
    nextStab = clampStability(prevStab > 0 ? prevStab * difficultyBonus : 6.0);
    if (prevReps === 0 || prevInterval <= 0) {
      baseInterval = 5;
    } else if (prevReps === 1) {
      baseInterval = 9;
    } else {
      baseInterval = Math.max(6, Math.round(prevInterval * nextEase * 0.85));
    }
    baseInterval = Math.round(baseInterval * feelingMeta.multiplier * sampleConfidence * incidenceFactor);
    reasonLead = `Bom domínio (${Math.round(accuracyPct)}%, ${correct}/${total}): expansão progressiva pelo fator de facilidade ${nextEase.toFixed(2)}.`;
  } else if (accuracyPct < 100) {
    performanceTier = 'alto';
    nextReps = prevReps + 1;
    nextEase = clampContentEase(prevEase + 0.1 + feelingMeta.easeDelta);
    nextDiff = clampDifficulty(prevDiff - 0.65 + feelingMeta.difficultyDelta * 0.8);
    const stabilityGain = 1.75 + (11 - nextDiff) * 0.08;
    nextStab = clampStability(prevStab > 0 ? prevStab * stabilityGain : 11.0);
    if (prevReps === 0 || prevInterval <= 0) {
      baseInterval = 10;
    } else if (prevReps === 1) {
      baseInterval = 16;
    } else {
      baseInterval = Math.max(12, Math.round(prevInterval * nextEase * 1.05));
    }
    baseInterval = Math.round(baseInterval * feelingMeta.multiplier * sampleConfidence * incidenceFactor);
    reasonLead = `Alto rendimento (${Math.round(accuracyPct)}%, ${correct}/${total}): estabilidade elevada para ${nextStab.toFixed(1)}d e espaçamento amplo.`;
  } else {
    performanceTier = 'gabaritado';
    nextReps = prevReps + 1;
    nextEase = clampContentEase(prevEase + 0.18 + Math.max(0, feelingMeta.easeDelta));
    nextDiff = clampDifficulty(prevDiff - 1.1 + feelingMeta.difficultyDelta * 0.6);
    const aceGain = 2.15 + (11 - nextDiff) * 0.1;
    nextStab = clampStability(prevStab > 0 ? prevStab * aceGain : 16.0);
    if (prevReps === 0 || prevInterval <= 0) {
      baseInterval = input.feeling === 'dominado' || input.feeling === 'facil' ? 21 : 14;
    } else if (prevReps === 1) {
      baseInterval = 24;
    } else {
      baseInterval = Math.max(21, Math.round(prevInterval * nextEase * 1.18));
    }
    baseInterval = Math.round(baseInterval * feelingMeta.multiplier * sampleConfidence * incidenceFactor);
    reasonLead = `Lista gabaritada (100%, ${correct}/${total}): alta estabilidade (${nextStab.toFixed(1)}d), revisão espaçada para várias semanas.`;
  }

  // Clamp sensible bounds based on tier so extreme multipliers stay practical
  const clampedInterval =
    performanceTier === 'critico'
      ? Math.max(1, Math.min(3, baseInterval))
      : performanceTier === 'consolidacao'
        ? Math.max(2, Math.min(12, baseInterval))
        : Math.max(3, Math.min(180, baseInterval));

  const finalStab = clampStability(Math.max(nextStab, clampedInterval * 0.9));
  const nextReviewDate = addDaysISO(input.todayIso, clampedInterval);
  const feelingNote =
    input.feeling === 'bom'
      ? ''
      : ` Percepção "${feelingMeta.label}" ajustou o ritmo (×${feelingMeta.multiplier.toFixed(2)}).`;
  const editalNote =
    editalPct >= 10
      ? ` Incidência alta no edital (${editalPct.toFixed(1)}%) manteve margem de segurança.`
      : '';

  // Higher priority score = more urgent review need
  const priorityScore = Number(
    (
      (100 - accuracyPct) * 0.6 +
      nextDiff * 4 +
      nextLapses * 8 +
      (editalPct >= 5 ? 6 : 0) +
      (input.feeling === 'muito_dificil' ? 14 : input.feeling === 'dificil' ? 7 : 0)
    ).toFixed(1)
  );

  return {
    accuracyPct,
    wrongQuestions: wrong,
    performanceTier,
    easeFactor: nextEase,
    difficultyScore: nextDiff,
    stabilityDays: finalStab,
    intervalDays: clampedInterval,
    repetitions: nextReps,
    lapses: nextLapses,
    nextReviewDate,
    retrievabilityAfter: 100,
    algorithmReason: `${reasonLead}${feelingNote}${editalNote}`.trim(),
    priorityScore,
  };
}

export function previewContentReviewCalculation(input: ContentSrsInput): ContentReviewAlgorithmPreview {
  const result = computeContentSrsNext(input);
  return {
    accuracyPct: result.accuracyPct,
    wrongQuestions: result.wrongQuestions,
    performanceTier: result.performanceTier,
    easeFactor: result.easeFactor,
    difficultyScore: result.difficultyScore,
    stabilityDays: result.stabilityDays,
    intervalDays: result.intervalDays,
    nextReviewDate: result.nextReviewDate,
    algorithmReason: result.algorithmReason,
  };
}

/**
 * Finds the best calendar date & time slot on the user's Weekly Schedule (`Cronograma Semanal`)
 * around the algorithm-computed `idealDateIso`.
 *
 * Strategy:
 * 1) Search inside an adaptive date window around `idealDateIso` (cannot be in the past `< todayIso`).
 * 2) Prefer days where the user ALREADY has the matching `subjectId` scheduled in `templates` or `entries`
 *    (so "errei Matemática -> cai no próximo dia de Matemática no cronograma").
 * 3) Find a non-overlapping free time slot on that day (`slot` from configured slots or clean 45-min gap).
 * 4) If no matching subject day exists inside the window, return the ideal date itself with its cleanest free slot.
 */
export function suggestScheduleSlotForReview(opts: {
  todayIso: string;
  idealDateIso: string;
  intervalDays: number;
  subjectId: number | null;
  templates: WeeklyScheduleTemplate[];
  weekEntriesMap?: Map<string, WeeklyScheduleEntry[]>;
  timeSlots?: WeeklyTimeSlotRow[];
  durationMinutes?: number;
}): ContentReviewScheduleSuggestion {
  const duration = Math.max(25, Math.min(120, Math.round(opts.durationMinutes ?? 45)));
  const minAllowedDate = opts.todayIso;
  const clampedIdeal =
    daysBetweenIso(minAllowedDate, opts.idealDateIso) < 0 ? minAllowedDate : opts.idealDateIso;

  // Window around idealDateIso: tighter for urgent 1-2d reviews, wider for multi-week spacing
  const lookBehind = opts.intervalDays <= 2 ? 0 : opts.intervalDays <= 7 ? 1 : opts.intervalDays <= 14 ? 2 : 4;
  const lookAhead = opts.intervalDays <= 2 ? 2 : opts.intervalDays <= 7 ? 5 : opts.intervalDays <= 14 ? 6 : 7;

  const activeTemplates = opts.templates.filter((t) => !t.deleted_at && Number(t.active) === 1);

  const getBlocksForDate = (dateIso: string): Array<{ start: number; end: number; subjectId: number | null }> => {
    const dow = getDayOfWeekMonSun(dateIso);
    const weekStart = getMondayOfWeekISO(dateIso);
    const entries = opts.weekEntriesMap?.get(weekStart);
    if (entries && entries.length > 0) {
      return entries
        .filter((e) => !e.deleted_at && e.entry_date === dateIso && e.status !== 'missed')
        .map((e) => ({
          start: parseTimeToMinutes(e.start_time),
          end: parseTimeToMinutes(e.end_time),
          subjectId: e.subject_id,
        }));
    }
    return activeTemplates
      .filter((t) => t.day_of_week === dow)
      .map((t) => ({
        start: parseTimeToMinutes(t.start_time),
        end: parseTimeToMinutes(t.end_time),
        subjectId: t.subject_id,
      }));
  };

  const findFreeWindowOnDate = (dateIso: string): { startTime: string; endTime: string } => {
    const blocks = getBlocksForDate(dateIso);
    const isFree = (sMin: number, eMin: number) =>
      !blocks.some((b) => Math.max(b.start, sMin) < Math.min(b.end, eMin));

    // 1) Check configured table timeSlots if user configured rows
    if (opts.timeSlots && opts.timeSlots.length > 0) {
      // Prefer afternoon/evening slots first for review, then morning
      const sortedSlots = [...opts.timeSlots].sort((a, b) => {
        const sa = parseTimeToMinutes(a.start_time);
        const sb = parseTimeToMinutes(b.start_time);
        const aPref = sa >= 14 * 60 ? 0 : 1;
        const bPref = sb >= 14 * 60 ? 0 : 1;
        if (aPref !== bPref) return aPref - bPref;
        return sa - sb;
      });
      for (const slot of sortedSlots) {
        const s = parseTimeToMinutes(slot.start_time);
        const e = parseTimeToMinutes(slot.end_time);
        if (computeBlockDurationMinutes(slot.start_time, slot.end_time) >= 25 && isFree(s, e)) {
          const cappedEnd = Math.min(e, s + Math.max(duration, e - s));
          return { startTime: minutesToTimeStr(s), endTime: minutesToTimeStr(cappedEnd) };
        }
      }
    }

    // 2) Scan sensible candidate windows (18:00, 19:00, 16:00, 14:00, 08:00..22:00)
    const preferredStarts = [18 * 60, 19 * 60, 20 * 60, 16 * 60, 15 * 60, 14 * 60, 10 * 60, 9 * 60, 8 * 60, 21 * 60];
    for (const s of preferredStarts) {
      if (isFree(s, s + duration)) {
        return { startTime: minutesToTimeStr(s), endTime: minutesToTimeStr(s + duration) };
      }
    }
    for (let s = 7 * 60; s + duration <= 22 * 60 + 30; s += 30) {
      if (isFree(s, s + duration)) {
        return { startTime: minutesToTimeStr(s), endTime: minutesToTimeStr(s + duration) };
      }
    }

    return { startTime: '19:00', endTime: minutesToTimeStr(19 * 60 + duration) };
  };

  interface CandidateDay {
    dateIso: string;
    dayOfWeek: number;
    hasMatchingSubject: boolean;
    distanceFromIdeal: number;
    forwardBias: number;
    loadCount: number;
  }

  const candidates: CandidateDay[] = [];
  for (let offset = -lookBehind; offset <= lookAhead; offset++) {
    const dIso = addDaysISO(clampedIdeal, offset);
    if (daysBetweenIso(minAllowedDate, dIso) < 0) continue;
    const dow = getDayOfWeekMonSun(dIso);
    const blocks = getBlocksForDate(dIso);
    const hasSubject =
      opts.subjectId != null &&
      (blocks.some((b) => b.subjectId === opts.subjectId) ||
        activeTemplates.some((t) => t.day_of_week === dow && t.subject_id === opts.subjectId));

    candidates.push({
      dateIso: dIso,
      dayOfWeek: dow,
      hasMatchingSubject: hasSubject,
      distanceFromIdeal: Math.abs(offset),
      forwardBias: offset >= 0 ? 0 : 1,
      loadCount: blocks.length,
    });
  }

  candidates.sort((a, b) => {
    if (a.hasMatchingSubject !== b.hasMatchingSubject) {
      return a.hasMatchingSubject ? -1 : 1;
    }
    if (a.distanceFromIdeal !== b.distanceFromIdeal) {
      return a.distanceFromIdeal - b.distanceFromIdeal;
    }
    if (a.forwardBias !== b.forwardBias) {
      return a.forwardBias - b.forwardBias;
    }
    return a.loadCount - b.loadCount;
  });

  const best = candidates[0] ?? {
    dateIso: clampedIdeal,
    dayOfWeek: getDayOfWeekMonSun(clampedIdeal),
    hasMatchingSubject: false,
    distanceFromIdeal: 0,
    forwardBias: 0,
    loadCount: 0,
  };

  const slot = findFreeWindowOnDate(best.dateIso);
  const dayLabel = WEEKLY_DAYS_META[best.dayOfWeek - 1]?.label ?? best.dateIso;

  return {
    suggestedDate: best.dateIso,
    dayOfWeek: best.dayOfWeek,
    dayLabel,
    startTime: slot.startTime,
    endTime: slot.endTime,
    matchedSubjectDay: best.hasMatchingSubject,
    reason: best.hasMatchingSubject
      ? `Alinhado ao seu dia de estudo da matéria (${dayLabel}) no Cronograma Semanal.`
      : `Encaixado em horário livre (${dayLabel}, ${slot.startTime}–${slot.endTime}) próximo à data ideal.`,
  };
}
