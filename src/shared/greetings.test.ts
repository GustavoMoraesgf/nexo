import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FRASES,
  MIN_INTERVAL_MIN,
  PESOS_CATEGORIAS,
  PROBABILIDADE_SAUDACAO_HORARIO,
  categoriasElegiveis,
  diasEntre,
  embaralhar,
  escolherCategoria,
  formatarPlaceholders,
  periodo,
  plural,
  proximaFrase,
  saudacao,
  type GreetingInputContext,
  type StorageLike,
} from './greetings.ts';

function createMemoryStorage(): StorageLike & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (k) => (map.has(k) ? map.get(k)! : null),
    setItem: (k, v) => {
      map.set(k, v);
    },
  };
}

function makeRichContext(overrides: Partial<GreetingInputContext> = {}): GreetingInputContext {
  return {
    studentName: 'Gustavo',
    todayIso: '2026-11-28',
    ddays: [
      { id: 1, title: 'ENEM Dia 1', date: '2026-12-05', color: '#FF7A1F', pinned: 1, archived: 0, deleted_at: null, created_at: 1, updated_at: 1 },
    ],
    milestoneSummary: {
      totalStudySec: 12 * 3600,
      totalStudyHours: 12,
      subjectsTrackedCount: 4,
      recentDailyAvgSec: 3600,
      unlockedCount: 2,
      totalCount: 10,
      unlockedIds: ['ms_1h', 'ms_5h'],
      newlyUnlockedIds: [],
      equippedMilestoneId: 'ms_5h',
      highestUnlocked: {
        id: 'ms_5h',
        order: 2,
        hoursThreshold: 5,
        secondsThreshold: 5 * 3600,
        title: 'Ritmo Constante',
        badgeName: 'Compasso Âmbar',
        description: '',
        tier: 'ambar',
        colorHex: '#F59E0B',
        accentSoftRgba: '',
        unlockTitle: '',
        unlockDescription: '',
        unlockKey: 'frame_amber',
        unlocked: true,
        equipped: true,
        progressPct: 100,
        remainingSec: 0,
      },
      equippedMilestone: null,
      nextMilestone: {
        id: 'ms_15h',
        order: 3,
        hoursThreshold: 15,
        secondsThreshold: 15 * 3600,
        title: 'Foco de Aço',
        badgeName: 'Prisma Cobalto',
        description: '',
        tier: 'cobalto',
        colorHex: '#3B82F6',
        accentSoftRgba: '',
        unlockTitle: '',
        unlockDescription: '',
        unlockKey: 'timer_prism_cobalt',
        unlocked: false,
        equipped: false,
        progressPct: 80,
        remainingSec: 3 * 3600,
      },
      progressToNextPct: 80,
      remainingSecToNext: 3 * 3600,
      estimatedDaysToNext: 3,
      milestones: [],
      subjectContributions: [],
    },
    gamification: {
      totalXp: 420,
      actionXp: 300,
      achievementXp: 80,
      questXp: 40,
      todayXp: 50,
      weekXp: 180,
      level: 3,
      rankTitle: 'Explorador Curioso',
      currentLevelXp: 345,
      nextLevelXp: 585,
      xpIntoLevel: 210,
      xpNeededForLevel: 240,
      levelProgressPct: 88,
      unlockedAchievementsCount: 4,
      totalAchievementsCount: 20,
      completedDailyQuestsCount: 1,
      totalDailyQuestsCount: 3,
      completedWeeklyQuestsCount: 0,
      totalWeeklyQuestsCount: 4,
      streakDays: 5,
      streakMultiplier: 1.3,
      streakTierLabel: 'Ritmo Firme',
      streakBonusXp: 163,
      readingStreakDays: 4,
      pillars: [],
      achievements: [
        {
          id: 'ach1',
          category: 'study',
          categoryLabel: 'Estudo',
          title: 'Maratona 20h',
          description: '',
          rarity: 'raro',
          xpReward: 50,
          current: 16,
          target: 20,
          unitLabel: 'h',
          progressPct: 80,
          unlocked: false,
        },
      ],
      quests: [
        {
          id: 'q1',
          period: 'daily',
          category: 'study',
          title: 'Bloco de Foco Diário',
          description: '',
          xpReward: 40,
          current: 35,
          target: 45,
          unitLabel: 'min',
          progressPct: 78,
          completed: false,
          route: '/timer',
        },
        {
          id: 'q2',
          period: 'weekly',
          category: 'study',
          title: 'Semana Consistente',
          description: '',
          xpReward: 90,
          current: 3,
          target: 4,
          unitLabel: 'dias',
          progressPct: 75,
          completed: false,
          route: '/estatisticas',
        },
      ],
    },
    studyStreak: {
      currentStreak: 5,
      bestStreak: 8,
      minStreakMinutes: 15,
      todayStudySec: 1200,
      todayStudyMinutes: 20,
      todayQualified: true,
      todayIsDayOff: false,
      remainingMinutesToday: 0,
      streakAtRisk: false,
      currentTier: {
        id: 'steady',
        minDays: 3,
        multiplier: 1.3,
        multiplierLabel: '1,30x',
        label: 'Ritmo Firme',
        studiconEffectName: 'Órbita Cinética',
        studiconBoostLevel: 2,
        colorHex: '#FF7A1F',
        description: '',
      },
      nextTier: {
        id: 'flame',
        minDays: 7,
        multiplier: 1.5,
        multiplierLabel: '1,50x',
        label: 'Chama Viva',
        studiconEffectName: 'Chamas Orbitais',
        studiconBoostLevel: 3,
        colorHex: '#FB7185',
        description: '',
      },
      daysToNextTier: 2,
      progressToNextTierPct: 50,
      tiers: [],
      recentDays: [],
      activeDaysLast14: 6,
    },
    greetingContext: {
      todayStudyMinutes: 20,
      streakAtRisk: false,
      remainingMinutesToday: 0,
      nextTierLabel: 'Chama Viva',
      daysToNextTier: 2,
      essaysAvgFormatted: '880',
      essaysGradedCount: 4,
      weakestCompetency: { code: 'C3', avg: 140 },
      strongestCompetency: { code: 'C4', avg: 180 },
      examsAvgPct: 74,
      lastExam: { correct: 34, total: 45 },
      peakHour: 19,
    },
    todayTasks: [
      { done: 1 },
      { done: 0 },
      { done: 0 },
      { done: 0 },
    ],
    kpis: {
      week_sec: 12 * 3600,
      weekly_goal_hours: 30,
      tasks_done: 1,
      tasks_total: 4,
    },
    errorStats: { total: 10, dueToday: 3 },
    repertoireSummary: { total: 8, dueToday: 2 },
    readingSummary: {
      pagesToday: 12,
      streak: 4,
      activeBooks: [{ title: 'Vidas Secas', current_page: 64, total_pages: 176 }],
    },
    consistencyStats: { currentStreak: 5, bestStreak: 8 },
    ...overrides,
  };
}

