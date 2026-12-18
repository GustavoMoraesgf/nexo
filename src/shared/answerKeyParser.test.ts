import test from 'node:test';
import assert from 'node:assert/strict';
import { parseAnswerKeyFromText } from './answerKeyParser.ts';

test('answerKeyParser: parses tabular pairs, explicit formats, annulled items, and ENEM foreign language choice', () => {
  const sample = `
GABARITO OFICIAL ENEM
01  A  E
02  B  C
6   D   7   A
Questão 91: B
Q.92 - ANULADA
93) *
94. X
95 C
`;

  const ingles = parseAnswerKeyFromText(sample, { foreignLanguage: 'Inglês' });
  const mapIng = new Map(ingles.map((e) => [e.question_number, e]));

  assert.equal(mapIng.get(1)?.official_answer, 'A');
  assert.equal(mapIng.get(2)?.official_answer, 'B');
  assert.equal(mapIng.get(6)?.official_answer, 'D');
  assert.equal(mapIng.get(7)?.official_answer, 'A');
  assert.equal(mapIng.get(91)?.official_answer, 'B');
  assert.equal(mapIng.get(92)?.is_annulled, true);
  assert.equal(mapIng.get(92)?.official_answer, null);
  assert.equal(mapIng.get(93)?.is_annulled, true);
  assert.equal(mapIng.get(94)?.is_annulled, true);
  assert.equal(mapIng.get(95)?.official_answer, 'C');

  const espanhol = parseAnswerKeyFromText(sample, { foreignLanguage: 'Espanhol' });
  const mapEsp = new Map(espanhol.map((e) => [e.question_number, e]));
  assert.equal(mapEsp.get(1)?.official_answer, 'E');
  assert.equal(mapEsp.get(2)?.official_answer, 'C');
});

test('answerKeyParser: skips header lines and parses multi-column dashed formats', () => {
  const sample = `
EXAME NACIONAL DO ENSINO MÉDIO
ENEM 2024 - PROVA AZUL
GABARITO OFICIAL - 1º DIA
01 - C   |   46 - D   |   91 - A
02. E    |   47. B    |   92. C
`;
  const entries = parseAnswerKeyFromText(sample, { foreignLanguage: 'Inglês' });
  const byNum = new Map(entries.map((e) => [e.question_number, e]));
  assert.equal(byNum.get(1)?.official_answer, 'C');
  assert.equal(byNum.get(46)?.official_answer, 'D');
  assert.equal(byNum.get(91)?.official_answer, 'A');
  assert.equal(byNum.get(2)?.official_answer, 'E');
  assert.equal(byNum.get(47)?.official_answer, 'B');
  assert.equal(byNum.get(92)?.official_answer, 'C');
});

