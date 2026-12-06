import { addDaysISO, computeDaysDiff, parseDateISO } from './rules.ts';
import type {
  StreakMultiplierTier,
  StreakMultiplierTierStatus,
  StudyStreakDayEntry,
  StudyStreakSummary,
} from './types.ts';

export const STREAK_MULTIPLIER_TIERS: StreakMultiplierTier[] = [
  {
    id: 'base',
    minDays: 0,
    multiplier: 1.0,
    multiplierLabel: '1,00x',
    label: 'Modo Base',
    studiconEffectName: 'Aura Neutra',
    studiconBoostLevel: 0,
    colorHex: '#94A3B8',
    description: 'Estude o mínimo diário para acender a primeira faísca da sequência.',
  },
  {
    id: 'spark',
    minDays: 1,
    multiplier: 1.15,
    multiplierLabel: '1,15x',
    label: 'Faísca Inicial',
    studiconEffectName: 'Halo Âmbar',
    studiconBoostLevel: 1,
    colorHex: '#F59E0B',
    description: '1 a 2 dias seguidos · anel âmbar suave no Studicon e +15% no bônus de sequência.',
  },
  {
    id: 'steady',
    minDays: 3,
    multiplier: 1.3,
    multiplierLabel: '1,30x',
    label: 'Ritmo Firme',
    studiconEffectName: 'Órbita Cinética',
    studiconBoostLevel: 2,
    colorHex: '#FF7A1F',
    description: '3 a 6 dias seguidos · órbita dupla laranja e +30% no bônus de sequência.',
  },
  {
    id: 'flame',
    minDays: 7,
    multiplier: 1.5,
    multiplierLabel: '1,50x',
    label: 'Chama Viva',
    studiconEffectName: 'Chamas Orbitais',
    studiconBoostLevel: 3,
    colorHex: '#FB7185',
    description: '7 a 13 dias seguidos · faíscas e labaredas extras no Studicon + 1,50x bônus.',
  },
  {
    id: 'sacred',
    minDays: 14,
    multiplier: 1.75,
    multiplierLabel: '1,75x',
    label: 'Fogo Sagrado',
    studiconEffectName: 'Coroa Solar',
    studiconBoostLevel: 4,
    colorHex: '#A855F7',
    description: '14 a 29 dias seguidos · anéis harmônicos duplos e chama intensa + 1,75x bônus.',
  },
  {
    id: 'legend',
    minDays: 30,
    multiplier: 2.0,
    multiplierLabel: '2,00x',
    label: 'Chama Suprema',
    studiconEffectName: 'Aura Supernova',
    studiconBoostLevel: 5,
    colorHex: '#FACC15',
    description: '30+ dias seguidos · explosão dourada máxima no Studicon e bônus dobrado (2,00x).',
  },
];

const WEEKDAYS_CAP = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

export function getStreakMultiplierForDays(streakDays: number): StreakMultiplierTier {
  const safeDays = Math.max(0, Math.floor(streakDays));
  for (let i = STREAK_MULTIPLIER_TIERS.length - 1; i >= 0; i--) {
    if (safeDays >= STREAK_MULTIPLIER_TIERS[i].minDays) {
      return STREAK_MULTIPLIER_TIERS[i];
    }
  }
  return STREAK_MULTIPLIER_TIERS[0];
}

