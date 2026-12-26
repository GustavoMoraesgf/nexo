import {
  computeSectionMaxScore,
  roundScore,
  type CustomExamBlueprint,
  type CustomQuestionType,
  type CustomSectionDef,
} from './customExam.ts';

export type CustomAnswerStatus = 'correct' | 'wrong' | 'blank' | 'annulled';
export type CustomConfidence = 'certeza' | 'duvida' | 'chute';

export interface CustomAnswerEntry {
  choice?: string;
  status?: CustomAnswerStatus;
  confidence?: CustomConfidence;
  topic_id?: string | null;
  discursive_points?: number | null;
}

export type CustomAnswersMap = Record<string, CustomAnswerEntry>; // key: `${sectionId}:${qNum}` or `${sectionId}:${qNum}:${propIdx}`

export interface CustomOfficialEntry {
  answer?: string | null;
  annulled?: boolean;
}

export type CustomOfficialMap = Record<string, CustomOfficialEntry>;

export interface CustomQuickSectionEntry {
  correct: number;
  wrong: number;
  blank: number;
  annulled: number;
  score_override?: number | null;
  time_sec?: number;
}

export interface CustomEssayGradeData {
  slot_id: string;
  theme?: string;
  score: number | null;
  zero_reason?: string | null;
  is_ai_estimate?: boolean;
  criteria_scores?: Record<string, { score: number; comment?: string }>;
  penalties_applied?: string[];
  line_count?: number | null;
  comment?: string | null;
  graded_at?: number | null;
}

export interface CustomSectionScoreResult {
  section_id: string;
  name: string;
  group_name: string;
  phase_id: string;
  question_type: CustomQuestionType;
  weight: number;
  total_units: number;
  correct: number;
  wrong: number;
  blank: number;
  annulled: number;
  doubt_count: number;
  guess_count: number;
  raw_obtained: number;
  obtained: number;
  max: number;
  percent: number;
  error_rate_pct: number;
  min_score: number | null;
  passed_cutoff: boolean | null;
  cutoff_gap: number | null;
  time_sec: number;
  recoverable_points: number;
  opportunity_index: number;
}

export interface CustomPhaseScoreResult {
  phase_id: string;
  name: string;
  obtained: number;
  max: number;
  percent: number;
  cutoff_score: number | null;
  passed_cutoff: boolean | null;
  cutoff_gap: number | null;
}

export interface CustomEssayScoreResult {
  slot_id: string;
  title: string;
  obtained: number;
  max: number;
  min_score: number | null;
  passed_cutoff: boolean | null;
  cutoff_gap: number | null;
  is_ai_estimate: boolean;
  zero_reason: string | null;
}

export interface CustomWhereToGainItem {
  section_id: string;
  section_name: string;
  weight: number;
  wrong: number;
  blank: number;
  doubt_count: number;
  guess_count: number;
  error_rate_pct: number;
  recoverable_points: number;
  opportunity_index: number;
  reason: string;
}

export interface CustomScoreResult {
  obtained: number;
  max: number;
  percent: number;
  objective_obtained: number;
  objective_max: number;
  essay_obtained: number;
  essay_max: number;
  passed_overall: boolean | null;
  overall_cutoff_score: number | null;
  overall_cutoff_percent: number | null;
  overall_cutoff_gap: number | null;
  sections: CustomSectionScoreResult[];
  phases: CustomPhaseScoreResult[];
  essays: CustomEssayScoreResult[];
  where_to_gain: CustomWhereToGainItem[];
  total_correct: number;
  total_wrong: number;
  total_blank: number;
  total_annulled: number;
  doubt_count: number;
  guess_count: number;
  decimal_precision: number;
}

/** Avoids floating-point drift when summing fractional points (e.g., 0.1 + 0.2). */
function safeAdd(a: number, b: number): number {
  return Math.round((a + b) * 1_000_000) / 1_000_000;
}

function safeMul(a: number, b: number): number {
  return Math.round(a * b * 1_000_000) / 1_000_000;
}

export function getAnswerKey(sectionId: string, questionNumber: number, propIndex?: number): string {
  return propIndex !== undefined ? `${sectionId}:${questionNumber}:${propIndex}` : `${sectionId}:${questionNumber}`;
}

