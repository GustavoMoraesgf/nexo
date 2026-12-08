import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeStudyDay,
  splitSessionAcrossRollover,
  sessionsOverlap,
  computeEssayScore,
  computeExamAverages,
  getEnemDefaultDayComposition,
  taskOccursOnDate,
  getHeatmapLevel,
  applyGabaritoAction,
  summarizeGabarito,
  computeEffectiveQuestions,
  extractGabaritoWrongQuestions,
  getExamBlockQuestionStart,
  generateAccentCssVars,
  generateGlassCssVars,
  MAX_QUICK_DOCK_ITEMS,
  normalizeQuickDock,
  normalizeDashboardWidgets,
  computePomodoroPhase,
  computeEnemYearAccuracy,
  getEnemAccuracyLevel,
  ALL_APP_ROUTES_META,
  DEFAULT_QUICK_DOCK,
  STUDICON_LEVELS,
  TIMER_GRACE_PERIOD_MS,
  getStudiconForSeconds,
  computeUniRvEssayScore,
  computeUfgEssayScore,
  buildUniRvExamBlocks,
  buildUfgExamBlocks,
  getExamBlockMeta,
  formatEssayScore,
  getEssayNormalizedPercent,
} from './rules.ts';

test('computeStudyDay respects 05:00 rollover hour', () => {
  const beforeRollover = new Date(2026, 10, 3, 4, 30, 0).getTime(); // 04:30 on Nov 3
  const afterRollover = new Date(2026, 10, 3, 5, 10, 0).getTime(); // 05:10 on Nov 3
  assert.equal(computeStudyDay(beforeRollover, 5), '2026-11-02');
  assert.equal(computeStudyDay(afterRollover, 5), '2026-11-03');
});

test('splitSessionAcrossRollover splits sessions crossing 05:00 into two study days', () => {
  const start = new Date(2026, 10, 3, 4, 30, 0).getTime();
  const end = new Date(2026, 10, 3, 5, 30, 0).getTime();
  const segments = splitSessionAcrossRollover(start, end, 5, 0);
  assert.equal(segments.length, 2);
  assert.equal(segments[0].studyDay, '2026-11-02');
  assert.equal(segments[0].durationSec, 1800);
  assert.equal(segments[1].studyDay, '2026-11-03');
  assert.equal(segments[1].durationSec, 1800);
});

test('splitSessionAcrossRollover discards sessions shorter than 5 seconds', () => {
  const start = new Date(2026, 10, 3, 10, 0, 0).getTime();
  const end = start + 4000;
  assert.deepEqual(splitSessionAcrossRollover(start, end, 5, 0), []);
});

test('sessionsOverlap detects overlapping intervals cleanly', () => {
  assert.equal(sessionsOverlap(100, 200, 150, 250), true);
  assert.equal(sessionsOverlap(100, 200, 200, 300), false);
  assert.equal(sessionsOverlap(100, 300, 150, 200), true);
});

test('computeEssayScore calculates live sum, partial state, and zeroed state', () => {
  const full = computeEssayScore({ c1: 160, c2: 200, c3: 160, c4: 160, c5: 120 });
  assert.equal(full.total, 800);
  assert.equal(full.isComplete, true);
  assert.equal(full.filledCount, 5);

  const partial = computeEssayScore({ c1: 160, c2: 200, c3: 120, c4: null, c5: null });
  assert.equal(partial.total, 480);
  assert.equal(partial.isComplete, false);
  assert.equal(partial.label, '3 de 5 preenchidas · parcial 480');

  const zeroed = computeEssayScore({ c1: 120, status: 'zero' });
  assert.equal(zeroed.total, 0);
  assert.equal(zeroed.isComplete, true);
});

test('computeExamAverages handles partial (Day 1 only) and complete (4 areas + essay) ENEM exams', () => {
  const partialRes = computeExamAverages([{ tri_score: 680.5 }, { tri_score: 719.5 }], 880);
  assert.equal(partialRes.partial, true);
  assert.equal(partialRes.mediaSemRedacao, 700);
  assert.equal(partialRes.mediaComRedacao, 760);

  const fullRes = computeExamAverages(
    [{ tri_score: 680 }, { tri_score: 720 }, { tri_score: 700 }, { tri_score: 800 }],
    900
  );
  assert.equal(fullRes.partial, false);
  assert.equal(fullRes.mediaSemRedacao, 725);
  assert.equal(fullRes.mediaComRedacao, 760);
});