export function computeStudyStreakSummary(params: {
  todayIso: string;
  minStreakMinutes: number;
  dayTotals: Array<{ study_day: string; total_sec: number }>;
  dayOffDates: string[];
}): StudyStreakSummary {
  const minStreakMinutes = Math.max(1, Math.round(params.minStreakMinutes || 15));
  const minStreakSec = minStreakMinutes * 60;
  const daySecMap = new Map<string, number>();

  for (const row of params.dayTotals) {
    if (!row.study_day) continue;
    daySecMap.set(row.study_day, (daySecMap.get(row.study_day) ?? 0) + Math.max(0, Number(row.total_sec || 0)));
  }

  const qualifiedSet = new Set<string>();
  for (const [day, sec] of daySecMap.entries()) {
    if (sec >= minStreakSec) {
      qualifiedSet.add(day);
    }
  }

  const dayOffSet = new Set(params.dayOffDates.filter(Boolean));
  const { todayIso } = params;

  let currentStreak = 0;
  let cursorDay = todayIso;
  if (!qualifiedSet.has(cursorDay) && !dayOffSet.has(cursorDay)) {
    cursorDay = addDaysISO(todayIso, -1);
  }
  for (let guard = 0; guard < 1200; guard++) {
    if (qualifiedSet.has(cursorDay)) {
      currentStreak++;
      cursorDay = addDaysISO(cursorDay, -1);
    } else if (dayOffSet.has(cursorDay)) {
      cursorDay = addDaysISO(cursorDay, -1);
    } else {
      break;
    }
  }

  const bridgesViaDayOff = (prevIso: string, nextIso: string) => {
    const gap = computeDaysDiff(prevIso, nextIso);
    if (gap <= 1) return gap === 1;
    if (gap > 14) return false;
    for (let i = 1; i < gap; i++) {
      if (!dayOffSet.has(addDaysISO(prevIso, i))) return false;
    }
    return true;
  };

  let bestStreak = 0;
  let run = 0;
  let prevIso: string | null = null;
  for (const day of Array.from(qualifiedSet).sort()) {
    if (prevIso && bridgesViaDayOff(prevIso, day)) {
      run++;
    } else {
      run = 1;
    }
    if (run > bestStreak) bestStreak = run;
    prevIso = day;
  }

  const todayStudySec = daySecMap.get(todayIso) ?? 0;
  const todayStudyMinutes = Math.floor(todayStudySec / 60);
  const todayQualified = todayStudySec >= minStreakSec;
  const todayIsDayOff = dayOffSet.has(todayIso);
  const remainingMinutesToday = todayQualified
    ? 0
    : Math.max(1, Math.ceil((minStreakSec - todayStudySec) / 60));
  const streakAtRisk = currentStreak > 0 && !todayQualified && !todayIsDayOff;

  const currentTier = getStreakMultiplierForDays(currentStreak);
  const currentTierIndex = STREAK_MULTIPLIER_TIERS.findIndex((t) => t.id === currentTier.id);
  const nextTier =
    currentTierIndex >= 0 && currentTierIndex < STREAK_MULTIPLIER_TIERS.length - 1
      ? STREAK_MULTIPLIER_TIERS[currentTierIndex + 1]
      : null;

  const daysToNextTier = nextTier ? Math.max(0, nextTier.minDays - currentStreak) : 0;
  const progressToNextTierPct = nextTier
    ? Math.min(
        99,
        Math.max(
          0,
          Math.round(
            ((currentStreak - currentTier.minDays) / Math.max(1, nextTier.minDays - currentTier.minDays)) * 100
          )
        )
      )
    : 100;

  const tiers: StreakMultiplierTierStatus[] = STREAK_MULTIPLIER_TIERS.map((tier) => ({
    ...tier,
    unlocked: currentStreak >= tier.minDays,
    active: tier.id === currentTier.id,
  }));

  const recentDays: StudyStreakDayEntry[] = [];
  let activeDaysLast14 = 0;
  for (let offset = -13; offset <= 0; offset++) {
    const date = addDaysISO(todayIso, offset);
    const dt = parseDateISO(date);
    const studySec = daySecMap.get(date) ?? 0;
    const studyMinutes = Math.floor(studySec / 60);
    const qualified = studySec >= minStreakSec;
    const isDayOff = dayOffSet.has(date);
    if (qualified) activeDaysLast14++;
    recentDays.push({
      date,
      weekdayShort: WEEKDAYS_CAP[dt.getDay()] ?? '',
      dayNumber: date.slice(8, 10),
      studySec,
      studyMinutes,
      qualified,
      isDayOff,
      isToday: date === todayIso,
      progressPct: Math.min(100, Math.round((studySec / minStreakSec) * 100)),
    });
  }

  return {
    currentStreak,
    bestStreak,
    minStreakMinutes,
    todayStudySec,
    todayStudyMinutes,
    todayQualified,
    todayIsDayOff,
    remainingMinutesToday,
    streakAtRisk,
    currentTier,
    nextTier,
    daysToNextTier,
    progressToNextTierPct,
    tiers,
    recentDays,
    activeDaysLast14,
  };
}
