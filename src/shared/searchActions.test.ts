import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ACTIONS,
  damerauLevenshtein,
  normalizeQuery,
  parseParams,
  rankActions,
  runAction,
  type ActionRankContext,
  type ActionRunDeps,
} from './searchActions.ts';
import type { RunningTimer, Subject } from './types.ts';

const MOCK_SUBJECTS: Subject[] = [
  { id: 1, name: 'Matemática', color: '#B71C1C', icon: null, area: 'MT', daily_goal_min: 60, weekly_goal_min: 360, position: 0, archived: 0, deleted_at: null, created_at: 1, updated_at: 1 },
  { id: 2, name: 'Física', color: '#43A047', icon: null, area: 'CN', daily_goal_min: 60, weekly_goal_min: 360, position: 1, archived: 0, deleted_at: null, created_at: 1, updated_at: 1 },
  { id: 3, name: 'Química', color: '#10B981', icon: null, area: 'CN', daily_goal_min: 60, weekly_goal_min: 360, position: 2, archived: 0, deleted_at: null, created_at: 1, updated_at: 1 },
  { id: 4, name: 'Biologia', color: '#22C55E', icon: null, area: 'CN', daily_goal_min: 60, weekly_goal_min: 360, position: 3, archived: 0, deleted_at: null, created_at: 1, updated_at: 1 },
];

const BASE_CTX: ActionRankContext = {
  todayIso: '2026-11-28',
  subjects: MOCK_SUBJECTS,
  runningTimer: null,
};

const RUNNING_TIMER_CTX: ActionRankContext = {
  ...BASE_CTX,
  runningTimer: {
    id: 1,
    subject_id: 2,
    subject_name: 'Física',
    subject_color: '#43A047',
    book_id: null,
    task_id: null,
    started_at: Date.now() - 60_000,
    paused_total_sec: 0,
    paused_at: null,
    mode: 'stopwatch',
    pomodoro_state: null,
    updated_at: Date.now(),
  } satisfies RunningTimer,
};

test('normalizeQuery strips accents, punctuation and normalizes hyphens', () => {
  assert.equal(normalizeQuery('  Redação:   ENEM 2026!  '), 'redacao enem 2026');
  assert.equal(normalizeQuery('D-day da Prova'), 'dday da prova');
  assert.equal(normalizeQuery('Check-in de Sono'), 'checkin de sono');
});

test('damerauLevenshtein computes transpositions accurately', () => {
  assert.equal(damerauLevenshtein('redacao', 'redacoa'), 1);
  assert.equal(damerauLevenshtein('simulado', 'simulaod'), 1);
  assert.equal(damerauLevenshtein('adicionar', 'adicionr'), 1);
});

test('Spec §8 acceptance tests: all essay variations rank new-essay first', () => {
  const queries = [
    'adicionar redação',
    'add redação',
    'add redacao',
    'adc redaçao',
    'nova redacao',
    'criar uma redação',
    'quero escrever uma redação',
    'redação nova',
    'add red',
  ];
  for (const q of queries) {
    const res = rankActions(q, BASE_CTX);
    assert.equal(res.items[0]?.action.id, 'new-essay', `Expected new-essay first for "${q}", got "${res.items[0]?.action.id}"`);
  }
});

test('Spec §8 acceptance tests: task quick commands extract title, date and time', () => {
  const q1 = rankActions('nova tarefa estudar química amanhã 14h', BASE_CTX);
  assert.equal(q1.items[0]?.action.id, 'new-task');
  assert.equal(q1.items[0]?.params.title, 'Estudar química');
  assert.equal(q1.items[0]?.params.date, '2026-11-29');
  assert.equal(q1.items[0]?.params.time, '14:00');

  const q2 = rankActions('add tarefa ler capítulo 3 sexta', BASE_CTX);
  assert.equal(q2.items[0]?.action.id, 'new-task');
  assert.equal(q2.items[0]?.params.title, 'Ler capítulo 3');
  // 2026-11-28 is Saturday -> next Friday is 2026-12-04
  assert.equal(q2.items[0]?.params.date, '2026-12-04');

  const q3 = rankActions('lembrete revisar biologia hoje 20h', BASE_CTX);
  assert.equal(q3.items[0]?.action.id, 'new-task');
  assert.equal(q3.items[0]?.params.title, 'Revisar biologia');
  assert.equal(q3.items[0]?.params.date, '2026-11-28');
  assert.equal(q3.items[0]?.params.time, '20:00');
});

test('Spec §8 acceptance tests: event commands extract date and interval', () => {
  const q1 = rankActions('marcar compromisso sexta 10h às 11h', BASE_CTX);
  assert.equal(q1.items[0]?.action.id, 'new-event');
  assert.equal(q1.items[0]?.params.date, '2026-12-04');
  assert.equal(q1.items[0]?.params.time, '10:00');
  assert.equal(q1.items[0]?.params.endTime, '11:00');

  const q2 = rankActions('novo evento dentista dia 15', BASE_CTX);
  assert.equal(q2.items[0]?.action.id, 'new-event');
  assert.equal(q2.items[0]?.params.title, 'Dentista');
  assert.equal(q2.items[0]?.params.date, '2026-12-15');
});

