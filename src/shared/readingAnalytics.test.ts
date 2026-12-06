import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildReadingHeatmap,
  computePagesPerHour,
  computeReadingStreak,
  computeRequiredReadingPace,
  computeVelocityByDimension,
  generateReadingCoachInsights,
  nextRepertoireInterval,
  suggestRepertoiresForEssay,
} from './readingAnalytics.ts';
import {
  applyUniRvVfAction,
  classifyEssayAxisDeterministic,
  DEFAULT_AXES,
  summarizeUniRvVfGabarito,
} from './rules.ts';
import type { Book, BookHighlight, BookProgressEvent, ReadingSessionDetail, Repertoire } from './types.ts';

test('nextRepertoireInterval progresses SRS intervals for hard, good, and easy', () => {
  assert.equal(nextRepertoireInterval(0, 'good'), 1);
  assert.equal(nextRepertoireInterval(0, 'easy'), 3);
  assert.equal(nextRepertoireInterval(1, 'good'), 3);
  assert.equal(nextRepertoireInterval(3, 'good'), 7);
  assert.equal(nextRepertoireInterval(7, 'easy'), 30);
  assert.equal(nextRepertoireInterval(15, 'hard'), 1);
  assert.equal(nextRepertoireInterval(30, 'good'), 30);
});

test('computeRequiredReadingPace handles no deadline, active deadline, and overdue books', () => {
  const noDeadline = computeRequiredReadingPace({ total_pages: 200, current_page: 50, deadline: null }, '2026-11-10');
  assert.equal(noDeadline.remainingPages, 150);
  assert.equal(noDeadline.percent, 25);
  assert.equal(noDeadline.pagesPerDayNeeded, null);
  assert.equal(noDeadline.overdue, false);

  const active = computeRequiredReadingPace({ total_pages: 200, current_page: 100, deadline: '2026-11-14' }, '2026-11-10');
  assert.equal(active.daysUntilDeadline, 4);
  assert.equal(active.pagesPerDayNeeded, 20); // 100 pages / (4+1) days = 20
  assert.equal(active.overdue, false);

  const overdue = computeRequiredReadingPace({ total_pages: 150, current_page: 120, deadline: '2026-11-08' }, '2026-11-10');
  assert.equal(overdue.overdue, true);
  assert.equal(overdue.remainingPages, 30);
  assert.equal(overdue.pagesPerDayNeeded, 30);
});

test('computePagesPerHour computes pages per hour accurately and guards zero inputs', () => {
  assert.equal(computePagesPerHour(0, 3600), null);
  assert.equal(computePagesPerHour(20, 0), null);
  assert.equal(computePagesPerHour(30, 1800), 60);
  assert.equal(computePagesPerHour(25, 3600), 25);
});

test('computeReadingStreak tracks active days across both progress events and sessions', () => {
  const events: Array<Pick<BookProgressEvent, 'date' | 'delta_pages'>> = [
    { date: '2026-11-08', delta_pages: 12 },
    { date: '2026-11-09', delta_pages: 15 },
    { date: '2026-11-01', delta_pages: 10 },
    { date: '2026-11-02', delta_pages: 10 },
    { date: '2026-11-03', delta_pages: 10 },
    { date: '2026-11-04', delta_pages: 10 },
  ];
  const sessions: Array<Pick<ReadingSessionDetail, 'study_day' | 'duration_sec'>> = [
    { study_day: '2026-11-10', duration_sec: 1200 },
  ];
  const streak = computeReadingStreak(events, sessions, '2026-11-10');
  assert.equal(streak.currentStreak, 3);
  assert.equal(streak.bestStreak, 4);
  assert.equal(streak.activeDaysTotal, 7);
});

test('computeVelocityByDimension aggregates velocity by medium, purpose, and genre', () => {
  const books: Array<Pick<Book, 'id' | 'purpose' | 'genre' | 'medium'>> = [
    { id: 1, purpose: 'Obra obrigatória UFG', genre: 'Romance', medium: 'fisico' },
    { id: 2, purpose: 'Repertório sociocultural ENEM', genre: 'Sociologia', medium: 'ereader' },
  ];
  const sessions: Array<Pick<ReadingSessionDetail, 'book_id' | 'pages_read' | 'duration_sec' | 'medium'>> = [
    { book_id: 1, pages_read: 40, duration_sec: 3600, medium: 'fisico' },
    { book_id: 2, pages_read: 20, duration_sec: 3600, medium: 'ereader' },
  ];
  const vel = computeVelocityByDimension(books, sessions);
  assert.equal(vel.byMedium.length, 2);
  assert.equal(vel.byMedium.find((m) => m.medium === 'fisico')?.pagesPerHour, 40);
  assert.equal(vel.byPurpose.find((p) => p.purpose === 'Obra obrigatória UFG')?.pages, 40);
  assert.equal(vel.byGenre.find((g) => g.genre === 'Sociologia')?.pagesPerHour, 20);
});

