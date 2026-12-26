import type {
  Axis,
  DashboardWidgetConfig,
  DockOrientation,
  EnemArea,
  EnemExamArea,
  ExamArea,
  ExamBlock,
  ExamBoard,
  ExamDiscursiveItem,
  ForeignLanguageChoice,
  FuvestDay2Type,
  FuvestEssayCriteria,
  FuvestEssayRubric,
  FuvestExamArea,
  FuvestFormat,
  FuvestPhase,
  FuvestZeroReason,
  GabaritoChoice,
  GabaritoMap,
  PomodoroConfig,
  QuestionDifficulty,
  QuickDockItem,
  ReadingMedium,
  RepeatRule,
  UfgBookletType,
  UfgEssayCriteria,
  UfgEssayRubric,
  UfgExamArea,
  UfgShift,
  UniRvEssayRubric,
  UniRvExamArea,
  WidgetSize,
} from './types.ts';

export const COMPETENCY_STEPS = [0, 40, 80, 120, 160, 200] as const;

export const COMPETENCIES = [
  { key: 'c1' as const, code: 'C1', short: 'Norma culta', full: 'Domínio da norma padrão da língua escrita' },
  { key: 'c2' as const, code: 'C2', short: 'Compreensão do tema e estrutura', full: 'Compreensão da proposta e aplicação de repertório' },
  { key: 'c3' as const, code: 'C3', short: 'Argumentação', full: 'Seleção, relação, organização e interpretação de argumentos' },
  { key: 'c4' as const, code: 'C4', short: 'Coesão e coerência', full: 'Conhecimento dos mecanismos linguísticos de coesão' },
  { key: 'c5' as const, code: 'C5', short: 'Proposta de intervenção', full: 'Elaboração de proposta de intervenção respeitando os direitos humanos' },
];

export const EXAM_AREA_LABELS: Record<EnemExamArea, { name: string; short: string; color: string }> = {
  LC: { name: 'Linguagens e Códigos', short: 'Linguagens', color: '#C8B560' },
  CH: { name: 'Ciências Humanas', short: 'Humanas', color: '#29B6F6' },
  CN: { name: 'Ciências da Natureza', short: 'Natureza', color: '#43A047' },
  MT: { name: 'Matemática', short: 'Matemática', color: '#B71C1C' },
};

export interface ExamBlockMeta {
  code: ExamArea;
  name: string;
  short: string;
  color: string;
  board: ExamBoard;
  defaultQuestions: number;
  canonicalStart: number;
  enemCategory: EnemExamArea;
  shift?: UfgShift;
}

export const UNIRV_DISCIPLINES: Array<ExamBlockMeta & { code: UniRvExamArea }> = [
  { code: 'UNIRV_BIO', name: 'Biologia', short: 'Biologia', color: '#1B5E20', board: 'UNIRV', defaultQuestions: 8, canonicalStart: 1, enemCategory: 'CN' },
  { code: 'UNIRV_QUI', name: 'Química', short: 'Química', color: '#43A047', board: 'UNIRV', defaultQuestions: 8, canonicalStart: 9, enemCategory: 'CN' },
  { code: 'UNIRV_FIS', name: 'Física', short: 'Física', color: '#7BC47F', board: 'UNIRV', defaultQuestions: 8, canonicalStart: 17, enemCategory: 'CN' },
  { code: 'UNIRV_POR', name: 'Língua Portuguesa', short: 'Português', color: '#C8B560', board: 'UNIRV', defaultQuestions: 6, canonicalStart: 25, enemCategory: 'LC' },
  { code: 'UNIRV_LIT', name: 'Literatura Brasileira', short: 'Literatura', color: '#EC407A', board: 'UNIRV', defaultQuestions: 4, canonicalStart: 31, enemCategory: 'LC' },
  { code: 'UNIRV_MAT', name: 'Matemática', short: 'Matemática', color: '#B71C1C', board: 'UNIRV', defaultQuestions: 4, canonicalStart: 35, enemCategory: 'MT' },
  { code: 'UNIRV_ING', name: 'Língua Estrangeira (Inglês)', short: 'Inglês', color: '#F5B942', board: 'UNIRV', defaultQuestions: 4, canonicalStart: 39, enemCategory: 'LC' },
  { code: 'UNIRV_GEO', name: 'Geografia', short: 'Geografia', color: '#29B6F6', board: 'UNIRV', defaultQuestions: 4, canonicalStart: 43, enemCategory: 'CH' },
  { code: 'UNIRV_HIS', name: 'História', short: 'História', color: '#039BE5', board: 'UNIRV', defaultQuestions: 4, canonicalStart: 47, enemCategory: 'CH' },
];

export const UFG_AREAS: Array<ExamBlockMeta & { code: UfgExamArea; shift: 'matutino' | 'vespertino' }> = [
  { code: 'UFG_L', name: 'Linguagens, Códigos e suas Tecnologias', short: 'Linguagens UFG', color: '#C8B560', board: 'UFG', defaultQuestions: 24, canonicalStart: 1, enemCategory: 'LC', shift: 'matutino' },
  { code: 'UFG_M', name: 'Matemática e suas Tecnologias', short: 'Matemática UFG', color: '#B71C1C', board: 'UFG', defaultQuestions: 24, canonicalStart: 25, enemCategory: 'MT', shift: 'vespertino' },
  { code: 'UFG_CN', name: 'Ciências da Natureza e suas Tecnologias', short: 'Natureza UFG', color: '#43A047', board: 'UFG', defaultQuestions: 24, canonicalStart: 49, enemCategory: 'CN', shift: 'vespertino' },
  { code: 'UFG_CH', name: 'Ciências Humanas e suas Tecnologias', short: 'Humanas UFG', color: '#29B6F6', board: 'UFG', defaultQuestions: 24, canonicalStart: 73, enemCategory: 'CH', shift: 'vespertino' },
];

export const FUVEST_AREAS: Array<ExamBlockMeta & { code: FuvestExamArea }> = [
  { code: 'FUVEST_CG', name: '1ª Fase — Conhecimentos Gerais', short: '1ª Fase Geral', color: '#F59E0B', board: 'FUVEST', defaultQuestions: 80, canonicalStart: 1, enemCategory: 'LC' },
  { code: 'FUVEST_D1_POR', name: '2ª Fase Dia 1 — Língua Portuguesa e Literatura', short: 'D1 Português', color: '#D97706', board: 'FUVEST', defaultQuestions: 10, canonicalStart: 1, enemCategory: 'LC' },
  { code: 'FUVEST_D1_LING', name: '2ª Fase Dia 1 — Linguagens (v2028)', short: 'D1 Linguagens', color: '#EA580C', board: 'FUVEST', defaultQuestions: 8, canonicalStart: 1, enemCategory: 'LC' },
  { code: 'FUVEST_D2_MAT', name: '2ª Fase Dia 2 — Matemática', short: 'D2 Matemática', color: '#B71C1C', board: 'FUVEST', defaultQuestions: 4, canonicalStart: 1, enemCategory: 'MT' },
  { code: 'FUVEST_D2_FIS', name: '2ª Fase Dia 2 — Física', short: 'D2 Física', color: '#7BC47F', board: 'FUVEST', defaultQuestions: 4, canonicalStart: 1, enemCategory: 'CN' },
  { code: 'FUVEST_D2_QUI', name: '2ª Fase Dia 2 — Química', short: 'D2 Química', color: '#43A047', board: 'FUVEST', defaultQuestions: 4, canonicalStart: 1, enemCategory: 'CN' },
  { code: 'FUVEST_D2_BIO', name: '2ª Fase Dia 2 — Biologia', short: 'D2 Biologia', color: '#1B5E20', board: 'FUVEST', defaultQuestions: 4, canonicalStart: 1, enemCategory: 'CN' },
  { code: 'FUVEST_D2_GEO', name: '2ª Fase Dia 2 — Geografia', short: 'D2 Geografia', color: '#29B6F6', board: 'FUVEST', defaultQuestions: 4, canonicalStart: 1, enemCategory: 'CH' },
  { code: 'FUVEST_D2_HIS', name: '2ª Fase Dia 2 — História', short: 'D2 História', color: '#039BE5', board: 'FUVEST', defaultQuestions: 4, canonicalStart: 1, enemCategory: 'CH' },
  { code: 'FUVEST_D2_FIL', name: '2ª Fase Dia 2 — Filosofia', short: 'D2 Filosofia', color: '#0288D1', board: 'FUVEST', defaultQuestions: 4, canonicalStart: 1, enemCategory: 'CH' },
  { code: 'FUVEST_D2_SOC', name: '2ª Fase Dia 2 — Sociologia', short: 'D2 Sociologia', color: '#01579B', board: 'FUVEST', defaultQuestions: 4, canonicalStart: 1, enemCategory: 'CH' },
  { code: 'FUVEST_D2_ING', name: '2ª Fase Dia 2 — Língua Inglesa', short: 'D2 Inglês', color: '#F5B942', board: 'FUVEST', defaultQuestions: 4, canonicalStart: 1, enemCategory: 'LC' },
  { code: 'FUVEST_D2_ART', name: '2ª Fase Dia 2 — Arte', short: 'D2 Arte', color: '#EC407A', board: 'FUVEST', defaultQuestions: 4, canonicalStart: 1, enemCategory: 'LC' },
  { code: 'FUVEST_D2_EF', name: '2ª Fase Dia 2 — Educação Física', short: 'D2 Ed. Física', color: '#AB47BC', board: 'FUVEST', defaultQuestions: 4, canonicalStart: 1, enemCategory: 'LC' },
  { code: 'FUVEST_D2_AREA_MT', name: '2ª Fase Dia 2 — Matemática (v2028)', short: 'D2 Área Mat.', color: '#B71C1C', board: 'FUVEST', defaultQuestions: 5, canonicalStart: 1, enemCategory: 'MT' },
  { code: 'FUVEST_D2_AREA_CN', name: '2ª Fase Dia 2 — Ciências da Natureza (v2028)', short: 'D2 Área CN', color: '#43A047', board: 'FUVEST', defaultQuestions: 5, canonicalStart: 1, enemCategory: 'CN' },
  { code: 'FUVEST_D2_AREA_CH', name: '2ª Fase Dia 2 — Ciências Humanas (v2028)', short: 'D2 Área CH', color: '#29B6F6', board: 'FUVEST', defaultQuestions: 5, canonicalStart: 1, enemCategory: 'CH' },
];

export const FUVEST_DAY2_DISCIPLINE_AREAS: FuvestExamArea[] = [
  'FUVEST_D2_MAT',
  'FUVEST_D2_FIS',
  'FUVEST_D2_QUI',
  'FUVEST_D2_BIO',
  'FUVEST_D2_GEO',
  'FUVEST_D2_HIS',
  'FUVEST_D2_FIL',
  'FUVEST_D2_SOC',
  'FUVEST_D2_ING',
  'FUVEST_D2_ART',
  'FUVEST_D2_EF',
];

export const FUVEST_DAY2_V2028_TYPES: Record<
  FuvestDay2Type,
  {
    type: FuvestDay2Type;
    label: string;
    shortLabel: string;
    blocks: Array<{ area: FuvestExamArea; questions: number }>;
  }
> = {
  1: { type: 1, label: 'Tipo 1 — Matemática e suas Tecnologias', shortLabel: 'Tipo 1 (Mat)', blocks: [{ area: 'FUVEST_D2_AREA_MT', questions: 10 }] },
  2: { type: 2, label: 'Tipo 2 — Ciências da Natureza e suas Tecnologias', shortLabel: 'Tipo 2 (CN)', blocks: [{ area: 'FUVEST_D2_AREA_CN', questions: 10 }] },
  3: { type: 3, label: 'Tipo 3 — Ciências Humanas e Sociais Aplicadas', shortLabel: 'Tipo 3 (CH)', blocks: [{ area: 'FUVEST_D2_AREA_CH', questions: 10 }] },
  4: {
    type: 4,
    label: 'Tipo 4 — Matemática + Ciências da Natureza',
    shortLabel: 'Tipo 4 (Mat + CN)',
    blocks: [
      { area: 'FUVEST_D2_AREA_MT', questions: 5 },
      { area: 'FUVEST_D2_AREA_CN', questions: 5 },
    ],
  },
  5: {
    type: 5,
    label: 'Tipo 5 — Matemática + Ciências Humanas',
    shortLabel: 'Tipo 5 (Mat + CH)',
    blocks: [
      { area: 'FUVEST_D2_AREA_MT', questions: 5 },
      { area: 'FUVEST_D2_AREA_CH', questions: 5 },
    ],
  },
  6: {
    type: 6,
    label: 'Tipo 6 — Ciências da Natureza + Ciências Humanas',
    shortLabel: 'Tipo 6 (CN + CH)',
    blocks: [
      { area: 'FUVEST_D2_AREA_CN', questions: 5 },
      { area: 'FUVEST_D2_AREA_CH', questions: 5 },
    ],
  },
};

export const ALL_EXAM_BLOCK_META: Record<ExamArea, ExamBlockMeta> = {
  LC: { code: 'LC', name: 'Linguagens e Códigos', short: 'Linguagens', color: '#C8B560', board: 'ENEM', defaultQuestions: 45, canonicalStart: 1, enemCategory: 'LC' },
  CH: { code: 'CH', name: 'Ciências Humanas', short: 'Humanas', color: '#29B6F6', board: 'ENEM', defaultQuestions: 45, canonicalStart: 46, enemCategory: 'CH' },
  CN: { code: 'CN', name: 'Ciências da Natureza', short: 'Natureza', color: '#43A047', board: 'ENEM', defaultQuestions: 45, canonicalStart: 91, enemCategory: 'CN' },
  MT: { code: 'MT', name: 'Matemática', short: 'Matemática', color: '#B71C1C', board: 'ENEM', defaultQuestions: 45, canonicalStart: 136, enemCategory: 'MT' },
  ...Object.fromEntries(UNIRV_DISCIPLINES.map((d) => [d.code, d])) as Record<UniRvExamArea, ExamBlockMeta>,
  ...Object.fromEntries(UFG_AREAS.map((a) => [a.code, a])) as Record<UfgExamArea, ExamBlockMeta>,
  ...Object.fromEntries(FUVEST_AREAS.map((f) => [f.code, f])) as Record<FuvestExamArea, ExamBlockMeta>,
};