test('MIN_INTERVAL_MIN defaults to 30 as specified', () => {
  assert.equal(MIN_INTERVAL_MIN, 30);
});

test('periodo maps all 24 hours to the 5 exact segments', () => {
  assert.equal(periodo(0), 'madrugada');
  assert.equal(periodo(4), 'madrugada');
  assert.equal(periodo(5), 'manha');
  assert.equal(periodo(11), 'manha');
  assert.equal(periodo(12), 'tarde');
  assert.equal(periodo(16), 'tarde');
  assert.equal(periodo(17), 'fimTarde');
  assert.equal(periodo(18), 'fimTarde');
  assert.equal(periodo(19), 'noite');
  assert.equal(periodo(23), 'noite');
});

test('embaralhar performs Fisher-Yates without mutating input array', () => {
  const original = ['a', 'b', 'c', 'd', 'e'];
  const result = embaralhar(original, () => 0.3);
  assert.deepEqual(original, ['a', 'b', 'c', 'd', 'e']);
  assert.deepEqual([...result].sort(), [...original].sort());
});

test('diasEntre zeroes hours and handles YYYY-MM-DD cleanly', () => {
  const dt = new Date(2026, 10, 28, 23, 50, 0);
  assert.equal(diasEntre(dt, '2026-11-28'), 0);
  assert.equal(diasEntre(dt, '2026-11-29'), 1);
  assert.equal(diasEntre('2026-11-25', '2026-11-28'), 3);
  assert.equal(diasEntre(dt, '2026-11-26'), -2);
});

