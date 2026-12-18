import { getStreakMultiplierForDays } from './studyStreak.ts';
import type {
  AchievementRarity,
  GamificationAchievement,
  GamificationCategory,
  GamificationPillar,
  GamificationQuest,
  GamificationSummary,
} from './types.ts';

export interface GamificationComputeInput {
  // Estudo
  totalStudySec: number;
  todayStudySec: number;
  weekStudySec: number;
  subjectsTrackedCount: number;
  streakDays: number;
  weekActiveDays: number;

  // Leituras
  pagesReadTotal: number;
  todayPagesRead: number;
  weekPagesRead: number;
  booksDoneCount: number;
  highlightsCount: number;
  readingStreakDays: number;

  // Redações
  essaysGradedCount: number;
  weekEssaysCount: number;
  bestEssayNormalizedPct: number;
  essayBoardsPracticedCount: number;
  essayRepertoireLinksCount: number;
  essaysWithRepertoireCount: number;

  // Simulados & Provas
  examsDoneCount: number;
  weekExamsCount: number;
  totalCorrectAnswers: number;
  bestExamAccuracyPct: number;
  avgExamAccuracyPct: number | null;

  // Memória (Repertórios + Caderno de Erros)
  repertoiresCount: number;
  repertoireReviewsCount: number;
  errorsReviewedCount: number;
  weekReviewsCount: number;

  // Disciplina (Tarefas, Metas, Sono/Rendimento)
  tasksDoneCount: number;
  todayTasksDoneCount: number;
  goalsCompletedCount: number;
  goalsAvgPct: number;
  checkinsCount: number;
  todayHasCheckin: boolean;

  // Banco de Questões (opcional para retrocompatibilidade)
  questionsBankSolvedCount?: number;
  todayQuestionsBankSolved?: number;
}

export function xpThresholdForLevel(level: number): number {
  const lv = Math.max(1, Math.floor(level));
  if (lv <= 1) return 0;
  // Smooth progressive curve: 150 -> 345 -> 585 -> 870 -> ...
  return 150 * (lv - 1) + Math.round((45 * (lv - 1) * (lv - 2)) / 2);
}

export function getRankTitleForLevel(level: number): string {
  if (level >= 30) return 'Lenda da Aprovação';
  if (level >= 20) return 'Mestre Multidisciplinar';
  if (level >= 13) return 'Veterano de Alta Performance';
  if (level >= 8) return 'Competidor Consistente';
  if (level >= 4) return 'Estrategista em Formação';
  return 'Explorador Curioso';
}

export function computeLevelFromXp(totalXp: number) {
  const safeXp = Math.max(0, Math.round(totalXp));
  let level = 1;
  while (xpThresholdForLevel(level + 1) <= safeXp && level < 99) {
    level++;
  }
  const currentLevelXp = xpThresholdForLevel(level);
  const nextLevelXp = xpThresholdForLevel(level + 1);
  const xpIntoLevel = Math.max(0, safeXp - currentLevelXp);
  const xpNeededForLevel = Math.max(1, nextLevelXp - currentLevelXp);
  const levelProgressPct = Math.min(99, Math.max(0, Math.round((xpIntoLevel / xpNeededForLevel) * 100)));

  return {
    level,
    rankTitle: getRankTitleForLevel(level),
    currentLevelXp,
    nextLevelXp,
    xpIntoLevel,
    xpNeededForLevel,
    levelProgressPct: level >= 99 ? 100 : levelProgressPct,
  };
}

function makeAchievement(params: {
  id: string;
  category: GamificationCategory;
  categoryLabel: string;
  title: string;
  description: string;
  rarity: AchievementRarity;
  xpReward: number;
  current: number;
  target: number;
  unitLabel: string;
}): GamificationAchievement {
  const safeCurrent = Math.max(0, Math.round(params.current));
  const safeTarget = Math.max(1, Math.round(params.target));
  const unlocked = safeCurrent >= safeTarget;
  const progressPct = unlocked ? 100 : Math.min(99, Math.max(0, Math.round((safeCurrent / safeTarget) * 100)));
  return {
    ...params,
    current: safeCurrent,
    target: safeTarget,
    progressPct,
    unlocked,
  };
}