export const ALL_EXAM_AREA_CODES = Object.keys(ALL_EXAM_BLOCK_META) as ExamArea[];

export function getExamBlockMeta(area: string | null | undefined): ExamBlockMeta {
  if (area && area in ALL_EXAM_BLOCK_META) {
    return ALL_EXAM_BLOCK_META[area as ExamArea];
  }
  return {
    code: 'MT',
    name: area || 'Disciplina',
    short: area || 'Disciplina',
    color: '#FF7A1F',
    board: 'ENEM',
    defaultQuestions: 45,
    canonicalStart: 1,
    enemCategory: 'MT',
  };
}

export const EXAM_BOARD_META: Record<ExamBoard, {
  name: string;
  short: string;
  color: string;
  essayMax: number;
  essayLineHint: string;
  objectiveQuestions: number;
}> = {
  ENEM: {
    name: 'ENEM',
    short: 'ENEM',
    color: '#8BC34A',
    essayMax: 1000,
    essayLineHint: 'Até 30 linhas · C1–C5 (0–1000)',
    objectiveQuestions: 180,
  },
  UNIRV: {
    name: 'UniRV — Medicina',
    short: 'UniRV',
    color: '#10B981',
    essayMax: 8,
    essayLineHint: '20 a 25 linhas · Título obrigatório · ANEXO III (0–8,0)',
    objectiveQuestions: 50,
  },
  UFG: {
    name: 'UFG — Instituto Verbena',
    short: 'UFG',
    color: '#0EA5E9',
    essayMax: 24,
    essayLineHint: 'Até 30 linhas · Nota mínima 10,0 · 4 critérios (0–24,0)',
    objectiveQuestions: 96,
  },
  FUVEST: {
    name: 'FUVEST — USP',
    short: 'FUVEST',
    color: '#F59E0B',
    essayMax: 50,
    essayLineHint: 'Escolha 1 de 2 propostas · 4 critérios (pesos 3-2-3-2)',
    objectiveQuestions: 80,
  },
  CUSTOM: {
    name: 'Personalizado',
    short: 'Personalizado',
    color: '#8B5CF6',
    essayMax: 100,
    essayLineHint: 'Critérios e escalas definidos pelo seu modelo',
    objectiveQuestions: 0,
  },
};

export const UFG_BOOKLET_TYPES: UfgBookletType[] = ['Tipo A', 'Tipo B'];
export const FOREIGN_LANGUAGES: ForeignLanguageChoice[] = ['Inglês', 'Espanhol', 'Francês'];

export function buildUniRvExamBlocks(model: 'multiple_choice' | 'true_false' = 'multiple_choice'): Array<{ area: UniRvExamArea; questions: number; start_question: number }> {
  if (model === 'true_false') {
    return UNIRV_VF_DISCIPLINES.map((d) => ({
      area: d.code,
      questions: 8, // 2 questões × 4 proposições (A–D) = 8 itens avaliáveis por disciplina
      start_question: d.vfStartQuestion,
    }));
  }
  return UNIRV_DISCIPLINES.map((d) => ({
    area: d.code,
    questions: d.defaultQuestions,
    start_question: d.canonicalStart,
  }));
}

/**
 * Caderno UniRV modelo V ou F (conforme PROVARIOVERDE20251.pdf):
 * 18 questões × 4 proposições (a, b, c, d) = 72 itens (9 disciplinas × 2 questões).
 */
export const UNIRV_VF_DISCIPLINES: Array<{
  code: UniRvExamArea;
  name: string;
  short: string;
  color: string;
  vfStartQuestion: number;
  vfQuestionCount: number;
}> = [
  { code: 'UNIRV_POR', name: 'Língua Portuguesa', short: 'Português', color: '#C8B560', vfStartQuestion: 1, vfQuestionCount: 2 },
  { code: 'UNIRV_LIT', name: 'Literatura Brasileira', short: 'Literatura', color: '#EC407A', vfStartQuestion: 3, vfQuestionCount: 2 },
  { code: 'UNIRV_HIS', name: 'História', short: 'História', color: '#039BE5', vfStartQuestion: 5, vfQuestionCount: 2 },
  { code: 'UNIRV_GEO', name: 'Geografia', short: 'Geografia', color: '#29B6F6', vfStartQuestion: 7, vfQuestionCount: 2 },
  { code: 'UNIRV_MAT', name: 'Matemática', short: 'Matemática', color: '#B71C1C', vfStartQuestion: 9, vfQuestionCount: 2 },
  { code: 'UNIRV_FIS', name: 'Física', short: 'Física', color: '#7BC47F', vfStartQuestion: 11, vfQuestionCount: 2 },
  { code: 'UNIRV_BIO', name: 'Biologia', short: 'Biologia', color: '#1B5E20', vfStartQuestion: 13, vfQuestionCount: 2 },
  { code: 'UNIRV_QUI', name: 'Química', short: 'Química', color: '#43A047', vfStartQuestion: 15, vfQuestionCount: 2 },
  { code: 'UNIRV_ING', name: 'Língua Estrangeira (Inglês)', short: 'Inglês', color: '#F5B942', vfStartQuestion: 17, vfQuestionCount: 2 },
];

export const UNIRV_VF_LETTERS = ['A', 'B', 'C', 'D'] as const;

export function applyUniRvVfAction(
  current: GabaritoMap | null | undefined,
  questionNumber: number,
  letter: 'A' | 'B' | 'C' | 'D',
  choice: 'V' | 'F' | null,
  action: 'single' | 'double' | 'annul' | 'clear'
): GabaritoMap {
  const next: GabaritoMap = { ...(current ?? {}) };
  const key = `${questionNumber}${letter}`;
  if (action === 'clear') {
    delete next[key];
    return next;
  }
  if (action === 'annul') {
    if (next[key]?.status === 'annulled') {
      delete next[key];
    } else {
      next[key] = { status: 'annulled' };
    }
    return next;
  }
  if (!choice) return next;
  if (action === 'double') {
    next[key] = { choice, status: 'correct' };
    return next;
  }
  const prev = next[key];
  if (prev && prev.choice === choice && prev.status === 'wrong') {
    delete next[key];
  } else {
    next[key] = { choice, status: 'wrong' };
  }
  return next;
}

export function summarizeUniRvVfGabarito(
  answers: GabaritoMap | null | undefined,
  startQuestion = 1,
  questionCount = 2,
  manualAnnulled = 0
): {
  correct: number;
  wrong: number;
  annulled: number;
  validQuestions: number;
  blank: number;
  marked: number;
  percent: number;
} {
  const safeQCount = Math.max(1, questionCount);
  const totalItems = safeQCount * 4;
  const endQuestion = startQuestion + safeQCount - 1;
  let correct = 0;
  let wrong = 0;
  let gabaritoAnnulled = 0;
  if (answers) {
    for (let q = startQuestion; q <= endQuestion; q++) {
      for (const letter of UNIRV_VF_LETTERS) {
        const entry = answers[`${q}${letter}`];
        if (!entry) continue;
        if (entry.status === 'correct') correct += 1;
        else if (entry.status === 'wrong') wrong += 1;
        else if (entry.status === 'annulled') gabaritoAnnulled += 1;
      }
    }
  }
  const annulled = Math.min(totalItems, Math.max(gabaritoAnnulled, manualAnnulled));
  const validQuestions = Math.max(0, totalItems - annulled);
  const marked = correct + wrong;
  const blank = Math.max(0, validQuestions - marked);
  const percent = validQuestions > 0 ? Math.round((correct / validQuestions) * 100) : 0;
  return { correct, wrong, annulled, validQuestions, blank, marked, percent };
}

export function buildUfgExamBlocks(shift: UfgShift): Array<{ area: UfgExamArea; questions: number; start_question: number }> {
  if (shift === 'matutino') {
    return [{ area: 'UFG_L', questions: 24, start_question: 1 }];
  }
  if (shift === 'vespertino') {
    return [
      { area: 'UFG_M', questions: 24, start_question: 25 },
      { area: 'UFG_CN', questions: 24, start_question: 49 },
      { area: 'UFG_CH', questions: 24, start_question: 73 },
    ];
  }
  return UFG_AREAS.map((a) => ({
    area: a.code,
    questions: a.defaultQuestions,
    start_question: a.canonicalStart,
  }));
}

export function buildFuvestExamBlocks(opts: {
  phase: FuvestPhase;
  format?: FuvestFormat;
  editionYear?: number | null;
  questionCount?: number | null;
  day2Disciplines?: Array<{ area: FuvestExamArea; questions?: number }>;
  day2Type?: FuvestDay2Type | null;
}): Array<{ area: FuvestExamArea; questions: number; start_question: number }> {
  const format: FuvestFormat = opts.format ?? (opts.editionYear && opts.editionYear >= 2028 ? 'v2028' : 'v2027');
  if (opts.phase === 'fase1') {
    const fallbackCount = opts.editionYear && opts.editionYear <= 2026 ? 90 : 80;
    const questions = Math.max(10, Math.min(120, Math.round(Number(opts.questionCount ?? fallbackCount))));
    return [{ area: 'FUVEST_CG', questions, start_question: 1 }];
  }
  if (opts.phase === 'fase2_dia1') {
    if (format === 'v2028') {
      return [{ area: 'FUVEST_D1_LING', questions: 8, start_question: 1 }];
    }
    return [{ area: 'FUVEST_D1_POR', questions: 10, start_question: 1 }];
  }
  if (opts.phase === 'fase2_dia2') {
    if (format === 'v2028') {
      const cfg = FUVEST_DAY2_V2028_TYPES[opts.day2Type ?? 1] ?? FUVEST_DAY2_V2028_TYPES[1];
      let cursor = 1;
      return cfg.blocks.map((b) => {
        const start_question = cursor;
        cursor += b.questions;
        return { area: b.area, questions: b.questions, start_question };
      });
    }
    const chosen = (opts.day2Disciplines ?? []).slice(0, 4);
    const list =
      chosen.length >= 2
        ? chosen
        : [
            { area: 'FUVEST_D2_MAT' as FuvestExamArea },
            { area: 'FUVEST_D2_FIS' as FuvestExamArea },
            { area: 'FUVEST_D2_QUI' as FuvestExamArea },
          ];
    const hasExplicitCounts = list.every((d) => typeof d.questions === 'number' && Number(d.questions) > 0);
    const totalTarget = 12;
    const base = Math.floor(totalTarget / list.length);
    const rem = totalTarget % list.length;
    let cursor = 1;
    return list.map((item, idx) => {
      const qCount = hasExplicitCounts
        ? Math.max(1, Math.round(Number(item.questions)))
        : base + (idx < rem ? 1 : 0);
      const start_question = cursor;
      cursor += qCount;
      return { area: item.area, questions: qCount, start_question };
    });
  }
  // competências específicas: nota única 0–100 salva em bloco sintético
  return [{ area: 'FUVEST_D2_ART', questions: 0, start_question: 1 }];
}

export const ENEM_AREA_LABELS: Record<EnemArea, string> = {
  LC: 'Linguagens',
  CH: 'Humanas',
  CN: 'Natureza',
  MT: 'Matemática',
  RED: 'Redação',
  OUTRA: 'Outra',
};

export const SUBJECT_COLOR_PALETTE = [
  '#B71C1C', '#E53935', '#FF7A1F', '#F5B942', '#C8B560', '#FFF1B8',
  '#7BC47F', '#43A047', '#1B5E20', '#26A69A', '#00ACC1', '#BDE6FF',
  '#7CCBFF', '#4FC3F7', '#29B6F6', '#039BE5', '#0288D1', '#01579B',
  '#5C6BC0', '#7E57C2', '#AB47BC', '#EC407A', '#8D6E63', '#78909C',
];

export const DEFAULT_SUBJECTS: Array<{ name: string; color: string; area: EnemArea }> = [
  { name: 'Matemática', color: '#B71C1C', area: 'MT' },
  { name: 'Física', color: '#7BC47F', area: 'CN' },
  { name: 'Química', color: '#43A047', area: 'CN' },
  { name: 'Biologia', color: '#1B5E20', area: 'CN' },
  { name: 'História', color: '#BDE6FF', area: 'CH' },
  { name: 'História do Brasil', color: '#7CCBFF', area: 'CH' },
  { name: 'História da Arte', color: '#4FC3F7', area: 'LC' },
  { name: 'Geografia', color: '#29B6F6', area: 'CH' },
  { name: 'Filosofia', color: '#039BE5', area: 'CH' },
  { name: 'Atualidades', color: '#0288D1', area: 'CH' },
  { name: 'Sociologia', color: '#01579B', area: 'CH' },
  { name: 'Gramática', color: '#FFF1B8', area: 'LC' },
  { name: 'Interpretação de Texto', color: '#C8B560', area: 'LC' },
  { name: 'Redação', color: '#EC407A', area: 'RED' },
  { name: 'Simulados', color: '#FF7A1F', area: 'OUTRA' },
];

/**
 * Retorna true se a cor hexadecimal for clara o suficiente para exigir ícone escuro.
 */
export function isLightColor(hex: string): boolean {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return false;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.62;
}

export function pad2(n: number): string {
  return String(Math.floor(n)).padStart(2, '0');
}

export function formatHMS(totalSec: number): string {
  const safe = Math.max(0, Math.floor(totalSec));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  return `${h}:${pad2(m)}:${pad2(s)}`;
}

export function formatHM(totalSec: number): string {
  const safe = Math.max(0, Math.floor(totalSec));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  return `${h}h ${pad2(m)}m`;
}

export function formatDateISO(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

export function parseDateISO(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1, 12, 0, 0, 0);
}

export function addDaysISO(iso: string, delta: number): string {
  const dt = parseDateISO(iso);
  dt.setDate(dt.getDate() + delta);
  return formatDateISO(dt);
}

export function formatDateBR(iso: string): string {
  const [y, m, d] = iso.split('-');
  if (!y || !m || !d) return iso;
  return `${d}/${m}/${y}`;
}

export function formatDateShortBR(iso: string): string {
  const [y, m, d] = iso.split('-');
  if (!y || !m || !d) return iso;
  return `${d}/${m}`;
}