test('plural handles singular and plural counts accurately', () => {
  assert.equal(plural(1, 'dia', 'dias'), 'dia');
  assert.equal(plural(-1, 'dia', 'dias'), 'dia');
  assert.equal(plural(0, 'dia', 'dias'), 'dias');
  assert.equal(plural(2, 'dia', 'dias'), 'dias');
  assert.equal(plural(1, 'tarefa', 'tarefas'), 'tarefa');
  assert.equal(plural(5, 'tarefa', 'tarefas'), 'tarefas');
});

test('proximaFrase never repeats within a cycle, avoids repeating last phrase on reshuffle, and syncs code changes', () => {
  const storage = createMemoryStorage();
  const lista = ['F1', 'F2', 'F3', 'F4', 'F5', 'F6'];

  const firstCycle: string[] = [];
  for (let i = 0; i < lista.length; i++) {
    firstCycle.push(proximaFrase('manha', lista, storage, () => 0.4));
  }
  assert.equal(new Set(firstCycle).size, lista.length);
  assert.equal(storage.map.get('eh_greeting_queue_manha'), '[]');

  const lastOfCycle1 = firstCycle[firstCycle.length - 1];
  const firstOfCycle2 = proximaFrase('manha', lista, storage, () => 0.4);
  assert.notEqual(firstOfCycle2, lastOfCycle1);

  const currentQueueBeforeSync = JSON.parse(storage.map.get('eh_greeting_queue_manha')!) as string[];
  const removedPhrase = currentQueueBeforeSync[0];
  const editedLista = lista.filter((item) => item !== removedPhrase).concat(['F_NOVA']);

  const drawnAfterSync: string[] = [firstOfCycle2];
  for (let i = 0; i < editedLista.length + 1; i++) {
    drawnAfterSync.push(proximaFrase('manha', editedLista, storage, () => 0.5));
  }
  assert.equal(drawnAfterSync.includes(removedPhrase), false);
  assert.equal(drawnAfterSync.includes('F_NOVA'), true);
});

test('formatarPlaceholders strips empty or Estudante ENEM name cleanly and handles unit singular/plural', () => {
  const ctxAnon = makeRichContext({ studentName: 'Estudante ENEM' });
  assert.equal(formatarPlaceholders('Bom dia, {nome}. Tudo pronto?', ctxAnon), 'Bom dia. Tudo pronto?');

  const ctxEmpty = makeRichContext({ studentName: '   ' });
  assert.equal(formatarPlaceholders('{nome}, já passou da meia-noite', ctxEmpty), 'Já passou da meia-noite');

  const ctxColon = makeRichContext({ studentName: '' });
  assert.equal(
    formatarPlaceholders('Meta semanal batida, {nome}: {horasSemana} estudadas', ctxColon),
    'Meta semanal batida: 12 h estudadas'
  );

  const ctxBlank = makeRichContext({ studentName: '' });
  assert.equal(formatarPlaceholders('Oi, {nome}', ctxBlank), 'Oi');
  assert.equal(formatarPlaceholders('{nome}, pronto para começar?', ctxBlank), 'Pronto para começar?');

  const ctxNamed = makeRichContext({ studentName: 'Clara' });
  assert.equal(formatarPlaceholders('Bom dia, {nome}', ctxNamed), 'Bom dia, Clara');

  const missingData = makeRichContext({ greetingContext: null });
  assert.equal(formatarPlaceholders('Sua média nos simulados é {mediaSimulados}, {nome}', missingData), null);

  const oneTask = formatarPlaceholders(
    FRASES.tarefasHoje[0],
    makeRichContext({ todayTasks: [{ done: 1 }, { done: 1 }, { done: 0 }] })
  );
  assert.equal(oneTask, 'Você tem 1 tarefa para hoje, Gustavo');
});

