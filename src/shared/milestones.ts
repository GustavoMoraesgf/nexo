import type {
  MilestoneDefinition,
  MilestoneStatus,
  MilestoneSubjectContribution,
  MilestoneSummaryPayload,
} from './types';

export const MILESTONE_DEFINITIONS: MilestoneDefinition[] = [
  {
    id: 'ms_1h',
    order: 1,
    hoursThreshold: 1,
    secondsThreshold: 3600,
    title: 'Centelha Inicial',
    badgeName: 'Fagulha de Bronze',
    description: 'Acumule 1 hora total somando todas as suas matérias.',
    tier: 'bronze',
    colorHex: '#CD7F32',
    accentSoftRgba: 'rgba(205, 127, 50, 0.16)',
    unlockTitle: 'Insígnia de Perfil',
    unlockDescription: 'Desbloqueia o selo Fagulha de Bronze no Painel e no Timer.',
    unlockKey: 'profile_badge_bronze',
  },
  {
    id: 'ms_5h',
    order: 2,
    hoursThreshold: 5,
    secondsThreshold: 5 * 3600,
    title: 'Ritmo Constante',
    badgeName: 'Compasso Âmbar',
    description: 'Atinja 5 horas acumuladas de estudo contínuo entre disciplinas.',
    tier: 'ambar',
    colorHex: '#F59E0B',
    accentSoftRgba: 'rgba(245, 158, 11, 0.16)',
    unlockTitle: 'Moldura Âmbar',
    unlockDescription: 'Libera contorno luminoso âmbar no card de Marcos e no Modo Foco.',
    unlockKey: 'frame_amber',
  },
  {
    id: 'ms_15h',
    order: 3,
    hoursThreshold: 15,
    secondsThreshold: 15 * 3600,
    title: 'Foco de Aço',
    badgeName: 'Prisma Cobalto',
    description: 'Some 15 horas focadas em todas as áreas do conhecimento.',
    tier: 'cobalto',
    colorHex: '#3B82F6',
    accentSoftRgba: 'rgba(59, 130, 246, 0.16)',
    unlockTitle: 'Anel Prismático no Timer',
    unlockDescription: 'Ativa um halo prismático cobalto no indicador de estudo do Timer.',
    unlockKey: 'timer_prism_cobalt',
  },
  {
    id: 'ms_30h',
    order: 4,
    hoursThreshold: 30,
    secondsThreshold: 30 * 3600,
    title: 'Imersão Profunda',
    badgeName: 'Quartzo Violeta',
    description: 'Chegue a 30 horas líquidas acumuladas em sua jornada.',
    tier: 'violeta',
    colorHex: '#8B5CF6',
    accentSoftRgba: 'rgba(139, 92, 246, 0.16)',
    unlockTitle: 'Aura Quartzo Noturno',
    unlockDescription: 'Adiciona brilho violeta suave ao emblema equipado no Modo Foco.',
    unlockKey: 'focus_aura_violet',
  },
  {
    id: 'ms_50h',
    order: 5,
    hoursThreshold: 50,
    secondsThreshold: 50 * 3600,
    title: 'Maratonista ENEM',
    badgeName: 'Coroa Esmeralda',
    description: 'Ultrapasse 50 horas acumuladas somando matérias e revisões.',
    tier: 'esmeralda',
    colorHex: '#10B981',
    accentSoftRgba: 'rgba(16, 185, 129, 0.16)',
    unlockTitle: 'Halo Esmeralda',
    unlockDescription: 'Destaca seu marco ativo com coroa esmeralda no Dashboard e Timer.',
    unlockKey: 'halo_emerald',
  },
  {
    id: 'ms_100h',
    order: 6,
    hoursThreshold: 100,
    secondsThreshold: 100 * 3600,
    title: 'Centenário dos Estudos',
    badgeName: 'Estrela Solar',
    description: 'Alcance a marca histórica de 100 horas acumuladas.',
    tier: 'ouro',
    colorHex: '#EAB308',
    accentSoftRgba: 'rgba(234, 179, 8, 0.18)',
    unlockTitle: 'Selo Dourado 100h',
    unlockDescription: 'Habilita borda dourada exclusiva no widget de Marcos e no Timer.',
    unlockKey: 'gold_crest_100h',
  },
  {
    id: 'ms_200h',
    order: 7,
    hoursThreshold: 200,
    secondsThreshold: 200 * 3600,
    title: 'Mestre de Disciplina',
    badgeName: 'Safira Imperial',
    description: 'Consolide 200 horas acumuladas em preparação multidisciplinar.',
    tier: 'safira',
    colorHex: '#06B6D4',
    accentSoftRgba: 'rgba(6, 182, 212, 0.16)',
    unlockTitle: 'Brilho Safira Imperial',
    unlockDescription: 'Desbloqueia reflexo safira de alta definição nos emblemas equipáveis.',
    unlockKey: 'sapphire_sheen',
  },
  {
    id: 'ms_350h',
    order: 8,
    hoursThreshold: 350,
    secondsThreshold: 350 * 3600,
    title: 'Erudito de Elite',
    badgeName: 'Obsidiana Carmesim',
    description: 'Complete 350 horas acumuladas com consistência exemplar.',
    tier: 'rubi',
    colorHex: '#F43F5E',
    accentSoftRgba: 'rgba(244, 63, 94, 0.16)',
    unlockTitle: 'Fagulhas Carmesim',
    unlockDescription: 'Ativa contorno carmesim de elite na barra de foco e no painel.',
    unlockKey: 'crimson_sparks',
  },
  {
    id: 'ms_500h',
    order: 9,
    hoursThreshold: 500,
    secondsThreshold: 500 * 3600,
    title: 'Lenda do Vestibular',
    badgeName: 'Diamante Astral',
    description: 'Conquiste 500 horas acumuladas entre todas as matérias.',
    tier: 'diamante',
    colorHex: '#38BDF8',
    accentSoftRgba: 'rgba(56, 189, 248, 0.18)',
    unlockTitle: 'Coroa Diamante Astral',
    unlockDescription: 'Libera a coroa cristalina de nível máximo no Modo Foco e Dashboard.',
    unlockKey: 'astral_diamond',
  },
  {
    id: 'ms_1000h',
    order: 10,
    hoursThreshold: 1000,
    secondsThreshold: 1000 * 3600,
    title: 'Milênio da Aprovação',
    badgeName: 'Sol Invictus',
    description: 'Atingiu 1.000 horas acumuladas — domínio absoluto da rotina.',
    tier: 'solar',
    colorHex: '#FB923C',
    accentSoftRgba: 'rgba(251, 146, 60, 0.22)',
    unlockTitle: 'Insígnia Suprema 1000h',
    unlockDescription: 'Desbloqueia o emblema solar supremo e aura lendária em todo o sistema.',
    unlockKey: 'sol_invictus_1000h',
  },
];