const WEEKDAYS_SHORT = ['dom.', 'seg.', 'ter.', 'qua.', 'qui.', 'sex.', 'sáb.'];
const MONTHS_SHORT = ['jan.', 'fev.', 'mar.', 'abr.', 'mai.', 'jun.', 'jul.', 'ago.', 'set.', 'out.', 'nov.', 'dez.'];
const MONTHS_FULL = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

export function formatShortDayTitle(iso: string): string {
  const dt = parseDateISO(iso);
  const wd = WEEKDAYS_SHORT[dt.getDay()];
  return `${wd}, ${pad2(dt.getDate())}/${pad2(dt.getMonth() + 1)}`;
}

export function formatLongDayTitle(iso: string): string {
  const dt = parseDateISO(iso);
  const wd = WEEKDAYS_SHORT[dt.getDay()];
  const month = MONTHS_SHORT[dt.getMonth()];
  return `${wd}, ${dt.getDate()} de ${month} de ${dt.getFullYear()}`;
}

export function formatMonthShort(monthIndex: number): string {
  return MONTHS_SHORT[monthIndex] ?? '';
}

export function formatMonthFull(monthIndex: number): string {
  return MONTHS_FULL[monthIndex] ?? '';
}

/**
 * Calcula o study_day (YYYY-MM-DD) de um instante, deslocado pela hora de virada (padrão 05:00).
 */
export function computeStudyDay(tsMs: number, rolloverHour = 5): string {
  const d = new Date(tsMs);
  if (d.getHours() < rolloverHour) {
    d.setDate(d.getDate() - 1);
  }
  return formatDateISO(d);
}

/**
 * Retorna o timestamp da próxima virada de dia após tsMs.
 */
export function getNextRolloverMs(tsMs: number, rolloverHour = 5): number {
  const d = new Date(tsMs);
  const candidate = new Date(d.getFullYear(), d.getMonth(), d.getDate(), rolloverHour, 0, 0, 0);
  if (candidate.getTime() <= tsMs) {
    candidate.setDate(candidate.getDate() + 1);
  }
  return candidate.getTime();
}

export interface SessionSegment {
  startedAt: number;
  endedAt: number;
  durationSec: number;
  studyDay: string;
}

/**
 * Divide uma sessão que atravessa a virada do dia (ex: 05:00) em segmentos distintos.
 * Desconta tempo de pausa proporcionalmente se informado.
 */
export function splitSessionAcrossRollover(
  startedAt: number,
  endedAt: number,
  rolloverHour = 5,
  pausedTotalSec = 0
): SessionSegment[] {
  if (endedAt <= startedAt) return [];
  const rawTotalSec = Math.floor((endedAt - startedAt) / 1000);
  const effectiveTotalSec = Math.max(0, rawTotalSec - Math.max(0, pausedTotalSec));
  if (effectiveTotalSec < 5) return [];

  const ratio = rawTotalSec > 0 ? effectiveTotalSec / rawTotalSec : 1;
  const segments: SessionSegment[] = [];
  let cursor = startedAt;

  while (cursor < endedAt) {
    const nextRollover = getNextRolloverMs(cursor, rolloverHour);
    const segEnd = Math.min(endedAt, nextRollover);
    const segRawSec = Math.floor((segEnd - cursor) / 1000);
    const segDurationSec = Math.max(1, Math.round(segRawSec * ratio));
    segments.push({
      startedAt: cursor,
      endedAt: segEnd,
      durationSec: segDurationSec,
      studyDay: computeStudyDay(cursor, rolloverHour),
    });
    cursor = segEnd;
  }

  return segments;
}

/**
 * Verifica se dois intervalos [aStart, aEnd] e [bStart, bEnd] se sobrepõem.
 */
export function sessionsOverlap(aStart: number, aEnd: number, bStart: number, bEnd: number): boolean {
  return aStart < bEnd && bStart < aEnd;
}

/**
 * Calcula a pontuação da redação ENEM ao vivo (competências 0, 40, 80, 120, 160, 200).
 */
export function computeEssayScore(input: {
  c1?: number | null;
  c2?: number | null;
  c3?: number | null;
  c4?: number | null;
  c5?: number | null;
  status?: string;
}): {
  total: number;
  filledCount: number;
  isComplete: boolean;
  valid: boolean;
  label: string;
} {
  if (input.status === 'zero') {
    return {
      total: 0,
      filledCount: 5,
      isComplete: true,
      valid: true,
      label: 'Redação zerada · 0 pontos',
    };
  }

  const values = [input.c1, input.c2, input.c3, input.c4, input.c5];
  let sum = 0;
  let filledCount = 0;
  let valid = true;

  for (const v of values) {
    if (v !== null && v !== undefined) {
      if (!Number.isInteger(v) || v < 0 || v > 200 || v % 40 !== 0) {
        valid = false;
      }
      sum += v;
      filledCount += 1;
    }
  }

  const isComplete = filledCount === 5 && valid;
  const label = isComplete
    ? `${sum} pontos`
    : `${filledCount} de 5 preenchidas · parcial ${sum}`;

  return { total: sum, filledCount, isComplete, valid, label };
}

export const UNIRV_GRAMMAR_BRACKETS: Array<{ key: UniRvEssayRubric['ii_error_bracket']; label: string; score: number }> = [
  { key: '0-3', label: '0 a 3 erros', score: 3.0 },
  { key: '4-7', label: '4 a 7 erros', score: 2.0 },
  { key: '8-10', label: '8 a 10 erros', score: 1.0 },
  { key: '11+', label: '11 ou mais erros', score: 0.0 },
];

export function createDefaultUniRvRubric(): UniRvEssayRubric {
  return {
    board: 'UNIRV',
    theme_option: 'A',
    fuga_tema_proposta_plagio: false,
    menos_20_linhas: false,
    i_c_adequacao_tema: 0.3,
    i_d_letra_legivel: 0.3,
    i_e_margens: 0.2,
    i_f_rasuras: 0.2,
    ii_error_bracket: '0-3',
    ii_error_count: 2,
    iii_a_titulo: 0.4,
    iii_b_coesao: 0.8,
    iii_c_norma_vocabulario: 0.8,
    iii_d_coerencia: 1.0,
    iii_e_consistencia: 1.0,
    vi_penalidade_citacao_copia: false,
  };
}

function clampRound2(value: number, min: number, max: number): number {
  const safe = Number.isFinite(value) ? value : 0;
  return Math.round(Math.max(min, Math.min(max, safe)) * 100) / 100;
}

export function computeUniRvEssayScore(
  rubric: Partial<UniRvEssayRubric> | null | undefined,
  lineCount?: number | null,
  status?: string
): {
  subI: number;
  subII: number;
  subIII: number;
  penalty: number;
  rawSum: number;
  total: number;
  isEliminated: boolean;
  eliminationReason: string | null;
  label: string;
} {
  const r: UniRvEssayRubric = { ...createDefaultUniRvRubric(), ...(rubric ?? {}), board: 'UNIRV' };
  const tooShortLines = typeof lineCount === 'number' && lineCount > 0 && lineCount < 20;
  const eliminatedByFuga = Boolean(r.fuga_tema_proposta_plagio);
  const eliminatedByLines = Boolean(r.menos_20_linhas) || tooShortLines;
  const isEliminated = status === 'zero' || eliminatedByFuga || eliminatedByLines;

  const eliminationReason = eliminatedByFuga
    ? 'Fuga ao tema/proposta ou plágio'
    : eliminatedByLines
      ? 'Menos de 20 linhas'
      : status === 'zero'
        ? 'Redação zerada'
        : null;

  const subI = clampRound2(
    clampRound2(r.i_c_adequacao_tema, 0, 0.3) +
      clampRound2(r.i_d_letra_legivel, 0, 0.3) +
      clampRound2(r.i_e_margens, 0, 0.2) +
      clampRound2(r.i_f_rasuras, 0, 0.2),
    0,
    1.0
  );

  const bracket = UNIRV_GRAMMAR_BRACKETS.find((b) => b.key === r.ii_error_bracket);
  const subII = bracket ? bracket.score : 0;

  const subIII = clampRound2(
    clampRound2(r.iii_a_titulo, 0, 0.4) +
      clampRound2(r.iii_b_coesao, 0, 0.8) +
      clampRound2(r.iii_c_norma_vocabulario, 0, 0.8) +
      clampRound2(r.iii_d_coerencia, 0, 1.0) +
      clampRound2(r.iii_e_consistencia, 0, 1.0),
    0,
    4.0
  );

  const penalty = r.vi_penalidade_citacao_copia ? -1.0 : 0;
  const rawSum = clampRound2(subI + subII + subIII + penalty, -1, 8.0);
  const total = isEliminated ? 0 : clampRound2(Math.max(0, rawSum), 0, 8.0);
  const label = isEliminated
    ? `Eliminada · 0,0 / 8,0`
    : `${total.toFixed(1).replace('.', ',')} / 8,0 pts`;

  return { subI, subII, subIII, penalty, rawSum, total, isEliminated, eliminationReason, label };
}

export function createDefaultUfgCriteria(): UfgEssayCriteria {
  return { tema: 7, genero: 4, modalidade: 4, coesao_coerencia: 4 };
}

export function createDefaultUfgRubric(): UfgEssayRubric {
  return {
    board: 'UFG',
    use_two_graders: false,
    criteria_1: createDefaultUfgCriteria(),
    criteria_2: null,
    elimination_reason: null,
  };
}

function sumUfgCriteria(c: Partial<UfgEssayCriteria> | null | undefined) {
  const tema = clampRound2(Number(c?.tema ?? 0), 0, 9);
  const genero = clampRound2(Number(c?.genero ?? 0), 0, 5);
  const modalidade = clampRound2(Number(c?.modalidade ?? 0), 0, 5);
  const coesao_coerencia = clampRound2(Number(c?.coesao_coerencia ?? 0), 0, 5);
  const total = clampRound2(tema + genero + modalidade + coesao_coerencia, 0, 24);
  return { tema, genero, modalidade, coesao_coerencia, total };
}

export function computeUfgEssayScore(
  rubric: Partial<UfgEssayRubric> | null | undefined,
  status?: string
): {
  grader1Total: number;
  grader2Total: number | null;
  avgCriteria: UfgEssayCriteria;
  total: number;
  isEliminated: boolean;
  belowMinCutoff: boolean;
  label: string;
} {
  const r: UfgEssayRubric = {
    ...createDefaultUfgRubric(),
    ...(rubric ?? {}),
    board: 'UFG',
    criteria_1: { ...createDefaultUfgCriteria(), ...(rubric?.criteria_1 ?? {}) },
  };
  const g1 = sumUfgCriteria(r.criteria_1);
  const useTwo = Boolean(r.use_two_graders && r.criteria_2);
  const g2 = useTwo ? sumUfgCriteria(r.criteria_2) : null;

  const isEliminated = status === 'zero' || Boolean(r.elimination_reason);
  const avgCriteria: UfgEssayCriteria = g2
    ? {
        tema: clampRound2((g1.tema + g2.tema) / 2, 0, 9),
        genero: clampRound2((g1.genero + g2.genero) / 2, 0, 5),
        modalidade: clampRound2((g1.modalidade + g2.modalidade) / 2, 0, 5),
        coesao_coerencia: clampRound2((g1.coesao_coerencia + g2.coesao_coerencia) / 2, 0, 5),
      }
    : { tema: g1.tema, genero: g1.genero, modalidade: g1.modalidade, coesao_coerencia: g1.coesao_coerencia };

  const rawTotal = g2 ? clampRound2((g1.total + g2.total) / 2, 0, 24) : g1.total;
  const total = isEliminated ? 0 : rawTotal;
  const belowMinCutoff = total < 10;
  const label = isEliminated
    ? 'Eliminada · 0,0 / 24,0'
    : `${total.toFixed(1).replace('.', ',')} / 24,0 pts`;

  return {
    grader1Total: g1.total,
    grader2Total: g2 ? g2.total : null,
    avgCriteria,
    total,
    isEliminated,
    belowMinCutoff,
    label,
  };
}

export const FUVEST_ESSAY_CRITERIA_META: Array<{
  key: keyof FuvestEssayCriteria;
  code: string;
  weight: 3 | 2;
  title: string;
  short: string;
  levelsGuia2027: Record<1 | 2 | 3 | 4, string>;
  levelsSimulado2025: Record<1 | 2 | 3, string>;
}> = [
  {
    key: 'tema_coletanea_autoria',
    code: 'Q1',
    weight: 3,
    title: 'Desenvolvimento do tema, uso da coletânea e autoria',
    short: 'Tema, coletânea e autoria',
    levelsGuia2027: {
      1: '1 · Tangencial, sem indícios de autoria e/ou indício de plágio.',
      2: '2 · Razoável, paráfrase superficial da coletânea e algum indício de autoria.',
      3: '3 · Adequada, uso produtivo da coletânea e fortes indícios de autoria.',
      4: '4 · Aprimorada, apropriação consistente da coletânea e robustos indícios de autoria.',
    },
    levelsSimulado2025: {
      1: '1 · Desenvolvimento tangencial, paráfrase da coletânea e/ou falta de autoria.',
      2: '2 · Desenvolvimento razoável, apropriação superficial da coletânea.',
      3: '3 · Desenvolvimento adequado, apropriação consistente da coletânea e autoria.',
    },
  },
  {
    key: 'tipo_genero',
    code: 'Q2',
    weight: 2,
    title: 'Compreensão e atendimento à modalidade/gênero textual',
    short: 'Gênero e tipo textual',
    levelsGuia2027: {
      1: '1 · Parcial, com traços conflitantes de gêneros.',
      2: '2 · Satisfatório, gênero identificável com traços de outras modalidades.',
      3: '3 · Adequado, gênero nítido com falta pontual de algum traço.',
      4: '4 · Completo, evidente domínio da estrutura composicional do gênero.',
    },
    levelsSimulado2025: {
      1: '1 · Atendimento primário ao gênero e/ou ao tipo textual.',
      2: '2 · Atendimento razoável ao gênero e/ou ao tipo textual.',
      3: '3 · Atendimento adequado ao gênero e ao tipo textual.',
    },
  },
  {
    key: 'coesao_coerencia',
    code: 'Q3',
    weight: 3,
    title: 'Recursos linguísticos (coesão e coerência) e progressão textual',
    short: 'Coesão, coerência e progressão',
    levelsGuia2027: {
      1: '1 · Razoável, poucos recursos coesivos e muitas falhas.',
      2: '2 · Satisfatória, poucos recursos coesivos e algumas falhas.',
      3: '3 · Boa, recursos coesivos adequados e raras falhas.',
      4: '4 · Ótima, recursos aprimorados e composição consistente.',
    },
    levelsSimulado2025: {
      1: '1 · Razoável articulação formal e de sentido, com falhas na composição.',
      2: '2 · Boa articulação formal e de sentido, composição adequada.',
      3: '3 · Ótima articulação formal e de sentido, projeto consistente.',
    },
  },
  {
    key: 'norma_vocabulario',
    code: 'Q4',
    weight: 2,
    title: 'Correção gramatical, convenções da escrita e adequação vocabular',
    short: 'Norma-padrão e vocabulário',
    levelsGuia2027: {
      1: '1 · Rompe frequentemente convenções, domínio elementar.',
      2: '2 · Rompe algumas vezes, domínio satisfatório.',
      3: '3 · Rompe raramente, bom domínio da norma-padrão.',
      4: '4 · Rompe mínima e pontualmente, ótimo domínio vocabular e gramatical.',
    },
    levelsSimulado2025: {
      1: '1 · Rompe frequentemente convenções, domínio razoável.',
      2: '2 · Rompe poucas vezes, domínio bom da norma-padrão.',
      3: '3 · Rompe raramente, domínio muito bom da norma-padrão.',
    },
  },
];