test('escolherCategoria respects exact Passo A priority and ignores non-pinned/past D-days', () => {
  const storage = createMemoryStorage();
  const noite = new Date(2026, 10, 28, 20, 0, 0);

  const ctxHoje = makeRichContext({
    ddays: [
      { id: 1, title: 'Não Fixado', date: '2026-11-28', color: '#fff', pinned: 0, archived: 0, deleted_at: null, created_at: 1, updated_at: 1 },
      { id: 2, title: 'ENEM', date: '2026-11-28', color: '#fff', pinned: 1, archived: 0, deleted_at: null, created_at: 1, updated_at: 1 },
    ],
  });
  assert.equal(escolherCategoria(ctxHoje, noite, () => 0.5, storage), 'ddayHoje');

  const ctxAmanha = makeRichContext({
    ddays: [
      { id: 2, title: 'ENEM', date: '2026-11-29', color: '#fff', pinned: 1, archived: 0, deleted_at: null, created_at: 1, updated_at: 1 },
    ],
  });
  assert.equal(escolherCategoria(ctxAmanha, noite, () => 0.5, storage), 'ddayAmanha');

  const ctxMarco = makeRichContext({
    ddays: [],
    milestoneSummary: {
      ...makeRichContext().milestoneSummary!,
      newlyUnlockedIds: ['ms_15h'],
      milestones: [
        {
          id: 'ms_15h',
          order: 3,
          hoursThreshold: 15,
          secondsThreshold: 54000,
          title: 'Foco de Aço',
          badgeName: 'Prisma Cobalto',
          description: '',
          tier: 'cobalto',
          colorHex: '#3B82F6',
          accentSoftRgba: '',
          unlockTitle: '',
          unlockDescription: '',
          unlockKey: '',
          unlocked: true,
          equipped: false,
          progressPct: 100,
          remainingSec: 0,
        },
      ],
    },
  });
  const msgMarco = saudacao(ctxMarco, { agora: noite, storage, minIntervalMin: 0 });
  assert.ok(msgMarco.includes('Foco de Aço'));
  assert.notEqual(escolherCategoria(ctxMarco, noite, () => 0.5, storage), 'marcoNovo');

  const ctxRisco = makeRichContext({
    ddays: [],
    greetingContext: { ...makeRichContext().greetingContext!, streakAtRisk: true, remainingMinutesToday: 12 },
  });
  const eligRisco17 = categoriasElegiveis(ctxRisco, new Date(2026, 10, 28, 17, 0, 0), storage);
  const eligRisco16 = categoriasElegiveis(ctxRisco, new Date(2026, 10, 28, 16, 0, 0), storage);
  assert.equal(eligRisco17.some((c) => c.categoria === 'streakRisco'), true);
  assert.equal(eligRisco16.some((c) => c.categoria === 'streakRisco'), false);
  // Even with streak at risk after 17h, standard salutation stays prioritized most of the time
  assert.equal(escolherCategoria(ctxRisco, new Date(2026, 10, 28, 17, 0, 0), () => 0.5, storage), 'horario');

  const storageVisit = createMemoryStorage();
  storageVisit.setItem('eh_greeting_lastVisit', '2026-11-24');
  const ctxSumido = makeRichContext({ ddays: [] });
  assert.equal(escolherCategoria(ctxSumido, noite, () => 0.5, storageVisit), 'sumido');
  const sumidoOut = saudacao(ctxSumido, { agora: noite, storage: storageVisit, minIntervalMin: 0 });
  assert.ok(sumidoOut.length > 0);
  assert.equal(storageVisit.getItem('eh_greeting_lastVisit'), '2026-11-28');
  assert.notEqual(escolherCategoria(ctxSumido, noite, () => 0.5, storageVisit), 'sumido');
});