export function getSectionUnits(section: CustomSectionDef): number {
  const count = Math.max(0, Math.floor(Number(section.question_count) || 0));
  if (section.question_type === 'vf') {
    return count * Math.max(2, Math.floor(Number(section.vf_propositions) || 4));
  }
  return count;
}

export function getSectionPointParams(section: CustomSectionDef, blueprint: CustomExamBlueprint) {
  const sc = blueprint.scoring;
  const perCorrect =
    section.points_per_correct !== null && Number.isFinite(Number(section.points_per_correct))
      ? Math.max(0, Number(section.points_per_correct))
      : Math.max(0, Number(sc.points_per_correct) || 0);
  const penaltyWrong =
    section.penalty_per_wrong !== null && Number.isFinite(Number(section.penalty_per_wrong))
      ? Math.max(0, Number(section.penalty_per_wrong))
      : Math.max(0, Number(sc.penalty_per_wrong) || 0);
  const ptsBlank =
    section.points_blank !== null && Number.isFinite(Number(section.points_blank))
      ? Number(section.points_blank)
      : Number(sc.points_blank) || 0;
  const weight = Number(section.weight) > 0 ? Number(section.weight) : 1;
  return { perCorrect, penaltyWrong, ptsBlank, weight };
}

export function evaluateAnswerVsOfficial(
  type: CustomQuestionType,
  userChoiceRaw: string | undefined | null,
  officialRaw: string | undefined | null,
  numericTolerance = 0
): 'correct' | 'wrong' | 'blank' {
  const u = String(userChoiceRaw ?? '').trim().toUpperCase();
  if (!u) return 'blank';
  const o = String(officialRaw ?? '').trim().toUpperCase();
  if (!o) return 'blank';

  if (type === 'numeric') {
    const uNum = Number(u.replace(',', '.'));
    const oNum = Number(o.replace(',', '.'));
    if (!Number.isFinite(uNum) || !Number.isFinite(oNum)) return u === o ? 'correct' : 'wrong';
    return Math.abs(uNum - oNum) <= Math.max(0, Number(numericTolerance) || 0) + 1e-9
      ? 'correct'
      : 'wrong';
  }
  if (type === 'sum') {
    const uNum = Number(u);
    const oNum = Number(o);
    if (Number.isFinite(uNum) && Number.isFinite(oNum)) return uNum === oNum ? 'correct' : 'wrong';
    return u === o ? 'correct' : 'wrong';
  }
  return u === o ? 'correct' : 'wrong';
}

export function computeEssaySlotScore(
  slot: CustomExamBlueprint['essay_slots'][number],
  grade: CustomEssayGradeData | undefined | null,
  precision = 2
): { obtained: number; zero_reason: string | null; passed: boolean | null; gap: number | null } {
  if (!grade) {
    return {
      obtained: 0,
      zero_reason: null,
      passed: slot.min_score !== null ? false : null,
      gap: slot.min_score !== null ? roundScore(0 - slot.min_score, precision) : null,
    };
  }
  if (grade.zero_reason && grade.zero_reason.trim()) {
    const gap = slot.min_score !== null ? roundScore(0 - slot.min_score, precision) : null;
    return { obtained: 0, zero_reason: grade.zero_reason.trim(), passed: slot.min_score !== null ? false : null, gap };
  }

  let total = 0;
  if (slot.criteria.length > 0 && grade.criteria_scores && Object.keys(grade.criteria_scores).length > 0) {
    for (const c of slot.criteria) {
      const val = Number(grade.criteria_scores[c.id]?.score ?? 0);
      total = safeAdd(total, Math.max(0, Math.min(c.max_points, Number.isFinite(val) ? val : 0)));
    }
  } else if (grade.score !== null && Number.isFinite(Number(grade.score))) {
    total = Math.max(0, Math.min(slot.max_score, Number(grade.score)));
  }

  if (Array.isArray(grade.penalties_applied) && grade.penalties_applied.length > 0) {
    const appliedSet = new Set(grade.penalties_applied);
    for (const p of slot.penalties) {
      if (appliedSet.has(p.id)) {
        total = Math.max(0, safeAdd(total, -Math.max(0, p.points)));
      }
    }
  }

  const obtained = roundScore(Math.max(0, Math.min(slot.max_score, total)), precision);
  const passed = slot.min_score !== null ? obtained + 1e-9 >= slot.min_score : null;
  const gap = slot.min_score !== null ? roundScore(obtained - slot.min_score, precision) : null;
  return { obtained, zero_reason: null, passed, gap };
}

