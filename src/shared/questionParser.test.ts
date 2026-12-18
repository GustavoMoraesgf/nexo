import test from 'node:test';
import assert from 'node:assert/strict';
import {
  detectVisualDependency,
  layoutTextItemsToString,
  mapQuestionNumberToEnemArea,
  parseQuestionsFromPages,
  type PdfTextItem,
} from './questionParser.ts';

test('questionParser: maps ENEM question numbers 1-180 to LC/CH/CN/MT', () => {
  assert.equal(mapQuestionNumberToEnemArea(1), 'LC');
  assert.equal(mapQuestionNumberToEnemArea(45), 'LC');
  assert.equal(mapQuestionNumberToEnemArea(46), 'CH');
  assert.equal(mapQuestionNumberToEnemArea(90), 'CH');
  assert.equal(mapQuestionNumberToEnemArea(91), 'CN');
  assert.equal(mapQuestionNumberToEnemArea(135), 'CN');
  assert.equal(mapQuestionNumberToEnemArea(136), 'MT');
  assert.equal(mapQuestionNumberToEnemArea(180), 'MT');
  assert.equal(mapQuestionNumberToEnemArea(0), null);
});

test('questionParser: detects visual dependencies such as graphs, charges, and tables', () => {
  assert.equal(detectVisualDependency('Observe o gráfico abaixo que mostra a variação de pH.'), true);
  assert.equal(detectVisualDependency('A partir da leitura da tirinha, conclui-se que'), true);
  assert.equal(detectVisualDependency('Um capital de R$ 1.000 foi aplicado a juros simples de 2% ao mês.'), false);
});

test('questionParser: preserves left-then-right order on 2-column PDF pages', () => {
  const items: PdfTextItem[] = [];
  // Build >= 12 items in left column and >= 12 items in right column
  for (let i = 0; i < 13; i++) {
    items.push({ str: `ESQ_${i}`, x: 40, y: 700 - i * 18, width: 40 });
    items.push({ str: `DIR_${i}`, x: 340, y: 700 - i * 18, width: 40 });
  }
  const ordered = layoutTextItemsToString(items, 595);
  const idxLeftLast = ordered.indexOf('ESQ_12');
  const idxRightFirst = ordered.indexOf('DIR_0');
  assert.ok(idxLeftLast >= 0 && idxRightFirst > idxLeftLast);
});

test('questionParser: splits numbered questions, alternatives A-E, support text, and flags incomplete items as needs_review', () => {
  const page1 = `
ENEM 2024
PROVA AZUL

Questão 136
Uma loja lançou uma promoção com desconto de 20% sobre o preço de tabela de um produto que custava R$ 250,00.

Qual foi o valor final pago pelo cliente após o desconto aplicado no caixa da loja?
A) R$ 180,00
B) R$ 200,00
C) R$ 210,00
D) R$ 220,00
E) R$ 230,00

Questão 137
Observe o gráfico cartesiano da função f(x) = ax + b.
A) 2
B) 4
`;

  const drafts = parseQuestionsFromPages([{ pageNumber: 3, text: page1 }], { isEnem: true });
  assert.equal(drafts.length, 2);

  const q136 = drafts[0];
  assert.equal(q136.question_number, 136);
  assert.equal(q136.area, 'MT');
  assert.equal(q136.page_number, 3);
  assert.equal(q136.status, 'ok');
  assert.equal(q136.alternatives.length, 5);
  assert.equal(q136.alternatives[1].letter, 'B');
  assert.equal(q136.alternatives[1].text, 'R$ 200,00');
  assert.ok(q136.support_text && q136.support_text.includes('desconto de 20%'));

  const q137 = drafts[1];
  assert.equal(q137.question_number, 137);
  assert.equal(q137.has_visual, true);
  assert.equal(q137.status, 'needs_review');
  assert.equal(q137.alternatives.length, 2);
});

test('questionParser: handles "A partir..." in stem, lowercase alternatives, non-duplicated support text, and ENEM foreignLanguage Q1-Q5', () => {
  const page = `
Questões de 01 a 05 (opção inglês)
Questão 01
The city council announced an initiative.

A partir da notícia em língua inglesa, o programa pretende:
A ajudar moradores de baixa renda com moradia.
B ampliar a malha ferroviária em toda a região.
C construir escolas técnicas no bairro central.
D reduzir tarifas de água nos meses de verão.
E promover festivais culturais gratuitos.

Questões de 01 a 05 (opção espanhol)
Questão 01
El ayuntamiento lanzó una campaña educativa para fomentar la lectura en los barrios populares.

A sociedade local reagiu ao projeto com o objetivo de:
A aumentar o acervo das bibliotecas comunitárias.
B contratar mais professores de matemática.
C reformar o ginásio municipal em fevereiro.
D oferecer transporte gratuito aos domingos.
E criar uma feira semanal de alimentos.
`;

  const ingDrafts = parseQuestionsFromPages([{ pageNumber: 2, text: page }], {
    isEnem: true,
    foreignLanguage: 'Inglês',
  });
  const q1Ing = ingDrafts.find((d) => d.question_number === 1);
  assert.ok(q1Ing);
  assert.equal(q1Ing.alternatives.length, 5);
  assert.ok(q1Ing.statement.includes('A partir da notícia'));
  assert.ok(q1Ing.support_text?.includes('city council'));
  assert.ok(!q1Ing.statement.includes('city council'));
  assert.equal(q1Ing.alternatives[0].text, 'ajudar moradores de baixa renda com moradia.');

  const espDrafts = parseQuestionsFromPages([{ pageNumber: 2, text: page }], {
    isEnem: true,
    foreignLanguage: 'Espanhol',
  });
  const q1Esp = espDrafts.find((d) => d.question_number === 1);
  assert.ok(q1Esp);
  assert.equal(q1Esp.alternatives.length, 5);
  assert.ok(q1Esp.statement.includes('A sociedade local reagiu'));
  assert.ok(q1Esp.support_text?.includes('ayuntamiento'));
});

