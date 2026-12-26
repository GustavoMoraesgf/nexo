import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_ISLAND_NOISE_SETTINGS,
  MAX_MIX_TRACKS,
  NOISE_CATALOG,
  PRESET_MIXES,
  findNoiseMatchesByQuery,
  getNextNoiseId,
  normalizeIslandNoiseSettings,
  normalizeMixTracks,
  summarizeNoiseUsage,
} from './noiseCatalog.ts';

test('noiseCatalog includes all required colors, environments, and experimental binaurals', () => {
  const ids = new Set(NOISE_CATALOG.map((n) => n.id));
  for (const required of [
    'branco',
    'rosa',
    'marrom',
    'azul',
    'violeta',
    'cinza',
    'verde',
    'chuva_leve',
    'chuva_forte',
    'trovoada',
    'ondas',
    'vento',
    'riacho',
    'fogueira',
    'ventilador',
    'ar_condicionado',
    'aviao',
    'trem',
    'cafeteria',
    'binaural_alfa',
    'binaural_beta',
  ]) {
    assert.ok(ids.has(required as never), `Missing noise ${required}`);
  }
  const experimental = NOISE_CATALOG.filter((n) => n.category === 'experimental');
  assert.equal(experimental.length, 2);
  for (const exp of experimental) {
    assert.equal(exp.requiresHeadphones, true);
  }
});

test('normalizeMixTracks enforces max 4 tracks, deduplicates ids, and clamps volume', () => {
  const result = normalizeMixTracks([
    { id: 'chuva_leve', volume: 1.5 },
    { id: 'chuva_leve', volume: 0.2 },
    { id: 'marrom', volume: -0.5 },
    { id: 'fogueira', volume: 0.4 },
    { id: 'ondas', volume: 0.6 },
    { id: 'vento', volume: 0.5 },
    { id: 'invalido', volume: 0.5 },
  ]);
  assert.equal(result.length, MAX_MIX_TRACKS);
  assert.equal(result[0].volume, 1);
  assert.equal(result[1].volume, 0);
  assert.deepEqual(
    result.map((t) => t.id),
    ['chuva_leve', 'marrom', 'fogueira', 'ondas']
  );
});

test('PRESET_MIXES stay within max track limit and valid sound IDs', () => {
  for (const mix of PRESET_MIXES) {
    assert.ok(mix.tracks.length >= 1 && mix.tracks.length <= MAX_MIX_TRACKS);
    assert.equal(normalizeMixTracks(mix.tracks).length, mix.tracks.length);
  }
});

test('summarizeNoiseUsage computes top sound purely from minutes', () => {
  const summary = summarizeNoiseUsage({ chuva_leve: 42.5, marrom: 18, invalid: 999 });
  assert.equal(summary.totalMinutes, 61);
  assert.equal(summary.topSoundId, 'chuva_leve');
  assert.equal(summary.topSoundMinutes, 43);
});

test('findNoiseMatchesByQuery handles accents and synonyms', () => {
  const rain = findNoiseMatchesByQuery('garoa');
  assert.ok(rain.some((n) => n.id === 'chuva_leve'));
  const plane = findNoiseMatchesByQuery('aviao');
  assert.ok(plane.some((n) => n.id === 'aviao'));
});

test('normalizeIslandNoiseSettings safely falls back on invalid inputs', () => {
  const res = normalizeIslandNoiseSettings({ islandEnabled: false, pomodoroFocusSoundId: 'bad', realExamMode: false });
  assert.equal(res.islandEnabled, false);
  assert.equal(res.pomodoroFocusSoundId, DEFAULT_ISLAND_NOISE_SETTINGS.pomodoroFocusSoundId);
  assert.equal(res.realExamMode, false);
  assert.equal(res.animatedCovers, true);
});

test('getNextNoiseId wraps around catalog', () => {
  const first = NOISE_CATALOG[0].id;
  const last = NOISE_CATALOG[NOISE_CATALOG.length - 1].id;
  assert.equal(getNextNoiseId(last, 1), first);
  assert.equal(getNextNoiseId(first, -1), last);
});
