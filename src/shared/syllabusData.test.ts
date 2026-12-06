import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ALL_SYLLABUS_TOPICS,
  BOARD_COMPARISONS,
  ENEM_DISCIPLINES,
  ENEM_GENERAL_TIPS,
  ENEM_TOPICS,
  UFG_COGNITIVE_AXES,
  UFG_DISCIPLINES_META,
  UFG_TOPICS,
  UNIRV_DISCIPLINES_META,
  UNIRV_TOPICS,
  deriveBoardFromError,
  suggestTopicsForArea,
} from './syllabusData.ts';

test('syllabusData contains complete ENEM Anatomy, UniRV Medicina, and UFG Matriz catalogs with unique keys', () => {
  assert.equal(ENEM_GENERAL_TIPS.length, 6);
  assert.equal(ENEM_DISCIPLINES.length, 10);
  assert.equal(UNIRV_DISCIPLINES_META.length, 10);
  assert.equal(UFG_COGNITIVE_AXES.length, 5);
  assert.equal(UFG_DISCIPLINES_META.length, 6);
  assert.ok(BOARD_COMPARISONS.length >= 6);
  assert.ok(BOARD_COMPARISONS.every((cmp) => cmp.ufgFocus.length > 20));
  assert.ok(ENEM_TOPICS.length >= 40);
  assert.ok(UNIRV_TOPICS.length >= 40);
  assert.ok(UFG_TOPICS.length >= 60);

  const keys = ALL_SYLLABUS_TOPICS.map((t) => t.key);
  assert.equal(new Set(keys).size, keys.length, 'Every syllabus topic key must be unique');

  // Verify system pre-starred priority topics exist in all boards
  assert.ok(ENEM_TOPICS.some((t) => t.defaultStarred), 'ENEM must include pre-starred core topics');
  assert.ok(UNIRV_TOPICS.some((t) => t.defaultStarred), 'UniRV must include pre-starred core topics');
  assert.ok(UFG_TOPICS.some((t) => t.defaultStarred), 'UFG must include pre-starred core topics');

  // Verify every ENEM and UFG discipline macro breakdown sums close to 100%
  for (const disc of ENEM_DISCIPLINES) {
    const sum = disc.macros.reduce((acc, m) => acc + m.percent, 0);
    assert.ok(sum >= 99 && sum <= 101, `${disc.name} macro slices should total ~100%, got ${sum}`);
  }
  for (const disc of UFG_DISCIPLINES_META) {
    const sum = disc.macros.reduce((acc, m) => acc + m.percent, 0);
    assert.ok(sum >= 99 && sum <= 101, `UFG ${disc.name} macro slices should total ~100%, got ${sum}`);
    assert.ok(disc.competences.length >= 3, `UFG ${disc.name} must list matrix competences`);
  }
});

test('suggestTopicsForArea returns board-specific topics for UniRV, ENEM, and UFG areas', () => {
  const unirvQui = suggestTopicsForArea('UNIRV_QUI', 'UNIRV');
  assert.ok(unirvQui.length > 0);
  assert.ok(unirvQui.every((t) => t.board === 'UNIRV' && t.area === 'UNIRV_QUI'));
  assert.ok(unirvQui.some((t) => t.title.includes('Inorgânicas') && t.percent === 38.1));

  const enemMt = suggestTopicsForArea('MT', 'ENEM');
  assert.ok(enemMt.length > 0);
  assert.ok(enemMt.every((t) => t.board === 'ENEM' && t.area === 'MT'));

  const ufgCn = suggestTopicsForArea('UFG_CN', 'UFG');
  assert.ok(ufgCn.length >= 20);
  assert.ok(ufgCn.every((t) => t.board === 'UFG' && t.area === 'UFG_CN'));
  assert.ok(ufgCn.some((t) => t.discipline === 'Física'));
  assert.ok(ufgCn.some((t) => t.discipline === 'Química'));
  assert.ok(ufgCn.some((t) => t.discipline === 'Biologia'));

  const ufgCh = suggestTopicsForArea('UFG_CH', 'UFG');
  assert.ok(ufgCh.length >= 30);
  assert.ok(ufgCh.every((t) => t.board === 'UFG' && t.area === 'UFG_CH'));
});

test('deriveBoardFromError respects explicit board, exam board, and area prefix', () => {
  assert.equal(deriveBoardFromError('CN', 'UNIRV', 'ENEM'), 'UNIRV');
  assert.equal(deriveBoardFromError('CN', null, 'UFG'), 'UFG');
  assert.equal(deriveBoardFromError('UNIRV_BIO', null, null), 'UNIRV');
  assert.equal(deriveBoardFromError('UFG_CH', null, null), 'UFG');
  assert.equal(deriveBoardFromError('MT', null, null), 'ENEM');
});