export const FUVEST_ZERO_REASONS: Array<{ value: FuvestZeroReason; label: string; description: string }> = [
  {
    value: 'nao_marcou_proposta',
    label: 'Não marcou a proposta na folha',
    description: 'Sem marcação entre Proposta 1 e Proposta 2, a redação recebe nota zero.',
  },
  {
    value: 'fuga_tema',
    label: 'Não abordagem / fuga do tema',
    description: 'Texto não desenvolve o tema proposto no recorte escolhido.',
  },
  {
    value: 'genero_nao_atendido',
    label: 'Não atendimento à modalidade/gênero',
    description: 'Desrespeita o gênero ou tipo textual exigido pela proposta.',
  },
  {
    value: 'copia_coletanea',
    label: 'Cópia integral ou parcial da coletânea',
    description: 'Reprodução indevida dos textos motivadores sem autoria.',
  },
  {
    value: 'identificacao',
    label: 'Identificação na folha de redação',
    description: 'Qualquer marca ou assinatura que identifique o candidato (exceto termo exigido, como "Nome").',
  },
];

export function createDefaultFuvestCriteria(): FuvestEssayCriteria {
  return {
    tema_coletanea_autoria: 3,
    tipo_genero: 3,
    coesao_coerencia: 3,
    norma_vocabulario: 3,
  };
}

export function createDefaultFuvestRubric(): FuvestEssayRubric {
  return {
    board: 'FUVEST',
    rubric_version: 'guia_2027',
    proposta: 1,
    genero: 'dissertativo_argumentativo',
    genero_outro: null,
    use_two_graders: false,
    criteria_1: createDefaultFuvestCriteria(),
    criteria_2: null,
    criteria_3: null,
    zero_reason: null,
  };
}

function clampFuvestCriterion(val: unknown, maxLevel: number): number {
  const num = Math.round(Number(val ?? 3));
  if (!Number.isFinite(num)) return Math.min(3, maxLevel);
  return Math.max(1, Math.min(maxLevel, num));
}

function normalizeFuvestCriteria(
  raw: Partial<FuvestEssayCriteria> | null | undefined,
  maxLevel: number
): FuvestEssayCriteria {
  return {
    tema_coletanea_autoria: clampFuvestCriterion(raw?.tema_coletanea_autoria, maxLevel),
    tipo_genero: clampFuvestCriterion(raw?.tipo_genero, maxLevel),
    coesao_coerencia: clampFuvestCriterion(raw?.coesao_coerencia, maxLevel),
    norma_vocabulario: clampFuvestCriterion(raw?.norma_vocabulario, maxLevel),
  };
}

function computeSingleFuvestWeighted(c: FuvestEssayCriteria): number {
  return (
    c.tema_coletanea_autoria * 3 +
    c.tipo_genero * 2 +
    c.coesao_coerencia * 3 +
    c.norma_vocabulario * 2
  );
}

export function computeFuvestEssayScore(
  rubric: Partial<FuvestEssayRubric> | null | undefined,
  status?: string
): {
  rubricVersion: 'guia_2027' | 'simulado_2025';
  weightedRaw: number;
  weightedMax: number;
  total50: number;
  perCriterion: {
    tema_coletanea_autoria: { level: number; weight: 3; weighted: number };
    tipo_genero: { level: number; weight: 2; weighted: number };
    coesao_coerencia: { level: number; weight: 3; weighted: number };
    norma_vocabulario: { level: number; weight: 2; weighted: number };
  };
  grader1Raw: number;
  grader2Raw: number | null;
  grader3Raw: number | null;
  isEliminated: boolean;
  zeroReason: FuvestZeroReason | null;
  label: string;
} {
  const rubricVersion: 'guia_2027' | 'simulado_2025' =
    rubric?.rubric_version === 'simulado_2025' ? 'simulado_2025' : 'guia_2027';
  const maxLevel = rubricVersion === 'simulado_2025' ? 3 : 4;
  const weightedMax = maxLevel === 3 ? 30 : 40;

  const zeroReason: FuvestZeroReason | null = rubric?.zero_reason ?? null;
  const isEliminated = status === 'zero' || Boolean(zeroReason);

  const c1 = normalizeFuvestCriteria(rubric?.criteria_1, maxLevel);
  const c2 = rubric?.use_two_graders && rubric?.criteria_2 ? normalizeFuvestCriteria(rubric.criteria_2, maxLevel) : null;
  const c3 = rubric?.criteria_3 ? normalizeFuvestCriteria(rubric.criteria_3, maxLevel) : null;

  const activeList = [c1, ...(c2 ? [c2] : []), ...(c3 ? [c3] : [])];
  const avg = (key: keyof FuvestEssayCriteria) =>
    Number((activeList.reduce((acc, item) => acc + item[key], 0) / activeList.length).toFixed(2));

  const avgQ1 = avg('tema_coletanea_autoria');
  const avgQ2 = avg('tipo_genero');
  const avgQ3 = avg('coesao_coerencia');
  const avgQ4 = avg('norma_vocabulario');

  const g1Raw = computeSingleFuvestWeighted(c1);
  const g2Raw = c2 ? computeSingleFuvestWeighted(c2) : null;
  const g3Raw = c3 ? computeSingleFuvestWeighted(c3) : null;

  const weightedRaw = isEliminated
    ? 0
    : Number((activeList.reduce((acc, item) => acc + computeSingleFuvestWeighted(item), 0) / activeList.length).toFixed(2));
  const total50 = isEliminated ? 0 : Number(((weightedRaw / weightedMax) * 50).toFixed(1));

  const label = isEliminated
    ? 'Zerada — elimina da FUVEST'
    : `${total50.toFixed(1).replace('.', ',')} / 50 · estimativa (conversão proporcional)`;

  return {
    rubricVersion,
    weightedRaw,
    weightedMax,
    total50,
    perCriterion: {
      tema_coletanea_autoria: { level: avgQ1, weight: 3, weighted: Number((avgQ1 * 3).toFixed(2)) },
      tipo_genero: { level: avgQ2, weight: 2, weighted: Number((avgQ2 * 2).toFixed(2)) },
      coesao_coerencia: { level: avgQ3, weight: 3, weighted: Number((avgQ3 * 3).toFixed(2)) },
      norma_vocabulario: { level: avgQ4, weight: 2, weighted: Number((avgQ4 * 2).toFixed(2)) },
    },
    grader1Raw: g1Raw,
    grader2Raw: g2Raw,
    grader3Raw: g3Raw,
    isEliminated,
    zeroReason,
    label,
  };
}

export function getEssayScoreBand(
  score: number | null | undefined,
  board: ExamBoard = 'ENEM'
): 'error' | 'warning' | 'info' | 'success' | 'neutral' {
  if (score === null || score === undefined) return 'neutral';
  if (board === 'UNIRV') {
    if (score <= 3.9) return 'error';
    if (score <= 5.4) return 'warning';
    if (score <= 6.7) return 'info';
    return 'success';
  }
  if (board === 'UFG') {
    if (score < 10) return 'error';
    if (score <= 15.9) return 'warning';
    if (score <= 19.9) return 'info';
    return 'success';
  }
  if (board === 'FUVEST') {
    if (score < 20) return 'error';
    if (score <= 29.9) return 'warning';
    if (score <= 39.9) return 'info';
    return 'success';
  }
  if (score <= 499) return 'error';
  if (score <= 699) return 'warning';
  if (score <= 849) return 'info';
  return 'success';
}

export function formatEssayScore(
  total: number | null | undefined,
  maxScore: number | null | undefined = 1000,
  board: ExamBoard = 'ENEM'
): string {
  if (total === null || total === undefined) return '—';
  if (board === 'UNIRV' || maxScore === 8) {
    return `${Number(total).toFixed(1).replace('.', ',')} / 8,0`;
  }
  if (board === 'UFG' || maxScore === 24) {
    const formatted = Number.isInteger(total) ? String(total) : Number(total).toFixed(1).replace('.', ',');
    return `${formatted} / 24`;
  }
  if (board === 'FUVEST' || maxScore === 50) {
    const formatted = Number.isInteger(total) ? String(total) : Number(total).toFixed(1).replace('.', ',');
    return `${formatted} / 50`;
  }
  return String(Math.round(Number(total)));
}

export function getEssayNormalizedPercent(
  total: number | null | undefined,
  maxScore: number | null | undefined = 1000,
  board: ExamBoard = 'ENEM'
): number | null {
  if (total === null || total === undefined) return null;
  const max = maxScore && maxScore > 0 ? maxScore : board === 'UNIRV' ? 8 : board === 'UFG' ? 24 : board === 'FUVEST' ? 50 : 1000;
  return Math.round((Number(total) / max) * 1000) / 10;
}

export function computeFuvestPhase1Score(
  blocks: Array<Pick<ExamBlock, 'questions' | 'correct' | 'annulled'>>
): {
  correct: number;
  validQuestions: number;
  annulled: number;
  percent: number | null;
  normalized100: number | null;
  belowMin30: boolean;
} {
  let correct = 0;
  let validQuestions = 0;
  let annulled = 0;
  for (const b of blocks) {
    const ann = Math.max(0, Number(b.annulled ?? 0));
    const valid = computeEffectiveQuestions(Number(b.questions ?? 80), ann);
    correct += Math.max(0, Math.min(valid, Number(b.correct ?? 0)));
    validQuestions += valid;
    annulled += ann;
  }
  if (validQuestions <= 0) {
    return { correct: 0, validQuestions: 0, annulled, percent: null, normalized100: null, belowMin30: false };
  }
  const normalized100 = Number(((correct / validQuestions) * 100).toFixed(2));
  const percent = Math.round(normalized100);
  return {
    correct,
    validQuestions,
    annulled,
    percent,
    normalized100,
    belowMin30: normalized100 < 30,
  };
}

/**
 * Calcula a pontuação discursiva FUVEST a partir de exam_discursive_items (preferido quando
 * existem itens lançados) ou, como atalho, a partir dos totais dos blocos (tri_score / correct).
 */
export function computeFuvestDayScore(params: {
  phase: FuvestPhase;
  blocks?: Array<Pick<ExamBlock, 'area' | 'questions'> & Partial<Pick<ExamBlock, 'correct' | 'tri_score'>>>;
  discursiveItems?: Array<Pick<ExamDiscursiveItem, 'area' | 'question_number' | 'points' | 'max_points'>>;
  essayTotal?: number | null;
}): {
  rawPoints: number | null;
  maxRawPoints: number;
  questionsNormalized50: number | null;
  essayScore50: number | null;
  dayTotal100: number | null;
  hasZeroQuestions: boolean;
} {
  const { phase, blocks = [], discursiveItems = [], essayTotal } = params;
  if (phase === 'competencias_especificas') {
    const firstVal = blocks[0]?.tri_score ?? null;
    const score100 =
      firstVal !== null && firstVal !== undefined && !Number.isNaN(Number(firstVal))
        ? Math.max(0, Math.min(100, Number(firstVal)))
        : null;
    return {
      rawPoints: score100,
      maxRawPoints: 100,
      questionsNormalized50: null,
      essayScore50: null,
      dayTotal100: score100 !== null ? Number(score100.toFixed(2)) : null,
      hasZeroQuestions: false,
    };
  }

  const totalQuestionsFromBlocks = blocks.reduce((acc, b) => acc + Math.max(0, Number(b.questions ?? 0)), 0);
  const scoredItems = discursiveItems.filter((it) => it.points !== null && it.points !== undefined && !Number.isNaN(Number(it.points)));

  let rawPoints: number | null = null;
  let totalQuestions = totalQuestionsFromBlocks;

  if (scoredItems.length > 0) {
    const byQuestion = new Map<string, number>();
    for (const it of scoredItems) {
      const k = `${it.area}:${it.question_number}`;
      const maxPts = Math.max(0, Math.min(5, Number(it.max_points ?? 5)));
      const pts = Math.max(0, Math.min(maxPts, Number(it.points ?? 0)));
      byQuestion.set(k, Math.min(5, (byQuestion.get(k) ?? 0) + pts));
    }
    rawPoints = Number(Array.from(byQuestion.values()).reduce((a, b) => a + b, 0).toFixed(2));
    if (totalQuestions <= 0) {
      totalQuestions = Math.max(byQuestion.size, phase === 'fase2_dia1' ? 10 : 12);
    }
  } else if (blocks.length > 0) {
    const blocksWithPoints = blocks.filter((b) => b.tri_score !== null && b.tri_score !== undefined && !Number.isNaN(Number(b.tri_score)));
    if (blocksWithPoints.length > 0) {
      rawPoints = Number(
        blocksWithPoints
          .reduce((acc, b) => acc + Math.max(0, Math.min(Math.max(0, Number(b.questions ?? 0)) * 5, Number(b.tri_score ?? 0))), 0)
          .toFixed(2)
      );
    }
  }

  if (totalQuestions <= 0) {
    totalQuestions = phase === 'fase2_dia1' ? 10 : 12;
  }
  const maxRawPoints = totalQuestions * 5;

  if (phase === 'fase2_dia1') {
    const questionsNormalized50 =
      rawPoints !== null && maxRawPoints > 0 ? Number(((rawPoints / maxRawPoints) * 50).toFixed(2)) : null;
    const essayScore50 =
      essayTotal !== null && essayTotal !== undefined && !Number.isNaN(Number(essayTotal))
        ? Math.max(0, Math.min(50, Number(essayTotal)))
        : null;
    const dayTotal100 =
      questionsNormalized50 !== null || essayScore50 !== null
        ? Number(((questionsNormalized50 ?? 0) + (essayScore50 ?? 0)).toFixed(2))
        : null;
    return {
      rawPoints,
      maxRawPoints,
      questionsNormalized50,
      essayScore50,
      dayTotal100,
      hasZeroQuestions: rawPoints === 0,
    };
  }

  const dayTotal100 = rawPoints !== null && maxRawPoints > 0 ? Number(((rawPoints / maxRawPoints) * 100).toFixed(2)) : null;
  return {
    rawPoints,
    maxRawPoints,
    questionsNormalized50: null,
    essayScore50: null,
    dayTotal100,
    hasZeroQuestions: rawPoints === 0,
  };
}