export function computeCustomExamScore(
  blueprint: CustomExamBlueprint,
  inputs: {
    mode: 'sheet' | 'quick';
    answers?: CustomAnswersMap;
    official?: CustomOfficialMap;
    quickSections?: Record<string, CustomQuickSectionEntry>;
    essays?: Record<string, CustomEssayGradeData>;
    sectionTimesSec?: Record<string, number>;
  }
): CustomScoreResult {
  const sc = blueprint.scoring;
  const precision = Math.max(0, Math.min(4, Math.floor(Number(sc.decimal_precision) ?? 2)));
  const annulledRule = sc.annulled_rule || 'grant_all';
  const answers = inputs.answers ?? {};
  const official = inputs.official ?? {};
  const quickSections = inputs.quickSections ?? {};
  const essayInputs = inputs.essays ?? {};
  const sectionTimes = inputs.sectionTimesSec ?? {};

  const sections: CustomSectionScoreResult[] = [];
  let objectiveObtained = 0;
  let objectiveMax = 0;
  let totalCorrect = 0;
  let totalWrong = 0;
  let totalBlank = 0;
  let totalAnnulled = 0;
  let totalDoubt = 0;
  let totalGuess = 0;

  for (const sec of blueprint.sections) {
    const { perCorrect, penaltyWrong, ptsBlank, weight } = getSectionPointParams(sec, blueprint);
    const totalUnits = getSectionUnits(sec);
    const timeSec = Math.max(0, Number(sectionTimes[sec.id] ?? quickSections[sec.id]?.time_sec ?? 0));

    let correct = 0;
    let wrong = 0;
    let blank = 0;
    let annulled = 0;
    let doubtCount = 0;
    let guessCount = 0;
    let discursiveSum = 0;

    if (inputs.mode === 'quick' && quickSections[sec.id]) {
      const q = quickSections[sec.id];
      correct = Math.max(0, Math.floor(Number(q.correct) || 0));
      wrong = Math.max(0, Math.floor(Number(q.wrong) || 0));
      annulled = Math.max(0, Math.floor(Number(q.annulled) || 0));
      blank = Math.max(0, Number.isFinite(Number(q.blank)) ? Math.floor(Number(q.blank)) : totalUnits - correct - wrong - annulled);
      if (sec.question_type === 'discursive' && typeof q.score_override === 'number') {
        discursiveSum = Math.max(0, q.score_override);
      }
    } else if (sec.question_type === 'discursive') {
      for (let i = 0; i < sec.question_count; i++) {
        const qNum = sec.start_question + i;
        const entry = answers[getAnswerKey(sec.id, qNum)];
        if (entry?.confidence === 'duvida') doubtCount++;
        if (entry?.confidence === 'chute') guessCount++;
        if (entry?.status === 'annulled' || official[getAnswerKey(sec.id, qNum)]?.annulled) {
          annulled++;
        } else if (typeof entry?.discursive_points === 'number' && Number.isFinite(entry.discursive_points)) {
          discursiveSum = safeAdd(discursiveSum, Math.max(0, entry.discursive_points));
          if (entry.discursive_points > 0) correct++;
          else wrong++;
        } else {
          blank++;
        }
      }
    } else if (sec.question_type === 'vf') {
      const props = Math.max(2, Math.floor(Number(sec.vf_propositions) || 4));
      for (let i = 0; i < sec.question_count; i++) {
        const qNum = sec.start_question + i;
        for (let p = 0; p < props; p++) {
          const k = getAnswerKey(sec.id, qNum, p);
          const entry = answers[k];
          const off = official[k];
          if (entry?.confidence === 'duvida') doubtCount++;
          if (entry?.confidence === 'chute') guessCount++;

          if (off?.annulled || entry?.status === 'annulled') {
            annulled++;
          } else if (entry?.status === 'correct' || entry?.status === 'wrong' || entry?.status === 'blank') {
            if (entry.status === 'correct') correct++;
            else if (entry.status === 'wrong') wrong++;
            else blank++;
          } else if (off?.answer) {
            const evalRes = evaluateAnswerVsOfficial('vf', entry?.choice, off.answer);
            if (evalRes === 'correct') correct++;
            else if (evalRes === 'wrong') wrong++;
            else blank++;
          } else {
            blank++;
          }
        }
      }
    } else {
      for (let i = 0; i < sec.question_count; i++) {
        const qNum = sec.start_question + i;
        const k = getAnswerKey(sec.id, qNum);
        const entry = answers[k];
        const off = official[k];
        if (entry?.confidence === 'duvida') doubtCount++;
        if (entry?.confidence === 'chute') guessCount++;

        if (off?.annulled || entry?.status === 'annulled') {
          annulled++;
        } else if (entry?.status === 'correct' || entry?.status === 'wrong' || entry?.status === 'blank') {
          if (entry.status === 'correct') correct++;
          else if (entry.status === 'wrong') wrong++;
          else blank++;
        } else if (off?.answer) {
          const evalRes = evaluateAnswerVsOfficial(
            sec.question_type,
            entry?.choice,
            off.answer,
            sec.numeric_tolerance ?? 0
          );
          if (evalRes === 'correct') correct++;
          else if (evalRes === 'wrong') wrong++;
          else blank++;
        } else {
          blank++;
        }
      }
    }

    const baseSectionMax = computeSectionMaxScore(sec, sc);
    let rawObtained = 0;
    let sectionMax = baseSectionMax;

    if (sec.question_type === 'discursive') {
      rawObtained = discursiveSum;
      if (annulledRule === 'grant_all' && annulled > 0 && sec.question_count > 0) {
        const perQMax =
          sec.max_points_override !== null
            ? Number(sec.max_points_override) / sec.question_count
            : perCorrect;
        rawObtained = safeAdd(rawObtained, safeMul(annulled, perQMax));
      } else if (annulledRule === 'discard' && annulled > 0 && sec.question_count > 0) {
        const perQMax =
          sec.max_points_override !== null
            ? Number(sec.max_points_override) / sec.question_count
            : perCorrect;
        sectionMax = Math.max(0, safeAdd(baseSectionMax / weight, -safeMul(annulled, perQMax)) * weight);
      } else if (annulledRule === 'redistribute' && annulled > 0 && totalUnits > annulled) {
        rawObtained = safeMul(rawObtained, totalUnits / (totalUnits - annulled));
      }
      if (inputs.mode === 'quick' && typeof quickSections[sec.id]?.score_override === 'number') {
        rawObtained = Math.max(0, Number(quickSections[sec.id].score_override));
      }
    } else {
      rawObtained = safeAdd(
        safeAdd(safeMul(correct, perCorrect), -safeMul(wrong, penaltyWrong)),
        safeMul(blank, ptsBlank)
      );
      if (annulled > 0) {
        if (annulledRule === 'grant_all') {
          rawObtained = safeAdd(rawObtained, safeMul(annulled, perCorrect));
        } else if (annulledRule === 'redistribute') {
          const validUnits = Math.max(0, totalUnits - annulled);
          if (validUnits > 0) {
            const factor = totalUnits / validUnits;
            rawObtained = safeMul(rawObtained, factor);
          }
        } else if (annulledRule === 'discard') {
          sectionMax = Math.max(0, safeMul(Math.max(0, totalUnits - annulled), safeMul(perCorrect, weight)));
        }
      }
    }

    const obtained = roundScore(safeMul(rawObtained, weight), precision);
    const roundedMax = roundScore(sectionMax, precision);
    const pct = roundedMax > 0 ? roundScore(Math.max(0, Math.min(100, (obtained / roundedMax) * 100)), 1) : 0;
    const validAnsweredDenom = Math.max(0, totalUnits - annulled);
    const errorRatePct =
      validAnsweredDenom > 0 ? roundScore(((wrong + blank) / validAnsweredDenom) * 100, 1) : 0;
    const passed = sec.min_score !== null ? obtained + 1e-9 >= sec.min_score : null;
    const gap = sec.min_score !== null ? roundScore(obtained - sec.min_score, precision) : null;
    const recoverablePoints = roundScore(
      Math.max(0, safeMul(safeAdd(safeMul(wrong, safeAdd(perCorrect, penaltyWrong)), safeMul(blank, safeAdd(perCorrect, -ptsBlank))), weight)),
      precision
    );
    const opportunityIndex = roundScore(recoverablePoints * Math.max(1, weight), precision);

    objectiveObtained = safeAdd(objectiveObtained, obtained);
    objectiveMax = safeAdd(objectiveMax, roundedMax);
    totalCorrect += correct;
    totalWrong += wrong;
    totalBlank += blank;
    totalAnnulled += annulled;
    totalDoubt += doubtCount;
    totalGuess += guessCount;

    sections.push({
      section_id: sec.id,
      name: sec.name,
      group_name: sec.group_name,
      phase_id: sec.phase_id,
      question_type: sec.question_type,
      weight,
      total_units: totalUnits,
      correct,
      wrong,
      blank,
      annulled,
      doubt_count: doubtCount,
      guess_count: guessCount,
      raw_obtained: roundScore(rawObtained, precision),
      obtained,
      max: roundedMax,
      percent: pct,
      error_rate_pct: errorRatePct,
      min_score: sec.min_score,
      passed_cutoff: passed,
      cutoff_gap: gap,
      time_sec: timeSec,
      recoverable_points: recoverablePoints,
      opportunity_index: opportunityIndex,
    });
  }

  let essayObtained = 0;
  let essayMax = 0;
  const essays: CustomEssayScoreResult[] = [];
  for (const slot of blueprint.essay_slots) {
    const res = computeEssaySlotScore(slot, essayInputs[slot.id], precision);
    essayObtained = safeAdd(essayObtained, res.obtained);
    essayMax = safeAdd(essayMax, slot.max_score);
    essays.push({
      slot_id: slot.id,
      title: slot.title,
      obtained: res.obtained,
      max: slot.max_score,
      min_score: slot.min_score,
      passed_cutoff: res.passed,
      cutoff_gap: res.gap,
      is_ai_estimate: Boolean(essayInputs[slot.id]?.is_ai_estimate),
      zero_reason: res.zero_reason,
    });
  }

  const phases: CustomPhaseScoreResult[] = blueprint.phases.map((ph) => {
    const phSecs = sections.filter((s) => s.phase_id === ph.id);
    const phEssays = blueprint.essay_slots.filter((es) => es.phase_id === ph.id);
    let phObt = phSecs.reduce((acc, s) => safeAdd(acc, s.obtained), 0);
    let phMax = phSecs.reduce((acc, s) => safeAdd(acc, s.max), 0);
    for (const es of phEssays) {
      const eRes = essays.find((x) => x.slot_id === es.id);
      if (eRes) {
        phObt = safeAdd(phObt, eRes.obtained);
        phMax = safeAdd(phMax, eRes.max);
      }
    }
    const obtR = roundScore(phObt, precision);
    const maxR = roundScore(phMax, precision);
    const pct = maxR > 0 ? roundScore(Math.max(0, Math.min(100, (obtR / maxR) * 100)), 1) : 0;
    const passed = ph.cutoff_score !== null ? obtR + 1e-9 >= ph.cutoff_score : null;
    const gap = ph.cutoff_score !== null ? roundScore(obtR - ph.cutoff_score, precision) : null;
    return {
      phase_id: ph.id,
      name: ph.name,
      obtained: obtR,
      max: maxR,
      percent: pct,
      cutoff_score: ph.cutoff_score,
      passed_cutoff: passed,
      cutoff_gap: gap,
    };
  });

  const totalObtained = roundScore(safeAdd(objectiveObtained, essayObtained), precision);
  const totalMax = roundScore(safeAdd(objectiveMax, essayMax), precision);
  const totalPct = totalMax > 0 ? roundScore(Math.max(0, Math.min(100, (totalObtained / totalMax) * 100)), 1) : 0;

  const failedAnySection = sections.some((s) => s.passed_cutoff === false);
  const failedAnyPhase = phases.some((p) => p.passed_cutoff === false);
  const failedAnyEssay = essays.some((e) => e.passed_cutoff === false);

  let passedOverall: boolean | null = null;
  let overallGap: number | null = null;
  const hasCutoff =
    sc.overall_cutoff_score !== null ||
    sc.overall_cutoff_percent !== null ||
    sections.some((s) => s.min_score !== null) ||
    phases.some((p) => p.cutoff_score !== null) ||
    essays.some((e) => e.min_score !== null);

  if (hasCutoff) {
    const scoreOk = sc.overall_cutoff_score === null || totalObtained + 1e-9 >= sc.overall_cutoff_score;
    const pctOk = sc.overall_cutoff_percent === null || totalPct + 1e-9 >= sc.overall_cutoff_percent;
    passedOverall = scoreOk && pctOk && !failedAnySection && !failedAnyPhase && !failedAnyEssay;
    if (sc.overall_cutoff_score !== null) {
      overallGap = roundScore(totalObtained - sc.overall_cutoff_score, precision);
    } else if (sc.overall_cutoff_percent !== null && totalMax > 0) {
      overallGap = roundScore(totalObtained - (sc.overall_cutoff_percent / 100) * totalMax, precision);
    }
  }

  const whereToGain: CustomWhereToGainItem[] = sections
    .filter((s) => s.recoverable_points > 0)
    .map((s) => ({
      section_id: s.section_id,
      section_name: s.name,
      weight: s.weight,
      wrong: s.wrong,
      blank: s.blank,
      doubt_count: s.doubt_count,
      guess_count: s.guess_count,
      error_rate_pct: s.error_rate_pct,
      recoverable_points: s.recoverable_points,
      opportunity_index: s.opportunity_index,
      reason:
        s.passed_cutoff === false
          ? `Abaixo do corte (${Math.abs(s.cutoff_gap ?? 0)} pts faltando) · peso ${s.weight}`
          : s.weight > 1
            ? `Peso ${s.weight} · ${s.error_rate_pct}% de erro/branco`
            : `${s.wrong} erro(s) e ${s.blank} em branco (${s.error_rate_pct}%)`,
    }))
    .sort((a, b) => b.opportunity_index - a.opportunity_index || b.recoverable_points - a.recoverable_points);

  return {
    obtained: totalObtained,
    max: totalMax,
    percent: totalPct,
    objective_obtained: roundScore(objectiveObtained, precision),
    objective_max: roundScore(objectiveMax, precision),
    essay_obtained: roundScore(essayObtained, precision),
    essay_max: roundScore(essayMax, precision),
    passed_overall: passedOverall,
    overall_cutoff_score: sc.overall_cutoff_score,
    overall_cutoff_percent: sc.overall_cutoff_percent,
    overall_cutoff_gap: overallGap,
    sections,
    phases,
    essays,
    where_to_gain: whereToGain,
    total_correct: totalCorrect,
    total_wrong: totalWrong,
    total_blank: totalBlank,
    total_annulled: totalAnnulled,
    doubt_count: totalDoubt,
    guess_count: totalGuess,
    decimal_precision: precision,
  };
}