export interface MilestoneComputeInput {
  totalStudySec: number;
  recent14dStudySec?: number;
  subjectTotals?: Array<{
    subjectId: number;
    name: string;
    color: string;
    area: string;
    seconds: number;
  }>;
  equippedMilestoneId?: string | null;
  seenMilestoneIds?: string[];
}

export function computeMilestoneSummary(input: MilestoneComputeInput): MilestoneSummaryPayload {
  const totalStudySec = Math.max(0, Math.round(Number(input.totalStudySec || 0)));
  const totalStudyHours = Number((totalStudySec / 3600).toFixed(2));
  const recentDailyAvgSec = Math.max(0, Math.round(Number(input.recent14dStudySec || 0) / 14));
  const seenSet = new Set(Array.isArray(input.seenMilestoneIds) ? input.seenMilestoneIds : []);

  const unlockedDefIds = MILESTONE_DEFINITIONS.filter((m) => totalStudySec >= m.secondsThreshold).map((m) => m.id);
  const unlockedSet = new Set(unlockedDefIds);

  let resolvedEquippedId: string | null = null;
  if (input.equippedMilestoneId === 'none') {
    resolvedEquippedId = null;
  } else if (input.equippedMilestoneId && unlockedSet.has(input.equippedMilestoneId)) {
    resolvedEquippedId = input.equippedMilestoneId;
  } else if (unlockedDefIds.length > 0) {
    resolvedEquippedId = unlockedDefIds[unlockedDefIds.length - 1];
  }

  const milestones: MilestoneStatus[] = MILESTONE_DEFINITIONS.map((def) => {
    const unlocked = totalStudySec >= def.secondsThreshold;
    const progressPct = unlocked
      ? 100
      : Math.min(99, Math.max(0, Math.round((totalStudySec / def.secondsThreshold) * 100)));
    const remainingSec = Math.max(0, def.secondsThreshold - totalStudySec);
    return {
      ...def,
      unlocked,
      equipped: resolvedEquippedId === def.id,
      progressPct,
      remainingSec,
    };
  });

  const unlockedMilestones = milestones.filter((m) => m.unlocked);
  const highestUnlocked = unlockedMilestones.length > 0 ? unlockedMilestones[unlockedMilestones.length - 1] : null;
  const equippedMilestone = milestones.find((m) => m.equipped) ?? null;
  const nextMilestone = milestones.find((m) => !m.unlocked) ?? null;

  const prevThresholdSec = highestUnlocked ? highestUnlocked.secondsThreshold : 0;
  let progressToNextPct = 100;
  let remainingSecToNext = 0;
  let estimatedDaysToNext: number | null = null;

  if (nextMilestone) {
    const span = Math.max(1, nextMilestone.secondsThreshold - prevThresholdSec);
    const covered = Math.max(0, totalStudySec - prevThresholdSec);
    progressToNextPct = Math.min(99, Math.max(0, Math.round((covered / span) * 100)));
    remainingSecToNext = nextMilestone.remainingSec;
    if (recentDailyAvgSec > 0) {
      estimatedDaysToNext = Math.max(1, Math.ceil(remainingSecToNext / recentDailyAvgSec));
    }
  }

  const subjectContributions: MilestoneSubjectContribution[] = (input.subjectTotals ?? [])
    .filter((s) => Number(s.seconds || 0) > 0)
    .map((s) => {
      const sec = Math.max(0, Math.round(Number(s.seconds || 0)));
      return {
        subjectId: s.subjectId,
        name: s.name,
        color: s.color || '#FF7A1F',
        area: s.area || 'Geral',
        seconds: sec,
        hours: Number((sec / 3600).toFixed(2)),
        sharePct: totalStudySec > 0 ? Number(((sec / totalStudySec) * 100).toFixed(1)) : 0,
      };
    })
    .sort((a, b) => b.seconds - a.seconds);

  const newlyUnlockedIds = unlockedDefIds.filter((id) => !seenSet.has(id));

  return {
    totalStudySec,
    totalStudyHours,
    subjectsTrackedCount: subjectContributions.length,
    recentDailyAvgSec,
    unlockedCount: unlockedDefIds.length,
    totalCount: MILESTONE_DEFINITIONS.length,
    unlockedIds: unlockedDefIds,
    newlyUnlockedIds,
    equippedMilestoneId: resolvedEquippedId,
    highestUnlocked,
    equippedMilestone,
    nextMilestone,
    progressToNextPct,
    remainingSecToNext,
    estimatedDaysToNext,
    milestones,
    subjectContributions,
  };
}
