import test from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import {
  CUSTOM_STARTER_PRESETS,
  computeBlueprintStats,
  computeSectionMaxScore,
  normalizeNameKey,
  sanitizeTemplateForShare,
  validateCustomBlueprint,
  type CustomExamTemplate,
} from './customExam.ts';
import { applyPendingMigrations } from './backend/schema.ts';
import { BACKUP_TABLES } from './backend/backup.ts';
import { registerCustomExamRoutes } from './backend/routes/customExamRoutes.ts';
import type { AppRouterLike, BackendPlatform, DbLike } from './backend/types.ts';

function makeTestBackend() {
  const sqlite = new Database(':memory:');
  const dbLike: DbLike = {
    exec: (sql: string) => sqlite.exec(sql),
    prepare: (sql: string) => {
      const stmt = sqlite.prepare(sql);
      return {
        get: (...params: unknown[]) => stmt.get(...params),
        all: (...params: unknown[]) => stmt.all(...params),
        run: (...params: unknown[]) => stmt.run(...params),
      };
    },
    transaction: <T extends (...args: unknown[]) => unknown>(fn: T) =>
      sqlite.transaction(fn) as unknown as T,
    pragma: (p: string) => sqlite.pragma(p),
  };
  applyPendingMigrations(dbLike);

  const handlers = new Map<string, (req: any, res: any) => unknown>();
  const router: AppRouterLike = {
    get: (path, h) => handlers.set(`GET ${path}`, h),
    post: (path, h) => handlers.set(`POST ${path}`, h),
    put: (path, h) => handlers.set(`PUT ${path}`, h),
    patch: (path, h) => handlers.set(`PATCH ${path}`, h),
    delete: (path, h) => handlers.set(`DELETE ${path}`, h),
  };
  registerCustomExamRoutes(router, dbLike, {} as BackendPlatform);

  async function dispatch(method: string, fullUrl: string, body?: unknown) {
    const [pathOnly, qs = ''] = fullUrl.split('?');
    const query: Record<string, string> = {};
    new URLSearchParams(qs).forEach((v, k) => (query[k] = v));

    let matched: ((req: any, res: any) => unknown) | null = null;
    let params: Record<string, string> = {};
    for (const [key, fn] of handlers.entries()) {
      const [m, pat] = key.split(' ');
      if (m !== method) continue;
      const pParts = pat.split('/').filter(Boolean);
      const uParts = pathOnly.split('/').filter(Boolean);
      if (pParts.length !== uParts.length) continue;
      const curParams: Record<string, string> = {};
      let ok = true;
      for (let i = 0; i < pParts.length; i++) {
        if (pParts[i].startsWith(':')) curParams[pParts[i].slice(1)] = uParts[i];
        else if (pParts[i] !== uParts[i]) {
          ok = false;
          break;
        }
      }
      if (ok) {
        matched = fn;
        params = curParams;
        break;
      }
    }
    assert.ok(matched, `No route for ${method} ${pathOnly}`);
    let statusCode = 200;
    let payload: any = null;
    const res = {
      status: (c: number) => {
        statusCode = c;
        return res;
      },
      json: (d: unknown) => {
        payload = d;
        return res;
      },
      send: (d: unknown) => {
        payload = d;
        return res;
      },
    };
    await matched({ params, query, body: body ?? {} }, res);
    return { status: statusCode, data: payload };
  }

  return { sqlite, dbLike, dispatch };
}

test('all 4 custom starter presets pass validation with zero blocking errors', () => {
  for (const preset of CUSTOM_STARTER_PRESETS) {
    const bp = preset.blueprint();
    const issues = validateCustomBlueprint({ name: preset.title }, bp);
    const errors = issues.filter((i) => i.level === 'error');
    assert.equal(errors.length, 0, `Preset ${preset.id} had errors: ${errors.map((e) => e.message).join('; ')}`);
    const stats = computeBlueprintStats(bp);
    assert.ok(stats.totalQuestions > 0);
    assert.ok(stats.totalMaxScore > 0);
  }
});

