import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeCustomExamScore,
  decodeShareCode,
  diffPrelimVsFinal,
  encodeShareCode,
  evaluateAnswerVsOfficial,
  getAnswerKey,
  simulateWhatIfScore,
} from './customScoring.ts';
import { CUSTOM_STARTER_PRESETS, sanitizeTemplateForShare, type CustomExamBlueprint } from './customExam.ts';

test('certo/errado com anulação (+1 / -1 / 0) e corte por seção', () => {
  const bp = CUSTOM_STARTER_PRESETS[1].blueprint(); // ce_anulacao: sec0=50q min=10, sec1=70q min=21, overall=36
  const s0 = bp.sections[0];
  const s1 = bp.sections[1];
  const res = computeCustomExamScore(bp, {
    mode: 'quick',
    quickSections: {
      [s0.id]: { correct: 30, wrong: 10, blank: 10, annulled: 0 }, // 20 pts (ok >= 10)
      [s1.id]: { correct: 30, wrong: 20, blank: 20, annulled: 0 }, // 10 pts (< 21!)
    },
  });
  assert.equal(res.obtained, 30);
  assert.equal(res.max, 120);
  assert.equal(res.sections[0].passed_cutoff, true);
  assert.equal(res.sections[1].passed_cutoff, false);
  assert.equal(res.sections[1].cutoff_gap, -11);
  assert.equal(res.passed_overall, false);
  assert.equal(res.overall_cutoff_gap, -6);
});

test('regras de anuladas: grant_all, redistribute e discard', () => {
  const makeBp = (rule: 'grant_all' | 'redistribute' | 'discard'): CustomExamBlueprint => ({
    schema_version: 1,
    days_count: 1,
    total_duration_min: 60,
    phases: [{ id: 'p1', name: 'P1', day_index: 1, date: null, duration_min: 60, cutoff_score: null }],
    sections: [
      {
        id: 's1',
        group_name: 'G',
        phase_id: 'p1',
        name: 'S1',
        subject_id: null,
        question_type: 'mc5',
        start_question: 1,
        question_count: 10,
        weight: 1,
        points_per_correct: null,
        penalty_per_wrong: null,
        points_blank: null,
        max_points_override: null,
        min_score: null,
      },
    ],
    scoring: {
      points_per_correct: 1,
      penalty_per_wrong: 0,
      points_blank: 0,
      annulled_rule: rule,
      decimal_precision: 2,
      overall_cutoff_score: null,
      overall_cutoff_percent: null,
      tie_breakers: [],
    },
    essay_slots: [],
    syllabus_items: [],
  });

  // 6 correct, 2 wrong, 0 blank, 2 annulled out of 10
  const rGrant = computeCustomExamScore(makeBp('grant_all'), {
    mode: 'quick',
    quickSections: { s1: { correct: 6, wrong: 2, blank: 0, annulled: 2 } },
  });
  assert.equal(rGrant.obtained, 8);
  assert.equal(rGrant.max, 10);

  const rRedist = computeCustomExamScore(makeBp('redistribute'), {
    mode: 'quick',
    quickSections: { s1: { correct: 6, wrong: 2, blank: 0, annulled: 2 } },
  });
  assert.equal(rRedist.obtained, 7.5); // 6 * (10 / 8)
  assert.equal(rRedist.max, 10);

  const rDiscard = computeCustomExamScore(makeBp('discard'), {
    mode: 'quick',
    quickSections: { s1: { correct: 6, wrong: 2, blank: 0, annulled: 2 } },
  });
  assert.equal(rDiscard.obtained, 6);
  assert.equal(rDiscard.max, 8);
  assert.equal(rDiscard.percent, 75);
});