test('Spec §8 acceptance tests: exam, book, error, grader, goal, dday, checkin, dayoff', () => {
  for (const q of ['registrar prova', 'fazer simulado', 'add simulado', 'novo simul']) {
    assert.equal(rankActions(q, BASE_CTX).items[0]?.action.id, 'new-exam', `Failed exam query: ${q}`);
  }

  for (const q of ['adc livro', 'cadastrar livro', 'novo livro dom casmurro']) {
    const r = rankActions(q, BASE_CTX);
    assert.equal(r.items[0]?.action.id, 'new-book', `Failed book query: ${q}`);
  }
  assert.equal(rankActions('novo livro dom casmurro', BASE_CTX).items[0]?.params.title, 'Dom casmurro');

  const err1 = rankActions('anotar erro de matemática', BASE_CTX);
  assert.equal(err1.items[0]?.action.id, 'new-error');
  assert.equal(err1.items[0]?.params.subject?.area, 'MT');

  const err2 = rankActions('errei questão de física', BASE_CTX);
  assert.equal(err2.items[0]?.action.id, 'new-error');
  assert.equal(err2.items[0]?.params.subject?.area, 'CN');

  for (const q of ['novo corretor', 'add professor corretor']) {
    assert.equal(rankActions(q, BASE_CTX).items[0]?.action.id, 'new-grader', `Failed grader: ${q}`);
  }

  for (const q of ['registrar ofensiva', 'adicionar questoes do dia']) {
    assert.equal(rankActions(q, BASE_CTX).items[0]?.action.id, 'log-question-streak', `Failed question streak create: ${q}`);
  }
  assert.equal(rankActions('abrir ofensiva de questoes', BASE_CTX).items[0]?.action.id, 'open-question-streak');

  for (const q of ['d-day', 'contagem regressiva', 'add data da prova']) {
    assert.equal(rankActions(q, BASE_CTX).items[0]?.action.id, 'new-dday', `Failed dday: ${q}`);
  }

  for (const q of ['check-in', 'como dormi', 'registrar sono']) {
    assert.equal(rankActions(q, BASE_CTX).items[0]?.action.id, 'new-checkin', `Failed checkin: ${q}`);
  }

  for (const q of ['folga', 'marcar dia livre']) {
    assert.equal(rankActions(q, BASE_CTX).items[0]?.action.id, 'open-dayoff', `Failed dayoff: ${q}`);
  }
});

test('Spec §8 acceptance tests: timer start/pause/stop respect isAvailable and extract subject', () => {
  const st1 = rankActions('iniciar timer de física', BASE_CTX);
  assert.equal(st1.items[0]?.action.id, 'start-timer');
  assert.equal(st1.items[0]?.params.subject?.id, 2);

  assert.equal(rankActions('estudar matemática', BASE_CTX).items[0]?.action.id, 'start-timer');
  assert.equal(rankActions('começar a estudar', BASE_CTX).items[0]?.action.id, 'start-timer');

  // Without running timer, pause/stop must not be suggested
  assert.equal(rankActions('pausar', BASE_CTX).items.some((i) => i.action.id === 'pause-timer'), false);

  // With running timer, start-timer is hidden and pause/stop win
  assert.equal(rankActions('pausar', RUNNING_TIMER_CTX).items[0]?.action.id, 'pause-timer');
  assert.equal(rankActions('pausa', RUNNING_TIMER_CTX).items[0]?.action.id, 'pause-timer');
  assert.equal(rankActions('parar timer', RUNNING_TIMER_CTX).items[0]?.action.id, 'stop-timer');
});