test('validation catches overlapping numbering, invalid cutoffs, and empty name', () => {
  const bp = CUSTOM_STARTER_PRESETS[0].blueprint();
  bp.sections[1].start_question = 10; // overlaps 1..20
  bp.scoring.overall_cutoff_score = 9999; // exceeds max
  const issues = validateCustomBlueprint({ name: '' }, bp);
  assert.ok(issues.some((i) => i.level === 'error' && i.step === 1));
  assert.ok(issues.some((i) => i.level === 'warning' && i.step === 2));
  assert.ok(issues.some((i) => i.level === 'error' && i.step === 4));
});

test('normalizeNameKey prevents accented duplicate subject names', () => {
  assert.equal(normalizeNameKey('Língua Portuguesa'), normalizeNameKey('  lingua   portuguesa '));
  assert.equal(normalizeNameKey('Ciências da Natureza'), normalizeNameKey('ciencias da natureza'));
});

test('computeSectionMaxScore handles V/F propositions and weights', () => {
  const bp = CUSTOM_STARTER_PRESETS[0].blueprint();
  const sec = { ...bp.sections[0], question_type: 'vf' as const, question_count: 10, vf_propositions: 4, weight: 1.5 };
  assert.equal(computeSectionMaxScore(sec, bp.scoring), 60);
});

test('custom tables are registered in BACKUP_TABLES', () => {
  const set = new Set<string>(BACKUP_TABLES);
  assert.ok(set.has('custom_exam_templates'));
  assert.ok(set.has('custom_exam_template_versions'));
  assert.ok(set.has('custom_syllabus_progress'));
});

test('custom exam routes: CRUD, immutable versioning on edit, favorite, duplicate, archive, draft, syllabus, and past grouping', async () => {
  const { sqlite, dispatch } = makeTestBackend();
  try {
    const presetBp = CUSTOM_STARTER_PRESETS[2].blueprint(); // por_pesos
    presetBp.syllabus_items = [{ id: 'top_1', section_id: presetBp.sections[0].id, title: 'Crase' }];

    // Create template with auto subject creation
    const created = await dispatch('POST', '/custom-exams/templates', {
      name: 'Concurso TRF Analista',
      board_name: 'FGV',
      institution: 'TRF',
      role_or_course: 'Analista Judiciário',
      color: '#8B5CF6',
      icon: 'scale',
      auto_create_subjects: true,
      blueprint: presetBp,
    });
    assert.equal(created.status, 201);
    const tpl = created.data as CustomExamTemplate;
    assert.equal(tpl.current_version, 1);
    assert.equal(tpl.total_questions, 60);

    // Ensure exam created from v1 keeps frozen snapshot
    const exRes = await dispatch('POST', `/custom-exams/templates/${tpl.id}/create-exam`, {
      kind: 'past',
      exam_edition: '2025',
      date: '2025-11-10',
    });
    assert.equal(exRes.status, 201);
    const examId = exRes.data.id as number;
    const examRowV1 = sqlite
      .prepare('SELECT custom_template_version, custom_snapshot_json FROM exams WHERE id = ?')
      .get(examId) as { custom_template_version: number; custom_snapshot_json: string };
    assert.equal(examRowV1.custom_template_version, 1);

    // Edit template blueprint -> bumps to v2, old exam snapshot stays at v1!
    const modifiedBp = JSON.parse(JSON.stringify(tpl.blueprint));
    modifiedBp.sections[0].question_count = 30;
    const updated = await dispatch('PUT', `/custom-exams/templates/${tpl.id}`, {
      name: 'Concurso TRF Analista',
      board_name: 'FGV',
      institution: 'TRF',
      role_or_course: 'Analista Judiciário',
      color: '#8B5CF6',
      icon: 'scale',
      blueprint: modifiedBp,
    });
    assert.equal(updated.status, 200);
    assert.equal(updated.data.current_version, 2);
    assert.equal(updated.data.total_questions, 75);

    const examRowAfter = sqlite
      .prepare('SELECT custom_template_version, custom_snapshot_json FROM exams WHERE id = ?')
      .get(examId) as { custom_template_version: number; custom_snapshot_json: string };
    assert.equal(examRowAfter.custom_template_version, 1);
    assert.equal(JSON.parse(examRowAfter.custom_snapshot_json).sections[0].question_count, 15);

    // Sanitize share omits subject_id and user data
    const shared = sanitizeTemplateForShare(updated.data as CustomExamTemplate);
    assert.equal(shared.format, 'nexo-custom-exam-v1');
    assert.ok(shared.template.blueprint.sections.every((s) => s.subject_id === null));

    // Favorite, duplicate, archive, syllabus progress
    assert.equal((await dispatch('PATCH', `/custom-exams/templates/${tpl.id}/favorite`, { favorite: true })).data.favorite, 1);
    assert.equal((await dispatch('PUT', `/custom-exams/templates/${tpl.id}/syllabus/top_1`, { studied: true })).data.studied, 1);
    const dup = await dispatch('POST', `/custom-exams/templates/${tpl.id}/duplicate`);
    assert.equal(dup.status, 201);
    assert.match(dup.data.name, /\(cópia\)/);

    const past = await dispatch('GET', '/custom-exams/past');
    assert.equal(past.status, 200);
    assert.equal(past.data.length, 1);
    assert.equal(past.data[0].board_name, 'FGV');
    assert.equal(past.data[0].year_label, '2025');

    // Draft save & load & clear
    await dispatch('PUT', '/custom-exams/draft', { name: 'Rascunho teste', step: 2 });
    assert.equal((await dispatch('GET', '/custom-exams/draft')).data.name, 'Rascunho teste');
    await dispatch('DELETE', '/custom-exams/draft');
    assert.equal((await dispatch('GET', '/custom-exams/draft')).data, null);

    // Soft-delete hides template from list
    await dispatch('DELETE', `/custom-exams/templates/${dup.data.id}`);
    const listAfterDel = await dispatch('GET', '/custom-exams/templates');
    assert.equal(listAfterDel.data.length, 1);
  } finally {
    sqlite.close();
  }
});