export function computeFuvestFinalScore(input: {
  f1: number | null | undefined;
  d1: number | null | undefined;
  d2: number | null | undefined;
  ce?: number | null | undefined;
}): {
  nf100: number | null;
  scale1000: number | null;
  usesCe: boolean;
} {
  const { f1, d1, d2, ce } = input;
  if (
    f1 === null ||
    f1 === undefined ||
    d1 === null ||
    d1 === undefined ||
    d2 === null ||
    d2 === undefined
  ) {
    return { nf100: null, scale1000: null, usesCe: ce !== null && ce !== undefined };
  }
  const usesCe = ce !== null && ce !== undefined && !Number.isNaN(Number(ce));
  const nf100 = usesCe ? (Number(f1) + Number(d1) + Number(d2) + 2 * Number(ce)) / 5 : (Number(f1) + Number(d1) + Number(d2)) / 3;
  const scale1000 = Number((nf100 * 10).toFixed(2));
  return {
    nf100: Number(nf100.toFixed(2)),
    scale1000,
    usesCe,
  };
}

export function detectFuvestEliminations(input: {
  f1Correct?: number | null;
  f1TotalQuestions?: number | null;
  essayTotal?: number | null;
  essayZero?: boolean;
  d1QuestionsRaw?: number | null;
  d2QuestionsRaw?: number | null;
  ceScore?: number | null;
}): string[] {
  const alerts: string[] = [];
  if (
    input.f1Correct !== null &&
    input.f1Correct !== undefined &&
    input.f1TotalQuestions !== null &&
    input.f1TotalQuestions !== undefined &&
    input.f1TotalQuestions > 0
  ) {
    const pct = (input.f1Correct / input.f1TotalQuestions) * 100;
    if (pct < 30) {
      alerts.push(`1ª fase abaixo de 30% (${input.f1Correct}/${input.f1TotalQuestions}) — não convoca para a 2ª fase.`);
    }
  }
  if (input.essayZero || input.essayTotal === 0) {
    alerts.push('Nota 0 na redação — elimina do vestibular FUVEST.');
  }
  if (input.d1QuestionsRaw === 0) {
    alerts.push('Nota 0 nas questões da 2ª fase (Dia 1) — elimina do vestibular FUVEST.');
  }
  if (input.d2QuestionsRaw === 0) {
    alerts.push('Nota 0 nas questões da 2ª fase (Dia 2) — elimina do vestibular FUVEST.');
  }
  if (input.ceScore !== null && input.ceScore !== undefined && input.ceScore < 50) {
    alerts.push(`Competências Específicas abaixo de 50 (${input.ceScore.toFixed(1).replace('.', ',')}/100) — elimina na carreira.`);
  }
  return alerts;
}

/**
 * Calcula médias aritméticas das Provas Anteriores do ENEM (Seção 5.5).
 */
export function computeExamAverages(
  blocks: Array<Pick<ExamBlock, 'tri_score'>>,
  essayTotal: number | null | undefined
): {
  mediaSemRedacao: number | null;
  mediaComRedacao: number | null;
  areasWithScore: number;
  partial: boolean;
} {
  const scored = blocks.filter((b) => typeof b.tri_score === 'number' && !Number.isNaN(b.tri_score));
  const count = scored.length;
  if (count === 0) {
    return { mediaSemRedacao: null, mediaComRedacao: null, areasWithScore: 0, partial: true };
  }

  const sumTri = scored.reduce((acc, b) => acc + (b.tri_score ?? 0), 0);
  const mediaSemRedacao = Number((sumTri / count).toFixed(2));
  const hasEssay = typeof essayTotal === 'number' && !Number.isNaN(essayTotal);
  const mediaComRedacao = hasEssay ? Number(((sumTri + essayTotal) / (count + 1)).toFixed(2)) : null;

  return {
    mediaSemRedacao,
    mediaComRedacao,
    areasWithScore: count,
    partial: count < 4,
  };
}

/**
 * Regra de composição dos dias do ENEM por ano (Seção 5.6).
 */
export function getEnemDefaultDayComposition(year: number): {
  day1: ExamArea[];
  day2: ExamArea[];
  essayDay: 1 | 2;
} {
  if (year >= 2017) {
    return { day1: ['LC', 'CH'], day2: ['CN', 'MT'], essayDay: 1 };
  }
  return { day1: ['CH', 'CN'], day2: ['LC', 'MT'], essayDay: 2 };
}

/**
 * Avalia se uma tarefa com repeat_rule ocorre em uma data específica (YYYY-MM-DD).
 */
export function taskOccursOnDate(
  taskDate: string,
  repeatRule: RepeatRule | null | undefined,
  targetDate: string
): boolean {
  if (targetDate < taskDate) return false;
  if (!repeatRule || repeatRule.type === 'none') {
    return taskDate === targetDate;
  }
  if (repeatRule.endDate && targetDate > repeatRule.endDate) {
    return false;
  }
  if (taskDate === targetDate) return true;

  const start = parseDateISO(taskDate);
  const target = parseDateISO(targetDate);
  const diffDays = Math.round((target.getTime() - start.getTime()) / (1000 * 60 * 60 * 24));
  if (diffDays < 0) return false;

  switch (repeatRule.type) {
    case 'daily':
      return true;
    case 'weekdays': {
      const days = repeatRule.weekdays ?? [];
      return days.includes(target.getDay());
    }
    case 'weekly':
      return diffDays % 7 === 0;
    case 'monthly':
      return start.getDate() === target.getDate();
    case 'interval': {
      const interval = Math.max(1, repeatRule.intervalDays ?? 1);
      return diffDays % interval === 0;
    }
    default:
      return false;
  }
}

/**
 * Nível do heatmap (0 a 5) baseado em segundos estudados no dia (0+, 4+, 7+, 10+, 12+).
 */
export function getHeatmapLevel(totalSec: number): 0 | 1 | 2 | 3 | 4 | 5 {
  if (totalSec <= 0) return 0;
  const hours = totalSec / 3600;
  if (hours >= 12) return 5;
  if (hours >= 10) return 4;
  if (hours >= 7) return 3;
  if (hours >= 4) return 2;
  return 1;
}

/**
 * Retorna os limites da semana (segunda a domingo) contendo a data ISO informada.
 */
export function getWeekBounds(iso: string): { from: string; to: string; days: string[] } {
  const dt = parseDateISO(iso);
  const day = dt.getDay(); // 0=dom, 1=seg...
  const diffToMon = day === 0 ? -6 : 1 - day;
  const monday = new Date(dt);
  monday.setDate(dt.getDate() + diffToMon);
  const days: string[] = [];
  for (let i = 0; i < 7; i++) {
    const d = new Date(monday);
    d.setDate(monday.getDate() + i);
    days.push(formatDateISO(d));
  }
  return { from: days[0], to: days[6], days };
}

export function getMonthBounds(year: number, month0: number): { from: string; to: string } {
  const start = new Date(year, month0, 1, 12);
  const end = new Date(year, month0 + 1, 0, 12);
  return { from: formatDateISO(start), to: formatDateISO(end) };
}

export function computeDaysDiff(fromIso: string, toIso: string): number {
  const a = parseDateISO(fromIso);
  const b = parseDateISO(toIso);
  return Math.round((b.getTime() - a.getTime()) / (1000 * 60 * 60 * 24));
}

// ---------- TEMAS, ACCENT RGB & LIQUID GLASS ----------

export const ACCENT_COLOR_PRESETS: Array<{ name: string; hex: string }> = [
  { name: 'Laranja ENEM', hex: '#EA6A12' },
  { name: 'Laranja Neon', hex: '#FF7A1F' },
  { name: 'Azul Safira', hex: '#2563EB' },
  { name: 'Azul Celeste', hex: '#0EA5E9' },
  { name: 'Esmeralda', hex: '#10B981' },
  { name: 'Violeta', hex: '#7C3AED' },
  { name: 'Rosa Rubi', hex: '#EC4899' },
  { name: 'Carmesim', hex: '#DC2626' },
  { name: 'Âmbar Ouro', hex: '#D97706' },
  { name: 'Ciano Turquesa', hex: '#06B6D4' },
];

export function hexToRgbTuple(hex: string): [number, number, number] {
  const clean = hex.replace('#', '').trim();
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean;
  if (!/^[0-9a-fA-F]{6}$/.test(full)) {
    return [234, 106, 18];
  }
  return [
    parseInt(full.slice(0, 2), 16),
    parseInt(full.slice(2, 4), 16),
    parseInt(full.slice(4, 6), 16),
  ];
}

