export type CustomQuestionType =
  | 'mc4'
  | 'mc5'
  | 'ce'
  | 'vf'
  | 'sum'
  | 'numeric'
  | 'discursive';

export type CustomAnnulledRule = 'grant_all' | 'redistribute' | 'discard';

export interface CustomPhaseDef {
  id: string;
  name: string;
  day_index: number;
  date: string | null;
  duration_min: number | null;
  cutoff_score: number | null;
}

export interface CustomSyllabusItem {
  id: string;
  section_id: string;
  title: string;
  group_label?: string | null;
  linked_syllabus_key?: string | null;
}

export interface CustomSectionDef {
  id: string;
  group_name: string;
  phase_id: string;
  name: string;
  subject_id: number | null;
  subject_name?: string | null;
  enem_area?: 'LC' | 'CH' | 'CN' | 'MT' | 'RED' | 'OUTRA' | null;
  question_type: CustomQuestionType;
  start_question: number;
  question_count: number;
  weight: number;
  points_per_correct: number | null; // null = inherit global scoring
  penalty_per_wrong: number | null; // positive number to subtract, null = inherit global
  points_blank: number | null; // null = inherit global
  max_points_override: number | null; // e.g., discursive total max points
  min_score: number | null; // cutoff inside this section
  vf_propositions?: number; // for 'vf' (default 4)
  numeric_tolerance?: number | null; // for 'numeric'
  color?: string | null;
}

export interface CustomScoringRules {
  points_per_correct: number;
  penalty_per_wrong: number; // stored as >= 0; subtracted on wrong answers
  points_blank: number;
  annulled_rule: CustomAnnulledRule;
  decimal_precision: number; // 0..4
  overall_cutoff_score: number | null;
  overall_cutoff_percent: number | null;
  tie_breakers: string[];
}

export interface CustomEssayCriterion {
  id: string;
  name: string;
  description: string;
  max_points: number;
  levels: number[];
}

export interface CustomEssayPenalty {
  id: string;
  label: string;
  points: number; // positive value subtracted
}

export interface CustomEssaySlot {
  id: string;
  title: string;
  phase_id: string | null;
  genre: string;
  min_lines: number | null;
  max_lines: number | null;
  max_score: number;
  min_score: number | null;
  criteria: CustomEssayCriterion[];
  penalties: CustomEssayPenalty[];
  zero_reasons: string[];
}

export interface CustomExamBlueprint {
  schema_version: 1;
  phases: CustomPhaseDef[];
  sections: CustomSectionDef[];
  scoring: CustomScoringRules;
  essay_slots: CustomEssaySlot[];
  syllabus_items: CustomSyllabusItem[];
  days_count: number;
  total_duration_min: number;
}

export interface CustomExamSyllabusStats {
  total: number;
  studied: number;
  reviewed: number;
  studied_pct: number;
  reviewed_pct: number;
}

export interface CustomExamTemplate {
  id: number;
  name: string;
  board_name: string | null;
  institution: string | null;
  role_or_course: string | null;
  color: string;
  icon: string;
  favorite: number;
  archived: number;
  current_version: number;
  primary_date: string | null;
  total_questions: number;
  total_duration_min: number;
  total_max_score: number;
  blueprint: CustomExamBlueprint;
  exam_count?: number;
  last_score_obtained?: number | null;
  last_score_max?: number | null;
  last_percent?: number | null;
  last_exam_date?: string | null;
  syllabus_stats?: CustomExamSyllabusStats;
  deleted_at: number | null;
  created_at: number;
  updated_at: number;
}

export interface CustomExamTemplateVersion {
  id: number;
  template_id: number;
  version: number;
  blueprint: CustomExamBlueprint;
  note: string | null;
  created_at: number;
}

export interface CustomExamDraft {
  name: string;
  board_name: string;
  institution: string;
  role_or_course: string;
  color: string;
  icon: string;
  primary_date: string;
  blueprint: CustomExamBlueprint;
  editing_template_id: number | null;
  step: number;
  updated_at: number;
}

export interface CustomValidationIssue {
  level: 'error' | 'warning';
  step: number;
  message: string;
}