test('getEnemDefaultDayComposition handles 2017+ vs pre-2017 editions', () => {
  const modern = getEnemDefaultDayComposition(2024);
  assert.deepEqual(modern.day1, ['LC', 'CH']);
  assert.equal(modern.essayDay, 1);

  const legacy = getEnemDefaultDayComposition(2015);
  assert.deepEqual(legacy.day2, ['LC', 'MT']);
  assert.equal(legacy.essayDay, 2);
});

test('taskOccursOnDate evaluates weekly, weekdays, monthly, and end dates', () => {
  assert.equal(taskOccursOnDate('2026-11-02', { type: 'weekly' }, '2026-11-09'), true);
  assert.equal(taskOccursOnDate('2026-11-02', { type: 'weekly' }, '2026-11-10'), false);
  assert.equal(taskOccursOnDate('2026-11-02', { type: 'weekdays', weekdays: [1, 3, 5] }, '2026-11-04'), true);
  assert.equal(taskOccursOnDate('2026-11-02', { type: 'weekdays', weekdays: [1, 3, 5] }, '2026-11-05'), false);
  assert.equal(taskOccursOnDate('2026-11-02', { type: 'daily', endDate: '2026-11-05' }, '2026-11-06'), false);
});

test('getHeatmapLevel matches 0+, 4+, 7+, 10+, 12+ thresholds', () => {
  assert.equal(getHeatmapLevel(0), 0);
  assert.equal(getHeatmapLevel(1800), 1);
  assert.equal(getHeatmapLevel(4 * 3600), 2);
  assert.equal(getHeatmapLevel(7 * 3600), 3);
  assert.equal(getHeatmapLevel(10 * 3600), 4);
  assert.equal(getHeatmapLevel(12 * 3600), 5);
});

test('applyGabaritoAction and summarizeGabarito handle 1-click wrong, 2-click correct, annulled questions (45->43, 90->88, 180->178), and wrong extraction', () => {
  let map = applyGabaritoAction({}, 1, 'C', 'double');
  assert.deepEqual(map['1'], { choice: 'C', status: 'correct' });

  map = applyGabaritoAction(map, 2, 'A', 'single');
  assert.deepEqual(map['2'], { choice: 'A', status: 'wrong' });

  // Clicking the same wrong choice again clears it
  map = applyGabaritoAction(map, 2, 'A', 'single');
  assert.equal(map['2'], undefined);

  // Mark Q136 and Q137 as annulled in Matemática (Q136..180)
  map = applyGabaritoAction(map, 136, null, 'annul');
  map = applyGabaritoAction(map, 137, null, 'annul');
  map = applyGabaritoAction(map, 138, 'B', 'double');
  map = applyGabaritoAction(map, 139, 'E', 'single');
  assert.deepEqual(map['136'], { status: 'annulled' });

  const matSummary = summarizeGabarito(map, 45, 136);
  assert.equal(matSummary.annulled, 2);
  assert.equal(matSummary.validQuestions, 43);
  assert.equal(matSummary.correct, 1);
  assert.equal(matSummary.wrong, 1);
  assert.equal(matSummary.blank, 41);

  // Toggle Q137 back off annulled
  const toggled = applyGabaritoAction(map, 137, null, 'annul');
  assert.equal(toggled['137'], undefined);

  // Effective question totals across Day 2 (90 -> 88) and Full ENEM (180 -> 178)
  assert.equal(computeEffectiveQuestions(90, 2), 88);
  assert.equal(computeEffectiveQuestions(180, 2), 178);

  const wrongList = extractGabaritoWrongQuestions(map, 45, 136);
  assert.deepEqual(wrongList, [{ questionNumber: 139, choice: 'E' }]);

  assert.equal(
    getExamBlockQuestionStart(
      [{ area: 'CN', questions: 45 }, { area: 'MT', questions: 45 }],
      0,
      2024,
      2
    ),
    91
  );
  assert.equal(
    getExamBlockQuestionStart(
      [{ area: 'CN', questions: 45 }, { area: 'MT', questions: 45 }],
      1,
      2024,
      2
    ),
    136
  );
});

