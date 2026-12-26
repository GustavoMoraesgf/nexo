import { getSettingValue } from './backup.ts';
import type { AuthUserRow } from './auth.ts';
import { computeWorkspaceGamification, computeWorkspaceMilestoneSummary } from './gamificationReader.ts';
import { buildUsersRankingPayload } from './ranking.ts';
import type { DbLike } from './types.ts';
import { computeStudyStreakSummary } from '../studyStreak.ts';
import { MILESTONE_DEFINITIONS } from '../milestones.ts';
import {
  ERROR_REASON_LABELS_PT,
  WEEKDAY_NAMES_PT,
  buildCoverCopy,
  buildNextMonthGoal,
  buildPeriodArchetypeLabel,
  buildSuperlatives,
  computeAvailableSlideIds,
  formatHoursCompactPt,
  getMonthBoundsIso,
  getMonthTsBoundsSaoPaulo,
  getSaoPauloHourFromTs,
  isMonthOfficiallyClosed,
  resolveRecapTone,
  selectRecapPersonality,
} from '../recap.ts';
import type {
  MonthlyRecapPayload,
  RecapCompetencyStat,
  RecapExamAreaStat,
  RecapMilestoneItem,
  RecapSlideSubjectItem,
  RecapWeeklyQuestionsPoint,
} from '../types.ts';

const AREA_LABELS_PT: Record<string, string> = {
  LC: 'Linguagens',
  CH: 'Humanas',
  CN: 'Natureza',
  MT: 'Matemática',
  RED: 'Redação',
  OUTRA: 'Geral',
};

function safeQueryAll<T>(db: DbLike, sql: string, ...params: unknown[]): T[] {
  try {
    return db.prepare(sql).all(...params) as T[];
  } catch {
    return [];
  }
}

function safeQueryGet<T>(db: DbLike, sql: string, ...params: unknown[]): T | undefined {
  try {
    return db.prepare(sql).get(...params) as T | undefined;
  } catch {
    return undefined;
  }
}

export function findEarliestActivityMonth(db: DbLike): string | null {
  const candidates: string[] = [];
  const row1 = safeQueryGet<{ d: string | null }>(
    db,
    'SELECT MIN(study_day) as d FROM study_sessions WHERE deleted_at IS NULL'
  );
  if (row1?.d && /^\d{4}-\d{2}/.test(row1.d)) candidates.push(row1.d.slice(0, 7));

  const row2 = safeQueryGet<{ d: string | null }>(
    db,
    'SELECT MIN(date) as d FROM practice_log WHERE deleted_at IS NULL'
  );
  if (row2?.d && /^\d{4}-\d{2}/.test(row2.d)) candidates.push(row2.d.slice(0, 7));

  const row3 = safeQueryGet<{ d: string | null }>(
    db,
    "SELECT MIN(date) as d FROM exams WHERE deleted_at IS NULL AND status = 'done'"
  );
  if (row3?.d && /^\d{4}-\d{2}/.test(row3.d)) candidates.push(row3.d.slice(0, 7));

  const row4 = safeQueryGet<{ d: string | null }>(
    db,
    'SELECT MIN(done_date) as d FROM essays WHERE deleted_at IS NULL'
  );
  if (row4?.d && /^\d{4}-\d{2}/.test(row4.d)) candidates.push(row4.d.slice(0, 7));

  if (candidates.length === 0) return null;
  candidates.sort();
  return candidates[0] ?? null;
}