test('Spec §8 acceptance tests: settings, theme, backup, stats, milestones, danger zone, verb-only, noun-only', () => {
  assert.equal(rankActions('modo escuro', BASE_CTX).items[0]?.action.id, 'set-theme-dark');
  assert.equal(rankActions('tema escuro', BASE_CTX).items[0]?.action.id, 'set-theme-dark');
  assert.equal(rankActions('dark', BASE_CTX).items[0]?.action.id, 'set-theme-dark');
  assert.equal(rankActions('alternar tema', BASE_CTX).items[0]?.action.id, 'toggle-theme');

  for (const q of ['backup', 'salvar dados', 'fazer backup agora']) {
    assert.equal(rankActions(q, BASE_CTX).items[0]?.action.id, 'run-backup', `Failed backup: ${q}`);
  }

  assert.equal(rankActions('mudar formato da data', BASE_CTX).items[0]?.action.id, 'config-date-format');
  assert.equal(rankActions('data da saudação', BASE_CTX).items[0]?.action.id, 'config-date-format');

  assert.equal(rankActions('editar widgets', BASE_CTX).items[0]?.action.id, 'edit-widgets');
  assert.equal(rankActions('personalizar dashboard', BASE_CTX).items[0]?.action.id, 'edit-widgets');

  for (const q of ['ver estatísticas', 'abrir estatísticas', 'gráficos']) {
    assert.equal(rankActions(q, BASE_CTX).items[0]?.action.id, 'open-statistics', `Failed stats: ${q}`);
  }

  for (const q of ['ver conquistas', 'meus marcos', 'missões do dia']) {
    assert.equal(rankActions(q, BASE_CTX).items[0]?.action.id, 'open-milestones', `Failed milestones: ${q}`);
  }

  for (const q of ['apagar tudo', 'limpar dados']) {
    const r = rankActions(q, BASE_CTX);
    assert.equal(r.items[0]?.action.id, 'open-danger-zone');
  }

  // Verb-only "adicionar" returns verbOnly=true with up to 8 create actions
  const verbOnly = rankActions('adicionar', BASE_CTX);
  assert.equal(verbOnly.verbOnly, true);
  assert.equal(verbOnly.verbKind, 'create');
  assert.equal(verbOnly.items.length, 8);
  assert.ok(verbOnly.items.every((i) => i.action.verbs.includes('create')));

  // Noun-only "redação" returns both new-essay and open-essays with hasActionVerb=false
  const nounOnly = rankActions('redação', BASE_CTX);
  assert.equal(nounOnly.hasActionVerb, false);
  const ids = nounOnly.items.map((i) => i.action.id);
  assert.ok(ids.includes('new-essay'));
  assert.ok(ids.includes('open-essays'));
});

test('runAction executes quick task creation with 5s undo toast and safe danger-zone navigation', async () => {
  const navigated: string[] = [];
  const posted: Array<{ path: string; body: unknown }> = [];
  const deleted: string[] = [];
  const toasts: Array<{ message: string; durationMs?: number; undoAction?: () => Promise<void> | void }> = [];
  let searchOpen = true;
  let bumped = 0;

  const deps: ActionRunDeps = {
    navigate: (to) => navigated.push(to),
    startTimer: async () => {},
    pauseTimer: async () => {},
    resumeTimer: async () => {},
    stopTimer: async () => {},
    updateSettings: async () => {},
    setTheme: () => {},
    pushToast: (t) => toasts.push(t),
    bumpData: () => {
      bumped++;
    },
    api: {
      get: async <T,>() => ([] as unknown) as T,
      post: async <T,>(path: string, body?: unknown) => {
        posted.push({ path, body });
        return { id: 99, title: 'Estudar química' } as T;
      },
      del: async <T,>(path: string) => {
        deleted.push(path);
        return { ok: true } as T;
      },
    },
    setSearchOpen: (v) => {
      searchOpen = v;
    },
    subjects: MOCK_SUBJECTS,
    todayIso: '2026-11-28',
  };

  const quickTask = rankActions('nova tarefa estudar química amanhã 14h', BASE_CTX).items[0];
  await runAction(quickTask.action, quickTask.params, deps, null);

  assert.equal(searchOpen, false);
  assert.equal(bumped, 1);
  assert.equal(posted.length, 1);
  assert.equal(posted[0].path, '/tasks');
  assert.equal(toasts[0]?.durationMs, 5000);
  assert.ok(typeof toasts[0]?.undoAction === 'function');

  await toasts[0].undoAction!();
  assert.equal(deleted[0], '/tasks/99');

  // Danger zone strictly navigates and never calls delete or wipe endpoints
  const dangerAction = ACTIONS.find((a) => a.id === 'open-danger-zone')!;
  await runAction(dangerAction, parseParams('apagar tudo', BASE_CTX), deps, null);
  assert.equal(navigated[0], '/ajustes?section=zona-perigo');
  assert.equal(deleted.length, 1);
});

test('FUVEST global search actions match fuvest, usp, fases, nota final, redacao and prova queries cleanly', () => {
  for (const q of ['fuvest', 'usp', 'primeira fase', 'segunda fase', '2ª fase', 'nota final fuvest']) {
    const res = rankActions(q, BASE_CTX);
    assert.equal(
      res.items[0]?.action.id,
      'open-fuvest-past',
      `Expected open-fuvest-past first for "${q}", got "${res.items[0]?.action.id}"`
    );
  }

  for (const q of ['adicionar redação fuvest', 'nova redacao fuvest']) {
    const res = rankActions(q, BASE_CTX);
    assert.equal(
      res.items[0]?.action.id,
      'new-essay-fuvest',
      `Expected new-essay-fuvest first for "${q}", got "${res.items[0]?.action.id}"`
    );
  }

  for (const q of ['registrar prova fuvest', 'novo simulado fuvest']) {
    const res = rankActions(q, BASE_CTX);
    assert.equal(
      res.items[0]?.action.id,
      'new-exam-fuvest',
      `Expected new-exam-fuvest first for "${q}", got "${res.items[0]?.action.id}"`
    );
  }
});