export function rgbTupleToHex(r: number, g: number, b: number): string {
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  return (
    '#' +
    [clamp(r), clamp(g), clamp(b)]
      .map((v) => v.toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase()
  );
}

function mixRgb(a: [number, number, number], b: [number, number, number], t: number): [number, number, number] {
  return [
    Math.round(a[0] + (b[0] - a[0]) * t),
    Math.round(a[1] + (b[1] - a[1]) * t),
    Math.round(a[2] + (b[2] - a[2]) * t),
  ];
}

export function generateAccentCssVars(accentHex: string | null | undefined, isDark: boolean): Record<string, string> {
  const baseHex = accentHex && /^#[0-9a-fA-F]{6}$/.test(accentHex) ? accentHex : isDark ? '#FF7A1F' : '#EA6A12';
  const rgb = hexToRgbTuple(baseHex);
  const lightBase: [number, number, number] = isDark ? [35, 35, 38] : [255, 255, 255];
  const deepBase: [number, number, number] = isDark ? [255, 255, 255] : [15, 15, 18];

  const h1 = mixRgb(lightBase, rgb, isDark ? 0.25 : 0.22);
  const h2 = mixRgb(lightBase, rgb, isDark ? 0.45 : 0.42);
  const h3 = mixRgb(lightBase, rgb, isDark ? 0.7 : 0.65);
  const h4 = rgb;
  const h5 = mixRgb(rgb, deepBase, isDark ? 0.12 : 0.24);

  return {
    '--accent': baseHex,
    '--accent-fg': isLightColor(baseHex) ? '#141416' : '#FFFFFF',
    '--accent-soft': `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${isDark ? 0.17 : 0.13})`,
    '--accent-rgb': `${rgb[0]}, ${rgb[1]}, ${rgb[2]}`,
    '--heat-1': rgbTupleToHex(...h1),
    '--heat-2': rgbTupleToHex(...h2),
    '--heat-3': rgbTupleToHex(...h3),
    '--heat-4': rgbTupleToHex(...h4),
    '--heat-5': rgbTupleToHex(...h5),
  };
}

export function generateGlassCssVars(transparencyPct: number, isDark: boolean): Record<string, string> {
  const clamped = Math.max(0, Math.min(100, Number.isFinite(transparencyPct) ? transparencyPct : 72));
  const t = clamped / 100; // 0 = fumê quase opaco, 1 = vidro translúcido líquido

  // Opacidade real de vidro para o backdrop-filter aparecer nitidamente no Chrome/Windows e PWA local
  const cardAlpha = isDark ? 0.94 - t * 0.48 : 0.96 - t * 0.40; // dark: 0.94..0.46 (72% -> 0.59), light: 0.96..0.56 (72% -> 0.67)
  const dockAlpha = isDark ? 0.95 - t * 0.44 : 0.96 - t * 0.34; // dark: 0.95..0.51 (72% -> 0.63), light: 0.96..0.62 (72% -> 0.72)
  const popoverAlpha = isDark ? 0.94 - t * 0.28 : 0.96 - t * 0.22; // dark: 0.94..0.66, light: 0.96..0.74
  const blurPx = Math.round(4 + t * 20); // 4px .. 24px (72% -> 18px)
  const popoverBlurPx = Math.max(12, Math.round(12 + t * 18)); // 12px .. 30px
  const satPct = Math.round(110 + t * 75); // 110% .. 185% (72% -> 164%)
  const popoverSatPct = Math.round(145 + t * 55); // 145% .. 200%
  const backdropBlurPx = Math.round(4 + t * 6); // 4px .. 10px
  const borderAlpha = isDark ? 0.08 + t * 0.07 : 0.07 + t * 0.06;
  const specularAlpha = isDark ? 0.04 + t * 0.09 : 0.35 + t * 0.35;
  const shadowAlpha = isDark ? 0.28 - t * 0.08 : 0.08 - t * 0.02;

  return {
    '--glass-bg': isDark ? `rgba(22, 22, 27, ${cardAlpha.toFixed(2)})` : `rgba(255, 255, 255, ${cardAlpha.toFixed(2)})`,
    '--glass-dock-bg': isDark ? `rgba(18, 18, 23, ${dockAlpha.toFixed(2)})` : `rgba(255, 255, 255, ${dockAlpha.toFixed(2)})`,
    '--glass-popover-bg': isDark
      ? `rgba(24, 24, 30, ${popoverAlpha.toFixed(2)})`
      : `rgba(255, 255, 255, ${popoverAlpha.toFixed(2)})`,
    '--glass-blur': `${blurPx}px`,
    '--glass-popover-blur': `${popoverBlurPx}px`,
    '--glass-saturate': `${satPct}%`,
    '--glass-popover-saturate': `${popoverSatPct}%`,
    '--glass-backdrop-blur': `${backdropBlurPx}px`,
    '--glass-border': isDark
      ? `rgba(255, 255, 255, ${borderAlpha.toFixed(2)})`
      : `rgba(20, 20, 25, ${borderAlpha.toFixed(2)})`,
    '--glass-specular': `rgba(255, 255, 255, ${specularAlpha.toFixed(2)})`,
    '--glass-shadow': `rgba(0, 0, 0, ${shadowAlpha.toFixed(2)})`,
  };
}

// ---------- BARRA RÁPIDA & WIDGETS DO DASHBOARD ----------

export const MAX_QUICK_DOCK_ITEMS = 29;

export interface AppRouteMeta {
  id: string;
  path: string;
  label: string;
  iconKey: string;
  description: string;
}

export const ALL_APP_ROUTES_META: AppRouteMeta[] = [
  { id: 'dashboard', path: '/', label: 'Dashboard', iconKey: 'LayoutDashboard', description: 'Visão geral e widgets modulares' },
  { id: 'weekly-schedule', path: '/cronograma', label: 'Cronograma', iconKey: 'CalendarRange', description: 'Grade semanal fixa, horários, reagendamento automático e PDF' },
  { id: 'frentes', path: '/frentes', label: 'Frentes', iconKey: 'Layers', description: 'Organização de matérias por frentes (Frente A, B, C...) ligadas ao edital e ao cronograma' },
  { id: 'planner', path: '/plano', label: 'Plano Adaptativo', iconKey: 'Compass', description: 'Agenda semanal inteligente, prioridades e projeção de nota de corte' },
  { id: 'statistics', path: '/estatisticas', label: 'Estatísticas', iconKey: 'BarChart3', description: 'Central analítica completa de estudos, simulados e redações' },
  { id: 'syllabus', path: '/conteudos', label: 'Conteúdos', iconKey: 'PieChart', description: 'ENEM Anatomy, Medicina UniRV, Matriz UFG e Programa FUVEST' },
  { id: 'yield', path: '/rendimento', label: 'Rendimento', iconKey: 'TrendingUp', description: 'Correlação entre sono, madrugada, carga horária e desempenho' },
  { id: 'timer', path: '/timer', label: 'Timer', iconKey: 'Timer', description: 'Cronômetro YPT, Pomodoro e estatísticas' },
  { id: 'noise', path: '/ruidos', label: 'Ruídos', iconKey: 'AudioLines', description: 'Sons ambientes, cores de ruído e mixer offline' },
  { id: 'countdown', path: '/contagem', label: 'Contagem', iconKey: 'Hourglass', description: 'Provas do ENEM, UNIRV, UFG, FUVEST e prazos importantes' },
  { id: 'milestones', path: '/marcos', label: 'Marcos', iconKey: 'Award', description: 'Marcos de horas acumuladas, insígnias e desbloqueios visuais' },
  { id: 'recaps', path: '/retrospectivas', label: 'Retrospectivas', iconKey: 'History', description: 'Retrospectiva mensal em stories com seus avanços, destaques e card compartilhável' },
  { id: 'readings', path: '/leituras', label: 'Leituras', iconKey: 'BookOpen', description: 'Estante, progresso de páginas, timer de leitura, destaques e metas' },
  { id: 'todo', path: '/todo', label: 'To-Do', iconKey: 'CheckSquare', description: 'Tarefas, metas do dia e prioridades' },
  { id: 'exams', path: '/simulados', label: 'Simulados', iconKey: 'ClipboardCheck', description: 'Simulados autorais e gabarito' },
  { id: 'enem', path: '/enem', label: 'Provas Anteriores', iconKey: 'GraduationCap', description: 'Provas anteriores do ENEM, UniRV, UFG e FUVEST por edição' },
  { id: 'essays', path: '/redacoes', label: 'Redações', iconKey: 'FileText', description: 'Correções ENEM, ANEXO III, UFG, FUVEST e anexos' },
  { id: 'repertoires', path: '/repertorios', label: 'Repertórios', iconKey: 'Quote', description: 'Banco de repertórios socioculturais, eixos temáticos e treino ativo' },
  { id: 'calendar', path: '/calendario', label: 'Calendário', iconKey: 'Calendar', description: 'Agenda de provas, eventos, feriados e planejamento mensal' },
  { id: 'errors', path: '/erros', label: 'Central de Erros', iconKey: 'AlertCircle', description: 'Diagnóstico de erros por motivo, evolução em simulados e revisão' },
  { id: 'mentor', path: '/mentor', label: 'Mentor', iconKey: 'Sparkles', description: 'Correção guiada de simulados, o que fazer quando errar e retestes' },
  { id: 'reviews', path: '/revisoes', label: 'Flashcards', iconKey: 'RotateCw', description: 'Baralhos de flashcards, erros e repertórios em SM-2' },
  { id: 'content-reviews', path: '/revisao-conteudos', label: 'Revisão de Conteúdos', iconKey: 'BrainCircuit', description: 'Revisão espaçada de assuntos por acertos em listas, edital e cronograma' },
  { id: 'question-streak', path: '/ofensiva', label: 'Ofensiva de Questões', iconKey: 'Flame', description: 'Meta diária mensal, grade 1–31 e ofensiva de questões' },
  { id: 'library', path: '/biblioteca', label: 'Biblioteca', iconKey: 'BookMarked', description: 'PDFs, links, resumos e fórmulas' },
  { id: 'backup', path: '/backup', label: 'Backup', iconKey: 'HardDrive', description: 'Cópias de segurança locais e restauração' },
  { id: 'trash', path: '/lixeira', label: 'Lixeira', iconKey: 'Trash2', description: 'Itens excluídos (retenção 30 dias)' },
  { id: 'how-it-works', path: '/como-funciona', label: 'Como funciona', iconKey: 'HelpCircle', description: 'Guia completo dos módulos, algoritmos, cronograma e conexões do sistema' },
  { id: 'settings', path: '/ajustes', label: 'Ajustes', iconKey: 'Settings', description: 'Tema RGB, transparência, barra e metas' },
];

export const DEFAULT_QUICK_DOCK: QuickDockItem[] = [
  { id: 'dashboard', path: '/', label: 'Início', iconKey: 'LayoutDashboard' },
  { id: 'timer', path: '/timer', label: 'Timer', iconKey: 'Timer' },
  { id: 'countdown', path: '/contagem', label: 'Contagem', iconKey: 'Hourglass' },
  { id: 'todo', path: '/todo', label: 'To-Do', iconKey: 'CheckSquare' },
  { id: 'simulados', path: '/simulados', label: 'Simulados', iconKey: 'ClipboardCheck' },
  { id: 'statistics', path: '/estatisticas', label: 'Estatísticas', iconKey: 'BarChart3' },
];

export function normalizeQuickDock(raw: unknown): QuickDockItem[] {
  if (!Array.isArray(raw) || raw.length === 0) return [...DEFAULT_QUICK_DOCK];
  const metaByPath = new Map(ALL_APP_ROUTES_META.map((r) => [r.path, r]));
  const result: QuickDockItem[] = [];
  for (const item of raw) {
    if (result.length >= MAX_QUICK_DOCK_ITEMS) break;
    if (!item || typeof item !== 'object') continue;
    const rec = item as Partial<QuickDockItem>;
    if (!rec.path || typeof rec.path !== 'string') continue;
    const meta = metaByPath.get(rec.path);
    if (!meta) continue;
    result.push({
      id: typeof rec.id === 'string' && rec.id ? rec.id : meta.id,
      path: meta.path,
      label: typeof rec.label === 'string' && rec.label.trim() ? rec.label.trim() : meta.label,
      iconKey: typeof rec.iconKey === 'string' && rec.iconKey ? rec.iconKey : meta.iconKey,
    });
  }
  return result.length > 0 ? result : [...DEFAULT_QUICK_DOCK];
}

export function normalizeDockScrollMode(raw: unknown): 'static' | 'hide' | 'compact' {
  if (raw === 'hide' || raw === 'compact' || raw === 'static') return raw;
  return 'static';
}

export function normalizeDockOrientation(raw: unknown): DockOrientation {
  if (raw === 'vertical' || raw === 'horizontal') return raw;
  return 'horizontal';
}

export const DEFAULT_DASHBOARD_WIDGETS: DashboardWidgetConfig[] = [
  { id: 'timer', label: 'Estudo & Meta de Hoje', visible: true, size: 'small' },
  { id: 'countdown', label: 'Contagem Regressiva', visible: true, size: 'small' },
  { id: 'milestones', label: 'Marcos & Conquistas', visible: true, size: 'small' },
  { id: 'question_streak', label: 'Ofensiva de Questões', visible: true, size: 'small' },
  { id: 'essays', label: 'Redações & Competências', visible: true, size: 'small' },
  { id: 'exams', label: 'Simulados & TRI ENEM', visible: true, size: 'small' },
  { id: 'readings', label: 'Leituras Ativas & Ritmo', visible: true, size: 'small' },
  { id: 'repertoires', label: 'Eixos & Repertórios (SRS)', visible: true, size: 'small' },
  { id: 'areas', label: 'Raio-X das 4 Áreas ENEM', visible: true, size: 'large' },
  { id: 'daily', label: 'Horas por Dia & Tendência Acumulada', visible: true, size: 'medium' },
  { id: 'heatmap', label: 'Mapa de Consistência & Day Off', visible: true, size: 'medium' },
  { id: 'subjects', label: 'Tempo por Matéria & Área', visible: true, size: 'medium' },
  { id: 'hourly', label: 'Padrão Circadiano (24h)', visible: true, size: 'medium' },
  { id: 'didactic', label: 'Coach Didático & Ritmo de Prova', visible: true, size: 'medium' },
  { id: 'tasks', label: 'Afazeres & Pendências', visible: true, size: 'medium' },
  { id: 'errors', label: 'Diagnóstico do Caderno de Erros', visible: true, size: 'small' },
  { id: 'mentor', label: 'Mentor & Retestes', visible: true, size: 'small' },
  { id: 'cooling', label: 'Conteúdos Esfriando', visible: true, size: 'small' },
  { id: 'planner', label: 'Plano Adaptativo & Nota de Corte', visible: true, size: 'medium' },
  { id: 'questions', label: 'Banco de Questões', visible: true, size: 'small' },
  { id: 'insights', label: 'Atividade & Consistência', visible: true, size: 'large' },
];

export const DASHBOARD_LAYOUT_PRESETS: Array<{
  id: 'completo' | 'analitico' | 'compacto';
  name: string;
  description: string;
  widgets: DashboardWidgetConfig[];
}> = [
  {
    id: 'completo',
    name: 'Visão Completa',
    description: 'Equilíbrio entre KPIs, gráficos, áreas e agenda',
    widgets: DEFAULT_DASHBOARD_WIDGETS.map((w) => ({ ...w })),
  },
  {
    id: 'analitico',
    name: 'Foco Analítico',
    description: 'Gráficos expandidos em largura total para análise profunda',
    widgets: DEFAULT_DASHBOARD_WIDGETS.map((w) => ({
      ...w,
      visible: true,
      size: ['areas', 'essays', 'exams', 'daily', 'insights'].includes(w.id) ? 'large' : 'medium',
    })),
  },
  {
    id: 'compacto',
    name: 'Painel Compacto',
    description: 'Cards enxutos lado a lado para visão rápida',
    widgets: DEFAULT_DASHBOARD_WIDGETS.map((w) => ({
      ...w,
      visible: w.id !== 'hourly',
      size: ['insights', 'areas'].includes(w.id) ? 'medium' : 'small',
    })),
  },
];

export function normalizeDashboardWidgets(raw: unknown): DashboardWidgetConfig[] {
  const defaultMap = new Map(DEFAULT_DASHBOARD_WIDGETS.map((w) => [w.id, w]));
  if (!Array.isArray(raw)) return DEFAULT_DASHBOARD_WIDGETS.map((w) => ({ ...w }));

  const seen = new Set<string>();
  const result: DashboardWidgetConfig[] = [];
  const validSizes: WidgetSize[] = ['small', 'medium', 'large'];

  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Partial<DashboardWidgetConfig>;
    if (!rec.id || typeof rec.id !== 'string') continue;
    const def = defaultMap.get(rec.id);
    if (!def || seen.has(rec.id)) continue;
    seen.add(rec.id);
    result.push({
      id: def.id,
      label: def.label,
      visible: typeof rec.visible === 'boolean' ? rec.visible : def.visible,
      size: validSizes.includes(rec.size as WidgetSize) ? (rec.size as WidgetSize) : def.size,
    });
  }

  for (const def of DEFAULT_DASHBOARD_WIDGETS) {
    if (!seen.has(def.id)) {
      result.push({ ...def });
    }
  }
  return result;
}

// ---------- GABARITO INTERATIVO ----------

export const GABARITO_CHOICES: GabaritoChoice[] = ['A', 'B', 'C', 'D', 'E'];

/**
 * Calcula o número inicial das questões de um bloco em um simulado ou prova anterior (ENEM, UniRV, UFG).
 * - Se `blocks[blockIndex].start_question` estiver definido (> 0), usa-o diretamente (essencial para UFG Vespertino Q25–Q96).
 * - No ENEM: Dia 1 = questões 1..90; Dia 2 = questões 91..180.
 */
export function getExamBlockQuestionStart(
  blocks: Array<Pick<ExamBlock, 'area' | 'questions' | 'start_question'>>,
  blockIndex: number,
  enemYear: number | null | undefined,
  enemDay: number | null | undefined
): number {
  const target = blocks[blockIndex];
  if (target && typeof target.start_question === 'number' && target.start_question > 0) {
    return target.start_question;
  }
  if (target && String(target.area).startsWith('UFG_')) {
    return ALL_EXAM_BLOCK_META[target.area]?.canonicalStart ?? 1;
  }
  let offset = enemYear && enemDay === 2 ? 91 : 1;
  for (let i = 0; i < blockIndex; i++) {
    offset += Math.max(0, blocks[i]?.questions ?? 0);
  }
  return offset;
}

/**
 * Aplica ação do gabarito:
 * - 'double' (2 cliques): marca alternativa como ACERTO (verde)
 * - 'single' (1 clique): marca alternativa como ERRO (vermelho), ou limpa se já estava vermelha na mesma alternativa
 * - 'annul': alterna questão ANULADA (reduz total válido da prova/área)
 * - 'clear': remove marcação da questão
 */
