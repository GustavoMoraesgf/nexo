import { addDaysISO, getExamBlockMeta } from './rules.ts';
import { daysBetweenIso } from './srs.ts';
import type { SyllabusTopicItem } from './syllabusData.ts';
import type {
  CutScoreDataPoint,
  CutScoreProjection,
  ExamBoard,
  PlanBlockKind,
  Subject,
  TopicMasteryResult,
  TopicPriorityItem,
  WeekdayShortKey,
} from './types.ts';

export const WEEKDAY_KEYS_ORDER: WeekdayShortKey[] = ['seg', 'ter', 'qua', 'qui', 'sex', 'sab', 'dom'];

export const WEEKDAY_LABELS_PT: Record<WeekdayShortKey, string> = {
  seg: 'Segunda',
  ter: 'Terça',
  qua: 'Quarta',
  qui: 'Quinta',
  sex: 'Sexta',
  sab: 'Sábado',
  dom: 'Domingo',
};

export interface PlannerWeights {
  LC: number;
  CH: number;
  CN: number;
  MT: number;
  RED: number;
}

export function getMondayOfIsoWeek(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  if (!y || !m || !d) return isoDate;
  const dt = new Date(Date.UTC(y, m - 1, d));
  const day = dt.getUTCDay(); // 0=Sun..6=Sat
  const diff = day === 0 ? -6 : 1 - day;
  return addDaysISO(isoDate, diff);
}

export function getAreaWeight(area: string, weights: PlannerWeights): number {
  const meta = getExamBlockMeta(area);
  const cat = meta.enemCategory;
  if (cat === 'LC') return Math.max(0.5, Number(weights.LC || 1));
  if (cat === 'CH') return Math.max(0.5, Number(weights.CH || 1));
  if (cat === 'CN') return Math.max(0.5, Number(weights.CN || 1));
  if (cat === 'MT') return Math.max(0.5, Number(weights.MT || 1));
  if (cat === 'RED') return Math.max(0.5, Number(weights.RED || 1));
  return 1;
}

export function computeTopicPriority(input: {
  topic: SyllabusTopicItem;
  mastery: TopicMasteryResult;
  weights: PlannerWeights;
  areaAccuracyPct?: number | null;
  daysToExam?: number | null;
  easyWrongCount?: number;
}): TopicPriorityItem {
  const { topic, mastery, weights, areaAccuracyPct, daysToExam, easyWrongCount = 0 } = input;

  const topicPct = topic.percent ?? 10;
  // Incidence weight (combine macro topic weight and specific topic percent)
  const incidenceScore = Math.max(8, topicPct * 0.65 + (topic.macroPercent || 15) * 0.35);
  const gapFactor = Math.max(0.18, (100 - mastery.score) / 100);
  const coolingFactor = mastery.isCooling ? 1.45 : 1.0;
  const errorFactor = 1 + Math.min(0.6, mastery.unresolvedErrors * 0.22);

  // Weight multiplier normalized around 1.0..1.45
  const areaWeight = getAreaWeight(topic.area, weights);
  const weightFactor = 0.85 + Math.min(0.75, areaWeight * 0.2);

  // Weakness boost if area simulated accuracy is below 75%
  const areaWeaknessFactor =
    areaAccuracyPct !== null && areaAccuracyPct !== undefined && areaAccuracyPct < 75
      ? 1 + Math.min(0.35, ((75 - areaAccuracyPct) / 75) * 0.5)
      : 1.0;

  // Exam proximity slightly boosts high-yield topics when < 45 days away
  const proximityBoost =
    daysToExam !== null && daysToExam !== undefined && daysToExam > 0 && daysToExam <= 45 && incidenceScore >= 25
      ? 1.15
      : 1.0;

  const baseScore =
    incidenceScore * gapFactor * coolingFactor * errorFactor * weightFactor * areaWeaknessFactor * proximityBoost;
  const easyWrongBoost = easyWrongCount > 0 ? 8 * Math.min(3, easyWrongCount) : 0;
  const priorityScore = Number((baseScore + easyWrongBoost).toFixed(1));

  const reasons: string[] = [];
  if (easyWrongCount > 0) {
    reasons.push(`Erros em questões fáceis no Banco (${easyWrongCount})`);
  }
  if (topicPct >= 20 || topic.defaultStarred) {
    reasons.push(`Alta incidência (${topic.incidenceLabel})`);
  } else {
    reasons.push(`Incidência: ${topic.incidenceLabel}`);
  }
  if (mastery.isCooling) {
    reasons.push('Retenção esfriando');
  } else if (mastery.score < 50) {
    reasons.push(`Domínio baixo (${mastery.score}%)`);
  } else if (mastery.score < 80) {
    reasons.push(`Domínio em progresso (${mastery.score}%)`);
  }
  if (mastery.unresolvedErrors > 0) {
    reasons.push(`${mastery.unresolvedErrors} erro(s) ativo(s)`);
  }
  if (areaAccuracyPct !== null && areaAccuracyPct !== undefined && areaAccuracyPct < 68) {
    reasons.push(`Área abaixo da meta (${areaAccuracyPct}%)`);
  }
  if (areaWeight >= 2) {
    reasons.push(`Peso ${areaWeight} no curso`);
  }

  return {
    topicKey: topic.key,
    title: topic.title,
    board: topic.board,
    area: topic.area,
    discipline: topic.discipline,
    macroTopic: topic.macroTopic,
    percent: topicPct,
    incidenceLabel: topic.incidenceLabel,
    masteryScore: mastery.score,
    masteryStatus: mastery.status,
    isCooling: mastery.isCooling,
    unresolvedErrors: mastery.unresolvedErrors,
    priorityScore,
    reason: reasons.slice(0, 3).join(' · '),
  };
}

