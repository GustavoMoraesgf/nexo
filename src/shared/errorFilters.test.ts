import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_ERROR_FILTERS,
  applyErrorFilters,
  countActiveErrorFilters,
  normalizeErrorNote,
} from './errorFilters.ts';
import type { ErrorNote } from './types.ts';

function makeError(overrides: Partial<ErrorNote> & { id: number }): ErrorNote {
  return {
    origin: 'Simulado',
    exam_id: null,
    exam_name: null,
    exam_date: null,
    exam_board: null,
    session_kind: null,
    board: 'ENEM',
    area: 'MT',
    subject_id: 1,
    subject_name: 'Matemática',
    topic: 'Funções',
    question_number: 136,
    syllabus_key: null,
    reason: 'desatencao',
    question_note: null,
    action_plan: null,
    resolution: null,
    error_date: '2026-11-20',
    resolved: 0,
    reviewed: 0,
    next_review_date: '2026-11-21',
    review_interval_days: 1,
    deleted_at: null,
    created_at: 1700000000000 + overrides.id * 1000,
    updated_at: 1700000000000 + overrides.id * 1000,
    ...overrides,
  };
}

const SAMPLE_ERRORS = [
  // 6 Simulados ENEM custom (linked + manual)
  makeError({ id: 1, exam_id: 101, exam_name: 'Simulado ENEM 01', session_kind: 'custom', exam_date: '2026-11-01', error_date: '2026-11-01', area: 'MT', reason: 'lacuna' }), // Domingo
  makeError({ id: 2, exam_id: 102, exam_name: 'Simulado ENEM 02', session_kind: 'custom', exam_date: '2026-11-08', error_date: '2026-11-08', area: 'CN', reason: 'desatencao' }), // Domingo
  makeError({ id: 3, exam_id: 103, exam_name: 'Simulado ENEM 03', session_kind: 'custom', exam_date: '2026-11-15', error_date: '2026-11-15', area: 'LC', reason: 'interpretacao' }), // Domingo
  makeError({ id: 4, exam_id: 104, exam_name: 'Simulado ENEM 04', session_kind: 'custom', exam_date: '2026-11-16', error_date: '2026-11-16', area: 'MT', reason: 'desatencao' }), // Segunda
  makeError({ id: 5, exam_id: 104, exam_name: 'Simulado ENEM 04', session_kind: 'custom', exam_date: '2026-11-16', error_date: '2026-11-16', area: 'CH', reason: 'tempo', resolved: 1 }), // Segunda
  makeError({ id: 6, exam_id: 105, exam_name: 'Simulado ENEM 05', session_kind: 'custom', exam_date: '2026-11-22', error_date: '2026-11-22', area: 'MT', reason: 'desatencao', action_plan: 'Sublinhar unidades' }), // Domingo
  makeError({ id: 7, exam_id: null, origin: 'Simulado SAS 06', error_date: '2026-11-27', area: 'CN', reason: 'lacuna', subject_id: 2, subject_name: 'Física' }), // Sexta

  // 4 Provas Antigas ENEM (3 linked + 1 manual)
  makeError({ id: 8, exam_id: 201, exam_name: 'ENEM 2021 Dia 2', session_kind: 'enem_past', exam_date: '2026-11-02', error_date: '2026-11-02', area: 'MT', reason: 'tempo' }), // Segunda
  makeError({ id: 9, exam_id: 202, exam_name: 'ENEM 2022 Dia 1', session_kind: 'enem_past', exam_date: '2026-11-10', error_date: '2026-11-10', area: 'LC', reason: 'interpretacao' }), // Terça
  makeError({ id: 10, exam_id: 203, exam_name: 'ENEM 2023 Dia 2', session_kind: 'enem_past', exam_date: '2026-11-20', error_date: '2026-11-20', area: 'CN', reason: 'lacuna' }), // Sexta
  makeError({ id: 11, exam_id: null, origin: 'ENEM 2024 PPL', error_date: '2026-11-25', area: 'CH', reason: 'desatencao' }), // Quarta

  // 2 UniRV + 1 Standalone lista
  makeError({ id: 12, exam_id: 301, exam_name: 'UniRV 2025/1', exam_board: 'UNIRV', board: 'UNIRV', session_kind: 'unirv_past', exam_date: '2026-11-26', error_date: '2026-11-26', area: 'UNIRV_BIO', reason: 'lacuna' }), // Quinta
  makeError({ id: 13, exam_id: null, origin: 'Lista de exercícios', error_date: '2026-11-28', area: 'MT', reason: 'tempo' }), // Sábado
].map((e) => normalizeErrorNote(e, 5));