test('generateAccentCssVars & generateGlassCssVars compute valid contrast and optical liquid glass bounds', () => {
  const lightYellow = generateAccentCssVars('#F5E642', false);
  assert.equal(lightYellow['--accent-fg'], '#141416');
  const darkBlue = generateAccentCssVars('#2563EB', true);
  assert.equal(darkBlue['--accent-fg'], '#FFFFFF');

  const opaque = generateGlassCssVars(0, true);
  assert.equal(opaque['--glass-blur'], '4px');
  assert.equal(opaque['--glass-popover-blur'], '12px');
  const liquid = generateGlassCssVars(100, false);
  assert.equal(liquid['--glass-blur'], '24px');
  assert.equal(liquid['--glass-popover-blur'], '30px');
  assert.equal(liquid['--glass-saturate'], '185%');
  assert.equal(liquid['--glass-popover-saturate'], '200%');
});

test('normalizeQuickDock enforces MAX_QUICK_DOCK_ITEMS cap and normalizeDashboardWidgets includes areas/didactic widgets', () => {
  const dock = normalizeQuickDock([
    { id: '1', path: '/timer', label: 'Cronômetro', iconKey: 'Timer' },
    { id: '2', path: '/todo', label: 'To-Do', iconKey: 'CheckSquare' },
    { id: 'bad', path: '/nao-existe', label: 'Invalid', iconKey: 'X' },
  ]);
  assert.equal(dock.length, 2);

  const oversizedDock = normalizeQuickDock(
    ALL_APP_ROUTES_META.map((r, i) => ({ id: `${r.id}_${i}`, path: r.path, label: r.label, iconKey: r.iconKey }))
  );
  assert.equal(oversizedDock.length, MAX_QUICK_DOCK_ITEMS);

  const widgets = normalizeDashboardWidgets([{ id: 'essays', visible: true, size: 'large' }]);
  const essays = widgets.find((w) => w.id === 'essays');
  assert.equal(essays?.size, 'large');
  assert.equal(widgets[0].id, 'essays');
  assert.ok(widgets.some((w) => w.id === 'areas'));
  assert.ok(widgets.some((w) => w.id === 'didactic'));
  assert.ok(widgets.some((w) => w.id === 'countdown'));
  assert.ok(widgets.length >= 13);
});

test('computePomodoroPhase cycles through focus, short break, and long break', () => {
  const cfg = { focusMin: 25, shortBreakMin: 5, longBreakMin: 15, cyclesBeforeLong: 2, autoStartBreak: true };
  const p1 = computePomodoroPhase(10 * 60, cfg);
  assert.equal(p1.phase, 'focus');
  assert.equal(p1.cycleIndex, 1);

  const p2 = computePomodoroPhase(26 * 60, cfg);
  assert.equal(p2.phase, 'short_break');

  const p3 = computePomodoroPhase(56 * 60, cfg);
  assert.equal(p3.phase, 'long_break');
  assert.equal(p3.cycleIndex, 2);
});

test('computeEnemYearAccuracy and getEnemAccuracyLevel aggregate hits across Day 1/Day 2 with annulled deductions', () => {
  const res = computeEnemYearAccuracy(
    [
      { questions: 45, correct: 36, annulled: 0 },
      { questions: 45, correct: 34, annulled: 0 },
    ],
    [
      { questions: 45, correct: 28, annulled: 1 },
      { questions: 45, correct: 32, annulled: 1 },
    ],
    true,
    true
  );
  assert.equal(res.day1Correct, 70);
  assert.equal(res.day1Questions, 90);
  assert.equal(res.day2Correct, 60);
  assert.equal(res.day2Questions, 88);
  assert.equal(res.totalCorrect, 130);
  assert.equal(res.totalQuestions, 178);
  assert.equal(res.totalAnnulled, 2);
  assert.equal(res.accuracyPercent, 73);

  assert.equal(getEnemAccuracyLevel(res.accuracyPercent).label, 'Competitivo');
  assert.equal(getEnemAccuracyLevel(86).label, 'Alto nível');
  assert.equal(getEnemAccuracyLevel(55).label, 'Em evolução');
  assert.equal(getEnemAccuracyLevel(30).label, 'Base inicial');
  assert.equal(getEnemAccuracyLevel(null).label, 'Não iniciado');
});