test('customExamRoutes Stage 2-4: state, prelim/final diff, essay, push-errors dedupe, schedule confirm, calendar sync, share import', async () => {
  const { sqlite, dispatch } = makeTestBackend();
  try {
    const preset = CUSTOM_STARTER_PRESETS.find((p) => p.id === 'por_pesos')!;
    const bp = preset.blueprint();
    bp.phases[0].date = '2027-05-15';
    bp.syllabus_items = [
      { id: 'top_1', section_id: bp.sections[0].id, title: 'Interpretação de texto' },
    ];

    const created = await dispatch('POST', '/custom-exams/templates', {
      name: 'TJ-GO Analista',
      board_name: 'FGV',
      primary_date: '2027-05-15',
      auto_create_subjects: true,
      blueprint: bp,
    });
    assert.equal(created.status, 201);
    const tplId = created.data.id;

    const examRes = await dispatch('POST', `/custom-exams/templates/${tplId}/create-exam`, {
      kind: 'simulado',
      name: 'Simulado 01',
    });
    assert.equal(examRes.status, 201);
    const examId = examRes.data.id;

    const sec0 = bp.sections[0];
    const qKey1 = `${sec0.id}:1`;
    const qKey2 = `${sec0.id}:2`;
    const savedState = await dispatch('PUT', `/custom-exams/exams/${examId}/state`, {
      mode: 'sheet',
      official_stage: 'prelim',
      answers: {
        [qKey1]: { choice: 'A', confidence: 'certeza', topic_id: 'top_1' },
        [qKey2]: { choice: 'B', confidence: 'duvida' },
      },
      prelim_key: {
        [qKey1]: { answer: 'A' },
        [qKey2]: { answer: 'C' },
      },
      status: 'done',
      goals: { [sec0.id]: 80 },
    });
    assert.equal(savedState.status, 200);
    assert.equal(savedState.data.score.total_correct, 1);
    assert.equal(savedState.data.score.total_wrong, 1);

    // Switch to final key with qKey2 annulled -> diff detected & score updated
    const finalState = await dispatch('PUT', `/custom-exams/exams/${examId}/state`, {
      official_stage: 'final',
      final_key: {
        [qKey1]: { answer: 'A' },
        [qKey2]: { annulled: true },
      },
    });
    assert.equal(finalState.status, 200);
    assert.equal(finalState.data.key_diff.length, 1);
    assert.equal(finalState.data.key_diff[0].change, 'annulled');
    assert.ok(finalState.data.score.obtained > savedState.data.score.obtained);

    // Essay save with AI estimate flag
    const slot = bp.essay_slots[0];
    const essayRes = await dispatch('POST', `/custom-exams/exams/${examId}/essays/${slot.id}`, {
      theme: 'Justiça digital',
      text: 'Texto de exemplo com mais de trinta caracteres para teste.',
      line_count: 25,
      is_ai_estimate: true,
      criteria_scores: {
        [slot.criteria[0].id]: { score: 12, comment: 'Bom' },
      },
      penalties_applied: [],
    });
    assert.equal(essayRes.status, 200);
    assert.equal(essayRes.data.essays[slot.id].is_ai_estimate, true);
    assert.equal(essayRes.data.score.essay_obtained, 12);

    // Push errors with dedupe
    const push1 = await dispatch('POST', `/custom-exams/exams/${examId}/push-errors`, {
      items: [{ section_id: sec0.id, question_number: 2, topic_id: 'top_1', reason: 'duvida' }],
    });
    assert.equal(push1.data.inserted, 1);
    assert.equal(push1.data.skipped, 0);
    const push2 = await dispatch('POST', `/custom-exams/exams/${examId}/push-errors`, {
      items: [{ section_id: sec0.id, question_number: 2, topic_id: 'top_1', reason: 'duvida' }],
    });
    assert.equal(push2.data.inserted, 0);
    assert.equal(push2.data.skipped, 1);

    // Schedule suggest is read-only; confirm creates tasks
    const tasksBefore = sqlite.prepare('SELECT COUNT(*) as c FROM tasks').get() as { c: number };
    const sug = await dispatch('POST', `/custom-exams/exams/${examId}/suggest-schedule`);
    assert.ok(Array.isArray(sug.data.suggestions) && sug.data.suggestions.length > 0);
    const tasksAfterSug = sqlite.prepare('SELECT COUNT(*) as c FROM tasks').get() as { c: number };
    assert.equal(tasksBefore.c, tasksAfterSug.c);

    const conf = await dispatch('POST', `/custom-exams/exams/${examId}/confirm-schedule`, {
      blocks: [
        {
          title: sug.data.suggestions[0].title,
          date: sug.data.suggestions[0].date,
          duration_min: 45,
        },
      ],
    });
    assert.equal(conf.status, 201);
    assert.equal(conf.data.created, 1);

    // Calendar & dday sync (idempotent)
    const cal1 = await dispatch('POST', `/custom-exams/templates/${tplId}/sync-calendar`);
    assert.ok(cal1.data.created_events >= 1);
    assert.equal(cal1.data.created_dday, true);
    const cal2 = await dispatch('POST', `/custom-exams/templates/${tplId}/sync-calendar`);
    assert.equal(cal2.data.created_events, 0);
    assert.equal(cal2.data.created_dday, false);

    // Share import strips foreign subject_id
    const exported = sanitizeTemplateForShare(created.data as CustomExamTemplate);
    const imported = await dispatch('POST', '/custom-exams/import', { payload: exported });
    assert.equal(imported.status, 201);
    assert.equal(imported.data.blueprint.sections[0].subject_id, null);
    assert.equal(imported.data.name, 'TJ-GO Analista');
  } finally {
    sqlite.close();
  }
});