export interface GeneratedPlanBlockDraft {
  plan_date: string;
  week_start: string;
  kind: PlanBlockKind;
  title: string;
  area: string | null;
  board: string | null;
  syllabus_key: string | null;
  subject_id: number | null;
  duration_min: number;
  priority_score: number;
  reason: string;
}

function matchSubjectForAreaAndDiscipline(
  area: string,
  discipline: string,
  subjects: Subject[]
): number | null {
  if (!subjects || subjects.length === 0) return null;
  const discLow = discipline.toLowerCase();
  const byName = subjects.find(
    (s) => s.name.toLowerCase().includes(discLow) || discLow.includes(s.name.toLowerCase())
  );
  if (byName) return byName.id;
  const cat = getExamBlockMeta(area).enemCategory;
  const byArea = subjects.find((s) => s.area === area || s.area === cat);
  return byArea?.id ?? subjects[0]?.id ?? null;
}

export function generateAdaptiveWeekPlan(input: {
  weekStart: string;
  availableDays: WeekdayShortKey[];
  weeklyHoursTarget: number;
  board: ExamBoard;
  weights: PlannerWeights;
  dueReviewsCount: number;
  priorities: TopicPriorityItem[];
  subjects: Subject[];
  existingMinutesByDate?: Record<string, number>;
}): GeneratedPlanBlockDraft[] {
  const activeDays =
    input.availableDays.length > 0 ? input.availableDays : (['seg', 'ter', 'qua', 'qui', 'sex'] as WeekdayShortKey[]);
  const totalTargetMin = Math.max(120, Math.round(Number(input.weeklyHoursTarget || 20) * 60));
  const dailyBudgetBase = Math.max(60, Math.round(totalTargetMin / activeDays.length));

  const drafts: GeneratedPlanBlockDraft[] = [];
  const topicPool = input.priorities.filter((p) => p.area !== 'RED');
  let topicCursor = 0;

  // Pick a mid-week or late-week day for weekly Essay practice
  const essayDayIdx = activeDays.length >= 3 ? Math.floor(activeDays.length / 2) : activeDays.length - 1;

  activeDays.forEach((dayKey, idx) => {
    const offset = WEEKDAY_KEYS_ORDER.indexOf(dayKey);
    const planDate = addDaysISO(input.weekStart, offset >= 0 ? offset : idx);
    const alreadyScheduled = input.existingMinutesByDate?.[planDate] ?? 0;
    let remainingMin = Math.max(0, dailyBudgetBase - alreadyScheduled);
    if (remainingMin < 30) return;

    // 1. Reserve daily SRS review slot if queue has items or as habit (25-35 min)
    if (remainingMin >= 45 && (input.dueReviewsCount > 0 || idx % 2 === 0)) {
      const revMin = Math.min(35, Math.max(20, Math.round(remainingMin * 0.2)));
      drafts.push({
        plan_date: planDate,
        week_start: input.weekStart,
        kind: 'review',
        title: input.dueReviewsCount > 0 ? `Fila SRS (${input.dueReviewsCount} pendente(s))` : 'Revisão espaçada diária (SRS)',
        area: null,
        board: input.board,
        syllabus_key: null,
        subject_id: null,
        duration_min: revMin,
        priority_score: 95,
        reason: 'Consolidação de flashcards, erros e repertórios com curva de esquecimento',
      });
      remainingMin -= revMin;
    }

    // 2. Weekly Essay block (60-90 min based on weight_red)
    if (idx === essayDayIdx && remainingMin >= 60) {
      const essayMin = input.weights.RED >= 2.5 && remainingMin >= 90 ? 90 : 60;
      const redSub = input.subjects.find((s) => s.area === 'RED')?.id ?? null;
      drafts.push({
        plan_date: planDate,
        week_start: input.weekStart,
        kind: 'essay',
        title: `Redação semanal (${input.board})`,
        area: 'RED',
        board: input.board,
        syllabus_key: null,
        subject_id: redSub,
        duration_min: essayMin,
        priority_score: 90,
        reason: `Treino de repertório e estrutura (peso ${input.weights.RED} na nota final)`,
      });
      remainingMin -= essayMin;
    }

    // 3. Fill remaining daily capacity with 60–90 min priority topic / practice blocks
    let blocksAddedToday = 0;
    while (remainingMin >= 40 && topicPool.length > 0 && blocksAddedToday < 4) {
      const topic = topicPool[topicCursor % topicPool.length];
      topicCursor += 1;
      const blockMin = remainingMin >= 95 ? 75 : remainingMin >= 70 ? 60 : remainingMin;
      const hasBaseErrors = topic.reason.toLowerCase().includes('erro(s) em questões fáceis');
      const kind: PlanBlockKind =
        hasBaseErrors || topic.masteryScore >= 55 || topic.unresolvedErrors > 0 ? 'practice' : 'topic';
      drafts.push({
        plan_date: planDate,
        week_start: input.weekStart,
        kind,
        title:
          kind === 'practice'
            ? `Treino de questões · ${topic.discipline}: ${topic.title}`
            : `${topic.discipline}: ${topic.title}`,
        area: topic.area,
        board: topic.board,
        syllabus_key: topic.topicKey,
        subject_id: matchSubjectForAreaAndDiscipline(topic.area, topic.discipline, input.subjects),
        duration_min: blockMin,
        priority_score: hasBaseErrors ? Math.min(100, topic.priorityScore + 5) : topic.priorityScore,
        reason: hasBaseErrors
          ? `Treino direcionado no Banco de Questões · ${topic.reason}`
          : topic.reason,
      });
      remainingMin -= blockMin;
      blocksAddedToday += 1;
    }
  });

  return drafts;
}