test('ALL_APP_ROUTES_META and DEFAULT_QUICK_DOCK include /estatisticas', () => {
  assert.ok(ALL_APP_ROUTES_META.some((r) => r.path === '/estatisticas' && r.iconKey === 'BarChart3'));
  assert.ok(DEFAULT_QUICK_DOCK.some((r) => r.path === '/estatisticas'));
});

test('MAX_QUICK_DOCK_ITEMS supports all 25 app routes across full monitor width', () => {
  assert.equal(MAX_QUICK_DOCK_ITEMS, 25);
  assert.equal(ALL_APP_ROUTES_META.length, 25);
  assert.ok(ALL_APP_ROUTES_META.some((r) => r.path === '/cronograma' && r.iconKey === 'CalendarRange'));
  assert.ok(ALL_APP_ROUTES_META.some((r) => r.path === '/plano' && r.iconKey === 'Compass'));
  assert.ok(ALL_APP_ROUTES_META.some((r) => r.path === '/conteudos' && r.iconKey === 'PieChart'));
  assert.ok(ALL_APP_ROUTES_META.some((r) => r.path === '/contagem' && r.iconKey === 'Hourglass'));
  assert.ok(ALL_APP_ROUTES_META.some((r) => r.path === '/revisoes' && r.label === 'Flashcards'));
  assert.ok(ALL_APP_ROUTES_META.some((r) => r.path === '/revisao-conteudos' && r.iconKey === 'BrainCircuit'));
  assert.ok(ALL_APP_ROUTES_META.some((r) => r.path === '/frentes' && r.iconKey === 'Layers'));
});

test('getStudiconForSeconds maps continuous session hours cleanly across levels 1 to 10', () => {
  assert.equal(TIMER_GRACE_PERIOD_MS, 180_000);
  assert.equal(STUDICON_LEVELS.length, 10);

  assert.equal(getStudiconForSeconds(-10).level, 1);
  assert.equal(getStudiconForSeconds(0).level, 1);
  assert.equal(getStudiconForSeconds(3599).level, 1);
  assert.equal(getStudiconForSeconds(3600).level, 2);
  assert.equal(getStudiconForSeconds(7199).level, 2);
  assert.equal(getStudiconForSeconds(7200).level, 3);
  assert.equal(getStudiconForSeconds(10800).level, 4);
  assert.equal(getStudiconForSeconds(14400).level, 5);
  assert.equal(getStudiconForSeconds(18000).level, 6);
  assert.equal(getStudiconForSeconds(21599).level, 6);
  assert.equal(getStudiconForSeconds(21600).level, 7);
  assert.equal(getStudiconForSeconds(25200).level, 8);
  assert.equal(getStudiconForSeconds(28800).level, 9);
  assert.equal(getStudiconForSeconds(32399).level, 9);
  assert.equal(getStudiconForSeconds(32400).level, 10);
  assert.equal(getStudiconForSeconds(50000).level, 10);
  assert.equal(getStudiconForSeconds(32400).image, '/studicons/10_784ff136.png');
});

