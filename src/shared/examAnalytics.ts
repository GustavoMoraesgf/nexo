import { computeEffectiveQuestions, getExamBlockMeta } from './rules.ts';
import type {
  ErrorNote,
  Exam,
  ExamArea,
  ExamBoard,
  ExamCalibrationPoint,
  ExamDiagnosticsPayload,
  ExamFatiguePoint,
  ExamPaceSegment,
} from './types.ts';

export function getBoardTargetSecPerQuestion(board: ExamBoard): number {
  if (board === 'UNIRV') return 324; // ~5,4 min/questão
  if (board === 'UFG') return 150; // ~2,5 min/questão
  if (board === 'FUVEST') return 225; // 1ª fase: 300 min / 80q = 3,75 min/questão
  return 180; // ENEM: ~3,0 min/questão
}

function matchSplitAreaCode(label: string, blocks: NonNullable<Exam['blocks']>): ExamArea | null {
  const norm = label.trim().toLowerCase();
  if (!norm) return null;
  for (const b of blocks) {
    const meta = getExamBlockMeta(b.area);
    const shortLower = meta.short.toLowerCase();
    const nameLower = meta.name.toLowerCase();
    const codeLower = b.area.toLowerCase();
    if (norm === codeLower || norm === shortLower || norm.includes(shortLower) || nameLower.includes(norm)) {
      return b.area;
    }
  }
  if (norm.includes('ling') || norm.includes('port')) {
    return (
      blocks.find((b) =>
        ['LC', 'UFG_L', 'UNIRV_POR', 'FUVEST_D1_POR', 'FUVEST_D1_LING', 'FUVEST_CG'].includes(b.area)
      )?.area ?? null
    );
  }
  if (norm.includes('hum') || norm.includes('hist') || norm.includes('geo')) {
    return (
      blocks.find((b) =>
        ['CH', 'UFG_CH', 'FUVEST_D2_HIS', 'FUVEST_D2_GEO', 'FUVEST_D2_AREA_CH'].includes(b.area)
      )?.area ?? null
    );
  }
  if (norm.includes('nat') || norm.includes('bio') || norm.includes('fis') || norm.includes('fís') || norm.includes('qui')) {
    return (
      blocks.find((b) =>
        ['CN', 'UFG_CN', 'FUVEST_D2_BIO', 'FUVEST_D2_FIS', 'FUVEST_D2_QUI', 'FUVEST_D2_AREA_CN'].includes(b.area)
      )?.area ?? null
    );
  }
  if (norm.includes('mat')) {
    return (
      blocks.find((b) => ['MT', 'UFG_M', 'UNIRV_MAT', 'FUVEST_D2_MAT', 'FUVEST_D2_AREA_MT'].includes(b.area))?.area ??
      null
    );
  }
  if (norm.includes('geral') || norm.includes('1ª fase') || norm.includes('1a fase')) {
    return blocks.find((b) => b.area === 'FUVEST_CG')?.area ?? null;
  }
  return null;
}

