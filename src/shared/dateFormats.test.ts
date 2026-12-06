import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DATE_FORMAT_PRESETS,
  DEFAULT_DATE_HEADER_FORMAT,
  findUnknownDateTokens,
  formatHeaderDate,
  isValidCustomDatePattern,
} from './dateFormats.ts';

const SAMPLE_DATE = '2026-11-27'; // Friday (Sexta-feira), Nov 27, 2026
const SAMPLE_28 = '2026-11-28'; // Saturday Nov 28, 2026

test('formatHeaderDate defaults to sex-nov-28 preset in title case', () => {
  assert.equal(formatHeaderDate(SAMPLE_DATE, {}), 'Sex Nov 27');
  assert.equal(formatHeaderDate('2026-11-28', { dateHeaderFormat: DEFAULT_DATE_HEADER_FORMAT }), 'Sáb Nov 28');
});

test('all 25 presets exist and render without leftover tokens', () => {
  assert.equal(DATE_FORMAT_PRESETS.length, 25);
  for (const preset of DATE_FORMAT_PRESETS) {
    const out = formatHeaderDate(SAMPLE_28, {
      dateHeaderFormat: preset.id,
      dateHeaderCustom: preset.isCustom ? '{dddd} - {D}/{M}' : '',
    });
    assert.ok(out.length > 0, `Preset ${preset.id} rendered empty`);
    assert.equal(/\{[^}]*\}/.test(out), false, `Unreplaced token in ${preset.id}: ${out}`);
  }
});

test('specific presets match expected outputs accurately', () => {
  assert.equal(formatHeaderDate(SAMPLE_DATE, { dateHeaderFormat: 'sex-virgula-28-nov' }), 'Sex, 27 Nov');
  assert.equal(formatHeaderDate(SAMPLE_DATE, { dateHeaderFormat: 'sexta-extenso-nov-28' }), 'Sexta-feira, Novembro 27');
  assert.equal(formatHeaderDate(SAMPLE_DATE, { dateHeaderFormat: 'sexta-extenso-28-de' }), 'Sexta-feira, 27 de Novembro');
  assert.equal(formatHeaderDate(SAMPLE_DATE, { dateHeaderFormat: 'sexta-completo-ano' }), 'Sexta-feira, 27 de Novembro de 2026');
  assert.equal(formatHeaderDate(SAMPLE_DATE, { dateHeaderFormat: 'padrao-antigo' }), 'Sex., 27 de Nov. de 2026');
  assert.equal(formatHeaderDate(SAMPLE_DATE, { dateHeaderFormat: 'numerica-completa' }), '27/11/2026');
  assert.equal(formatHeaderDate(SAMPLE_DATE, { dateHeaderFormat: 'numerica-curta' }), '27/11');
  assert.equal(formatHeaderDate(SAMPLE_DATE, { dateHeaderFormat: 'caixa-alta-ponto' }), '27 NOV · SEX');
  assert.equal(formatHeaderDate(SAMPLE_DATE, { dateHeaderFormat: 'mes-dia-sem' }), 'NOV 27 · SEX');
  assert.equal(formatHeaderDate(SAMPLE_DATE, { dateHeaderFormat: 'iso' }), '2026-11-27');
  assert.equal(formatHeaderDate(SAMPLE_DATE, { dateHeaderFormat: 'pontos-curto' }), 'Sexta-feira, 27.11.26');
  assert.equal(formatHeaderDate(SAMPLE_DATE, { dateHeaderFormat: 'com-semana' }), 'Sex, 27 Nov · Semana 48');
  assert.equal(formatHeaderDate(SAMPLE_DATE, { dateHeaderFormat: 'dia-do-ano' }), 'Sexta-feira, 27 Nov · Dia 331');
  assert.equal(formatHeaderDate(SAMPLE_DATE, { dateHeaderFormat: 'so-dia-semana' }), 'Sexta-feira');
});

test('dateHeaderCase and dateHeaderAbbrDot options apply correctly', () => {
  assert.equal(
    formatHeaderDate(SAMPLE_DATE, {
      dateHeaderFormat: 'sex-nov-28',
      dateHeaderCase: 'upper',
      dateHeaderAbbrDot: true,
    }),
    'SEX. NOV. 27'
  );

  assert.equal(
    formatHeaderDate(SAMPLE_DATE, {
      dateHeaderFormat: 'sexta-extenso-28-de',
      dateHeaderCase: 'lower',
    }),
    'sexta-feira, 27 de novembro'
  );

  // Forced upper presets stay uppercase even if settings say lower
  assert.equal(
    formatHeaderDate(SAMPLE_DATE, {
      dateHeaderFormat: 'caixa-alta-ponto',
      dateHeaderCase: 'lower',
    }),
    '27 NOV · SEX'
  );
});

test('custom pattern validation, unknown token detection, and fallback to preset 1', () => {
  assert.deepEqual(findUnknownDateTokens('{ddd} {INVALIDO} {DD}'), ['{INVALIDO}']);
  assert.deepEqual(findUnknownDateTokens('{dddd}, {D} de {MMMM}'), []);
  assert.equal(isValidCustomDatePattern('{ddd} {D}/{MM}'), true);
  assert.equal(isValidCustomDatePattern(''), false);
  assert.equal(isValidCustomDatePattern('{foo}'), false);
  assert.equal(isValidCustomDatePattern('{ddd'), false);

  // Invalid or empty custom falls back to preset 1 (sex-nov-28)
  assert.equal(
    formatHeaderDate(SAMPLE_DATE, { dateHeaderFormat: 'personalizado', dateHeaderCustom: '' }),
    'Sex Nov 27'
  );
  assert.equal(
    formatHeaderDate(SAMPLE_DATE, { dateHeaderFormat: 'personalizado', dateHeaderCustom: '{nope} {DD}' }),
    'Sex Nov 27'
  );
  assert.equal(
    formatHeaderDate(SAMPLE_DATE, { dateHeaderFormat: 'personalizado', dateHeaderCustom: '{dddd} · {DD}/{MM}' }),
    'Sexta-feira · 27/11'
  );
});