test('computeUniRvEssayScore calculates ANEXO III parts, error brackets, penalty, and elimination rules', () => {
  const clean = computeUniRvEssayScore(
    {
      i_c_adequacao_tema: 0.3,
      i_d_letra_legivel: 0.3,
      i_e_margens: 0.2,
      i_f_rasuras: 0.2,
      ii_error_bracket: '0-3',
      iii_a_titulo: 0.4,
      iii_b_coesao: 0.8,
      iii_c_norma_vocabulario: 0.8,
      iii_d_coerencia: 1.0,
      iii_e_consistencia: 1.0,
      vi_penalidade_citacao_copia: false,
      fuga_tema_proposta_plagio: false,
      menos_20_linhas: false,
    },
    24
  );
  assert.equal(clean.subI, 1.0);
  assert.equal(clean.subII, 3.0);
  assert.equal(clean.subIII, 4.0);
  assert.equal(clean.total, 8.0);
  assert.equal(clean.isEliminated, false);

  const bracket810 = computeUniRvEssayScore({ ii_error_bracket: '8-10', vi_penalidade_citacao_copia: true }, 22);
  assert.equal(bracket810.subII, 1.0);
  assert.equal(bracket810.penalty, -1.0);
  assert.equal(bracket810.total, 5.0);

  const shortLines = computeUniRvEssayScore({ ii_error_bracket: '0-3' }, 18);
  assert.equal(shortLines.isEliminated, true);
  assert.equal(shortLines.total, 0);
  assert.equal(shortLines.eliminationReason, 'Menos de 20 linhas');

  const fuga = computeUniRvEssayScore({ fuga_tema_proposta_plagio: true }, 24);
  assert.equal(fuga.isEliminated, true);
  assert.equal(fuga.total, 0);
});

test('computeUfgEssayScore computes 1-grader, 2-grader averages, minimum 10.0 notice, and eliminations', () => {
  const single = computeUfgEssayScore({
    use_two_graders: false,
    criteria_1: { tema: 8, genero: 4, modalidade: 5, coesao_coerencia: 4 },
  });
  assert.equal(single.grader1Total, 21);
  assert.equal(single.grader2Total, null);
  assert.equal(single.total, 21);
  assert.equal(single.belowMinCutoff, false);

  const dual = computeUfgEssayScore({
    use_two_graders: true,
    criteria_1: { tema: 6, genero: 4, modalidade: 4, coesao_coerencia: 4 }, // 18
    criteria_2: { tema: 8, genero: 4, modalidade: 4, coesao_coerencia: 4 }, // 20
  });
  assert.equal(dual.grader1Total, 18);
  assert.equal(dual.grader2Total, 20);
  assert.equal(dual.total, 19);

  const low = computeUfgEssayScore({
    criteria_1: { tema: 3, genero: 2, modalidade: 2, coesao_coerencia: 2 }, // 9 < 10
  });
  assert.equal(low.total, 9);
  assert.equal(low.belowMinCutoff, true);

  const eliminated = computeUfgEssayScore({
    elimination_reason: 'fuga_tema',
    criteria_1: { tema: 9, genero: 5, modalidade: 5, coesao_coerencia: 5 },
  });
  assert.equal(eliminated.isEliminated, true);
  assert.equal(eliminated.total, 0);
});

test('UniRV & UFG block builders, question offsets, metadata lookup, and score formatters work cleanly', () => {
  const unirvBlocks = buildUniRvExamBlocks();
  assert.equal(unirvBlocks.length, 9);
  assert.equal(unirvBlocks.reduce((acc, b) => acc + b.questions, 0), 50);
  assert.equal(getExamBlockQuestionStart(unirvBlocks, 0, null, null), 1);
  assert.equal(getExamBlockQuestionStart(unirvBlocks, 8, null, null), 47);

  const ufgMorning = buildUfgExamBlocks('matutino');
  assert.deepEqual(ufgMorning, [{ area: 'UFG_L', questions: 24, start_question: 1 }]);
  const ufgAfternoon = buildUfgExamBlocks('vespertino');
  assert.equal(getExamBlockQuestionStart(ufgAfternoon, 0, null, null), 25);
  assert.equal(getExamBlockQuestionStart(ufgAfternoon, 1, null, null), 49);
  assert.equal(getExamBlockQuestionStart(ufgAfternoon, 2, null, null), 73);

  assert.equal(getExamBlockMeta('UNIRV_BIO').board, 'UNIRV');
  assert.equal(getExamBlockMeta('UFG_M').shift, 'vespertino');
  assert.equal(formatEssayScore(6.5, 8, 'UNIRV'), '6,5 / 8,0');
  assert.equal(formatEssayScore(19, 24, 'UFG'), '19 / 24');
  assert.equal(getEssayNormalizedPercent(6, 8, 'UNIRV'), 75);
  assert.equal(getEssayNormalizedPercent(18, 24, 'UFG'), 75);
});