export function computeSplitsPaceSegments(
  splits: Array<{ label: string; at_sec: number }>,
  blocks: NonNullable<Exam['blocks']>,
  board: ExamBoard,
  totalDurationSec = 0
): ExamPaceSegment[] {
  if (!splits || splits.length === 0) return [];
  const sorted = [...splits]
    .filter((s) => Number.isFinite(Number(s.at_sec)) && Number(s.at_sec) >= 0)
    .sort((a, b) => a.at_sec - b.at_sec);
  if (sorted.length === 0) return [];

  const targetSec = getBoardTargetSecPerQuestion(board);
  const totalQuestions = blocks.reduce(
    (sum, b) => sum + computeEffectiveQuestions(b.questions, b.annulled ?? 0),
    0
  );
  const defaultPerSplit = sorted.length > 0 && totalQuestions > 0 ? Math.max(1, Math.round(totalQuestions / sorted.length)) : 0;

  let prevAt = 0;
  const segments: ExamPaceSegment[] = [];

  for (const sp of sorted) {
    const atSec = Math.max(prevAt, Math.round(Number(sp.at_sec)));
    const deltaSec = Math.max(0, atSec - prevAt);
    prevAt = atSec;

    const label = sp.label.trim() || 'Parcial';
    const isEssaySplit = /reda[çc][aã]o/i.test(label);
    let estimatedQuestions = 0;
    if (!isEssaySplit) {
      const matchedArea = matchSplitAreaCode(label, blocks);
      if (matchedArea) {
        const blk = blocks.find((b) => b.area === matchedArea);
        if (blk) {
          estimatedQuestions = computeEffectiveQuestions(blk.questions, blk.annulled ?? 0);
        }
      }
      if (estimatedQuestions === 0) {
        estimatedQuestions = defaultPerSplit;
      }
    }

    const secPerQuestion =
      estimatedQuestions > 0 && deltaSec > 0 ? Math.round(deltaSec / estimatedQuestions) : null;

    let status: ExamPaceSegment['status'] = 'ideal';
    if (secPerQuestion !== null) {
      if (secPerQuestion > targetSec * 1.15) status = 'lento';
      else if (secPerQuestion < targetSec * 0.72) status = 'rapido';
    }

    segments.push({
      label,
      atSec,
      deltaSec,
      estimatedQuestions,
      secPerQuestion,
      targetSecPerQuestion: targetSec,
      status,
    });
  }

  // If totalDurationSec extends meaningfully past last split, append final tail segment
  if (totalDurationSec > prevAt + 60) {
    const tailDelta = Math.round(totalDurationSec - prevAt);
    const unmatchedRemaining = Math.max(
      0,
      totalQuestions - segments.reduce((acc, s) => acc + s.estimatedQuestions, 0)
    );
    const secPerQuestion = unmatchedRemaining > 0 ? Math.round(tailDelta / unmatchedRemaining) : null;
    let status: ExamPaceSegment['status'] = 'ideal';
    if (secPerQuestion !== null) {
      if (secPerQuestion > targetSec * 1.15) status = 'lento';
      else if (secPerQuestion < targetSec * 0.72) status = 'rapido';
    }
    segments.push({
      label: 'Trecho final',
      atSec: Math.round(totalDurationSec),
      deltaSec: tailDelta,
      estimatedQuestions: unmatchedRemaining,
      secPerQuestion,
      targetSecPerQuestion: targetSec,
      status,
    });
  }

  return segments;
}

export function computeExamFatigueItem(
  exam: Exam,
  errorsForExam: ErrorNote[]
): ExamFatiguePoint {
  const board: ExamBoard = exam.exam_board ?? 'ENEM';
  const blocks = exam.blocks ?? [];

  let firstHalfPct: number | null = null;
  let secondHalfPct: number | null = null;
  let dropPct: number | null = null;

  if (blocks.length >= 2) {
    const mid = Math.ceil(blocks.length / 2);
    const firstBlocks = blocks.slice(0, mid);
    const secondBlocks = blocks.slice(mid);

    const calcPct = (arr: typeof blocks): number | null => {
      const valid = arr.reduce((a, b) => a + computeEffectiveQuestions(b.questions, b.annulled ?? 0), 0);
      if (valid <= 0) return null;
      const hits = arr.reduce((a, b) => a + b.correct, 0);
      return Math.round((hits / valid) * 1000) / 10;
    };

    firstHalfPct = calcPct(firstBlocks);
    secondHalfPct = calcPct(secondBlocks);
    if (firstHalfPct !== null && secondHalfPct !== null) {
      dropPct = Math.round((secondHalfPct - firstHalfPct) * 10) / 10;
    }
  }

  let paceSlowdownPct: number | null = null;
  const segments = computeSplitsPaceSegments(exam.splits ?? [], blocks, board, exam.duration_sec);
  const questionSegs = segments.filter((s) => s.secPerQuestion !== null && s.secPerQuestion > 0);
  if (questionSegs.length >= 2) {
    const mid = Math.ceil(questionSegs.length / 2);
    const earlyAvg =
      questionSegs.slice(0, mid).reduce((a, s) => a + (s.secPerQuestion ?? 0), 0) / mid;
    const lateSegs = questionSegs.slice(mid);
    const lateAvg =
      lateSegs.reduce((a, s) => a + (s.secPerQuestion ?? 0), 0) / lateSegs.length;
    if (earlyAvg > 0) {
      paceSlowdownPct = Math.round(((lateAvg - earlyAvg) / earlyAvg) * 1000) / 10;
    }
  }

  const carelessCount = errorsForExam.filter(
    (e) => Number(e.is_careless_easy ?? 0) === 1 || e.reason === 'desatencao' || e.reason === 'tempo'
  ).length;

  return {
    examId: exam.id,
    name: exam.name,
    date: exam.date,
    board,
    durationSec: exam.duration_sec ?? 0,
    firstHalfPct,
    secondHalfPct,
    dropPct,
    paceSlowdownPct,
    perceivedFatigue: exam.perceived_fatigue ?? null,
    carelessCount,
  };
}