export interface CustomPastGroup {
  board_name: string;
  year_label: string;
  template_id: number;
  template_name: string;
  template_color: string;
  template_icon: string;
  exams: Array<{
    id: number;
    name: string;
    date: string;
    status: string;
    exam_edition: string | null;
    custom_phase_key: string | null;
    percent: number | null;
    score_obtained: number | null;
    score_max: number | null;
  }>;
}

export const CUSTOM_QUESTION_TYPE_META: Record<
  CustomQuestionType,
  { label: string; short: string; desc: string }
> = {
  mc4: { label: 'Múltipla escolha (A–D)', short: 'A–D', desc: '4 alternativas, 1 correta' },
  mc5: { label: 'Múltipla escolha (A–E)', short: 'A–E', desc: '5 alternativas, 1 correta' },
  ce: { label: 'Certo / Errado', short: 'C/E', desc: 'Julgamento binário (ex.: Cebraspe)' },
  vf: { label: 'Verdadeiro / Falso', short: 'V/F', desc: 'Proposições múltiplas por questão' },
  sum: { label: 'Somatória', short: 'Soma', desc: 'Soma dos códigos corretos (01, 02, 04...)' },
  numeric: { label: 'Numérica', short: 'Num.', desc: 'Resposta numérica com tolerância' },
  discursive: { label: 'Discursiva', short: 'Disc.', desc: 'Correção manual por pontuação' },
};

export const CUSTOM_ANNULLED_RULE_META: Record<
  CustomAnnulledRule,
  { label: string; desc: string }
> = {
  grant_all: {
    label: 'Ponto para todos',
    desc: 'Questão anulada soma a pontuação integral para o candidato.',
  },
  redistribute: {
    label: 'Redistribuir peso',
    desc: 'Os pontos da questão anulada são redistribuídos nas questões válidas da seção.',
  },
  discard: {
    label: 'Descartar do total',
    desc: 'Remove a questão anulada tanto da nota obtida quanto da nota máxima.',
  },
};

export const CUSTOM_ICON_OPTIONS = [
  'graduation-cap',
  'landmark',
  'briefcase',
  'shield',
  'stethoscope',
  'scale',
  'book-open',
  'award',
  'calculator',
  'cpu',
  'flask',
  'compass',
  'file-check',
  'sparkles',
] as const;

export type CustomIconKey = (typeof CUSTOM_ICON_OPTIONS)[number];

export const CUSTOM_COLOR_OPTIONS = [
  '#8B5CF6',
  '#3B82F6',
  '#06B6D4',
  '#10B981',
  '#F59E0B',
  '#F97316',
  '#EC4899',
  '#EF4444',
  '#6366F1',
  '#64748B',
] as const;