function makeQuest(params: {
  id: string;
  period: 'daily' | 'weekly';
  category: GamificationCategory;
  title: string;
  description: string;
  xpReward: number;
  current: number;
  target: number;
  unitLabel: string;
  route: string;
}): GamificationQuest {
  const safeCurrent = Math.max(0, Math.round(params.current));
  const safeTarget = Math.max(1, Math.round(params.target));
  const completed = safeCurrent >= safeTarget;
  const progressPct = completed ? 100 : Math.min(99, Math.max(0, Math.round((safeCurrent / safeTarget) * 100)));
  return {
    ...params,
    current: safeCurrent,
    target: safeTarget,
    progressPct,
    completed,
  };
}

function clampPct(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value)));
}

export function computeGamificationSummary(input: GamificationComputeInput): GamificationSummary {
  const totalStudyMin = Math.floor(Math.max(0, input.totalStudySec) / 60);
  const totalStudyHours = Math.floor(Math.max(0, input.totalStudySec) / 3600);
  const todayStudyMin = Math.floor(Math.max(0, input.todayStudySec) / 60);
  const weekStudyMin = Math.floor(Math.max(0, input.weekStudySec) / 60);

  const streakTier = getStreakMultiplierForDays(input.streakDays);
  const streakBonusXp = Math.round(Math.max(0, input.streakDays) * 25 * streakTier.multiplier);

  // XP per module (deterministic from live DB metrics)
  const studyXp = totalStudyMin + streakBonusXp;
  const readingXp =
    Math.max(0, input.pagesReadTotal) * 2 +
    Math.max(0, input.highlightsCount) * 15 +
    Math.max(0, input.booksDoneCount) * 80;
  const essaysXp =
    Math.max(0, input.essaysGradedCount) * 75 +
    Math.max(0, input.essayRepertoireLinksCount) * 25 +
    (input.bestEssayNormalizedPct >= 80 ? 50 : 0);
  const bankSolved = Math.max(0, input.questionsBankSolvedCount ?? 0);
  const examsXp =
    Math.max(0, input.examsDoneCount) * 90 +
    Math.max(0, input.totalCorrectAnswers) * 2 +
    bankSolved * 3;
  const memoryXp =
    Math.max(0, input.repertoiresCount) * 25 +
    Math.max(0, input.repertoireReviewsCount) * 15 +
    Math.max(0, input.errorsReviewedCount) * 15;
  const disciplineXp =
    Math.max(0, input.tasksDoneCount) * 15 +
    Math.max(0, input.goalsCompletedCount) * 100 +
    Math.max(0, input.checkinsCount) * 15;

  const actionXp = studyXp + readingXp + essaysXp + examsXp + memoryXp + disciplineXp;

  // Quests (Daily + Weekly)
  const dailyStudyQuest = makeQuest({
    id: 'q_daily_study',
    period: 'daily',
    category: 'study',
    title: 'Bloco de Foco Diário',
    description: 'Acumule pelo menos 45 minutos líquidos de estudo hoje.',
    xpReward: 40,
    current: todayStudyMin,
    target: 45,
    unitLabel: 'min',
    route: '/timer',
  });

  const dailyReadingQuest = makeQuest({
    id: 'q_daily_reading',
    period: 'daily',
    category: 'reading',
    title: 'Ritmo de Leitura',
    description: 'Registre pelo menos 15 páginas lidas hoje.',
    xpReward: 35,
    current: input.todayPagesRead,
    target: 15,
    unitLabel: 'págs',
    route: '/leituras',
  });

  const todayDisciplineCount = input.todayTasksDoneCount + (input.todayHasCheckin ? 1 : 0);
  const dailyDisciplineQuest = makeQuest({
    id: 'q_daily_discipline',
    period: 'daily',
    category: 'discipline',
    title: 'Rotina & Mente Alinhada',
    description: 'Conclua 2 ações hoje (tarefas do To-Do ou check-in de sono/energia).',
    xpReward: 30,
    current: todayDisciplineCount,
    target: 2,
    unitLabel: 'ações',
    route: '/tarefas',
  });

  const weeklyConsistencyQuest = makeQuest({
    id: 'q_weekly_days',
    period: 'weekly',
    category: 'study',
    title: 'Semana Consistente',
    description: 'Estude em pelo menos 4 dias diferentes na semana atual.',
    xpReward: 90,
    current: input.weekActiveDays,
    target: 4,
    unitLabel: 'dias',
    route: '/estatisticas',
  });

  const weeklyEssayQuest = makeQuest({
    id: 'q_weekly_essay',
    period: 'weekly',
    category: 'essays',
    title: 'Produção Textual da Semana',
    description: 'Finalize e registre 1 redação nos últimos 7 dias.',
    xpReward: 110,
    current: input.weekEssaysCount,
    target: 1,
    unitLabel: 'redação',
    route: '/redacoes',
  });

  const weeklyMemoryQuest = makeQuest({
    id: 'q_weekly_memory',
    period: 'weekly',
    category: 'memory',
    title: 'Memória Espaçada Ativa',
    description: 'Revise 5 repertórios ou itens do Caderno de Erros nesta semana.',
    xpReward: 85,
    current: input.weekReviewsCount,
    target: 5,
    unitLabel: 'revisões',
    route: '/repertorios',
  });

  const weeklyExamQuest = makeQuest({
    id: 'q_weekly_exam',
    period: 'weekly',
    category: 'exams',
    title: 'Simulação de Prova',
    description: 'Conclua 1 simulado ou prova anterior na semana.',
    xpReward: 120,
    current: input.weekExamsCount,
    target: 1,
    unitLabel: 'prova',
    route: '/simulados',
  });

  const quests: GamificationQuest[] = [
    dailyStudyQuest,
    dailyReadingQuest,
    dailyDisciplineQuest,
    weeklyConsistencyQuest,
    weeklyEssayQuest,
    weeklyMemoryQuest,
    weeklyExamQuest,
  ];
  if (typeof input.todayQuestionsBankSolved === 'number') {
    quests.splice(
      3,
      0,
      makeQuest({
        id: 'q_daily_question_bank',
        period: 'daily',
        category: 'exams',
        title: 'Treino do Banco',
        description: 'Resolva pelo menos 5 questões transcritas do Banco de Questões hoje.',
        xpReward: 35,
        current: input.todayQuestionsBankSolved,
        target: 5,
        unitLabel: 'questões',
        route: '/ofensiva',
      })
    );
  }

  const questXp = quests.filter((q) => q.completed).reduce((acc, q) => acc + q.xpReward, 0);

  // Achievements (20 cross-module badges)
  const achievements: GamificationAchievement[] = [
    // Estudo
    makeAchievement({
      id: 'ach_study_1h',
      category: 'study',
      categoryLabel: 'Estudo',
      title: 'Primeira Hora Líquida',
      description: 'Complete sua primeira hora acumulada no Timer.',
      rarity: 'comum',
      xpReward: 50,
      current: totalStudyHours,
      target: 1,
      unitLabel: 'h',
    }),
    makeAchievement({
      id: 'ach_study_streak7',
      category: 'study',
      categoryLabel: 'Estudo',
      title: 'Sequência Imbatível',
      description: 'Mantenha 7 dias consecutivos de estudo validado.',
      rarity: 'raro',
      xpReward: 150,
      current: input.streakDays,
      target: 7,
      unitLabel: 'dias',
    }),
    makeAchievement({
      id: 'ach_study_subjects5',
      category: 'study',
      categoryLabel: 'Estudo',
      title: 'Mente Multidisciplinar',
      description: 'Acumule sessões em pelo menos 5 matérias diferentes.',
      rarity: 'comum',
      xpReward: 80,
      current: input.subjectsTrackedCount,
      target: 5,
      unitLabel: 'matérias',
    }),
    makeAchievement({
      id: 'ach_study_100h',
      category: 'study',
      categoryLabel: 'Estudo',
      title: 'Centenário do Foco',
      description: 'Atinja o marco de 100 horas acumuladas somando todas as matérias.',
      rarity: 'lendario',
      xpReward: 400,
      current: totalStudyHours,
      target: 100,
      unitLabel: 'h',
    }),

    // Leituras
    makeAchievement({
      id: 'ach_read_50p',
      category: 'reading',
      categoryLabel: 'Leituras',
      title: 'Primeiros Capítulos',
      description: 'Leia e registre 50 páginas na aba Leituras.',
      rarity: 'comum',
      xpReward: 60,
      current: input.pagesReadTotal,
      target: 50,
      unitLabel: 'págs',
    }),
    makeAchievement({
      id: 'ach_read_500p',
      category: 'reading',
      categoryLabel: 'Leituras',
      title: 'Leitor Voraz',
      description: 'Acumule 500 páginas lidas entre obras físicas e digitais.',
      rarity: 'epico',
      xpReward: 220,
      current: input.pagesReadTotal,
      target: 500,
      unitLabel: 'págs',
    }),
    makeAchievement({
      id: 'ach_read_highlights10',
      category: 'reading',
      categoryLabel: 'Leituras',
      title: 'Caçador de Citações',
      description: 'Salve 10 destaques ou fichamentos em seus livros.',
      rarity: 'raro',
      xpReward: 110,
      current: input.highlightsCount,
      target: 10,
      unitLabel: 'destaques',
    }),
    makeAchievement({
      id: 'ach_read_books1',
      category: 'reading',
      categoryLabel: 'Leituras',
      title: 'Obra Concluída',
      description: 'Conclua a leitura integral do seu primeiro livro.',
      rarity: 'comum',
      xpReward: 90,
      current: input.booksDoneCount,
      target: 1,
      unitLabel: 'livro',
    }),
    makeAchievement({
      id: 'ach_read_books5',
      category: 'reading',
      categoryLabel: 'Leituras',
      title: 'Estante Consagrada',
      description: 'Finalize 5 livros completos no seu acervo de leituras.',
      rarity: 'lendario',
      xpReward: 320,
      current: input.booksDoneCount,
      target: 5,
      unitLabel: 'livros',
    }),

    // Redações
    makeAchievement({
      id: 'ach_essay_first',
      category: 'essays',
      categoryLabel: 'Redações',
      title: 'Tese Defendida',
      description: 'Conclua e corrija sua primeira redação no sistema.',
      rarity: 'comum',
      xpReward: 75,
      current: input.essaysGradedCount,
      target: 1,
      unitLabel: 'redação',
    }),
    makeAchievement({
      id: 'ach_essay_repertoire3',
      category: 'essays',
      categoryLabel: 'Redações',
      title: 'Repertório na Prática',
      description: 'Vincule repertórios socioculturais em 3 redações diferentes.',
      rarity: 'raro',
      xpReward: 130,
      current: input.essaysWithRepertoireCount,
      target: 3,
      unitLabel: 'redações',
    }),
    makeAchievement({
      id: 'ach_essay_80pct',
      category: 'essays',
      categoryLabel: 'Redações',
      title: 'Desempenho 800+',
      description: 'Alcance pelo menos 80% da nota máxima em uma redação (800+ ENEM / 6,4+ UniRV / 19,2+ UFG / 40+ FUVEST).',
      rarity: 'epico',
      xpReward: 240,
      current: input.bestEssayNormalizedPct,
      target: 80,
      unitLabel: '%',
    }),
    makeAchievement({
      id: 'ach_essay_5',
      category: 'essays',
      categoryLabel: 'Redações',
      title: 'Caneta Afiada',
      description: 'Complete 5 redações corrigidas para mapear sua evolução por eixo.',
      rarity: 'raro',
      xpReward: 180,
      current: input.essaysGradedCount,
      target: 5,
      unitLabel: 'redações',
    }),

    // Provas & Simulados
    makeAchievement({
      id: 'ach_exam_first',
      category: 'exams',
      categoryLabel: 'Provas',
      title: 'Batismo de Prova',
      description: 'Conclua seu primeiro simulado ou prova anterior.',
      rarity: 'comum',
      xpReward: 80,
      current: input.examsDoneCount,
      target: 1,
      unitLabel: 'prova',
    }),
    makeAchievement({
      id: 'ach_exam_180q',
      category: 'exams',
      categoryLabel: 'Provas',
      title: 'Maratona 180 Questões',
      description: 'Acerte 180 questões acumuladas em simulados e provas anteriores.',
      rarity: 'epico',
      xpReward: 260,
      current: input.totalCorrectAnswers,
      target: 180,
      unitLabel: 'acertos',
    }),
    makeAchievement({
      id: 'ach_exam_75pct',
      category: 'exams',
      categoryLabel: 'Provas',
      title: 'Precisão Cirúrgica',
      description: 'Atinja 75% ou mais de acertos em um simulado ou prova.',
      rarity: 'epico',
      xpReward: 250,
      current: input.bestExamAccuracyPct,
      target: 75,
      unitLabel: '%',
    }),

    // Memória Ativa
    makeAchievement({
      id: 'ach_mem_rep10',
      category: 'memory',
      categoryLabel: 'Memória',
      title: 'Arquiteto de Repertórios',
      description: 'Cadastre 10 repertórios socioculturais organizados por eixo.',
      rarity: 'raro',
      xpReward: 140,
      current: input.repertoiresCount,
      target: 10,
      unitLabel: 'itens',
    }),
    makeAchievement({
      id: 'ach_mem_srs10',
      category: 'memory',
      categoryLabel: 'Memória',
      title: 'Mestre da Revisão Espaçada',
      description: 'Realize 10 revisões entre Repertórios SRS e Caderno de Erros.',
      rarity: 'raro',
      xpReward: 160,
      current: input.repertoireReviewsCount + input.errorsReviewedCount,
      target: 10,
      unitLabel: 'revisões',
    }),

    // Disciplina & Rotina
    makeAchievement({
      id: 'ach_disc_tasks25',
      category: 'discipline',
      categoryLabel: 'Disciplina',
      title: 'Executor Implacável',
      description: 'Conclua 25 tarefas no seu planejamento To-Do.',
      rarity: 'raro',
      xpReward: 140,
      current: input.tasksDoneCount,
      target: 25,
      unitLabel: 'tarefas',
    }),
    makeAchievement({
      id: 'ach_disc_checkins7',
      category: 'discipline',
      categoryLabel: 'Disciplina',
      title: 'Equilíbrio Sono & Energia',
      description: 'Registre 7 check-ins no módulo de Sono e Rendimento.',
      rarity: 'comum',
      xpReward: 100,
      current: input.checkinsCount,
      target: 7,
      unitLabel: 'check-ins',
    }),
  ];

  const achievementXp = achievements.filter((a) => a.unlocked).reduce((acc, a) => acc + a.xpReward, 0);
  const totalXp = actionXp + achievementXp + questXp;
  const levelInfo = computeLevelFromXp(totalXp);

  // Today / Week live action XP
  const todayXp =
    todayStudyMin +
    Math.max(0, input.todayPagesRead) * 2 +
    Math.max(0, input.todayTasksDoneCount) * 15 +
    Math.max(0, input.todayQuestionsBankSolved ?? 0) * 3 +
    (input.todayHasCheckin ? 15 : 0);

  const weekXp =
    weekStudyMin +
    Math.max(0, input.weekPagesRead) * 2 +
    Math.max(0, input.weekEssaysCount) * 75 +
    Math.max(0, input.weekExamsCount) * 90 +
    Math.max(0, input.weekReviewsCount) * 15;

  // 6-Axis Mastery Radar (0-100)
  const pillars: GamificationPillar[] = [
    {
      category: 'study',
      label: 'Foco & Carga',
      route: '/timer',
      xpEarned: studyXp,
      masteryScore: clampPct((totalStudyHours / 50) * 70 + Math.min(30, input.streakDays * 4)),
      highlightMetric: `${totalStudyHours}h · ${input.streakDays}d streak`,
    },
    {
      category: 'reading',
      label: 'Leituras',
      route: '/leituras',
      xpEarned: readingXp,
      masteryScore: clampPct(
        Math.min(55, (input.pagesReadTotal / 400) * 55) +
          Math.min(25, input.booksDoneCount * 8) +
          Math.min(20, input.highlightsCount * 2)
      ),
      highlightMetric: `${input.pagesReadTotal} págs · ${input.booksDoneCount} concl.`,
    },
    {
      category: 'essays',
      label: 'Redação',
      route: '/redacoes',
      xpEarned: essaysXp,
      masteryScore: clampPct(
        Math.min(50, input.essaysGradedCount * 8) +
          Math.min(30, (input.bestEssayNormalizedPct / 100) * 30) +
          Math.min(20, input.essaysWithRepertoireCount * 5)
      ),
      highlightMetric: `${input.essaysGradedCount} red. · ${input.bestEssayNormalizedPct}% máx`,
    },
    {
      category: 'exams',
      label: 'Provas',
      route: '/simulados',
      xpEarned: examsXp,
      masteryScore: clampPct(
        Math.min(55, input.examsDoneCount * 11) +
          Math.min(45, ((input.avgExamAccuracyPct ?? 0) / 100) * 45)
      ),
      highlightMetric: `${input.examsDoneCount} provas · ${input.totalCorrectAnswers} acertos`,
    },
    {
      category: 'memory',
      label: 'Memória SRS',
      route: '/repertorios',
      xpEarned: memoryXp,
      masteryScore: clampPct(
        Math.min(45, input.repertoiresCount * 3) +
          Math.min(35, input.repertoireReviewsCount * 2.5) +
          Math.min(20, input.errorsReviewedCount * 2)
      ),
      highlightMetric: `${input.repertoiresCount} repert. · ${input.repertoireReviewsCount + input.errorsReviewedCount} rev.`,
    },
    {
      category: 'discipline',
      label: 'Disciplina',
      route: '/tarefas',
      xpEarned: disciplineXp,
      masteryScore: clampPct(
        Math.min(40, input.tasksDoneCount * 1.5) +
          Math.min(30, (input.goalsAvgPct / 100) * 30) +
          Math.min(30, input.checkinsCount * 3)
      ),
      highlightMetric: `${input.tasksDoneCount} tarefas · ${input.checkinsCount} check-ins`,
    },
  ];

  const dailyQuests = quests.filter((q) => q.period === 'daily');
  const weeklyQuests = quests.filter((q) => q.period === 'weekly');

  return {
    totalXp,
    actionXp,
    achievementXp,
    questXp,
    todayXp,
    weekXp,
    ...levelInfo,
    unlockedAchievementsCount: achievements.filter((a) => a.unlocked).length,
    totalAchievementsCount: achievements.length,
    completedDailyQuestsCount: dailyQuests.filter((q) => q.completed).length,
    totalDailyQuestsCount: dailyQuests.length,
    completedWeeklyQuestsCount: weeklyQuests.filter((q) => q.completed).length,
    totalWeeklyQuestsCount: weeklyQuests.length,
    streakDays: Math.max(0, input.streakDays),
    streakMultiplier: streakTier.multiplier,
    streakTierLabel: streakTier.label,
    streakBonusXp,
    readingStreakDays: Math.max(0, input.readingStreakDays),
    pillars,
    achievements,
    quests,
  };
}