function resolveExamActualScore(exam: Exam): number | null {
  const blocks = exam.blocks ?? [];
  const triValues = blocks
    .map((b) => (b.tri_score !== null && b.tri_score !== undefined ? Number(b.tri_score) : null))
    .filter((v): v is number => v !== null && Number.isFinite(v) && v > 0);
  if (triValues.length > 0) {
    return Math.round((triValues.reduce((a, b) => a + b, 0) / triValues.length) * 10) / 10;
  }
  return null;
}

export function computeCalibrationStats(exams: Exam[]) {
  const points: ExamCalibrationPoint[] = [];

  for (const ex of exams) {
    if (ex.status !== 'done') continue;
    const predPct =
      ex.predicted_percent !== null && ex.predicted_percent !== undefined
        ? Number(ex.predicted_percent)
        : null;
    const predScore =
      ex.predicted_score !== null && ex.predicted_score !== undefined
        ? Number(ex.predicted_score)
        : null;
    if (predPct === null && predScore === null) continue;

    const actualPct =
      ex.percent !== null && ex.percent !== undefined ? Number(ex.percent) : null;
    const actualScore = resolveExamActualScore(ex);

    const percentError =
      predPct !== null && actualPct !== null
        ? Math.round((actualPct - predPct) * 10) / 10
        : null;
    const scoreError =
      predScore !== null && actualScore !== null
        ? Math.round((actualScore - predScore) * 10) / 10
        : null;

    points.push({
      examId: ex.id,
      name: ex.name,
      date: ex.date,
      board: ex.exam_board ?? 'ENEM',
      predictedPercent: predPct,
      actualPercent: actualPct,
      percentError,
      predictedScore: predScore,
      actualScore,
      scoreError,
    });
  }

  points.sort((a, b) => a.date.localeCompare(b.date));

  const pctErrors = points.map((p) => p.percentError).filter((v): v is number => v !== null);
  const scoreErrors = points.map((p) => p.scoreError).filter((v): v is number => v !== null);

  const maePercent =
    pctErrors.length > 0
      ? Math.round((pctErrors.reduce((a, b) => a + Math.abs(b), 0) / pctErrors.length) * 10) / 10
      : null;
  const biasPercent =
    pctErrors.length > 0
      ? Math.round((pctErrors.reduce((a, b) => a + b, 0) / pctErrors.length) * 10) / 10
      : null;
  const maeScore =
    scoreErrors.length > 0
      ? Math.round((scoreErrors.reduce((a, b) => a + Math.abs(b), 0) / scoreErrors.length) * 10) / 10
      : null;

  let biasLabel: 'otimista' | 'pessimista' | 'calibrado' | 'sem_dados' = 'sem_dados';
  if (biasPercent !== null) {
    if (biasPercent <= -4) biasLabel = 'otimista';
    else if (biasPercent >= 4) biasLabel = 'pessimista';
    else biasLabel = 'calibrado';
  }

  return {
    count: points.length,
    maePercent,
    biasPercent,
    biasLabel,
    maeScore,
    points,
  };
}