test('filtra os últimos 5 simulados ENEM (inclui simulados vinculados e manuais)', () => {
  const res = applyErrorFilters(
    SAMPLE_ERRORS,
    {
      ...DEFAULT_ERROR_FILTERS,
      board: 'ENEM',
      originType: 'custom',
      recentExamsCount: 5,
    },
    '2026-11-28'
  );

  assert.equal(res.allUnitsInPool.length, 6);
  assert.equal(res.selectedUnits.length, 5);
  assert.deepEqual(
    res.selectedUnits.map((u) => u.label),
    ['Simulado SAS 06', 'Simulado ENEM 05', 'Simulado ENEM 04', 'Simulado ENEM 03', 'Simulado ENEM 02']
  );
  // Excludes id=1 (Simulado ENEM 01), keeps id=2..7 (6 errors across 5 simulados)
  assert.deepEqual(
    res.items.map((i) => i.id).sort((a, b) => a - b),
    [2, 3, 4, 5, 6, 7]
  );
});

test('filtra nas últimas 3 provas antigas ENEM', () => {
  const res = applyErrorFilters(
    SAMPLE_ERRORS,
    {
      ...DEFAULT_ERROR_FILTERS,
      board: 'ENEM',
      originType: 'enem_past',
      recentExamsCount: 3,
    },
    '2026-11-28'
  );

  assert.equal(res.selectedUnits.length, 3);
  assert.deepEqual(
    res.selectedUnits.map((u) => u.label),
    ['ENEM 2024 PPL', 'ENEM 2023 Dia 2', 'ENEM 2022 Dia 1']
  );
  assert.deepEqual(
    res.items.map((i) => i.id).sort((a, b) => a - b),
    [9, 10, 11]
  );
});

test('filtra por dia da semana (segunda-feira e sexta-feira) usando parseDateISO local', () => {
  // 2026-11-16 = Segunda (1), 2026-11-02 = Segunda (1), 2026-11-20 = Sexta (5), 2026-11-27 = Sexta (5)
  const res = applyErrorFilters(
    SAMPLE_ERRORS,
    {
      ...DEFAULT_ERROR_FILTERS,
      weekdays: [1, 5],
    },
    '2026-11-28'
  );

  assert.deepEqual(
    res.items.map((i) => i.id).sort((a, b) => a - b),
    [4, 5, 7, 8, 10]
  );
});

test('combina últimos 5 simulados ENEM + dia da semana + motivo', () => {
  const res = applyErrorFilters(
    SAMPLE_ERRORS,
    {
      ...DEFAULT_ERROR_FILTERS,
      board: 'ENEM',
      originType: 'custom',
      recentExamsCount: 5,
      weekdays: [1], // Segunda (Simulado ENEM 04)
      reason: 'desatencao',
    },
    '2026-11-28'
  );

  assert.deepEqual(
    res.items.map((i) => i.id),
    [4]
  );
});

test('filtra por período, plano de ação, matéria e avulsos', () => {
  const recent7d = applyErrorFilters(
    SAMPLE_ERRORS,
    {
      ...DEFAULT_ERROR_FILTERS,
      period: '7d',
      planFilter: 'with_plan',
    },
    '2026-11-28'
  );
  assert.deepEqual(recent7d.items.map((i) => i.id), [6]);

  const standalone = applyErrorFilters(
    SAMPLE_ERRORS,
    {
      ...DEFAULT_ERROR_FILTERS,
      originType: 'standalone',
    },
    '2026-11-28'
  );
  assert.deepEqual(standalone.items.map((i) => i.id), [13]);
});

test('countActiveErrorFilters conta corretamente filtros ativos', () => {
  assert.equal(countActiveErrorFilters(DEFAULT_ERROR_FILTERS), 0);
  assert.equal(
    countActiveErrorFilters({
      ...DEFAULT_ERROR_FILTERS,
      originType: 'custom',
      recentExamsCount: 5,
      weekdays: [1, 3],
      reason: 'lacuna',
    }),
    4
  );
});

test('filtra corretamente erros da banca FUVEST (provas antigas e simulados)', () => {
  const fuvestErrors = [
    ...SAMPLE_ERRORS,
    normalizeErrorNote(
      makeError({
        id: 14,
        exam_id: 401,
        exam_name: 'FUVEST 2027 — 2ª Fase Dia 1',
        exam_board: 'FUVEST',
        board: 'FUVEST',
        session_kind: 'fuvest_past',
        exam_date: '2026-11-29',
        error_date: '2026-11-29',
        area: 'FUVEST_D1_POR',
        reason: 'interpretacao',
      }),
      5
    ),
    normalizeErrorNote(
      makeError({
        id: 15,
        exam_id: null,
        origin: 'FUVEST 2026 1ª fase',
        board: 'FUVEST',
        error_date: '2026-11-30',
        area: 'FUVEST_CG',
        reason: 'lacuna',
      }),
      5
    ),
  ];

  const fuvestOnly = applyErrorFilters(
    fuvestErrors,
    { ...DEFAULT_ERROR_FILTERS, board: 'FUVEST', originType: 'fuvest_past' },
    '2026-11-30'
  );
  assert.deepEqual(
    fuvestOnly.items.map((i) => i.id).sort((a, b) => a - b),
    [14, 15]
  );

  const pastAll = applyErrorFilters(
    fuvestErrors,
    { ...DEFAULT_ERROR_FILTERS, originType: 'past_all' },
    '2026-11-30'
  );
  assert.ok(pastAll.items.some((i) => i.id === 14));
  assert.ok(pastAll.items.some((i) => i.id === 12));
});
