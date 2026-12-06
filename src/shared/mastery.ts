import { computeDaysDiff } from './rules.ts';
import type {
  MasteryConfidence,
  MasteryMode,
  MasteryStatus,
  SyllabusMastery,
  TopicMasteryNextStep,
  TopicMasteryResult,
} from './types.ts';

export interface MasteryPracticeInput {
  date: string;
  total: number;
  correct: number;
  perceived_difficulty?: number | null;
}

export interface MasteryErrorInput {
  error_date?: string | null;
  created_at?: number;
  updated_at?: number;
  reviewed?: number;
  resolved?: number;
}

export interface MasterySessionInput {
  study_day: string;
  duration_sec: number;
}

export interface MasteryManualInput {
  seen?: number;
  mastery?: SyllabusMastery;
  updated_at?: number | null;
}

export interface ComputeTopicMasteryInput {
  topicKey: string;
  todayIso: string;
  masteryMode?: MasteryMode;
  manualRecord?: MasteryManualInput | null;
  practiceLogs?: MasteryPracticeInput[];
  errors?: MasteryErrorInput[];
  studySessions?: MasterySessionInput[];
}

const BAYESIAN_PRIOR_WEIGHT = 5;
const BAYESIAN_PRIOR_MEAN = 0.5;

function toIsoDay(ts: number): string {
  const d = new Date(ts);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

function manualToNominalScore(manual: SyllabusMastery): number {
  switch (manual) {
    case 'dominado':
      return 85;
    case 'em_andamento':
      return 55;
    case 'revisar':
      return 35;
    case 'nao_visto':
    default:
      return 0;
  }
}

function manualToStatus(manual: SyllabusMastery, seen: boolean): MasteryStatus {
  switch (manual) {
    case 'dominado':
      return 'dominado';
    case 'em_andamento':
      return 'em_progresso';
    case 'revisar':
      return 'esfriando';
    case 'nao_visto':
    default:
      return seen ? 'iniciado' : 'nao_visto';
  }
}

export function computeTopicMastery(input: ComputeTopicMasteryInput): TopicMasteryResult {
  const mode: MasteryMode = input.masteryMode === 'manual' ? 'manual' : 'automatico';
  const practiceLogs = input.practiceLogs ?? [];
  const errors = input.errors ?? [];
  const studySessions = input.studySessions ?? [];
  const manualMastery: SyllabusMastery = input.manualRecord?.mastery ?? 'nao_visto';
  const manualSeen = Number(input.manualRecord?.seen ?? 0) === 1;

  let totalQuestions = 0;
  let totalCorrect = 0;
  for (const log of practiceLogs) {
    const t = Math.max(0, Math.round(Number(log.total || 0)));
    const c = clamp(Math.round(Number(log.correct || 0)), 0, t);
    totalQuestions += t;
    totalCorrect += c;
  }

  let totalStudySec = 0;
  for (const ss of studySessions) {
    totalStudySec += Math.max(0, Math.round(Number(ss.duration_sec || 0)));
  }

  const unresolvedErrors = errors.filter((e) => Number(e.resolved ?? 0) === 0).length;
  const resolvedErrors = errors.filter((e) => Number(e.resolved ?? 0) === 1).length;

  const rawAccuracyPct = totalQuestions > 0 ? Math.round((totalCorrect / totalQuestions) * 100) : null;
  const bayesianAccuracyPct =
    totalQuestions > 0
      ? Math.round(((totalCorrect + BAYESIAN_PRIOR_WEIGHT * BAYESIAN_PRIOR_MEAN) / (totalQuestions + BAYESIAN_PRIOR_WEIGHT)) * 100)
      : null;

  // Determine most recent date across practice logs, sessions, and reviewed/logged errors
  const activityDates: string[] = [];
  for (const log of practiceLogs) {
    if (log.date && /^\d{4}-\d{2}-\d{2}$/.test(log.date)) activityDates.push(log.date);
  }
  for (const ss of studySessions) {
    if (ss.study_day && /^\d{4}-\d{2}-\d{2}$/.test(ss.study_day)) activityDates.push(ss.study_day);
  }
  for (const err of errors) {
    if (err.reviewed && err.updated_at) {
      activityDates.push(toIsoDay(err.updated_at));
    } else if (err.error_date && /^\d{4}-\d{2}-\d{2}$/.test(err.error_date)) {
      activityDates.push(err.error_date);
    } else if (err.created_at) {
      activityDates.push(toIsoDay(err.created_at));
    }
  }
  if (activityDates.length === 0 && (manualSeen || manualMastery !== 'nao_visto') && input.manualRecord?.updated_at) {
    activityDates.push(toIsoDay(input.manualRecord.updated_at));
  }

  activityDates.sort();
  const lastActivityDate = activityDates.length > 0 ? activityDates[activityDates.length - 1] : null;
  const daysSinceLastPractice = lastActivityDate ? Math.max(0, computeDaysDiff(lastActivityDate, input.todayIso)) : null;

  // Exponential decay half-life scales from 14 days up to 35 days with solid question volume & resolved errors
  const halfLifeDays = Math.min(35, 14 + Math.min(totalQuestions, 40) * 0.4 + resolvedErrors * 1.5);
  const retrievability =
    daysSinceLastPractice === null
      ? 0
      : Math.round(clamp(100 * Math.exp((-Math.LN2 * daysSinceLastPractice) / halfLifeDays), 0, 100));

  let confidence: MasteryConfidence = 'insuficiente';
  if (totalQuestions >= 30) {
    confidence = 'alta';
  } else if (totalQuestions >= 12) {
    confidence = 'media';
  } else if (totalQuestions >= 5 || totalStudySec >= 1800 || errors.length > 0) {
    confidence = 'baixa';
  }

  // Automatic score computation (0..100)
  const studyBonus = Math.min(8, Math.floor(totalStudySec / 1800) * 2);
  const errorPenalty = Math.min(18, unresolvedErrors * 4);
  let computedScore = 0;

  if (totalQuestions > 0 && bayesianAccuracyPct !== null) {
    computedScore = clamp(bayesianAccuracyPct + (totalQuestions < 15 ? studyBonus : Math.min(4, studyBonus)) - errorPenalty, 0, 100);
  } else if (totalStudySec > 0 || errors.length > 0) {
    const baseStudyScore = Math.min(54, 18 + Math.floor(totalStudySec / 900) * 6);
    computedScore = clamp(baseStudyScore - errorPenalty, 0, 100);
  } else if (manualSeen || manualMastery !== 'nao_visto') {
    computedScore = manualToNominalScore(manualMastery);
  }

  const effectiveScore =
    mode === 'manual' && (manualMastery !== 'nao_visto' || manualSeen)
      ? manualToNominalScore(manualMastery)
      : computedScore;

  // Determine status
  const hasObjectiveActivity = totalQuestions > 0 || totalStudySec > 0 || errors.length > 0;
  const hadMeaningfulProgress =
    computedScore >= 55 ||
    totalQuestions >= 8 ||
    totalStudySec >= 3600 ||
    manualMastery === 'dominado' ||
    manualMastery === 'em_andamento';

  let status: MasteryStatus;
  if (mode === 'manual' && (manualMastery !== 'nao_visto' || manualSeen)) {
    status = manualToStatus(manualMastery, manualSeen);
  } else if (!hasObjectiveActivity && !manualSeen && manualMastery === 'nao_visto') {
    status = 'nao_visto';
  } else if (hadMeaningfulProgress && daysSinceLastPractice !== null && daysSinceLastPractice >= 10 && retrievability < 65) {
    status = 'esfriando';
  } else if (
    effectiveScore >= 78 &&
    confidence !== 'insuficiente' &&
    unresolvedErrors <= 1 &&
    (totalQuestions >= 10 || manualMastery === 'dominado')
  ) {
    status = 'dominado';
  } else if (effectiveScore >= 45 || totalQuestions >= 5 || totalStudySec >= 1800 || manualMastery === 'em_andamento') {
    status = 'em_progresso';
  } else {
    status = 'iniciado';
  }

  const isCooling = status === 'esfriando';

  // Explainable reasons ("Por quê?")
  const reasons: string[] = [];
  if (mode === 'manual' && (manualMastery !== 'nao_visto' || manualSeen)) {
    reasons.push(`Modo manual ativo: você definiu este tópico como "${manualMastery.replace('_', ' ')}".`);
  }
  if (totalQuestions > 0 && bayesianAccuracyPct !== null && rawAccuracyPct !== null) {
    reasons.push(
      `${totalQuestions} questões fora de simulado (${totalCorrect} acertos · bruto ${rawAccuracyPct}%, ajuste bayesiano ${bayesianAccuracyPct}%).`
    );
    if (totalQuestions < 5) {
      reasons.push('Dados insuficientes (< 5 questões): estimativa suavizada em direção a 50% para evitar distorção.');
    }
  } else {
    reasons.push('Dados insuficientes em questões: nenhuma bateria fora de simulado registrada ainda.');
  }

  if (totalStudySec > 0) {
    const mins = Math.round(totalStudySec / 60);
    reasons.push(`${mins} min de estudo cronometrado/manual vinculados ao tópico.`);
  }

  if (unresolvedErrors > 0) {
    reasons.push(`${unresolvedErrors} erro(s) ativo(s) no caderno reduzem a estimativa até serem resolvidos.`);
  } else if (resolvedErrors > 0) {
    reasons.push(`${resolvedErrors} erro(s) já resolvido(s) ajudam a alongar a retenção.`);
  }

  if (daysSinceLastPractice !== null) {
    if (isCooling) {
      reasons.push(`Sem prática ou revisão há ${daysSinceLastPractice} dias — retenção estimada caiu para ${retrievability}%.`);
    } else if (daysSinceLastPractice === 0) {
      reasons.push('Praticado hoje · retenção estimada em 100%.');
    } else {
      reasons.push(`Última atividade há ${daysSinceLastPractice} dia(s) · retenção estimada de ${retrievability}%.`);
    }
  }

  // Deterministic next step recommendation
  let suggestedNextStep: TopicMasteryNextStep;
  if (unresolvedErrors > 0) {
    suggestedNextStep = {
      action: 'review_errors',
      label: `Revisar ${unresolvedErrors} erro(s) ativo(s)`,
      reason: 'Resolver lacunas já mapeadas traz o maior ganho imediato de acerto.',
    };
  } else if (isCooling) {
    suggestedNextStep = {
      action: 'practice_questions',
      label: 'Fazer bloco rápido de 8–10 questões',
      reason: `Tópico sem prática há ${daysSinceLastPractice ?? 10}+ dias; reativar agora evita esquecimento.`,
    };
  } else if (totalQuestions < 5) {
    suggestedNextStep = {
      action: totalStudySec === 0 ? 'study_timer' : 'practice_questions',
      label: totalStudySec === 0 ? 'Iniciar bloco de estudo no tópico' : 'Registrar 5+ questões para calibrar',
      reason: 'Dados insuficientes para diagnosticar domínio real com segurança.',
    };
  } else if (effectiveScore < 75) {
    suggestedNextStep = {
      action: 'practice_questions',
      label: 'Praticar mais uma lista direcionada',
      reason: `Domínio atual em ${effectiveScore}% — mais acertos estabilizam o conteúdo acima de 78%.`,
    };
  } else {
    suggestedNextStep = {
      action: 'maintain',
      label: 'Manter com revisões espaçadas ocasionais',
      reason: `Bom desempenho (${effectiveScore}%) e retenção saudável (${retrievability}%).`,
    };
  }

  return {
    topicKey: input.topicKey,
    mode,
    status,
    score: effectiveScore,
    bayesianAccuracyPct,
    rawAccuracyPct,
    confidence,
    retrievability,
    isCooling,
    daysSinceLastPractice,
    lastActivityDate,
    totalQuestions,
    totalCorrect,
    totalStudySec,
    unresolvedErrors,
    resolvedErrors,
    manualMastery,
    reasons,
    suggestedNextStep,
  };
}

export function rankCoolingTopics<T extends TopicMasteryResult>(results: T[], limit = 10): T[] {
  return results
    .filter((r) => r.isCooling)
    .sort((a, b) => {
      if (a.retrievability !== b.retrievability) return a.retrievability - b.retrievability;
      return (b.daysSinceLastPractice ?? 0) - (a.daysSinceLastPractice ?? 0);
    })
    .slice(0, limit);
}