export function applyGabaritoAction(
  current: GabaritoMap | null | undefined,
  questionNumber: number,
  choice: GabaritoChoice | null,
  action: 'single' | 'double' | 'annul' | 'clear'
): GabaritoMap {
  const next: GabaritoMap = { ...(current ?? {}) };
  const key = String(questionNumber);
  if (action === 'clear') {
    delete next[key];
    return next;
  }
  if (action === 'annul') {
    if (next[key]?.status === 'annulled') {
      delete next[key];
    } else {
      next[key] = { status: 'annulled' };
    }
    return next;
  }
  if (!choice) return next;
  if (action === 'double') {
    next[key] = { choice, status: 'correct' };
    return next;
  }
  const prev = next[key];
  if (prev && prev.choice === choice && prev.status === 'wrong') {
    delete next[key];
  } else {
    next[key] = { choice, status: 'wrong' };
  }
  return next;
}

export function computeEffectiveQuestions(totalQuestions: number, annulled = 0): number {
  const safeTotal = Math.max(0, totalQuestions);
  const safeAnnulled = Math.max(0, Math.min(safeTotal, annulled));
  return Math.max(0, safeTotal - safeAnnulled);
}

export function summarizeGabarito(
  answers: GabaritoMap | null | undefined,
  totalQuestions: number,
  startQuestion = 1,
  manualAnnulled = 0
): {
  correct: number;
  wrong: number;
  annulled: number;
  validQuestions: number;
  blank: number;
  marked: number;
  percent: number;
} {
  const safeTotal = Math.max(0, totalQuestions);
  const endQuestion = startQuestion + safeTotal - 1;
  let correct = 0;
  let wrong = 0;
  let gabaritoAnnulled = 0;
  if (answers) {
    for (const [k, val] of Object.entries(answers)) {
      const qNum = Number(k);
      if (!Number.isInteger(qNum) || qNum < startQuestion || qNum > endQuestion) continue;
      if (val?.status === 'correct') correct += 1;
      else if (val?.status === 'wrong') wrong += 1;
      else if (val?.status === 'annulled') gabaritoAnnulled += 1;
    }
  }
  const annulled = Math.min(safeTotal, Math.max(gabaritoAnnulled, manualAnnulled));
  const validQuestions = computeEffectiveQuestions(safeTotal, annulled);
  const marked = correct + wrong;
  const blank = Math.max(0, validQuestions - marked);
  const percent = validQuestions > 0 ? Math.round((correct / validQuestions) * 100) : 0;
  return { correct, wrong, annulled, validQuestions, blank, marked, percent };
}

export function extractGabaritoWrongQuestions(
  answers: GabaritoMap | null | undefined,
  totalQuestions: number,
  startQuestion = 1
): Array<{ questionNumber: number; choice?: GabaritoChoice }> {
  const safeTotal = Math.max(0, totalQuestions);
  const endQuestion = startQuestion + safeTotal - 1;
  const list: Array<{ questionNumber: number; choice?: GabaritoChoice }> = [];
  if (!answers) return list;
  for (let qNum = startQuestion; qNum <= endQuestion; qNum++) {
    const entry = answers[String(qNum)];
    if (entry?.status === 'wrong') {
      list.push({ questionNumber: qNum, choice: entry.choice });
    }
  }
  return list;
}

// ---------- POMODORO ----------

export const DEFAULT_POMODORO_CONFIG: PomodoroConfig = {
  focusMin: 50,
  shortBreakMin: 10,
  longBreakMin: 25,
  cyclesBeforeLong: 4,
  autoStartBreak: false,
};

export interface PomodoroPhaseState {
  phase: 'focus' | 'short_break' | 'long_break';
  phaseLabel: string;
  cycleIndex: number;
  totalCycles: number;
  phaseTargetSec: number;
  phaseElapsedSec: number;
  phaseRemainingSec: number;
  progressPct: number;
}

export function computePomodoroPhase(
  elapsedSec: number,
  cfg: Partial<PomodoroConfig> = DEFAULT_POMODORO_CONFIG
): PomodoroPhaseState {
  const focusSec = Math.max(60, Math.round((cfg.focusMin ?? 50) * 60));
  const shortSec = Math.max(60, Math.round((cfg.shortBreakMin ?? 10) * 60));
  const longSec = Math.max(60, Math.round((cfg.longBreakMin ?? 25) * 60));
  const cyclesBeforeLong = Math.max(1, Math.round(cfg.cyclesBeforeLong ?? 4));

  const singleNormalRound = focusSec + shortSec;
  const superCycleSec = (cyclesBeforeLong - 1) * singleNormalRound + focusSec + longSec;
  const safeElapsed = Math.max(0, Math.floor(elapsedSec));
  const posInSuper = safeElapsed % superCycleSec;

  let cursor = 0;
  for (let c = 1; c <= cyclesBeforeLong; c++) {
    if (posInSuper < cursor + focusSec) {
      const pElapsed = posInSuper - cursor;
      return {
        phase: 'focus',
        phaseLabel: 'Foco',
        cycleIndex: c,
        totalCycles: cyclesBeforeLong,
        phaseTargetSec: focusSec,
        phaseElapsedSec: pElapsed,
        phaseRemainingSec: Math.max(0, focusSec - pElapsed),
        progressPct: Math.min(100, Math.round((pElapsed / focusSec) * 100)),
      };
    }
    cursor += focusSec;

    const isLast = c === cyclesBeforeLong;
    const breakSec = isLast ? longSec : shortSec;
    if (posInSuper < cursor + breakSec) {
      const pElapsed = posInSuper - cursor;
      return {
        phase: isLast ? 'long_break' : 'short_break',
        phaseLabel: isLast ? 'Pausa longa' : 'Pausa curta',
        cycleIndex: c,
        totalCycles: cyclesBeforeLong,
        phaseTargetSec: breakSec,
        phaseElapsedSec: pElapsed,
        phaseRemainingSec: Math.max(0, breakSec - pElapsed),
        progressPct: Math.min(100, Math.round((pElapsed / breakSec) * 100)),
      };
    }
    cursor += breakSec;
  }

  return {
    phase: 'focus',
    phaseLabel: 'Foco',
    cycleIndex: 1,
    totalCycles: cyclesBeforeLong,
    phaseTargetSec: focusSec,
    phaseElapsedSec: 0,
    phaseRemainingSec: focusSec,
    progressPct: 0,
  };
}

// ---------- ENEM YEAR ACCURACY & LEVEL HELPERS ----------

export interface EnemYearAccuracyResult {
  day1Correct: number;
  day1Questions: number;
  day2Correct: number;
  day2Questions: number;
  totalCorrect: number;
  totalQuestions: number;
  totalAnnulled: number;
  accuracyPercent: number | null;
}

export function computeEnemYearAccuracy(
  day1Blocks: Array<Pick<ExamBlock, 'questions' | 'correct' | 'annulled'>>,
  day2Blocks: Array<Pick<ExamBlock, 'questions' | 'correct' | 'annulled'>>,
  day1Active: boolean,
  day2Active: boolean
): EnemYearAccuracyResult {
  const sumBlocks = (blocks: Array<Pick<ExamBlock, 'questions' | 'correct' | 'annulled'>>) => {
    let correct = 0;
    let questions = 0;
    let annulled = 0;
    for (const b of blocks) {
      const ann = Math.max(0, Number(b.annulled ?? 0));
      const valid = computeEffectiveQuestions(Number(b.questions ?? 45), ann);
      correct += Math.max(0, Math.min(valid, Number(b.correct ?? 0)));
      questions += valid;
      annulled += ann;
    }
    return { correct, questions, annulled };
  };

  const d1 = sumBlocks(day1Blocks);
  const d2 = sumBlocks(day2Blocks);

  const d1HasData = day1Active || d1.correct > 0 || d1.annulled > 0;
  const d2HasData = day2Active || d2.correct > 0 || d2.annulled > 0;

  let totalCorrect = 0;
  let totalQuestions = 0;
  if (d1HasData) {
    totalCorrect += d1.correct;
    totalQuestions += d1.questions;
  }
  if (d2HasData) {
    totalCorrect += d2.correct;
    totalQuestions += d2.questions;
  }

  const totalAnnulled = d1.annulled + d2.annulled;
  const accuracyPercent = totalQuestions > 0 ? Math.round((totalCorrect / totalQuestions) * 100) : null;

  return {
    day1Correct: d1.correct,
    day1Questions: d1.questions || 90,
    day2Correct: d2.correct,
    day2Questions: d2.questions || 90,
    totalCorrect,
    totalQuestions: totalQuestions > 0 ? totalQuestions : (d1.questions + d2.questions || 180),
    totalAnnulled,
    accuracyPercent,
  };
}

export function getEnemAccuracyLevel(percent: number | null | undefined): {
  label: string;
  tone: 'muted' | 'error' | 'warning' | 'accent' | 'success';
} {
  if (percent === null || percent === undefined) return { label: 'Não iniciado', tone: 'muted' };
  if (percent >= 85) return { label: 'Alto nível', tone: 'success' };
  if (percent >= 70) return { label: 'Competitivo', tone: 'accent' };
  if (percent >= 50) return { label: 'Em evolução', tone: 'warning' };
  return { label: 'Base inicial', tone: 'error' };
}

// ---------- STUDICONS & TOLERÂNCIA DE 3 MINUTOS ----------

export const TIMER_GRACE_PERIOD_MS = 3 * 60 * 1000;
/** Heartbeat interval sent by an active (non-paused) client tab. */
export const TIMER_HEARTBEAT_INTERVAL_MS = 20 * 1000;
/** Max silence from an active (non-paused) timer before server auto-stops & saves it (PC off / crash / offline). */
export const TIMER_STALE_TIMEOUT_MS = 2 * 60 * 1000;
/** Short grace window after pagehide so a fast F5 reload does not stop the running timer. */
export const TIMER_DISCONNECT_GRACE_MS = 12 * 1000;

export interface StudiconLevel {
  level: number;
  image: string;
  minSec: number;
  rangeLabel: string;
  title: string;
}

export const STUDICON_LEVELS: StudiconLevel[] = [
  { level: 1, image: '/studicons/1_51975cfa.webp', minSec: 0, rangeLabel: '0:00 – 0:59', title: 'Início de foco' },
  { level: 2, image: '/studicons/2_e30a4646.webp', minSec: 3600, rangeLabel: '1:00 – 1:59', title: 'Ritmo firme' },
  { level: 3, image: '/studicons/3_5b32cf8e.webp', minSec: 7200, rangeLabel: '2:00 – 2:59', title: 'Foco constante' },
  { level: 4, image: '/studicons/4_61c6e99f.webp', minSec: 10800, rangeLabel: '3:00 – 3:59', title: 'Imersão profunda' },
  { level: 5, image: '/studicons/5_7849c6c6.webp', minSec: 14400, rangeLabel: '4:00 – 4:59', title: 'Maratona ativa' },
  { level: 6, image: '/studicons/6_db64a815.webp', minSec: 18000, rangeLabel: '5:00 – 5:59', title: 'Carga extra' },
  { level: 7, image: '/studicons/7_ce7cb979.webp', minSec: 21600, rangeLabel: '6:00 – 6:59', title: 'Turbo café' },
  { level: 8, image: '/studicons/8_6dff0552.webp', minSec: 25200, rangeLabel: '7:00 – 7:59', title: 'Alta voltagem' },
  { level: 9, image: '/studicons/9_a444b7bf.webp', minSec: 28800, rangeLabel: '8:00 – 8:59', title: 'Em chamas' },
  { level: 10, image: '/studicons/10_784ff136.webp', minSec: 32400, rangeLabel: '9:00+', title: 'Modo lendário' },
];

export function getStudiconForSeconds(totalSec: number): StudiconLevel {
  const safe = Math.max(0, Math.floor(totalSec));
  for (let i = STUDICON_LEVELS.length - 1; i >= 0; i--) {
    if (safe >= STUDICON_LEVELS[i].minSec) {
      return STUDICON_LEVELS[i];
    }
  }
  return STUDICON_LEVELS[0];
}

// ---------- LEITURAS & EIXOS TEMÁTICOS (100% DETERMINÍSTICO) ----------

export const READING_MEDIA_META: Record<ReadingMedium, { label: string; short: string }> = {
  fisico: { label: 'Livro Físico / Impresso', short: 'Físico' },
  celular: { label: 'Celular', short: 'Celular' },
  tablet: { label: 'Tablet / iPad', short: 'Tablet' },
  ereader: { label: 'E-Reader (Kindle / Kobo)', short: 'E-Reader' },
  computador: { label: 'Computador / Notebook', short: 'PC' },
  audiobook: { label: 'Audiobook', short: 'Áudio' },
};

export const READING_MEDIUM_OPTIONS: Array<{ value: ReadingMedium; label: string; short: string }> = (
  Object.keys(READING_MEDIA_META) as ReadingMedium[]
).map((value) => ({
  value,
  label: READING_MEDIA_META[value].label,
  short: READING_MEDIA_META[value].short,
}));

export const DEFAULT_READING_PURPOSES: Array<{ name: string; color: string }> = [
  { name: 'Obra obrigatória FUVEST', color: '#F59E0B' },
  { name: 'Obra obrigatória UFG', color: '#0EA5E9' },
  { name: 'Obra obrigatória UniRV', color: '#10B981' },
  { name: 'Repertório sociocultural ENEM', color: '#FF7A1F' },
  { name: 'Literatura & Vestibular', color: '#EC407A' },
  { name: 'Filosofia & Humanas', color: '#7C3AED' },
  { name: 'Lazer / Interesse pessoal', color: '#8BC34A' },
  { name: 'Outro', color: '#78909C' },
];

export const REPERTOIRE_CATEGORY_LABELS: Record<string, string> = {
  livro: 'Livro / Obra Literária',
  filosofo: 'Filósofo / Pensador',
  sociologo: 'Sociólogo / Teoria',
  constituicao: 'Constituição / Legislação',
  filme_serie: 'Filme / Série / Documentário',
  dado_estatistico: 'Dado / Pesquisa',
  fato_historico: 'Fato Histórico',
  arte_musica: 'Arte / Música',
  citacao: 'Citação / Pensamento',
  outro: 'Outro Repertório',
};