test('saudacao caches for MIN_INTERVAL_MIN = 30 without consuming queue and prioritizes horario while keeping personalized rare', () => {
  const storage = createMemoryStorage();
  const agora = new Date(2026, 10, 28, 9, 0, 0);
  const ctx = makeRichContext();

  const first = saudacao(ctx, { agora, storage, random: () => 0.01 });
  const queueSnapshot = new Map(storage.map);

  const second = saudacao(ctx, {
    agora: new Date(agora.getTime() + 10 * 60_000),
    storage,
    random: () => 0.5,
  });
  assert.equal(second, first);
  assert.equal(storage.map.get('eh_greeting_queue_manha'), queueSnapshot.get('eh_greeting_queue_manha'));

  // After 30 minutes cache expires cleanly and picks a new salutation phrase
  const third = saudacao(ctx, {
    agora: new Date(agora.getTime() + 31 * 60_000),
    storage,
    random: () => 0.01,
  });
  assert.notEqual(third, first);

  // Salutations remain prioritized even consecutively, while non-horario avoids consecutive duplicate category
  const freshStorage = createMemoryStorage();
  const cat1 = escolherCategoria(ctx, agora, () => 0.01, freshStorage);
  assert.equal(cat1, 'horario');
  freshStorage.setItem('eh_greeting_lastCategory', 'horario');
  const cat2 = escolherCategoria(ctx, agora, () => 0.5, freshStorage);
  assert.equal(cat2, 'horario');

  // Rare branch (>= PROBABILIDADE_SAUDACAO_HORARIO) selects non-horario and avoids consecutive duplicate
  const rareCat1 = escolherCategoria(ctx, agora, () => 0.9, freshStorage);
  assert.notEqual(rareCat1, 'horario');
  freshStorage.setItem('eh_greeting_lastCategory', rareCat1);
  const rareCat2 = escolherCategoria(ctx, agora, () => 0.9, freshStorage);
  assert.notEqual(rareCat2, 'horario');
  assert.notEqual(rareCat2, rareCat1);

  // Uniform distribution over [0, 1) hits horario at ~85%
  let horarioHits = 0;
  for (let i = 0; i < 100; i++) {
    const r = (i + 0.5) / 100;
    if (escolherCategoria(ctx, agora, () => r, freshStorage) === 'horario') {
      horarioHits += 1;
    }
  }
  assert.equal(horarioHits, 85);
});

test('all 33 weighted categories exist with salutation priority and every phrase in FRASES resolves cleanly without emojis', () => {
  assert.equal(PROBABILIDADE_SAUDACAO_HORARIO, 0.85);
  assert.equal(Object.keys(PESOS_CATEGORIAS).length, 33);
  assert.equal(PESOS_CATEGORIAS.horario, 85);
  assert.equal(PESOS_CATEGORIAS.ddayProximo, 12);
  assert.equal(PESOS_CATEGORIAS.horarioPico, 3);

  const ctxFull = makeRichContext({
    milestoneSummary: {
      ...makeRichContext().milestoneSummary!,
      newlyUnlockedIds: ['ms_5h'],
      milestones: [
        {
          id: 'ms_5h',
          order: 2,
          hoursThreshold: 5,
          secondsThreshold: 18000,
          title: 'Ritmo Constante',
          badgeName: 'Compasso Âmbar',
          description: '',
          tier: 'ambar',
          colorHex: '#F59E0B',
          accentSoftRgba: '',
          unlockTitle: '',
          unlockDescription: '',
          unlockKey: '',
          unlocked: true,
          equipped: true,
          progressPct: 100,
          remainingSec: 0,
        },
      ],
    },
    directValues: {
      minFalta: '10 minutos',
      min: '20 minutos',
      dias: '5 dias',
      evento: 'Simulado',
      diasEvento: '2 dias',
      marcoNovo: 'Ritmo Constante',
    },
  });

  const elig = categoriasElegiveis(ctxFull, new Date(2026, 10, 28, 10, 0, 0), createMemoryStorage());
  assert.ok(elig.length >= 25);

  const emojiRegex = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;
  for (const [key, templates] of Object.entries(FRASES)) {
    assert.ok(templates.length >= 2, `Category ${key} should have at least 2 phrases`);
    assert.equal(new Set(templates).size, templates.length, `Duplicate phrase in ${key}`);

    const hint = (key === 'madrugada' || key === 'manha' || key === 'tarde' || key === 'fimTarde' || key === 'noite'
      ? 'horario'
      : key === 'domingo' || key === 'segunda' || key === 'terca' || key === 'quarta' || key === 'quinta' || key === 'sexta' || key === 'sabado'
        ? 'diaSemana'
        : key) as Parameters<typeof formatarPlaceholders>[2];

    for (const tpl of templates) {
      assert.equal(emojiRegex.test(tpl), false, `Emoji found in ${key}: ${tpl}`);
      assert.equal(tpl.includes('{nome}'), true, `Missing {nome} in ${key}: ${tpl}`);
      const rendered = formatarPlaceholders(tpl, ctxFull, hint);
      assert.ok(rendered && rendered.length > 0, `Failed to format ${key}: ${tpl}`);
      assert.equal(/\{[^}]+\}/.test(rendered), false, `Unreplaced placeholder in ${key}: ${rendered}`);

      const renderedAnon = formatarPlaceholders(tpl, { ...ctxFull, studentName: 'Estudante ENEM' }, hint);
      assert.ok(renderedAnon && renderedAnon.length > 0, `Failed anon format ${key}: ${tpl}`);
      assert.equal(renderedAnon.includes('  '), false, `Double space in: ${renderedAnon}`);
      assert.equal(/^[,.\s!?—-]/.test(renderedAnon), false, `Leading punctuation in: ${renderedAnon}`);
    }
  }
});