test('buildReadingHeatmap assigns heat levels based on pages and minutes', () => {
  const heatmap = buildReadingHeatmap(
    [
      { date: '2026-11-10', delta_pages: 50, duration_sec: 0 },
      { date: '2026-11-09', delta_pages: 12, duration_sec: 0 },
    ],
    [{ study_day: '2026-11-08', pages_read: 0, duration_sec: 3600 }],
    7,
    '2026-11-10'
  );
  assert.equal(heatmap.length, 7);
  assert.equal(heatmap[heatmap.length - 1].level, 4);
  assert.equal(heatmap[heatmap.length - 2].level, 2);
  assert.equal(heatmap[heatmap.length - 3].level, 3);
});

test('generateReadingCoachInsights surfaces overdue required books and unconverted highlights', () => {
  const books: Book[] = [
    {
      id: 1,
      subject_id: 1,
      title: 'Sagarana',
      author: 'Guimarães Rosa',
      total_pages: 300,
      current_page: 100,
      status: 'reading',
      cover_path: null,
      color: null,
      notes: null,
      deadline: '2026-11-05',
      purpose: 'Obra obrigatória UFG',
      is_required: 1,
      medium: 'fisico',
      archived: 0,
      deleted_at: null,
      created_at: 1,
      updated_at: 1,
    },
  ];
  const highlights: BookHighlight[] = [
    {
      id: 10,
      book_id: 1,
      page: 42,
      chapter: null,
      quote: 'O sertão está em toda parte.',
      note: null,
      tags: ['sertão'],
      axis_id: null,
      repertoire_id: null,
      created_at: 1,
      updated_at: 1,
    },
  ];
  const insights = generateReadingCoachInsights({
    books,
    events: [],
    sessions: [],
    highlights,
    todayIso: '2026-11-10',
  });
  assert.ok(insights.some((i) => i.id === 'overdue-1'));
  assert.ok(insights.some((i) => i.id === 'highlights-to-rep'));
});

test('suggestRepertoiresForEssay scores axis and keyword overlap deterministically', () => {
  const reps: Repertoire[] = [
    {
      id: 1,
      title: 'Modernidade Líquida',
      author_source: 'Zygmunt Bauman',
      category: 'sociologo',
      summary: 'Manipulação e relações frágeis nas redes sociais e algoritmos.',
      ready_quote: 'Vivemos tempos líquidos.',
      how_to_apply: null,
      axis_id: 4,
      book_id: null,
      highlight_id: null,
      next_review_date: null,
      review_interval_days: 1,
      review_count: 0,
      deleted_at: null,
      tags: ['algoritmo', 'redes sociais'],
      created_at: 1,
      updated_at: 1,
    },
    {
      id: 2,
      title: 'Constituição Federal Art. 225',
      author_source: 'Brasil 1988',
      category: 'constituicao',
      summary: 'Todos têm direito ao meio ambiente ecologicamente equilibrado.',
      ready_quote: null,
      how_to_apply: null,
      axis_id: 3,
      book_id: null,
      highlight_id: null,
      next_review_date: null,
      review_interval_days: 1,
      review_count: 0,
      deleted_at: null,
      tags: ['cerrado'],
      created_at: 1,
      updated_at: 1,
    },
  ];
  const suggestions = suggestRepertoiresForEssay('Manipulação de algoritmos nas redes sociais', 4, reps);
  assert.equal(suggestions[0].repertoire.id, 1);
  assert.ok(suggestions[0].score > 50);
});

test('classifyEssayAxisDeterministic matches accents and returns confidence', () => {
  const axes = DEFAULT_AXES.map((a, idx) => ({
    id: idx + 1,
    name: a.name,
    slug: a.slug,
    keywords: a.keywords,
  }));
  const cls = classifyEssayAxisDeterministic(
    'Desafios para a preservação do Cerrado e redução do desmatamento',
    ['sustentabilidade'],
    axes
  );
  const envAxis = axes.find((a) => a.slug === 'meio-ambiente')!;
  assert.equal(cls.axisId, envAxis.id);
  assert.ok(cls.confidence >= 25);
});

test('UniRV V/F gabarito helper handles single wrong click, double correct click, and annulled items', () => {
  let map = applyUniRvVfAction({}, 1, 'A', 'V', 'double');
  map = applyUniRvVfAction(map, 1, 'B', 'F', 'single');
  map = applyUniRvVfAction(map, 1, 'C', null, 'annul');
  map = applyUniRvVfAction(map, 2, 'D', 'V', 'double');

  const summary = summarizeUniRvVfGabarito(map, 1, 2, 0);
  assert.equal(summary.correct, 2);
  assert.equal(summary.wrong, 1);
  assert.equal(summary.annulled, 1);
  assert.equal(summary.validQuestions, 7); // 2 questions * 4 items - 1 annulled
  assert.equal(summary.blank, 4);

  // Clicking single again on the same wrong choice clears it
  const toggled = applyUniRvVfAction(map, 1, 'B', 'F', 'single');
  assert.equal(toggled['1B'], undefined);
});