/** Simulates "se eu acertar +X nesta seção, fico com quanto?" */
export function simulateWhatIfScore(
  blueprint: CustomExamBlueprint,
  current: CustomScoreResult,
  extraCorrectBySection: Record<string, number>
): { obtained: number; max: number; percent: number; delta: number; passed_overall: boolean | null } {
  const precision = current.decimal_precision;
  let newObt = current.obtained;
  const max = current.max;
  for (const sec of blueprint.sections) {
    const curSec = current.sections.find((s) => s.section_id === sec.id);
    if (!curSec) continue;
    const rawDelta = Math.floor(Number(extraCorrectBySection[sec.id] ?? 0));
    if (rawDelta <= 0) continue;
    const maxConvertible = Math.max(0, curSec.wrong + curSec.blank);
    const applied = Math.min(rawDelta, maxConvertible);
    if (applied === 0) continue;
    const { perCorrect, penaltyWrong, ptsBlank, weight } = getSectionPointParams(sec, blueprint);
    // Convert wrongs first (bigger gain when penalty applies), then blanks
    const fromWrong = Math.min(applied, curSec.wrong);
    const fromBlank = applied - fromWrong;
    const rawGain = safeAdd(
      safeMul(fromWrong, safeAdd(perCorrect, penaltyWrong)),
      safeMul(fromBlank, safeAdd(perCorrect, -ptsBlank))
    );
    newObt = safeAdd(newObt, safeMul(rawGain, weight));
  }
  const obtained = roundScore(Math.min(max, newObt), precision);
  const delta = roundScore(obtained - current.obtained, precision);
  const percent = max > 0 ? roundScore(Math.max(0, Math.min(100, (obtained / max) * 100)), 1) : 0;
  let passed: boolean | null = current.passed_overall;
  if (blueprint.scoring.overall_cutoff_score !== null) {
    passed = obtained + 1e-9 >= blueprint.scoring.overall_cutoff_score;
  } else if (blueprint.scoring.overall_cutoff_percent !== null) {
    passed = percent + 1e-9 >= blueprint.scoring.overall_cutoff_percent;
  }
  return { obtained, max, percent, delta, passed_overall: passed };
}