export interface DefaultAxisSeed {
  name: string;
  slug: string;
  color: string;
  description: string;
  keywords: string[];
  topics: Array<{ title: string; board_hint?: string }>;
}

export const DEFAULT_AXES: DefaultAxisSeed[] = [
  {
    name: 'Educação & Conhecimento',
    slug: 'educacao',
    color: '#2563EB',
    description: 'Acesso à escola, ensino técnico, evasão escolar, alfabetização e formação docente.',
    keywords: ['educacao', 'educação', 'escola', 'ensino', 'tecnico', 'técnico', 'universidade', 'alfabetizacao', 'alfabetização', 'evasao', 'evasão', 'professor', 'pedagogia', 'aprendizagem', 'leitura', 'analfabetismo'],
    topics: [
      { title: 'Caminhos para democratizar o acesso ao ensino técnico', board_hint: 'ENEM' },
      { title: 'Evasão escolar e permanência estudantil no ensino médio', board_hint: 'ENEM' },
      { title: 'Desvalorização da carreira docente e impactos sociais', board_hint: 'UFG' },
    ],
  },
  {
    name: 'Saúde Pública & Mental',
    slug: 'saude',
    color: '#10B981',
    description: 'SUS, saúde mental, prevenção, epidemias, obesidade, vacinação e medicalização.',
    keywords: ['saude', 'saúde', 'sus', 'mental', 'depressao', 'depressão', 'ansiedade', 'vacina', 'doenca', 'doença', 'medico', 'médico', 'hospital', 'obesidade', 'sedentarismo', 'epidemia', 'burnout'],
    topics: [
      { title: 'Estigma associado às doenças mentais na sociedade brasileira', board_hint: 'ENEM' },
      { title: 'Prevenção e acesso à atenção básica em saúde no Brasil', board_hint: 'UniRV' },
    ],
  },
  {
    name: 'Meio Ambiente & Sustentabilidade',
    slug: 'meio-ambiente',
    color: '#16A34A',
    description: 'Mudanças climáticas, desmatamento, biomas (Cerrado, Amazônia), lixo e transição energética.',
    keywords: ['ambiente', 'ambiental', 'clima', 'climatica', 'climática', 'desmatamento', 'cerrado', 'amazonia', 'amazônia', 'lixo', 'reciclagem', 'agua', 'água', 'sustentavel', 'sustentável', 'ecologia', 'poluicao', 'poluição', 'queimada'],
    topics: [
      { title: 'Desafios da preservação do Cerrado diante da expansão econômica', board_hint: 'UFG / UniRV' },
      { title: 'Racismo ambiental e impactos das mudanças climáticas nas cidades', board_hint: 'ENEM' },
    ],
  },
  {
    name: 'Tecnologia, Mídia & Dados',
    slug: 'tecnologia',
    color: '#7C3AED',
    description: 'Algoritmos, IA, inclusão digital, privacidade de dados, desinformação e redes sociais.',
    keywords: ['tecnologia', 'digital', 'internet', 'algoritmo', 'algoritmos', 'dados', 'inteligencia artificial', 'ia', 'redes sociais', 'fake news', 'desinformacao', 'desinformação', 'celular', 'tela', 'manipulacao', 'manipulação', 'ciberseguranca'],
    topics: [
      { title: 'Manipulação do comportamento do usuário pelo controle de dados', board_hint: 'ENEM' },
      { title: 'Inclusão digital de idosos e cidadania na era conectada', board_hint: 'ENEM' },
    ],
  },
  {
    name: 'Desigualdade & Trabalho',
    slug: 'trabalho',
    color: '#EA580C',
    description: 'Precarização, trabalho de cuidado, pobreza, mobilidade social, uberização e informalidade.',
    keywords: ['trabalho', 'trabalhador', 'emprego', 'desemprego', 'desigualdade', 'pobreza', 'renda', 'cuidado', 'informal', 'uberizacao', 'uberização', 'escravo', 'salario', 'salário', 'invisibilidade'],
    topics: [
      { title: 'Invisibilidade do trabalho de cuidado realizado pela mulher', board_hint: 'ENEM' },
      { title: 'Precarização das relações de trabalho na era das plataformas', board_hint: 'UFG' },
    ],
  },
  {
    name: 'Minorias & Direitos Humanos',
    slug: 'minorias',
    color: '#EC4899',
    description: 'Racismo, gênero, povos indígenas, PCD, LGBTQIA+, envelhecimento e violência.',
    keywords: ['mulher', 'mulheres', 'genero', 'gênero', 'racismo', 'negro', 'negra', 'africana', 'heranca', 'herança', 'indigena', 'indígena', 'quilombola', 'pcd', 'deficiencia', 'deficiência', 'idoso', 'idosa', 'preconceito', 'discriminacao', 'discriminação', 'direitos humanos'],
    topics: [
      { title: 'Desafios para a valorização da herança africana no Brasil', board_hint: 'ENEM' },
      { title: 'Valorização de comunidades e povos tradicionais no Brasil', board_hint: 'ENEM' },
    ],
  },
  {
    name: 'Cultura, Patrimônio & Lazer',
    slug: 'cultura',
    color: '#F59E0B',
    description: 'Acesso ao cinema, leitura, museus, patrimônio histórico, esporte e identidade cultural.',
    keywords: ['cultura', 'cultural', 'cinema', 'teatro', 'museu', 'patrimonio', 'patrimônio', 'arte', 'esporte', 'lazer', 'livro', 'literatura', 'musica', 'música', 'memoria', 'memória'],
    topics: [
      { title: 'Democratização do acesso ao cinema e aos bens culturais', board_hint: 'ENEM' },
      { title: 'Preservação da memória e do patrimônio histórico brasileiro', board_hint: 'UFG' },
    ],
  },
  {
    name: 'Segurança Pública & Justiça',
    slug: 'seguranca',
    color: '#DC2626',
    description: 'Violência urbana, sistema carcerário, feminicídio, ressocialização e justiça juvenil.',
    keywords: ['seguranca', 'segurança', 'violencia', 'violência', 'crime', 'policia', 'polícia', 'carcere', 'cárcere', 'prisao', 'prisão', 'justica', 'justiça', 'feminicidio', 'feminicídio', 'armas', 'impunidade'],
    topics: [
      { title: 'Desafios para a ressocialização de egressos do sistema prisional', board_hint: 'ENEM' },
      { title: 'Combate à violência doméstica e proteção às vítimas', board_hint: 'UniRV' },
    ],
  },
  {
    name: 'Cidades, Mobilidade & Habitação',
    slug: 'cidades',
    color: '#0EA5E9',
    description: 'Moradia, transporte coletivo, saneamento básico, periferização e direito à cidade.',
    keywords: ['cidade', 'cidades', 'urbano', 'urbana', 'mobilidade', 'transporte', 'transito', 'trânsito', 'moradia', 'habitacao', 'habitação', 'favela', 'periferia', 'saneamento', 'rua'],
    topics: [
      { title: 'Déficit habitacional e direito à moradia digna nas metrópoles', board_hint: 'UFG' },
      { title: 'Mobilidade urbana sustentável e transporte público de qualidade', board_hint: 'ENEM' },
    ],
  },
  {
    name: 'Democracia, Estado & Cidadania',
    slug: 'democracia',
    color: '#0288D1',
    description: 'Participação política, sub-registro civil, políticas públicas, transparência e cidadania.',
    keywords: ['democracia', 'estado', 'politica', 'política', 'cidadao', 'cidadão', 'cidadania', 'registro', 'documentacao', 'documentação', 'voto', 'eleicao', 'eleição', 'constituicao', 'constituição', 'publico', 'público'],
    topics: [
      { title: 'Invisibilidade e garantia de acesso ao registro civil no Brasil', board_hint: 'ENEM' },
      { title: 'Participação juvenil e fortalecimento das instituições democráticas', board_hint: 'UFG' },
    ],
  },
  {
    name: 'Economia & Consumo',
    slug: 'economia',
    color: '#D97706',
    description: 'Consumismo, publicidade infantil, endividamento, agricultura familiar e segurança alimentar.',
    keywords: ['economia', 'economico', 'econômico', 'consumo', 'consumismo', 'publicidade', 'fome', 'alimento', 'alimentar', 'agricultura', 'endividamento', 'financeira', 'imposto', 'credito', 'crédito'],
    topics: [
      { title: 'Insegurança alimentar e combate ao desperdício de alimentos', board_hint: 'ENEM' },
      { title: 'Publicidade infantil e cultura do hiperconsumo contemporâneo', board_hint: 'UniRV' },
    ],
  },
  {
    name: 'Ciência & Ética',
    slug: 'ciencia',
    color: '#06B6D4',
    description: 'Financiamento científico, bioética, negacionismo, pesquisa universitária e inovação.',
    keywords: ['ciencia', 'ciência', 'cientifico', 'científico', 'pesquisa', 'bioetica', 'bioética', 'genetica', 'genética', 'negacionismo', 'inovacao', 'inovação', 'laboratorio', 'laboratório', 'etica', 'ética'],
    topics: [
      { title: 'Impactos do negacionismo científico na sociedade contemporânea', board_hint: 'UniRV' },
      { title: 'Limites éticos da biotecnologia e edição genética humana', board_hint: 'UFG' },
    ],
  },
];

function stripAccents(str: string): string {
  return str
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

export function classifyEssayAxisDeterministic(
  theme: string,
  tags: string[] = [],
  axes: Array<Pick<Axis, 'id' | 'name' | 'slug' | 'keywords'>> = []
): { axisId: number | null; confidence: number; matchedKeywords: string[] } {
  const haystack = stripAccents(`${theme} ${tags.join(' ')}`);
  if (!haystack.trim() || axes.length === 0) {
    return { axisId: null, confidence: 0, matchedKeywords: [] };
  }

  let bestAxisId: number | null = null;
  let bestScore = 0;
  let bestMatches: string[] = [];

  for (const ax of axes) {
    const kws = Array.isArray(ax.keywords) && ax.keywords.length > 0
      ? ax.keywords
      : DEFAULT_AXES.find((d) => d.slug === ax.slug || stripAccents(d.name) === stripAccents(ax.name))?.keywords ?? [];
    const matched: string[] = [];
    let score = 0;
    for (const rawKw of kws) {
      const kw = stripAccents(rawKw);
      if (!kw) continue;
      if (haystack.includes(kw)) {
        matched.push(rawKw);
        score += kw.includes(' ') ? 2 : 1;
      }
    }
    if (score > bestScore) {
      bestScore = score;
      bestAxisId = ax.id;
      bestMatches = matched;
    }
  }

  return {
    axisId: bestAxisId,
    confidence: Math.min(100, bestScore * 25),
    matchedKeywords: bestMatches,
  };
}

// ---------- BANCO DE QUESTÕES: DIFICULDADE & CLASSIFICAÇÃO PEDAGÓGICA ----------

export const ENEM_FOREIGN_LANGUAGES = ['Inglês', 'Espanhol'] as const;

export function difficultyFromScore(score: number): QuestionDifficulty {
  if (score <= 33) return 'facil';
  if (score >= 67) return 'dificil';
  return 'media';
}

export function getQuestionDifficultyMeta(difficulty: QuestionDifficulty | string | null | undefined): {
  key: QuestionDifficulty;
  label: string;
  shortLabel: string;
  colorHex: string;
  badgeClass: string;
  dotClass: string;
  rangeHint: string;
} {
  if (difficulty === 'facil') {
    return {
      key: 'facil',
      label: 'Fácil',
      shortLabel: 'Fácil',
      colorHex: '#22C55E',
      badgeClass: 'bg-emerald-500/12 text-emerald-400 border-emerald-500/35',
      dotClass: 'bg-emerald-400',
      rangeHint: '0–33 pts · Base / alta incidência',
    };
  }
  if (difficulty === 'dificil') {
    return {
      key: 'dificil',
      label: 'Difícil',
      shortLabel: 'Difícil',
      colorHex: '#EF4444',
      badgeClass: 'bg-red-500/12 text-red-400 border-red-500/35',
      dotClass: 'bg-red-400',
      rangeHint: '67–100 pts · Alta complexidade',
    };
  }
  return {
    key: 'media',
    label: 'Média',
    shortLabel: 'Média',
    colorHex: '#F59E0B',
    badgeClass: 'bg-amber-500/12 text-amber-400 border-amber-500/35',
    dotClass: 'bg-amber-400',
    rangeHint: '34–66 pts · Nível intermediário',
  };
}

export type PedagogicalLabel = 'Erro de base' | 'Erro esperado' | 'Acerto frágil' | 'Ponto forte' | null;

export function getQuestionPedagogicalLabel(input: {
  difficulty?: QuestionDifficulty | string | null;
  isCorrect?: number | boolean | null;
  isGuess?: number | boolean | null;
}): {
  label: PedagogicalLabel;
  tone: 'error' | 'warning' | 'success' | 'info' | 'neutral';
  hint: string;
} {
  const diff = input.difficulty ?? 'media';
  const hasResult = input.isCorrect !== null && input.isCorrect !== undefined;
  if (!hasResult) {
    return { label: null, tone: 'neutral', hint: '' };
  }
  const correct = input.isCorrect === true || input.isCorrect === 1;
  const guess = input.isGuess === true || input.isGuess === 1;

  if (!correct) {
    if (diff === 'facil') {
      return {
        label: 'Erro de base',
        tone: 'error',
        hint: 'Questão classificada como Fácil: prioridade máxima de revisão conceitual e atenção.',
      };
    }
    if (diff === 'dificil') {
      return {
        label: 'Erro esperado',
        tone: 'info',
        hint: 'Questão Difícil: erro compatível com o nível de exigência da prova.',
      };
    }
    return { label: null, tone: 'neutral', hint: 'Questão de nível médio.' };
  }

  if (guess) {
    return {
      label: 'Acerto frágil',
      tone: 'warning',
      hint: 'Acertou marcando dúvida ou chute — revise o tópico para consolidar.',
    };
  }

  if (diff === 'dificil') {
    return {
      label: 'Ponto forte',
      tone: 'success',
      hint: 'Domínio confirmado em questão de alta complexidade.',
    };
  }

  return { label: null, tone: 'success', hint: '' };
}