test('Brazilian holidays, once-per-user New Year 2027 (Jan 1-15), ENEM (Jan 18), and SiSU (Jan 19) work cleanly', () => {
  const storage = createMemoryStorage();

  // User 1 visits for the first time on Jan 8, 2027 -> still gets Happy New Year 2027
  const nyUser1First = saudacao(
    { userId: 1, studentName: 'Gustavo', todayIso: '2027-01-08' },
    { agora: new Date(2027, 0, 8, 9, 0, 0), storage, minIntervalMin: 0 }
  );
  assert.match(nyUser1First, /Feliz (Ano Novo|2027)/i);
  assert.match(nyUser1First, /Gustavo/);

  // User 1 visits again later the same day -> no longer shows New Year
  const nyUser1Second = saudacao(
    { userId: 1, studentName: 'Gustavo', todayIso: '2027-01-08' },
    { agora: new Date(2027, 0, 8, 10, 0, 0), storage, minIntervalMin: 0 }
  );
  assert.doesNotMatch(nyUser1Second, /Feliz (Ano Novo|2027)/i);

  // User 2 visits for the first time on Jan 13, 2027 -> still sees New Year 2027 once
  const nyUser2First = saudacao(
    { userId: 2, studentName: 'Ana', todayIso: '2027-01-13' },
    { agora: new Date(2027, 0, 13, 14, 0, 0), storage, minIntervalMin: 0 }
  );
  assert.match(nyUser2First, /Feliz (Ano Novo|2027)/i);
  assert.match(nyUser2First, /Ana/);

  // After Jan 15 (e.g. Jan 16) -> normal greeting even for a brand new user
  const jan16 = saudacao(
    { userId: 3, studentName: 'Lucas', todayIso: '2027-01-16' },
    { agora: new Date(2027, 0, 16, 10, 0, 0), storage, minIntervalMin: 0 }
  );
  assert.doesNotMatch(jan16, /Feliz (Ano Novo|2027)/i);

  // Jan 18 -> ENEM results day
  const enemDay = saudacao(
    { userId: 1, studentName: 'Gustavo', todayIso: '2027-01-18' },
    { agora: new Date(2027, 0, 18, 9, 0, 0), storage, minIntervalMin: 0 }
  );
  assert.match(enemDay, /ENEM/i);

  // Jan 19 -> SiSU partials / enrollment day
  const sisuDay = saudacao(
    { userId: 1, studentName: 'Gustavo', todayIso: '2027-01-19' },
    { agora: new Date(2027, 0, 19, 9, 0, 0), storage, minIntervalMin: 0 }
  );
  assert.match(sisuDay, /SiSU/i);

  // Fixed & movable holidays
  const christmas = saudacao(
    { userId: 1, studentName: 'Gustavo', todayIso: '2026-12-25' },
    { agora: new Date(2026, 11, 25, 10, 0, 0), storage, minIntervalMin: 0 }
  );
  assert.match(christmas, /Natal/i);

  const halloween = saudacao(
    { userId: 1, studentName: 'Gustavo', todayIso: '2026-10-31' },
    { agora: new Date(2026, 9, 31, 20, 0, 0), storage, minIntervalMin: 0 }
  );
  assert.match(halloween, /Halloween/i);

  // Easter 2027 falls on March 28, 2027
  const easter2027 = saudacao(
    { userId: 1, studentName: 'Gustavo', todayIso: '2027-03-28' },
    { agora: new Date(2027, 2, 28, 10, 0, 0), storage, minIntervalMin: 0 }
  );
  assert.match(easter2027, /Páscoa/i);
});