export interface OfficialKeyDiffItem {
  key: string;
  prelim_answer: string | null;
  final_answer: string | null;
  prelim_annulled: boolean;
  final_annulled: boolean;
  change: 'annulled' | 'answer_changed' | 'unannulled';
}

export function diffPrelimVsFinal(
  prelim: CustomOfficialMap,
  finalMap: CustomOfficialMap
): OfficialKeyDiffItem[] {
  const keys = new Set([...Object.keys(prelim), ...Object.keys(finalMap)]);
  const diffs: OfficialKeyDiffItem[] = [];
  for (const k of keys) {
    const p = prelim[k];
    const f = finalMap[k];
    const pAnn = Boolean(p?.annulled);
    const fAnn = Boolean(f?.annulled);
    const pAns = p?.answer ? String(p.answer).trim().toUpperCase() : null;
    const fAns = f?.answer ? String(f.answer).trim().toUpperCase() : null;
    if (!pAnn && fAnn) {
      diffs.push({ key: k, prelim_answer: pAns, final_answer: fAns, prelim_annulled: pAnn, final_annulled: fAnn, change: 'annulled' });
    } else if (pAnn && !fAnn) {
      diffs.push({ key: k, prelim_answer: pAns, final_answer: fAns, prelim_annulled: pAnn, final_annulled: fAnn, change: 'unannulled' });
    } else if (pAns && fAns && pAns !== fAns) {
      diffs.push({ key: k, prelim_answer: pAns, final_answer: fAns, prelim_annulled: pAnn, final_annulled: fAnn, change: 'answer_changed' });
    }
  }
  return diffs;
}

/** Compact structure-only share code (URL-safe base64, zero grades/essays/attachments). */
export function encodeShareCode(payload: unknown): string {
  const json = JSON.stringify(payload);
  const bytes = new TextEncoder().encode(json);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  const b64 =
    typeof btoa === 'function'
      ? btoa(binary)
      : Buffer.from(bytes).toString('base64');
  return `NEXO-EX1:${b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}`;
}

export function decodeShareCode(raw: string): unknown {
  const trimmed = raw.trim();
  if (trimmed.startsWith('{')) {
    return JSON.parse(trimmed);
  }
  if (!trimmed.startsWith('NEXO-EX1:')) {
    throw new Error('Código inválido. Cole um código NEXO-EX1:... ou JSON exportado.');
  }
  const body = trimmed.slice('NEXO-EX1:'.length).replace(/-/g, '+').replace(/_/g, '/');
  const padded = body + '='.repeat((4 - (body.length % 4)) % 4);
  const binary =
    typeof atob === 'function'
      ? atob(padded)
      : Buffer.from(padded, 'base64').toString('binary');
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return JSON.parse(new TextDecoder().decode(bytes));
}