test('pesos e notas quebradas sem erro de ponto flutuante', () => {
  const bp = CUSTOM_STARTER_PRESETS[2].blueprint(); // por_pesos
  bp.scoring.points_per_correct = 0.3;
  bp.scoring.penalty_per_wrong = 0.1;
  bp.scoring.decimal_precision = 2;
  const s0 = bp.sections[0]; // 15q w=1
  const s1 = bp.sections[1]; // 10q w=1
  const s2 = bp.sections[2]; // 35q w=2
  const res = computeCustomExamScore(bp, {
    mode: 'quick',
    quickSections: {
      [s0.id]: { correct: 10, wrong: 3, blank: 2, annulled: 0 }, // (3.0 - 0.3)*1 = 2.7
      [s1.id]: { correct: 5, wrong: 0, blank: 5, annulled: 0 }, // 1.5
      [s2.id]: { correct: 20, wrong: 5, blank: 10, annulled: 0 }, // (6.0 - 0.5)*2 = 11.0
    },
    essays: {
      [bp.essay_slots[0].id]: {
        slot_id: bp.essay_slots[0].id,
        score: null,
        criteria_scores: {
          [bp.essay_slots[0].criteria[0].id]: { score: 12 },
          [bp.essay_slots[0].criteria[1].id]: { score: 6 },
          [bp.essay_slots[0].criteria[2].id]: { score: 5 },
        },
        penalties_applied: [bp.essay_slots[0].penalties[0].id], // -1
      },
    },
  });
  assert.equal(res.objective_obtained, 15.2);
  assert.equal(res.essay_obtained, 22);
  assert.equal(res.obtained, 37.2);
});

test('evaluateAnswerVsOfficial suporta mc4/mc5/ce/vf/sum/numeric com tolerância', () => {
  assert.equal(evaluateAnswerVsOfficial('mc5', 'c', 'C'), 'correct');
  assert.equal(evaluateAnswerVsOfficial('ce', 'E', 'C'), 'wrong');
  assert.equal(evaluateAnswerVsOfficial('sum', '19', '19'), 'correct');
  assert.equal(evaluateAnswerVsOfficial('numeric', '3,14', '3.15', 0.02), 'correct');
  assert.equal(evaluateAnswerVsOfficial('numeric', '3.20', '3.15', 0.02), 'wrong');
  assert.equal(evaluateAnswerVsOfficial('mc4', '', 'A'), 'blank');
});

test('simulador "se eu acertar X" e diff preliminar x definitivo', () => {
  const bp = CUSTOM_STARTER_PRESETS[1].blueprint(); // +1/-1
  const s0 = bp.sections[0];
  const s1 = bp.sections[1];
  const cur = computeCustomExamScore(bp, {
    mode: 'quick',
    quickSections: {
      [s0.id]: { correct: 25, wrong: 5, blank: 20, annulled: 0 }, // 20
      [s1.id]: { correct: 25, wrong: 10, blank: 35, annulled: 0 }, // 15 -> total 35 (< 36)
    },
  });
  // Converting 1 wrong (+1 - (-1) = +2 pts!) turns 35 -> 37 (passes overall cutoff 36)
  const sim = simulateWhatIfScore(bp, cur, { [s1.id]: 1 });
  assert.equal(sim.delta, 2);
  assert.equal(sim.obtained, 37);
  assert.equal(sim.passed_overall, true);

  const k1 = getAnswerKey(s0.id, 1);
  const k2 = getAnswerKey(s0.id, 2);
  const diffs = diffPrelimVsFinal(
    { [k1]: { answer: 'C' }, [k2]: { answer: 'E' } },
    { [k1]: { answer: 'E' }, [k2]: { annulled: true } }
  );
  assert.equal(diffs.length, 2);
  assert.equal(diffs.find((d) => d.key === k1)?.change, 'answer_changed');
  assert.equal(diffs.find((d) => d.key === k2)?.change, 'annulled');
});

test('share code round-trip preserves structure and omits subject_id', () => {
  const bp = CUSTOM_STARTER_PRESETS[0].blueprint();
  bp.sections[0].subject_id = 42;
  const sanitized = sanitizeTemplateForShare({
    id: 99,
    name: 'Prova Teste',
    board_name: 'FGV',
    institution: 'ABC',
    role_or_course: 'Cargo',
    color: '#8B5CF6',
    icon: 'award',
    favorite: 1,
    archived: 0,
    current_version: 2,
    primary_date: null,
    total_questions: 60,
    total_duration_min: 240,
    total_max_score: 60,
    blueprint: bp,
    deleted_at: null,
    created_at: 0,
    updated_at: 0,
  });
  const code = encodeShareCode(sanitized);
  assert.ok(code.startsWith('NEXO-EX1:'));
  const decoded = decodeShareCode(code) as typeof sanitized;
  assert.equal(decoded.template.name, 'Prova Teste');
  assert.equal(decoded.template.blueprint.sections[0].subject_id, null);
});