export function buildExamDiagnostics(exams: Exam[], errors: ErrorNote[]): ExamDiagnosticsPayload {
  const doneExams = exams
    .filter((e) => e.status === 'done')
    .sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id);

  if (doneExams.length === 0) {
    return {
      status: 'insufficient_data',
      doneExamsCount: 0,
      fatigue: {
        avgDropPct: null,
        fatigueDetected: false,
        lateErrorRateHint: null,
        items: [],
      },
      pace: {
        examsWithSplitsCount: 0,
        avgSecPerQuestion: null,
        bottleneckArea: null,
        latestSplits: [],
      },
      calibration: {
        count: 0,
        maePercent: null,
        biasPercent: null,
        biasLabel: 'sem_dados',
        maeScore: null,
        points: [],
      },
    };
  }

  const errorsByExam = new Map<number, ErrorNote[]>();
  for (const er of errors) {
    if (!er.exam_id) continue;
    const list = errorsByExam.get(er.exam_id) ?? [];
    list.push(er);
    errorsByExam.set(er.exam_id, list);
  }

  const fatigueItems = doneExams.slice(0, 12).map((ex) =>
    computeExamFatigueItem(ex, errorsByExam.get(ex.id) ?? [])
  );
  const drops = fatigueItems.map((i) => i.dropPct).filter((v): v is number => v !== null);
  const avgDropPct =
    drops.length > 0
      ? Math.round((drops.reduce((a, b) => a + b, 0) / drops.length) * 10) / 10
      : null;
  const totalCareless = fatigueItems.reduce((a, i) => a + i.carelessCount, 0);
  const slowdowns = fatigueItems.map((i) => i.paceSlowdownPct).filter((v): v is number => v !== null);
  const avgSlowdown =
    slowdowns.length > 0 ? slowdowns.reduce((a, b) => a + b, 0) / slowdowns.length : null;

  const fatigueDetected =
    (avgDropPct !== null && avgDropPct <= -6) ||
    (avgSlowdown !== null && avgSlowdown >= 15) ||
    fatigueItems.some((i) => (i.perceivedFatigue ?? 0) >= 4);

  let lateErrorRateHint: string | null = null;
  if (avgDropPct !== null && avgDropPct <= -6) {
    lateErrorRateHint = `Queda média de ${Math.abs(avgDropPct)} p.p. na segunda metade das provas — reforce pausas estratégicas e ordem de resolução.`;
  } else if (avgSlowdown !== null && avgSlowdown >= 15) {
    lateErrorRateHint = `Ritmo desacelera ${Math.round(avgSlowdown)}% nos blocos finais — sinal de desgaste acumulado.`;
  } else if (totalCareless >= 4) {
    lateErrorRateHint = `${totalCareless} erros por atenção ou tempo nas últimas provas — revise a triagem das questões fáceis.`;
  } else if (drops.length > 0) {
    lateErrorRateHint = 'Estabilidade mantida entre o início e o fim dos blocos.';
  }

  const examsWithSplits = doneExams.filter((e) => (e.splits ?? []).length > 0);
  const latestSplits = examsWithSplits.slice(0, 5).map((ex) => ({
    examId: ex.id,
    name: ex.name,
    date: ex.date,
    board: (ex.exam_board ?? 'ENEM') as ExamBoard,
    totalDurationSec: ex.duration_sec ?? 0,
    segments: computeSplitsPaceSegments(
      ex.splits ?? [],
      ex.blocks ?? [],
      (ex.exam_board ?? 'ENEM') as ExamBoard,
      ex.duration_sec ?? 0
    ),
  }));

  const allPaceSecs: number[] = [];
  const areaSlowMap = new Map<string, number[]>();
  for (const sItem of latestSplits) {
    for (const seg of sItem.segments) {
      if (seg.secPerQuestion !== null && seg.secPerQuestion > 0) {
        allPaceSecs.push(seg.secPerQuestion);
        const cur = areaSlowMap.get(seg.label) ?? [];
        cur.push(seg.secPerQuestion / seg.targetSecPerQuestion);
        areaSlowMap.set(seg.label, cur);
      }
    }
  }
  const avgSecPerQuestion =
    allPaceSecs.length > 0
      ? Math.round(allPaceSecs.reduce((a, b) => a + b, 0) / allPaceSecs.length)
      : null;

  let bottleneckArea: string | null = null;
  let worstRatio = 1.05;
  for (const [label, ratios] of areaSlowMap.entries()) {
    const avgRatio = ratios.reduce((a, b) => a + b, 0) / ratios.length;
    if (avgRatio > worstRatio) {
      worstRatio = avgRatio;
      bottleneckArea = label;
    }
  }

  const calibration = computeCalibrationStats(doneExams);

  return {
    status: 'ok',
    doneExamsCount: doneExams.length,
    fatigue: {
      avgDropPct,
      fatigueDetected,
      lateErrorRateHint,
      items: fatigueItems,
    },
    pace: {
      examsWithSplitsCount: examsWithSplits.length,
      avgSecPerQuestion,
      bottleneckArea,
      latestSplits,
    },
    calibration,
  };
}