export function computeCutScoreProjection(input: {
  board: ExamBoard;
  targetScore: number;
  dataPoints: CutScoreDataPoint[];
  targetExamDate: string | null;
  todayIso: string;
}): CutScoreProjection {
  const { board, targetScore, dataPoints, targetExamDate, todayIso } = input;
  const sorted = [...dataPoints].sort((a, b) => a.date.localeCompare(b.date));
  const minRequiredPoints = 4;

  const recentAvg =
    sorted.length > 0
      ? Number(
          (
            sorted.slice(-3).reduce((acc, p) => acc + p.score, 0) / Math.min(3, sorted.length)
          ).toFixed(1)
        )
      : null;

  if (sorted.length < minRequiredPoints) {
    const missing = minRequiredPoints - sorted.length;
    return {
      status: 'insufficient_data',
      board,
      targetScore,
      currentScore: recentAvg,
      projectedScore: null,
      margin: null,
      weeklyRate: null,
      gapToTarget: recentAvg !== null ? Number((targetScore - recentAvg).toFixed(1)) : null,
      pointsCount: sorted.length,
      minRequiredPoints,
      targetExamDate,
      message: `Dados insuficientes para projetar a nota de corte (${sorted.length}/${minRequiredPoints} provas avaliadas). Registre mais ${missing} simulado(s) ou prova(s) com nota calculada.`,
      series: sorted,
    };
  }

  // Ordinary least squares regression over weeks since first evaluation
  const firstDate = sorted[0].date;
  const xs = sorted.map((p) => Math.max(0, daysBetweenIso(firstDate, p.date) / 7));
  const ys = sorted.map((p) => p.score);
  const n = xs.length;

  const meanX = xs.reduce((a, b) => a + b, 0) / n;
  const meanY = ys.reduce((a, b) => a + b, 0) / n;

  let sxx = 0;
  let sxy = 0;
  for (let i = 0; i < n; i += 1) {
    const dx = xs[i] - meanX;
    sxx += dx * dx;
    sxy += dx * (ys[i] - meanY);
  }

  const thousandScale = board === 'ENEM' || (board === 'FUVEST' && targetScore > 100);
  const maxScoreCap = thousandScale ? 1000 : 100;
  const maxSlopePerWeek = thousandScale ? 25 : 4;
  const rawSlope = sxx > 0.05 ? sxy / sxx : 0;
  const slope = Number(Math.max(-maxSlopePerWeek, Math.min(maxSlopePerWeek, rawSlope)).toFixed(2));
  const intercept = meanY - slope * meanX;

  const forecastDate =
    targetExamDate && targetExamDate > todayIso ? targetExamDate : addDaysISO(todayIso, 28);
  const forecastX = Math.max(xs[n - 1], daysBetweenIso(firstDate, forecastDate) / 7);
  // Dampen long-horizon extrapolation softly after 12 weeks
  const effectiveDeltaWeeks = forecastX - xs[n - 1];
  const dampenedDelta =
    effectiveDeltaWeeks <= 12 ? effectiveDeltaWeeks : 12 + Math.sqrt(effectiveDeltaWeeks - 12);

  const baselineAtLast = intercept + slope * xs[n - 1];
  const rawProjected = baselineAtLast + slope * dampenedDelta;
  const projectedScore = Number(Math.max(0, Math.min(maxScoreCap, rawProjected)).toFixed(1));

  // Residual standard error for ± uncertainty margin
  const sse = ys.reduce((acc, y, i) => {
    const pred = intercept + slope * xs[i];
    return acc + (y - pred) ** 2;
  }, 0);
  const rmse = Math.sqrt(sse / Math.max(1, n - 2));
  const margin = Number(Math.max(thousandScale ? 8 : 1.5, rmse * 1.15).toFixed(1));

  const currentScore = recentAvg ?? Number(ys[n - 1].toFixed(1));
  const gapToTarget = Number((targetScore - currentScore).toFixed(1));
  const projGap = targetScore - projectedScore;

  let status: CutScoreProjection['status'] = 'on_track';
  let message = `Projeção estimada em ${projectedScore.toFixed(1)} (±${margin.toFixed(1)}) para o prazo definido.`;
  if (projGap <= 0) {
    status = 'on_track';
    message = `No ritmo atual (${slope >= 0 ? '+' : ''}${slope.toFixed(1)} pts/sem), você projeta ${projectedScore.toFixed(1)} (±${margin.toFixed(1)}), acima do corte de ${targetScore}.`;
  } else if (projGap <= (thousandScale ? 35 : 5)) {
    status = 'close';
    message = `Você está próximo da meta: projeção de ${projectedScore.toFixed(1)} (±${margin.toFixed(1)}) contra corte de ${targetScore}. Foque nas áreas de maior peso.`;
  } else {
    status = 'at_risk';
    message = `Lacuna atual de ${gapToTarget.toFixed(1)} pts para o corte (${targetScore}). Priorize tópicos de alta incidência e resolução ativa de erros.`;
  }

  return {
    status,
    board,
    targetScore,
    currentScore,
    projectedScore,
    margin,
    weeklyRate: slope,
    gapToTarget,
    pointsCount: n,
    minRequiredPoints,
    targetExamDate,
    message,
    series: sorted,
  };
}