export async function buildMonthlyRecapPayload(params: {
  month: string;
  user: AuthUserRow;
  workspaceDb: DbLike;
  authDb: DbLike;
  getWorkspaceDbIfExists: (dbKey: string) => Promise<DbLike | null> | DbLike | null;
  nowMs?: number;
  seenAt?: number | null;
  completedAt?: number | null;
}): Promise<MonthlyRecapPayload> {
  const nowMs = params.nowMs ?? Date.now();
  const bounds = getMonthBoundsIso(params.month);
  const prevBounds = getMonthBoundsIso(bounds.prevMonth);
  const { fromTs, toTs } = getMonthTsBoundsSaoPaulo(params.month);
  const { fromTs: prevFromTs, toTs: prevToTs } = getMonthTsBoundsSaoPaulo(bounds.prevMonth);
  const db = params.workspaceDb;

  const minStreakMinutes = Math.max(1, Number(getSettingValue<number>(db, 'minStreakMinutes', 15)) || 15);

  // ── 1. Study sessions in month & previous month ───────────────────────────
  const sessions = safeQueryAll<{
    id: number;
    subject_id: number;
    subject_name: string;
    subject_color: string;
    subject_area: string;
    started_at: number;
    duration_sec: number;
    study_day: string;
  }>(
    db,
    `SELECT ss.id, ss.subject_id, s.name as subject_name, s.color as subject_color, s.area as subject_area,
            ss.started_at, ss.duration_sec, ss.study_day
     FROM study_sessions ss
     JOIN subjects s ON s.id = ss.subject_id
     WHERE ss.deleted_at IS NULL AND s.deleted_at IS NULL
       AND ss.study_day BETWEEN ? AND ?
     ORDER BY ss.started_at ASC`,
    bounds.from,
    bounds.to
  );

  const prevStudyRow = safeQueryGet<{ s: number }>(
    db,
    `SELECT COALESCE(SUM(ss.duration_sec), 0) as s
     FROM study_sessions ss
     JOIN subjects s ON s.id = ss.subject_id
     WHERE ss.deleted_at IS NULL AND s.deleted_at IS NULL
       AND ss.study_day BETWEEN ? AND ?`,
    prevBounds.from,
    prevBounds.to
  );
  const prevMonthSec = Math.max(0, Number(prevStudyRow?.s ?? 0));

  let totalSec = 0;
  let longestSessionSec = 0;
  let longestSessionSubject: string | null = null;
  let longestSessionDay: string | null = null;

  const byDaySec = new Map<string, number>();
  const bySubjectMap = new Map<number, { subjectId: number; name: string; color: string; area: string; seconds: number }>();
  const byWeekdaySec = new Array<number>(7).fill(0);
  const periodSec: Record<'madrugada' | 'manha' | 'tarde' | 'noite', number> = {
    madrugada: 0,
    manha: 0,
    tarde: 0,
    noite: 0,
  };

  for (const row of sessions) {
    const dur = Math.max(0, Number(row.duration_sec || 0));
    if (dur <= 0) continue;
    totalSec += dur;
    byDaySec.set(row.study_day, (byDaySec.get(row.study_day) ?? 0) + dur);

    if (dur > longestSessionSec) {
      longestSessionSec = dur;
      longestSessionSubject = row.subject_name;
      longestSessionDay = row.study_day;
    }

    const sub = bySubjectMap.get(row.subject_id) ?? {
      subjectId: row.subject_id,
      name: row.subject_name,
      color: row.subject_color,
      area: row.subject_area,
      seconds: 0,
    };
    sub.seconds += dur;
    bySubjectMap.set(row.subject_id, sub);

    const dayDate = new Date(`${row.study_day}T12:00:00Z`);
    const weekday = dayDate.getUTCDay();
    byWeekdaySec[weekday] += dur;

    const hour = getSaoPauloHourFromTs(Number(row.started_at || fromTs));
    if (hour >= 0 && hour < 6) periodSec.madrugada += dur;
    else if (hour >= 6 && hour < 12) periodSec.manha += dur;
    else if (hour >= 12 && hour < 18) periodSec.tarde += dur;
    else periodSec.noite += dur;
  }

  const daysStudied = byDaySec.size;
  const avgPerStudiedDaySec = daysStudied > 0 ? Math.round(totalSec / daysStudied) : 0;
  const studyDeltaPct = prevMonthSec > 0 ? Math.round(((totalSec - prevMonthSec) / prevMonthSec) * 100) : null;

  let topWeekdayIndex: number | null = null;
  let topWeekdaySec = 0;
  for (let i = 0; i < 7; i++) {
    if (byWeekdaySec[i] > topWeekdaySec) {
      topWeekdaySec = byWeekdaySec[i];
      topWeekdayIndex = i;
    }
  }

  const periodEntries: Array<{ id: 'madrugada' | 'manha' | 'tarde' | 'noite'; label: string; seconds: number }> = [
    { id: 'manha', label: 'Manhã', seconds: periodSec.manha },
    { id: 'tarde', label: 'Tarde', seconds: periodSec.tarde },
    { id: 'noite', label: 'Noite', seconds: periodSec.noite },
    { id: 'madrugada', label: 'Madrugada', seconds: periodSec.madrugada },
  ];
  const topPeriodEntry = periodEntries.reduce((best, cur) => (cur.seconds > best.seconds ? cur : best), periodEntries[0]);
  const topPeriodId = totalSec > 0 && topPeriodEntry.seconds > 0 ? topPeriodEntry.id : null;
  const periodDistribution = periodEntries.map((p) => ({
    id: p.id,
    label: p.label,
    seconds: p.seconds,
    pct: totalSec > 0 ? Math.round((p.seconds / totalSec) * 100) : 0,
  }));

  // ── 2. Consistency & Heatmap ──────────────────────────────────────────────
  const dayOffRows = safeQueryAll<{ date: string }>(
    db,
    'SELECT date FROM day_offs WHERE date BETWEEN ? AND ?',
    bounds.from,
    bounds.to
  );
  const dayOffSet = new Set(dayOffRows.map((d) => d.date));

  let maxDaySec = 0;
  let mostProductiveDay: string | null = null;
  for (const [d, s] of byDaySec.entries()) {
    if (s > maxDaySec) {
      maxDaySec = s;
      mostProductiveDay = d;
    }
  }

  let bestStreakInMonth = 0;
  let runningStreak = 0;
  const heatmap: MonthlyRecapPayload['consistency']['heatmap'] = [];
  for (let day = 1; day <= bounds.daysInMonth; day++) {
    const iso = `${bounds.month}-${String(day).padStart(2, '0')}`;
    const sec = byDaySec.get(iso) ?? 0;
    const isDayOff = dayOffSet.has(iso);
    if (sec >= minStreakMinutes * 60 || isDayOff) {
      if (sec >= minStreakMinutes * 60) {
        runningStreak += 1;
        if (runningStreak > bestStreakInMonth) bestStreakInMonth = runningStreak;
      }
    } else {
      runningStreak = 0;
    }
    const level: 0 | 1 | 2 | 3 | 4 =
      sec === 0
        ? 0
        : maxDaySec <= 0
          ? 1
          : sec >= maxDaySec * 0.78
            ? 4
            : sec >= maxDaySec * 0.5
              ? 3
              : sec >= maxDaySec * 0.25
                ? 2
                : 1;
    heatmap.push({ date: iso, day, seconds: sec, level, isDayOff });
  }

  const allDayTotals = safeQueryAll<{ study_day: string; total_sec: number }>(
    db,
    `SELECT ss.study_day, SUM(ss.duration_sec) as total_sec
     FROM study_sessions ss
     JOIN subjects s ON s.id = ss.subject_id
     WHERE ss.deleted_at IS NULL AND s.deleted_at IS NULL
     GROUP BY ss.study_day
     ORDER BY ss.study_day ASC`
  );
  const allDayOffs = safeQueryAll<{ date: string }>(db, 'SELECT date FROM day_offs');
  const currentStreakSummary = computeStudyStreakSummary({
    todayIso: bounds.to,
    minStreakMinutes,
    dayTotals: allDayTotals.filter((d) => d.study_day <= bounds.to),
    dayOffDates: allDayOffs.map((d) => d.date),
  });

  // ── 3. Subjects ranking & forgotten subject ───────────────────────────────
  const ranking: RecapSlideSubjectItem[] = Array.from(bySubjectMap.values())
    .sort((a, b) => b.seconds - a.seconds)
    .map((s) => ({
      ...s,
      pct: totalSec > 0 ? Math.round((s.seconds / totalSec) * 100) : 0,
    }));

  const allActiveSubjects = safeQueryAll<{ id: number; name: string; color: string; last_day: string | null }>(
    db,
    `SELECT s.id, s.name, s.color,
            (SELECT MAX(ss.study_day) FROM study_sessions ss WHERE ss.subject_id = s.id AND ss.deleted_at IS NULL AND ss.study_day <= ?) as last_day
     FROM subjects s
     WHERE s.deleted_at IS NULL AND s.archived = 0 AND LOWER(s.name) != 'leitura'`,
    bounds.to
  );

  let forgottenSubject: MonthlyRecapPayload['subjects']['forgottenSubject'] = null;
  const untouched = allActiveSubjects.filter((s) => !bySubjectMap.has(s.id));
  if (untouched.length > 0 && ranking.length > 0) {
    const pick = untouched.sort((a, b) => (a.last_day ?? '0000').localeCompare(b.last_day ?? '0000'))[0];
    let daysSinceLast: number | null = null;
    if (pick.last_day) {
      const diffMs = Date.parse(`${bounds.to}T12:00:00Z`) - Date.parse(`${pick.last_day}T12:00:00Z`);
      daysSinceLast = Math.max(0, Math.round(diffMs / 86400_000));
    }
    forgottenSubject = {
      name: pick.name,
      color: pick.color,
      daysSinceLast,
    };
  }

  // ── 4. Questions (practice_log) ───────────────────────────────────────────
  const qRows = safeQueryAll<{
    date: string;
    subject_name: string | null;
    total: number;
    correct: number;
  }>(
    db,
    `SELECT p.date, s.name as subject_name, p.total, p.correct
     FROM practice_log p
     LEFT JOIN subjects s ON s.id = p.subject_id
     WHERE p.deleted_at IS NULL AND p.date BETWEEN ? AND ?`,
    bounds.from,
    bounds.to
  );
  const prevQRows = safeQueryAll<{ subject_name: string | null; total: number; correct: number }>(
    db,
    `SELECT s.name as subject_name, p.total, p.correct
     FROM practice_log p
     LEFT JOIN subjects s ON s.id = p.subject_id
     WHERE p.deleted_at IS NULL AND p.date BETWEEN ? AND ?`,
    prevBounds.from,
    prevBounds.to
  );

  const qTotal = qRows.reduce((acc, r) => acc + Math.max(0, Number(r.total || 0)), 0);
  const qCorrect = qRows.reduce((acc, r) => acc + Math.max(0, Number(r.correct || 0)), 0);
  const qAccuracyPct = qTotal > 0 ? Math.round((qCorrect / qTotal) * 100) : 0;

  const prevQTotal = prevQRows.reduce((acc, r) => acc + Math.max(0, Number(r.total || 0)), 0);
  const prevQCorrect = prevQRows.reduce((acc, r) => acc + Math.max(0, Number(r.correct || 0)), 0);
  const prevQAccuracyPct = prevQTotal > 0 ? Math.round((prevQCorrect / prevQTotal) * 100) : null;

  const qBySub = new Map<string, { total: number; correct: number }>();
  for (const r of qRows) {
    const key = r.subject_name || 'Geral';
    const cur = qBySub.get(key) ?? { total: 0, correct: 0 };
    cur.total += Math.max(0, Number(r.total || 0));
    cur.correct += Math.max(0, Number(r.correct || 0));
    qBySub.set(key, cur);
  }
  const prevQBySub = new Map<string, { total: number; correct: number }>();
  for (const r of prevQRows) {
    const key = r.subject_name || 'Geral';
    const cur = prevQBySub.get(key) ?? { total: 0, correct: 0 };
    cur.total += Math.max(0, Number(r.total || 0));
    cur.correct += Math.max(0, Number(r.correct || 0));
    prevQBySub.set(key, cur);
  }

  let bestQSub: MonthlyRecapPayload['questions']['bestSubject'] = null;
  for (const [name, stat] of qBySub.entries()) {
    if (stat.total < 5) continue;
    const acc = Math.round((stat.correct / stat.total) * 100);
    if (!bestQSub || acc > bestQSub.accuracyPct || (acc === bestQSub.accuracyPct && stat.total > bestQSub.total)) {
      bestQSub = { name, accuracyPct: acc, total: stat.total };
    }
  }

  let mostImprovedSub: MonthlyRecapPayload['questions']['mostImprovedSubject'] = null;
  for (const [name, cur] of qBySub.entries()) {
    const prev = prevQBySub.get(name);
    if (!prev || cur.total < 5 || prev.total < 5) continue;
    const curAcc = Math.round((cur.correct / cur.total) * 100);
    const prevAcc = Math.round((prev.correct / prev.total) * 100);
    const deltaPts = curAcc - prevAcc;
    if (deltaPts > 0 && (!mostImprovedSub || deltaPts > mostImprovedSub.deltaPts)) {
      mostImprovedSub = { name, deltaPts, accuracyPct: curAcc };
    }
  }

  const weeklySeries: RecapWeeklyQuestionsPoint[] = [];
  for (let w = 0; w < 4; w++) {
    const startDay = w * 7 + 1;
    const endDay = w === 3 ? bounds.daysInMonth : Math.min(bounds.daysInMonth, (w + 1) * 7);
    const from = `${bounds.month}-${String(startDay).padStart(2, '0')}`;
    const to = `${bounds.month}-${String(endDay).padStart(2, '0')}`;
    let total = 0;
    let correct = 0;
    for (const r of qRows) {
      if (r.date >= from && r.date <= to) {
        total += Math.max(0, Number(r.total || 0));
        correct += Math.max(0, Number(r.correct || 0));
      }
    }
    weeklySeries.push({
      label: `Sem ${w + 1}`,
      from,
      to,
      total,
      correct,
      accuracyPct: total > 0 ? Math.round((correct / total) * 100) : 0,
    });
  }

  // ── 5. Exams & Simulados ──────────────────────────────────────────────────
  const examRows = safeQueryAll<{ id: number; name: string; date: string; exam_board: string | null }>(
    db,
    `SELECT id, name, date, exam_board
     FROM exams
     WHERE deleted_at IS NULL AND status = 'done' AND date BETWEEN ? AND ?
     ORDER BY date ASC`,
    bounds.from,
    bounds.to
  );
  const prevExamBlocks = safeQueryAll<{ questions: number; correct: number }>(
    db,
    `SELECT eb.questions, eb.correct
     FROM exam_blocks eb
     JOIN exams e ON e.id = eb.exam_id
     WHERE e.deleted_at IS NULL AND e.status = 'done' AND e.date BETWEEN ? AND ?`,
    prevBounds.from,
    prevBounds.to
  );

  let examsTotalQ = 0;
  let examsTotalC = 0;
  let bestExamName: string | null = null;
  let bestExamAccPct: number | null = null;
  let bestExamScoreLabel: string | null = null;
  const areaAgg = new Map<string, { questions: number; correct: number; triSum: number; triCount: number }>();

  for (const ex of examRows) {
    const blocks = safeQueryAll<{ area: string; questions: number; correct: number; tri_score: number | null }>(
      db,
      'SELECT area, questions, correct, tri_score FROM exam_blocks WHERE exam_id = ?',
      ex.id
    );
    let eq = 0;
    let ec = 0;
    let triSum = 0;
    let triCnt = 0;
    for (const b of blocks) {
      const bq = Math.max(0, Number(b.questions || 0));
      const bc = Math.max(0, Number(b.correct || 0));
      eq += bq;
      ec += bc;
      const areaKey = b.area.startsWith('LC') ? 'LC'
        : b.area.startsWith('CH') ? 'CH'
          : b.area.startsWith('CN') ? 'CN'
            : b.area.startsWith('MT') ? 'MT'
              : b.area;
      const cur = areaAgg.get(areaKey) ?? { questions: 0, correct: 0, triSum: 0, triCount: 0 };
      cur.questions += bq;
      cur.correct += bc;
      if (b.tri_score != null && Number.isFinite(Number(b.tri_score))) {
        cur.triSum += Number(b.tri_score);
        cur.triCount += 1;
        triSum += Number(b.tri_score);
        triCnt += 1;
      }
      areaAgg.set(areaKey, cur);
    }
    examsTotalQ += eq;
    examsTotalC += ec;
    const acc = eq > 0 ? Math.round((ec / eq) * 100) : null;
    if (acc !== null && (bestExamAccPct === null || acc > bestExamAccPct)) {
      bestExamAccPct = acc;
      bestExamName = ex.name;
      bestExamScoreLabel = triCnt > 0
        ? `TRI ${Math.round(triSum / triCnt)}`
        : `${ec}/${eq} acertos`;
    }
  }

  const prevExQ = prevExamBlocks.reduce((acc, b) => acc + Math.max(0, Number(b.questions || 0)), 0);
  const prevExC = prevExamBlocks.reduce((acc, b) => acc + Math.max(0, Number(b.correct || 0)), 0);
  const prevExamAvgAccPct = prevExQ > 0 ? Math.round((prevExC / prevExQ) * 100) : null;
  const examsAvgAccPct = examsTotalQ > 0 ? Math.round((examsTotalC / examsTotalQ) * 100) : null;

  const areaStats: RecapExamAreaStat[] = Array.from(areaAgg.entries())
    .filter(([, v]) => v.questions > 0)
    .map(([area, v]) => ({
      area,
      label: AREA_LABELS_PT[area] ?? area,
      questions: v.questions,
      correct: v.correct,
      accuracyPct: Math.round((v.correct / v.questions) * 100),
      avgTri: v.triCount > 0 ? Math.round(v.triSum / v.triCount) : null,
    }))
    .sort((a, b) => b.accuracyPct - a.accuracyPct);

  // ── 6. Essays & C1-C5 ─────────────────────────────────────────────────────
  const essayRows = safeQueryAll<{
    theme: string;
    total: number | null;
    status: string;
    c1: number | null;
    c2: number | null;
    c3: number | null;
    c4: number | null;
    c5: number | null;
  }>(
    db,
    `SELECT theme, total, status, c1, c2, c3, c4, c5
     FROM essays
     WHERE deleted_at IS NULL AND done_date BETWEEN ? AND ?`,
    bounds.from,
    bounds.to
  );
  const prevEssayRows = safeQueryAll<{
    total: number | null;
    status: string;
    c1: number | null;
    c2: number | null;
    c3: number | null;
    c4: number | null;
    c5: number | null;
  }>(
    db,
    `SELECT total, status, c1, c2, c3, c4, c5
     FROM essays
     WHERE deleted_at IS NULL AND done_date BETWEEN ? AND ?`,
    prevBounds.from,
    prevBounds.to
  );

  const gradedEssays = essayRows.filter((e) => e.status === 'graded' && e.total != null);
  const prevGradedEssays = prevEssayRows.filter((e) => e.status === 'graded' && e.total != null);
  const essayAvgScore = gradedEssays.length > 0
    ? Math.round(gradedEssays.reduce((a, e) => a + Number(e.total || 0), 0) / gradedEssays.length)
    : null;
  const prevEssayAvgScore = prevGradedEssays.length > 0
    ? Math.round(prevGradedEssays.reduce((a, e) => a + Number(e.total || 0), 0) / prevGradedEssays.length)
    : null;
  const bestEssayRow = gradedEssays.reduce<typeof gradedEssays[number] | null>(
    (best, cur) => (!best || Number(cur.total || 0) > Number(best.total || 0) ? cur : best),
    null
  );

  const compKeys: Array<{ key: 'c1' | 'c2' | 'c3' | 'c4' | 'c5'; label: string }> = [
    { key: 'c1', label: 'C1 · Norma' },
    { key: 'c2', label: 'C2 · Tema' },
    { key: 'c3', label: 'C3 · Arg.' },
    { key: 'c4', label: 'C4 · Coesão' },
    { key: 'c5', label: 'C5 · Interv.' },
  ];
  const competencies: RecapCompetencyStat[] = [];
  for (const ck of compKeys) {
    const vals = gradedEssays.map((e) => e[ck.key]).filter((v): v is number => v != null && Number.isFinite(Number(v)));
    if (vals.length === 0) continue;
    const avg = Math.round(vals.reduce((a, b) => a + Number(b), 0) / vals.length);
    const pVals = prevGradedEssays.map((e) => e[ck.key]).filter((v): v is number => v != null && Number.isFinite(Number(v)));
    const prevAvg = pVals.length > 0 ? Math.round(pVals.reduce((a, b) => a + Number(b), 0) / pVals.length) : null;
    competencies.push({
      key: ck.key,
      label: ck.label,
      avg,
      prevAvg,
      delta: prevAvg !== null ? avg - prevAvg : null,
    });
  }
  const strongestComp = competencies.length > 0
    ? [...competencies].sort((a, b) => b.avg - a.avg)[0]
    : null;
  const weakestComp = competencies.length > 1
    ? [...competencies].sort((a, b) => a.avg - b.avg)[0]
    : null;

  // ── 7. Reviews & Flashcards ───────────────────────────────────────────────
  const contentRevRow = safeQueryGet<{ c: number }>(
    db,
    'SELECT COUNT(*) as c FROM content_review_logs WHERE reviewed_date BETWEEN ? AND ?',
    bounds.from,
    bounds.to
  );
  const flashRevRows = safeQueryAll<{ rating: number }>(
    db,
    'SELECT rating FROM flashcard_reviews WHERE reviewed_at BETWEEN ? AND ?',
    fromTs,
    toTs
  );
  const masteredFlashRow = safeQueryGet<{ c: number }>(
    db,
    'SELECT COUNT(*) as c FROM flashcards WHERE deleted_at IS NULL AND interval_days >= 21'
  );
  const masteredContentRow = safeQueryGet<{ c: number }>(
    db,
    "SELECT COUNT(*) as c FROM content_reviews WHERE deleted_at IS NULL AND (interval_days >= 21 OR last_feeling = 'dominado')"
  );

  const contentReviewsDone = Number(contentRevRow?.c ?? 0);
  const flashcardReviewsDone = flashRevRows.length;
  const goodFlash = flashRevRows.filter((r) => Number(r.rating) >= 3).length;
  const recallRatePct = flashcardReviewsDone > 0 ? Math.round((goodFlash / flashcardReviewsDone) * 100) : null;
  const masteredCount = Number(masteredFlashRow?.c ?? 0) + Number(masteredContentRow?.c ?? 0);

  // ── 8. Errors notebook ────────────────────────────────────────────────────
  const errRows = safeQueryAll<{ reason: string; resolved: number; reviewed: number }>(
    db,
    `SELECT reason, resolved, reviewed
     FROM errors
     WHERE deleted_at IS NULL AND created_at BETWEEN ? AND ?`,
    fromTs,
    toTs
  );
  const errRegistered = errRows.length;
  const errResolved = errRows.filter((e) => Number(e.resolved) === 1 || Number(e.reviewed) === 1).length;
  const reasonCount = new Map<string, number>();
  for (const e of errRows) {
    const k = String(e.reason || 'lacuna').toLowerCase();
    reasonCount.set(k, (reasonCount.get(k) ?? 0) + 1);
  }
  const topReasonEntry = Array.from(reasonCount.entries()).sort((a, b) => b[1] - a[1])[0] ?? null;

  // ── 9. Reading & Repertoires ──────────────────────────────────────────────
  const pagesRow = safeQueryGet<{ p: number }>(
    db,
    `SELECT COALESCE(SUM(CASE WHEN bpe.delta_pages > 0 THEN bpe.delta_pages ELSE 0 END), 0) as p
     FROM book_progress_events bpe
     JOIN books b ON b.id = bpe.book_id
     WHERE b.deleted_at IS NULL AND bpe.event_date BETWEEN ? AND ?`,
    bounds.from,
    bounds.to
  );
  const booksActiveRow = safeQueryGet<{ c: number }>(
    db,
    `SELECT COUNT(DISTINCT bpe.book_id) as c
     FROM book_progress_events bpe
     JOIN books b ON b.id = bpe.book_id
     WHERE b.deleted_at IS NULL AND bpe.event_date BETWEEN ? AND ?`,
    bounds.from,
    bounds.to
  );
  const booksFinishedRow = safeQueryGet<{ c: number }>(
    db,
    `SELECT COUNT(*) as c FROM books
     WHERE deleted_at IS NULL AND status = 'finished' AND updated_at BETWEEN ? AND ?`,
    fromTs,
    toTs
  );
  const highlightsRow = safeQueryGet<{ c: number }>(
    db,
    'SELECT COUNT(*) as c FROM book_highlights WHERE deleted_at IS NULL AND created_at BETWEEN ? AND ?',
    fromTs,
    toTs
  );
  const repertoiresRow = safeQueryGet<{ c: number }>(
    db,
    'SELECT COUNT(*) as c FROM repertoires WHERE deleted_at IS NULL AND created_at BETWEEN ? AND ?',
    fromTs,
    toTs
  );

  // ── 10. Planning & Goals ──────────────────────────────────────────────────
  const tasksRow = safeQueryGet<{ total: number; done: number }>(
    db,
    `SELECT COUNT(*) as total, COALESCE(SUM(CASE WHEN done = 1 THEN 1 ELSE 0 END), 0) as done
     FROM tasks
     WHERE deleted_at IS NULL AND date BETWEEN ? AND ?`,
    bounds.from,
    bounds.to
  );
  const schedRow = safeQueryGet<{ total: number; done: number }>(
    db,
    `SELECT COUNT(*) as total, COALESCE(SUM(CASE WHEN status = 'done' THEN 1 ELSE 0 END), 0) as done
     FROM weekly_schedule_entries
     WHERE deleted_at IS NULL AND entry_date BETWEEN ? AND ?`,
    bounds.from,
    bounds.to
  );
  const tempoRow = safeQueryGet<{ total: number; done: number }>(
    db,
    `SELECT COUNT(*) as total, COALESCE(SUM(CASE WHEN status = 'done' THEN 1 ELSE 0 END), 0) as done
     FROM weekly_tempo_entries
     WHERE deleted_at IS NULL AND kind = 'tempo' AND entry_date BETWEEN ? AND ?`,
    bounds.from,
    bounds.to
  );
  const goalsRow = safeQueryGet<{ active: number; completed: number }>(
    db,
    `SELECT COUNT(*) as active,
            COALESCE(SUM(CASE WHEN current_value >= target_value AND target_value > 0 THEN 1 ELSE 0 END), 0) as completed
     FROM goals
     WHERE deleted_at IS NULL`
  );

  const tasksTotal = Number(tasksRow?.total ?? 0);
  const tasksDone = Number(tasksRow?.done ?? 0);
  const scheduleEntriesTotal = Number(schedRow?.total ?? 0) + Number(tempoRow?.total ?? 0);
  const scheduleEntriesDone = Number(schedRow?.done ?? 0) + Number(tempoRow?.done ?? 0);

  // ── 11. Gamification, Milestones & Ranking ────────────────────────────────
  const gamification = computeWorkspaceGamification(db, bounds.to);
  const cumulativeAtEndRow = safeQueryGet<{ s: number }>(
    db,
    `SELECT COALESCE(SUM(ss.duration_sec), 0) as s
     FROM study_sessions ss
     JOIN subjects s ON s.id = ss.subject_id
     WHERE ss.deleted_at IS NULL AND s.deleted_at IS NULL AND ss.study_day <= ?`,
    bounds.to
  );
  const cumulativeBeforeRow = safeQueryGet<{ s: number }>(
    db,
    `SELECT COALESCE(SUM(ss.duration_sec), 0) as s
     FROM study_sessions ss
     JOIN subjects s ON s.id = ss.subject_id
     WHERE ss.deleted_at IS NULL AND s.deleted_at IS NULL AND ss.study_day < ?`,
    bounds.from
  );
  const cumBefore = Number(cumulativeBeforeRow?.s ?? 0);
  const cumEnd = Number(cumulativeAtEndRow?.s ?? 0);

  const milestonesUnlocked: RecapMilestoneItem[] = MILESTONE_DEFINITIONS
    .filter((def) => def.secondsThreshold > cumBefore && def.secondsThreshold <= cumEnd)
    .map((def) => ({
      id: def.id,
      title: def.title,
      badgeName: def.badgeName,
      hoursThreshold: def.hoursThreshold,
      colorHex: def.colorHex,
      tier: def.tier,
    }));

  // Also ensure milestone summary is compatible if user unlocked all historical ones cleanly
  void computeWorkspaceMilestoneSummary;

  const monthXpEstimated = Math.round(
    (totalSec / 3600) * 60 +
    qTotal * 2 +
    examRows.length * 120 +
    essayRows.length * 90 +
    (contentReviewsDone + flashcardReviewsDone) * 6
  );

  let rankingPosition: number | null = null;
  let rankingTotalUsers: number | null = null;
  let rankingDelta: number | null = null;
  if (Number(params.user.is_demo ?? 0) === 0) {
    try {
      const rankPayload = await buildUsersRankingPayload({
        authDb: params.authDb,
        currentUserId: params.user.id,
        getWorkspaceDbIfExists: params.getWorkspaceDbIfExists,
        period: 'month',
        offset: 0,
        referenceTodayIso: bounds.to,
      });
      if (rankPayload.users.length >= 2) {
        rankingTotalUsers = rankPayload.users.length;
        const idx = rankPayload.users.findIndex((u) => u.id === params.user.id);
        if (idx >= 0) rankingPosition = idx + 1;
      }
      const prevRankPayload = await buildUsersRankingPayload({
        authDb: params.authDb,
        currentUserId: params.user.id,
        getWorkspaceDbIfExists: params.getWorkspaceDbIfExists,
        period: 'month',
        offset: 0,
        referenceTodayIso: prevBounds.to,
      });
      if (rankingPosition !== null && prevRankPayload.users.length >= 2) {
        const prevIdx = prevRankPayload.users.findIndex((u) => u.id === params.user.id);
        if (prevIdx >= 0) {
          rankingDelta = (prevIdx + 1) - rankingPosition; // positive = moved up
        }
      }
    } catch {
      rankingPosition = null;
    }
  }

  // ── Assemble final payload ────────────────────────────────────────────────
  const hasActivity =
    totalSec > 0 ||
    qTotal > 0 ||
    examRows.length > 0 ||
    essayRows.length > 0 ||
    contentReviewsDone > 0 ||
    flashcardReviewsDone > 0 ||
    errRegistered > 0 ||
    Number(pagesRow?.p ?? 0) > 0 ||
    Number(repertoiresRow?.c ?? 0) > 0;

  const tone = resolveRecapTone({
    totalHours: totalSec / 3600,
    daysStudied,
    daysInMonth: bounds.daysInMonth,
    questionsTotal: qTotal,
    examsCount: examRows.length,
    essaysCount: essayRows.length,
  });

  const cover = buildCoverCopy({
    month: bounds.month,
    monthNamePt: bounds.monthNamePt,
    tone,
    hasActivity,
    displayName: params.user.display_name,
  });

  const draftPayload: MonthlyRecapPayload = {
    month: bounds.month,
    year: bounds.year,
    monthNumber: bounds.monthNumber,
    monthNamePt: bounds.monthNamePt,
    monthLabelPt: bounds.monthLabelPt,
    from: bounds.from,
    to: bounds.to,
    daysInMonth: bounds.daysInMonth,
    prevMonth: bounds.prevMonth,
    generatedAt: nowMs,
    seenAt: params.seenAt ?? null,
    completedAt: params.completedAt ?? null,
    isOfficialClosed: isMonthOfficiallyClosed(bounds.month, nowMs),
    hasActivity,
    tone,
    user: {
      id: params.user.id,
      displayName: params.user.display_name,
      username: params.user.username,
      avatarColor: params.user.avatar_color,
      avatarUrl: params.user.avatar_url ?? null,
    },
    cover,
    studyTime: {
      totalSec,
      prevMonthSec,
      deltaPct: studyDeltaPct,
      sessionsCount: sessions.length,
      avgPerStudiedDaySec,
      longestSessionSec,
      longestSessionSubject,
      longestSessionDay,
      topWeekdayIndex,
      topWeekdayLabel: topWeekdayIndex !== null ? WEEKDAY_NAMES_PT[topWeekdayIndex] : null,
      topPeriodId,
      topPeriodLabel: buildPeriodArchetypeLabel(topPeriodId),
      periodDistribution,
      copy:
        studyDeltaPct !== null && studyDeltaPct >= 15
          ? `Você subiu ${studyDeltaPct}% em relação ao mês anterior.`
          : studyDeltaPct !== null && studyDeltaPct <= -15
            ? `Um mês mais leve (${studyDeltaPct}% vs anterior). O importante é retomar no seu ritmo.`
            : totalSec > 0
              ? `${formatHoursCompactPt(totalSec)} dedicadas à sua preparação.`
              : 'Sem horas registradas neste mês.',
    },
    consistency: {
      daysStudied,
      daysInMonth: bounds.daysInMonth,
      bestStreakInMonth,
      currentStreakDays: currentStreakSummary.currentStreak,
      mostProductiveDay,
      mostProductiveDaySec: maxDaySec,
      heatmap,
      copy:
        bestStreakInMonth >= 10
          ? `${bestStreakInMonth} dias seguidos no ritmo. Isso cria hábito real.`
          : daysStudied > 0
            ? `Você esteve presente em ${daysStudied} de ${bounds.daysInMonth} dias.`
            : 'Nenhuma sequência iniciada neste período.',
    },
    subjects: {
      totalActiveSubjects: ranking.length,
      ranking: ranking.slice(0, 8),
      topSubject: ranking[0] ?? null,
      forgottenSubject,
      copy: ranking[0]
        ? `${ranking[0].name} liderou o mês com ${ranking[0].pct}% das suas horas.`
        : 'Nenhuma matéria registrada no período.',
    },
    questions: {
      total: qTotal,
      correct: qCorrect,
      accuracyPct: qAccuracyPct,
      prevMonthTotal: prevQTotal,
      prevMonthAccuracyPct: prevQAccuracyPct,
      deltaTotalPct: prevQTotal > 0 ? Math.round(((qTotal - prevQTotal) / prevQTotal) * 100) : null,
      deltaAccuracyPts: prevQAccuracyPct !== null && qTotal > 0 ? qAccuracyPct - prevQAccuracyPct : null,
      bestSubject: bestQSub,
      mostImprovedSubject: mostImprovedSub,
      weeklySeries,
      copy:
        qTotal > 0
          ? `${qTotal} questões resolvidas com ${qAccuracyPct}% de acerto.`
          : 'Nenhuma lista de questões registrada neste mês.',
    },
    exams: {
      count: examRows.length,
      totalQuestions: examsTotalQ,
      totalCorrect: examsTotalC,
      avgAccuracyPct: examsAvgAccPct,
      bestExamName,
      bestExamAccuracyPct: bestExamAccPct,
      bestExamScoreLabel,
      prevMonthAvgAccuracyPct: prevExamAvgAccPct,
      evolutionPts:
        prevExamAvgAccPct !== null && examsAvgAccPct !== null ? examsAvgAccPct - prevExamAvgAccPct : null,
      areaStats,
      copy:
        examRows.length > 0
          ? `${examRows.length} ${examRows.length === 1 ? 'simulado ou prova concluída' : 'simulados e provas concluídas'}.`
          : 'Nenhum simulado concluído neste mês.',
    },
    essays: {
      count: essayRows.length,
      gradedCount: gradedEssays.length,
      avgScore: essayAvgScore,
      bestScore: bestEssayRow ? Number(bestEssayRow.total) : null,
      bestTheme: bestEssayRow?.theme ?? null,
      prevMonthAvgScore: prevEssayAvgScore,
      deltaScore:
        prevEssayAvgScore !== null && essayAvgScore !== null ? essayAvgScore - prevEssayAvgScore : null,
      competencies,
      strongestComp,
      weakestComp,
      copy:
        essayAvgScore !== null
          ? `Média de ${essayAvgScore} pontos nas redações corrigidas.`
          : `${essayRows.length} ${essayRows.length === 1 ? 'redação produzida' : 'redações produzidas'} no mês.`,
    },
    reviews: {
      contentReviewsDone,
      flashcardReviewsDone,
      recallRatePct,
      masteredCount,
      copy:
        contentReviewsDone + flashcardReviewsDone > 0
          ? `${contentReviewsDone + flashcardReviewsDone} revisões concluídas para segurar a curva do esquecimento.`
          : 'Sem revisões registradas neste período.',
    },
    errors: {
      registered: errRegistered,
      resolved: errResolved,
      resolutionPct: errRegistered > 0 ? Math.round((errResolved / errRegistered) * 100) : null,
      topReason: topReasonEntry?.[0] ?? null,
      topReasonLabel: topReasonEntry ? ERROR_REASON_LABELS_PT[topReasonEntry[0]] ?? topReasonEntry[0] : null,
      topReasonCount: topReasonEntry?.[1] ?? 0,
      copy:
        errResolved > 0
          ? `Você resolveu ${errResolved} de ${errRegistered} erros registrados.`
          : `${errRegistered} ${errRegistered === 1 ? 'erro catalogado' : 'erros catalogados'} para revisão futura.`,
    },
    reading: {
      booksActive: Number(booksActiveRow?.c ?? 0),
      booksFinished: Number(booksFinishedRow?.c ?? 0),
      pagesRead: Number(pagesRow?.p ?? 0),
      highlightsAdded: Number(highlightsRow?.c ?? 0),
      repertoiresAdded: Number(repertoiresRow?.c ?? 0),
      copy:
        Number(pagesRow?.p ?? 0) > 0
          ? `${Number(pagesRow?.p ?? 0)} páginas lidas e ${Number(repertoiresRow?.c ?? 0)} novos repertórios.`
          : `${Number(repertoiresRow?.c ?? 0)} repertórios adicionados no mês.`,
    },
    gamification: {
      level: gamification.level,
      rankTitle: gamification.rankTitle,
      totalXp: gamification.totalXp,
      monthXpEstimated,
      milestonesUnlocked,
      rankingPosition,
      rankingTotalUsers,
      rankingDelta,
      copy:
        milestonesUnlocked.length > 0
          ? `Você desbloqueou ${milestonesUnlocked.length} ${milestonesUnlocked.length === 1 ? 'novo marco' : 'novos marcos'} neste mês.`
          : `Nível ${gamification.level} · +${monthXpEstimated} XP estimados no período.`,
    },
    planning: {
      tasksTotal,
      tasksDone,
      tasksPct: tasksTotal > 0 ? Math.round((tasksDone / tasksTotal) * 100) : null,
      scheduleEntriesTotal,
      scheduleEntriesDone,
      scheduleAdherencePct:
        scheduleEntriesTotal > 0 ? Math.round((scheduleEntriesDone / scheduleEntriesTotal) * 100) : null,
      goalsCompleted: Number(goalsRow?.completed ?? 0),
      goalsActive: Number(goalsRow?.active ?? 0),
      copy:
        scheduleEntriesTotal > 0
          ? `${Math.round((scheduleEntriesDone / scheduleEntriesTotal) * 100)}% de aderência ao cronograma.`
          : `${tasksDone} de ${tasksTotal} tarefas concluídas.`,
    },
    superlatives: [],
    personality: { id: 'resiliente', title: 'O Resiliente', subtitle: '', description: '', accentHex: '#F59E0B' },
    nextMonthGoal: { headline: '', targetHours: 12, targetQuestions: 60, focusSubjectName: null, focusArea: null, actionTip: '', reason: '' },
    availableSlideIds: [],
  };

  draftPayload.superlatives = buildSuperlatives(draftPayload);
  draftPayload.personality = selectRecapPersonality(draftPayload);
  draftPayload.nextMonthGoal = buildNextMonthGoal(draftPayload);
  draftPayload.availableSlideIds = computeAvailableSlideIds(draftPayload);

  return draftPayload;
}