export function makeCustomId(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 8)}${Date.now().toString(36).slice(-4)}`;
}

export function normalizeNameKey(raw: string): string {
  return String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, ' ');
}

export function getSectionAreaKey(sectionId: string): string {
  return `CUSTOM:${sectionId}`;
}

export function roundScore(value: number, precision = 2): number {
  const p = Math.max(0, Math.min(4, Math.floor(precision)));
  const factor = Math.pow(10, p);
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

export function computeSectionMaxScore(
  section: CustomSectionDef,
  scoring: CustomScoringRules
): number {
  const count = Math.max(0, Number(section.question_count) || 0);
  const weight = Number(section.weight) > 0 ? Number(section.weight) : 1;
  if (section.max_points_override !== null && Number.isFinite(Number(section.max_points_override))) {
    return roundScore(Math.max(0, Number(section.max_points_override)) * weight, scoring.decimal_precision);
  }
  const perCorrect =
    section.points_per_correct !== null && Number.isFinite(Number(section.points_per_correct))
      ? Number(section.points_per_correct)
      : scoring.points_per_correct;
  const effectiveUnits =
    section.question_type === 'vf'
      ? count * Math.max(1, Number(section.vf_propositions) || 4)
      : count;
  return roundScore(effectiveUnits * Math.max(0, perCorrect) * weight, scoring.decimal_precision);
}

export function computeBlueprintStats(blueprint: CustomExamBlueprint): {
  totalQuestions: number;
  totalObjectiveMax: number;
  totalEssayMax: number;
  totalMaxScore: number;
  sectionCount: number;
  phaseCount: number;
  totalDurationMin: number;
} {
  const sections = Array.isArray(blueprint.sections) ? blueprint.sections : [];
  const essays = Array.isArray(blueprint.essay_slots) ? blueprint.essay_slots : [];
  const phases = Array.isArray(blueprint.phases) ? blueprint.phases : [];
  const scoring = blueprint.scoring ?? {
    points_per_correct: 1,
    penalty_per_wrong: 0,
    points_blank: 0,
    annulled_rule: 'grant_all' as CustomAnnulledRule,
    decimal_precision: 2,
    overall_cutoff_score: null,
    overall_cutoff_percent: null,
    tie_breakers: [],
  };

  let totalQuestions = 0;
  let totalObjectiveMax = 0;
  for (const s of sections) {
    totalQuestions += Math.max(0, Math.floor(Number(s.question_count) || 0));
    totalObjectiveMax += computeSectionMaxScore(s, scoring);
  }
  let totalEssayMax = 0;
  for (const es of essays) {
    totalEssayMax += Math.max(0, Number(es.max_score) || 0);
  }
  const totalMaxScore = roundScore(totalObjectiveMax + totalEssayMax, scoring.decimal_precision);
  const phaseDurationSum = phases.reduce((acc, ph) => acc + Math.max(0, Number(ph.duration_min) || 0), 0);
  const totalDurationMin =
    Number(blueprint.total_duration_min) > 0 ? Number(blueprint.total_duration_min) : phaseDurationSum;

  return {
    totalQuestions,
    totalObjectiveMax: roundScore(totalObjectiveMax, scoring.decimal_precision),
    totalEssayMax: roundScore(totalEssayMax, scoring.decimal_precision),
    totalMaxScore,
    sectionCount: sections.length,
    phaseCount: Math.max(1, phases.length),
    totalDurationMin,
  };
}

export function validateCustomBlueprint(
  meta: { name: string },
  blueprint: CustomExamBlueprint
): CustomValidationIssue[] {
  const issues: CustomValidationIssue[] = [];

  if (!meta.name || meta.name.trim().length < 2) {
    issues.push({
      level: 'error',
      step: 1,
      message: 'Informe um nome com pelo menos 2 caracteres para o modelo.',
    });
  }

  if (!Array.isArray(blueprint.phases) || blueprint.phases.length === 0) {
    issues.push({
      level: 'error',
      step: 1,
      message: 'Adicione pelo menos uma fase ou dia de prova.',
    });
  }

  if (!Array.isArray(blueprint.sections) || blueprint.sections.length === 0) {
    issues.push({
      level: 'error',
      step: 2,
      message: 'Adicione pelo menos uma seção ou disciplina.',
    });
    return issues;
  }

  const phaseIds = new Set(blueprint.phases.map((p) => p.id));
  const seenNamesByPhase = new Map<string, string>();
  const rangesByPhase = new Map<string, Array<{ start: number; end: number; name: string }>>();

  for (const s of blueprint.sections) {
    if (!s.name.trim()) {
      issues.push({
        level: 'error',
        step: 2,
        message: 'Há uma seção sem nome definido.',
      });
    }
    if (!Number.isFinite(s.question_count) || s.question_count <= 0) {
      issues.push({
        level: 'error',
        step: 2,
        message: `A seção "${s.name || 'sem nome'}" precisa ter ao menos 1 questão.`,
      });
    }
    if (!Number.isFinite(s.weight) || s.weight <= 0) {
      issues.push({
        level: 'error',
        step: 2,
        message: `A seção "${s.name || 'sem nome'}" precisa ter peso maior que zero.`,
      });
    }
    if (!phaseIds.has(s.phase_id)) {
      issues.push({
        level: 'warning',
        step: 2,
        message: `A seção "${s.name}" está vinculada a uma fase inexistente.`,
      });
    }

    const nameKey = `${s.phase_id}::${normalizeNameKey(s.name)}`;
    if (s.name.trim() && seenNamesByPhase.has(nameKey)) {
      issues.push({
        level: 'warning',
        step: 2,
        message: `Nome de disciplina duplicado na mesma fase: "${s.name}".`,
      });
    } else if (s.name.trim()) {
      seenNamesByPhase.set(nameKey, s.name);
    }

    const start = Math.max(1, Math.floor(s.start_question || 1));
    const end = start + Math.max(1, Math.floor(s.question_count || 1)) - 1;
    const list = rangesByPhase.get(s.phase_id) ?? [];
    for (const prev of list) {
      if (start <= prev.end && end >= prev.start) {
        issues.push({
          level: 'warning',
          step: 2,
          message: `Numeração sobreposta na mesma fase entre "${prev.name}" (${prev.start}–${prev.end}) e "${s.name}" (${start}–${end}).`,
        });
      }
    }
    list.push({ start, end, name: s.name || 'Seção' });
    rangesByPhase.set(s.phase_id, list);

    const secMax = computeSectionMaxScore(s, blueprint.scoring);
    if (s.min_score !== null && s.min_score > secMax) {
      issues.push({
        level: 'error',
        step: 4,
        message: `O corte da seção "${s.name}" (${s.min_score}) excede o máximo possível (${secMax}).`,
      });
    }
  }

  const stats = computeBlueprintStats(blueprint);
  if (blueprint.scoring.overall_cutoff_score !== null && blueprint.scoring.overall_cutoff_score > stats.totalMaxScore) {
    issues.push({
      level: 'error',
      step: 4,
      message: `O corte geral (${blueprint.scoring.overall_cutoff_score}) excede a nota máxima da prova (${stats.totalMaxScore}).`,
    });
  }
  if (
    blueprint.scoring.overall_cutoff_percent !== null &&
    (blueprint.scoring.overall_cutoff_percent < 0 || blueprint.scoring.overall_cutoff_percent > 100)
  ) {
    issues.push({
      level: 'error',
      step: 4,
      message: 'O percentual mínimo geral deve ficar entre 0% e 100%.',
    });
  }
  if (blueprint.scoring.penalty_per_wrong > 0 && blueprint.scoring.points_per_correct <= 0) {
    issues.push({
      level: 'error',
      step: 4,
      message: 'Pontuação por acerto precisa ser positiva quando há penalidade por erro.',
    });
  }

  for (const es of blueprint.essay_slots) {
    if (!es.title.trim()) {
      issues.push({ level: 'error', step: 5, message: 'Há uma redação sem título.' });
    }
    if (!Number.isFinite(es.max_score) || es.max_score <= 0) {
      issues.push({ level: 'error', step: 5, message: `A redação "${es.title}" precisa ter nota máxima positiva.` });
    }
    if (es.min_score !== null && es.min_score > es.max_score) {
      issues.push({
        level: 'error',
        step: 5,
        message: `A nota mínima da redação "${es.title}" excede a nota máxima.`,
      });
    }
    if (es.min_lines !== null && es.max_lines !== null && es.min_lines > es.max_lines) {
      issues.push({
        level: 'error',
        step: 5,
        message: `As linhas mínimas da redação "${es.title}" são maiores que as máximas.`,
      });
    }
    if (es.criteria.length > 0) {
      const critSum = es.criteria.reduce((acc, c) => acc + (Number(c.max_points) || 0), 0);
      if (Math.abs(critSum - es.max_score) > 0.01) {
        issues.push({
          level: 'warning',
          step: 5,
          message: `Na redação "${es.title}", a soma dos critérios (${roundScore(critSum, 2)}) difere da nota máxima (${es.max_score}).`,
        });
      }
    }
  }

  return issues;
}

export function buildEmptyBlueprint(): CustomExamBlueprint {
  const phaseId = makeCustomId('ph');
  return {
    schema_version: 1,
    days_count: 1,
    total_duration_min: 240,
    phases: [
      {
        id: phaseId,
        name: 'Fase única',
        day_index: 1,
        date: null,
        duration_min: 240,
        cutoff_score: null,
      },
    ],
    sections: [
      {
        id: makeCustomId('sec'),
        group_name: 'Conhecimentos Gerais',
        phase_id: phaseId,
        name: 'Língua Portuguesa',
        subject_id: null,
        enem_area: 'LC',
        question_type: 'mc5',
        start_question: 1,
        question_count: 20,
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
      annulled_rule: 'grant_all',
      decimal_precision: 2,
      overall_cutoff_score: null,
      overall_cutoff_percent: null,
      tie_breakers: ['Maior nota em Conhecimentos Específicos', 'Maior nota na Redação'],
    },
    essay_slots: [],
    syllabus_items: [],
  };
}

export interface CustomStarterPreset {
  id: string;
  title: string;
  subtitle: string;
  badge: string;
  color: string;
  icon: CustomIconKey;
  board_name: string;
  blueprint: () => CustomExamBlueprint;
}

export const CUSTOM_STARTER_PRESETS: CustomStarterPreset[] = [
  {
    id: 'mc_padrao',
    title: 'Múltipla escolha',
    subtitle: '60 questões (A–E), pontuação simples, 4h de prova.',
    badge: 'Clássico',
    color: '#3B82F6',
    icon: 'graduation-cap',
    board_name: 'Própria',
    blueprint: () => {
      const ph = makeCustomId('ph');
      return {
        schema_version: 1,
        days_count: 1,
        total_duration_min: 240,
        phases: [{ id: ph, name: 'Prova Objetiva', day_index: 1, date: null, duration_min: 240, cutoff_score: null }],
        sections: [
          {
            id: makeCustomId('sec'),
            group_name: 'Objetiva',
            phase_id: ph,
            name: 'Língua Portuguesa',
            subject_id: null,
            enem_area: 'LC',
            question_type: 'mc5',
            start_question: 1,
            question_count: 20,
            weight: 1,
            points_per_correct: null,
            penalty_per_wrong: null,
            points_blank: null,
            max_points_override: null,
            min_score: null,
          },
          {
            id: makeCustomId('sec'),
            group_name: 'Objetiva',
            phase_id: ph,
            name: 'Matemática e Raciocínio Lógico',
            subject_id: null,
            enem_area: 'MT',
            question_type: 'mc5',
            start_question: 21,
            question_count: 20,
            weight: 1,
            points_per_correct: null,
            penalty_per_wrong: null,
            points_blank: null,
            max_points_override: null,
            min_score: null,
          },
          {
            id: makeCustomId('sec'),
            group_name: 'Objetiva',
            phase_id: ph,
            name: 'Conhecimentos Gerais',
            subject_id: null,
            enem_area: 'CH',
            question_type: 'mc5',
            start_question: 41,
            question_count: 20,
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
          annulled_rule: 'grant_all',
          decimal_precision: 2,
          overall_cutoff_score: 36,
          overall_cutoff_percent: 60,
          tie_breakers: ['Maior nota em Língua Portuguesa', 'Maior nota em Matemática'],
        },
        essay_slots: [],
        syllabus_items: [],
      };
    },
  },
  {
    id: 'ce_anulacao',
    title: 'Certo/errado com anulação',
    subtitle: '120 itens (+1 acerto, -1 erro, 0 branco), estilo Cebraspe.',
    badge: 'Concurso',
    color: '#EF4444',
    icon: 'shield',
    board_name: 'Cebraspe (modelo)',
    blueprint: () => {
      const ph = makeCustomId('ph');
      return {
        schema_version: 1,
        days_count: 1,
        total_duration_min: 210,
        phases: [{ id: ph, name: 'Prova Objetiva', day_index: 1, date: null, duration_min: 210, cutoff_score: null }],
        sections: [
          {
            id: makeCustomId('sec'),
            group_name: 'Conhecimentos Básicos',
            phase_id: ph,
            name: 'Conhecimentos Básicos',
            subject_id: null,
            enem_area: 'LC',
            question_type: 'ce',
            start_question: 1,
            question_count: 50,
            weight: 1,
            points_per_correct: null,
            penalty_per_wrong: null,
            points_blank: null,
            max_points_override: null,
            min_score: 10,
          },
          {
            id: makeCustomId('sec'),
            group_name: 'Conhecimentos Específicos',
            phase_id: ph,
            name: 'Conhecimentos Específicos',
            subject_id: null,
            enem_area: 'OUTRA',
            question_type: 'ce',
            start_question: 51,
            question_count: 70,
            weight: 1,
            points_per_correct: null,
            penalty_per_wrong: null,
            points_blank: null,
            max_points_override: null,
            min_score: 21,
          },
        ],
        scoring: {
          points_per_correct: 1,
          penalty_per_wrong: 1,
          points_blank: 0,
          annulled_rule: 'grant_all',
          decimal_precision: 2,
          overall_cutoff_score: 36,
          overall_cutoff_percent: null,
          tie_breakers: ['Maior nota em Conhecimentos Específicos', 'Maior número de acertos'],
        },
        essay_slots: [],
        syllabus_items: [],
      };
    },
  },
  {
    id: 'por_pesos',
    title: 'Por pesos',
    subtitle: 'Básicos (peso 1) + Específicos (peso 2) + Redação.',
    badge: 'Pesos',
    color: '#8B5CF6',
    icon: 'scale',
    board_name: 'FGV / FCC (modelo)',
    blueprint: () => {
      const ph = makeCustomId('ph');
      return {
        schema_version: 1,
        days_count: 1,
        total_duration_min: 300,
        phases: [{ id: ph, name: 'Prova Única', day_index: 1, date: null, duration_min: 300, cutoff_score: null }],
        sections: [
          {
            id: makeCustomId('sec'),
            group_name: 'Conhecimentos Básicos',
            phase_id: ph,
            name: 'Língua Portuguesa',
            subject_id: null,
            enem_area: 'LC',
            question_type: 'mc5',
            start_question: 1,
            question_count: 15,
            weight: 1,
            points_per_correct: null,
            penalty_per_wrong: null,
            points_blank: null,
            max_points_override: null,
            min_score: null,
          },
          {
            id: makeCustomId('sec'),
            group_name: 'Conhecimentos Básicos',
            phase_id: ph,
            name: 'Raciocínio Lógico',
            subject_id: null,
            enem_area: 'MT',
            question_type: 'mc5',
            start_question: 16,
            question_count: 10,
            weight: 1,
            points_per_correct: null,
            penalty_per_wrong: null,
            points_blank: null,
            max_points_override: null,
            min_score: null,
          },
          {
            id: makeCustomId('sec'),
            group_name: 'Conhecimentos Específicos',
            phase_id: ph,
            name: 'Disciplinas Específicas',
            subject_id: null,
            enem_area: 'OUTRA',
            question_type: 'mc5',
            start_question: 26,
            question_count: 35,
            weight: 2,
            points_per_correct: null,
            penalty_per_wrong: null,
            points_blank: null,
            max_points_override: null,
            min_score: 35,
          },
        ],
        scoring: {
          points_per_correct: 1,
          penalty_per_wrong: 0,
          points_blank: 0,
          annulled_rule: 'grant_all',
          decimal_precision: 2,
          overall_cutoff_score: null,
          overall_cutoff_percent: 60,
          tie_breakers: ['Maior nota em Conhecimentos Específicos', 'Maior nota na Redação'],
        },
        essay_slots: [
          {
            id: makeCustomId('es'),
            title: 'Redação Dissertativa',
            phase_id: ph,
            genre: 'Dissertação argumentativa',
            min_lines: 20,
            max_lines: 30,
            max_score: 30,
            min_score: 18,
            criteria: [
              { id: makeCustomId('cr'), name: 'Conteúdo e argumentação', description: 'Domínio do tema e consistência', max_points: 15, levels: [0, 3, 6, 9, 12, 15] },
              { id: makeCustomId('cr'), name: 'Estrutura e coesão', description: 'Organização textual e conectivos', max_points: 8, levels: [0, 2, 4, 6, 8] },
              { id: makeCustomId('cr'), name: 'Norma culta', description: 'Gramática, ortografia e pontuação', max_points: 7, levels: [0, 2, 4, 5, 7] },
            ],
            penalties: [{ id: makeCustomId('pn'), label: 'Linha abaixo do mínimo (por linha)', points: 1 }],
            zero_reasons: ['Fuga total ao tema', 'Texto em branco', 'Menos de 10 linhas'],
          },
        ],
        syllabus_items: [],
      };
    },
  },
  {
    id: 'com_fases',
    title: 'Com fases',
    subtitle: '1ª Fase objetiva + 2ª Fase discursiva e redação em dias separados.',
    badge: '2 Fases',
    color: '#10B981',
    icon: 'landmark',
    board_name: 'Vestibular / Residência',
    blueprint: () => {
      const ph1 = makeCustomId('ph');
      const ph2 = makeCustomId('ph');
      return {
        schema_version: 1,
        days_count: 2,
        total_duration_min: 540,
        phases: [
          { id: ph1, name: '1ª Fase — Objetiva', day_index: 1, date: null, duration_min: 300, cutoff_score: 50 },
          { id: ph2, name: '2ª Fase — Discursiva', day_index: 2, date: null, duration_min: 240, cutoff_score: 40 },
        ],
        sections: [
          {
            id: makeCustomId('sec'),
            group_name: '1ª Fase',
            phase_id: ph1,
            name: 'Conhecimentos Gerais',
            subject_id: null,
            enem_area: 'OUTRA',
            question_type: 'mc4',
            start_question: 1,
            question_count: 80,
            weight: 1,
            points_per_correct: null,
            penalty_per_wrong: null,
            points_blank: null,
            max_points_override: null,
            min_score: 40,
          },
          {
            id: makeCustomId('sec'),
            group_name: '2ª Fase',
            phase_id: ph2,
            name: 'Questões Discursivas',
            subject_id: null,
            enem_area: 'OUTRA',
            question_type: 'discursive',
            start_question: 1,
            question_count: 8,
            weight: 1,
            points_per_correct: 5,
            penalty_per_wrong: 0,
            points_blank: 0,
            max_points_override: 40,
            min_score: 20,
          },
        ],
        scoring: {
          points_per_correct: 1,
          penalty_per_wrong: 0,
          points_blank: 0,
          annulled_rule: 'grant_all',
          decimal_precision: 2,
          overall_cutoff_score: null,
          overall_cutoff_percent: 60,
          tie_breakers: ['Maior nota na 2ª Fase', 'Maior nota na Redação'],
        },
        essay_slots: [
          {
            id: makeCustomId('es'),
            title: 'Redação 2ª Fase',
            phase_id: ph2,
            genre: 'Dissertação argumentativa',
            min_lines: 20,
            max_lines: 30,
            max_score: 40,
            min_score: 16,
            criteria: [
              { id: makeCustomId('cr'), name: 'Adequação ao tema', description: 'Recorte e abordagem', max_points: 10, levels: [0, 2.5, 5, 7.5, 10] },
              { id: makeCustomId('cr'), name: 'Argumentação', description: 'Repertório e projeto de texto', max_points: 15, levels: [0, 5, 10, 15] },
              { id: makeCustomId('cr'), name: 'Coesão e norma padrão', description: 'Progressão e domínio da língua', max_points: 15, levels: [0, 5, 10, 15] },
            ],
            penalties: [],
            zero_reasons: ['Fuga ao tema', 'Texto ilegível', 'Cópia integral dos textos motivadores'],
          },
        ],
        syllabus_items: [],
      };
    },
  },
];

export function sanitizeTemplateForShare(template: CustomExamTemplate): {
  format: 'nexo-custom-exam-v1';
  exported_at: string;
  template: {
    name: string;
    board_name: string | null;
    institution: string | null;
    role_or_course: string | null;
    color: string;
    icon: string;
    blueprint: CustomExamBlueprint;
  };
} {
  return {
    format: 'nexo-custom-exam-v1',
    exported_at: new Date().toISOString(),
    template: {
      name: template.name,
      board_name: template.board_name,
      institution: template.institution,
      role_or_course: template.role_or_course,
      color: template.color,
      icon: template.icon,
      blueprint: {
        ...template.blueprint,
        phases: template.blueprint.phases.map((p) => ({ ...p })),
        sections: template.blueprint.sections.map((s) => ({ ...s, subject_id: null })),
        scoring: { ...template.blueprint.scoring, tie_breakers: [...template.blueprint.scoring.tie_breakers] },
        essay_slots: template.blueprint.essay_slots.map((es) => ({
          ...es,
          criteria: es.criteria.map((c) => ({ ...c, levels: [...c.levels] })),
          penalties: es.penalties.map((p) => ({ ...p })),
          zero_reasons: [...es.zero_reasons],
        })),
        syllabus_items: template.blueprint.syllabus_items.map((it) => ({ ...it })),
      },
    },
  };
}
