import React, { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Activity,
  BarChart3,
  BookOpen,
  ClipboardCheck,
  Clock,
  FileText,
  Flame,
  GraduationCap,
  Layers,
  ChevronDown,
  ChevronUp,
  TrendingUp,
  Trophy,
} from 'lucide-react';
import { RankingSection } from './RankingPage';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  LineChart,
  Line,
  ComposedChart,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from 'recharts';
import { api } from '../lib/api';
import { LiquidDatePicker } from '../components/LiquidDatePicker';
import { SegmentedPills } from '../components/MotionPrimitives';
import { IOS_ROUTE_EASE } from '../components/motionConfig';
import { useAppStore } from '../stores/useAppStore';
import { BoardBadge } from '../components/BoardEssayRubricFields';
import { FuvestFinalScoreCalculator } from '../components/FuvestFinalScoreCalculator';
import {
  ENEM_AREA_LABELS,
  READING_MEDIA_META,
  formatDateBR,
  formatEssayScore,
  formatHM,
  getExamBlockMeta,
} from '../shared/rules';
import {
  ENEM_BOOKLET_COLORS,
  type Book,
  type EnemArea,
  type ExamArea,
  type ExamBoard,
  type FuvestFormat,
  type FuvestPhase,
  type QuestionBankStats,
  type QuestionStreakSummary,
  type ReadingMedium,
  type UniRvModel,
} from '../shared/types';

type StatsRange = 'all' | '7d' | '30d' | '90d' | 'cycle' | 'custom';
type StatsSectionKey = 'overview' | 'study' | 'customExams' | 'enemPast' | 'vestibulares' | 'essays' | 'reading' | 'habits';
type StatsTab = 'all' | StatsSectionKey | 'ranking';

interface FullStatsPayload {
  meta: {
    todayIso: string;
    range: string;
    from: string;
    to: string;
    spanDays: number;
  };
  overview: {
    studyTotalSec: number;
    studySessionsCount: number;
    activeStudyDays: number;
    customExamsDone: number;
    customExamsTotal: number;
    customAvgPercent: number | null;
    enemYearsStarted: number;
    enemYearsCompleted: number;
    enemAvgPercent: number | null;
    enemAvgTriWithoutEssay: number | null;
    essaysTotal: number;
    essaysAvg: number | null;
    tasksTotal: number;
    tasksDone: number;
    errorsTotal: number;
    errorsDue: number;
    booksTotal: number;
    questionStreakCurrent: number;
    questionStreakMonthTotal: number;
    libraryTotal: number;
    currentStreak: number;
    bestStreak: number;
    dayOffsTotal: number;
  };
  study: {
    totalSec: number;
    prevTotalSec: number;
    deltaPct: number | null;
    sessionsCount: number;
    avgSessionSec: number;
    medianSessionSec: number;
    longestSessionSec: number;
    shortestSessionSec: number;
    activeDays: number;
    spanDays: number;
    avgPerCalendarDaySec: number;
    avgPerActiveDaySec: number;
    bestDay: { date: string; total_sec: number } | null;
    bestWeekday: { weekday: number; label: string; total_sec: number; sessions_count: number } | null;
    bySubject: Array<{
      subject_id: number;
      name: string;
      color: string;
      area: EnemArea;
      total_sec: number;
      sessions_count: number;
      avg_session_sec: number;
      share_pct: number;
      daily_goal_min: number | null;
      weekly_goal_min: number;
      last_study_day: string | null;
      days_since_last: number | null;
    }>;
    byArea: Array<{
      area: EnemArea;
      total_sec: number;
      sessions_count: number;
      subjects_count: number;
      share_pct: number;
    }>;
    bySource: Array<{
      source: string;
      label: string;
      total_sec: number;
      sessions_count: number;
      share_pct: number;
    }>;
    byWeekday: Array<{ weekday: number; label: string; total_sec: number; sessions_count: number }>;
    byHour: Array<{ hour: number; label: string; minutes: number; sessions_count: number }>;
    byPeriod: Array<{ key: string; label: string; minutes: number }>;
    dailySeries: Array<{
      date: string;
      label: string;
      total_hours: number;
      cumulative_hours: number;
      sessions_count: number;
    }>;
    monthlySeries: Array<{
      monthKey: string;
      label: string;
      total_sec: number;
      total_hours: number;
      active_days: number;
      sessions_count: number;
    }>;
  };
  customExams: {
    sessionsCount: number;
    totalExams: number;
    doneExams: number;
    scheduledExams: number;
    totalCorrect: number;
    totalQuestions: number;
    totalAnnulled: number;
    totalBlank: number;
    avgPercent: number | null;
    bestPercent: number | null;
    worstPercent: number | null;
    printedCount: number;
    digitalCount: number;
    printedAvgPct: number | null;
    digitalAvgPct: number | null;
    totalDurationSec: number;
    avgMinPerQuestion: number | null;
    areaTotals: Array<{
      area: ExamArea;
      correct: number;
      validQuestions: number;
      annulled: number;
      blank: number;
      percent: number | null;
      avgTri: number | null;
      timeSec: number;
    }>;
    sessions: Array<{
      id: number;
      name: string;
      color: string;
      totalExams: number;
      doneExams: number;
      scheduledExams: number;
      totalCorrect: number;
      totalQuestions: number;
      totalAnnulled: number;
      totalBlank: number;
      avgPercent: number | null;
      bestPercent: number | null;
      worstPercent: number | null;
      bestExamName: string | null;
      avgTri: number | null;
      avgMinPerQuestion: number | null;
      printedCount: number;
      digitalCount: number;
      areaBreakdown: Array<{
        area: ExamArea;
        correct: number;
        questions: number;
        annulled: number;
        percent: number | null;
        avgTri: number | null;
      }>;
      evolution: Array<{
        id: number;
        name: string;
        date: string;
        percent: number | null;
        correct: number;
        questions: number;
        avg_tri: number | null;
      }>;
      exams: Array<{
        id: number;
        name: string;
        date: string;
        status: string;
        delivery_mode: string;
        duration_sec: number;
        total_correct: number;
        total_questions: number;
        total_annulled: number;
        total_blank: number;
        percent: number | null;
        avg_tri: number | null;
        min_per_question: number | null;
        essay_total: number | null;
        blocks: Array<{
          area: ExamArea;
          questions: number;
          correct: number;
          blank: number;
          annulled: number;
          tri_score: number | null;
          percent: number | null;
        }>;
      }>;
    }>;
  };
  enemPast: {
    yearsTotal: number;
    completedYears: number;
    partialYears: number;
    notDoneYears: number;
    avgWithoutEssay: number | null;
    avgWithEssay: number | null;
    bestWithoutEssay: number | null;
    bestWithEssay: number | null;
    totalCorrect: number;
    totalQuestions: number;
    totalAnnulled: number;
    avgAccuracyPercent: number | null;
    printedCount: number;
    digitalCount: number;
    totalDurationSec: number;
    avgMinPerQuestion: number | null;
    dayComparison: {
      day1: { count: number; correct: number; questions: number; annulled: number; percent: number | null; avgTri: number | null };
      day2: { count: number; correct: number; questions: number; annulled: number; percent: number | null; avgTri: number | null };
    };
    byArea: Array<{
      area: ExamArea;
      examsCount: number;
      correct: number;
      validQuestions: number;
      annulled: number;
      percent: number | null;
      avgTri: number | null;
      bestTri: number | null;
      worstTri: number | null;
    }>;
    byBookletColor: Array<{ color: string; count: number; percent: number | null }>;
    years: Array<{
      year: number;
      color: string;
      status: 'complete' | 'partial' | 'not_done';
      media_sem_redacao: number | null;
      media_com_redacao: number | null;
      partial: boolean;
      essay_total: number | null;
      day1_correct: number;
      day1_questions: number;
      day2_correct: number;
      day2_questions: number;
      total_correct: number;
      total_questions: number;
      total_annulled: number;
      accuracy_percent: number | null;
      level_label: string;
      level_tone: 'muted' | 'error' | 'warning' | 'accent' | 'success';
      d1_booklet: string | null;
      d2_booklet: string | null;
      d1_delivery: string | null;
      d2_delivery: string | null;
      d1_duration_sec: number;
      d2_duration_sec: number;
      tri_by_area: Partial<Record<ExamArea, number | null>>;
      area_hits: Partial<Record<ExamArea, { correct: number; questions: number; annulled: number }>>;
    }>;
  };
  unirvPast?: {
    editionsTotal: number;
    completedEditions: number;
    partialEditions: number;
    avgAccuracyPercent: number | null;
    avgMinPerQuestion?: number | null;
    byModel?: {
      multiple_choice: { count: number; percent: number | null };
      true_false: { count: number; percent: number | null };
    };
    byDeliveryMode?: {
      printed: { count: number; percent: number | null };
      digital: { count: number; percent: number | null };
    };
    byForeignLanguage?: Array<{ language: string; count: number; percent: number | null }>;
    essayCorrelation?: Array<{ edition: string; objPercent: number; essayScore: number; model: UniRvModel }>;
    editions: Array<{
      edition: string;
      color: string;
      status: 'complete' | 'partial' | 'not_done';
      unirv_model?: UniRvModel;
      date: string | null;
      foreign_language: string | null;
      delivery_mode: string | null;
      duration_sec: number;
      total_correct: number;
      total_questions: number;
      total_annulled: number;
      accuracy_percent: number | null;
      essay_total: number | null;
    }>;
    byDiscipline: Array<{
      area: ExamArea;
      name: string;
      short: string;
      color: string;
      examsCount: number;
      correct: number;
      validQuestions: number;
      annulled: number;
      percent: number | null;
    }>;
  };
  ufgPast?: {
    editionsTotal: number;
    completedEditions: number;
    partialEditions: number;
    matutinoAvgPct: number | null;
    vespertinoAvgPct: number | null;
    avgAccuracyPercent: number | null;
    avgMinPerQuestion?: number | null;
    byDeliveryMode?: {
      printed: { count: number; percent: number | null };
      digital: { count: number; percent: number | null };
    };
    byBookletColor?: Array<{ booklet: string; count: number; percent: number | null }>;
    byForeignLanguage?: Array<{ language: string; count: number; percent: number | null }>;
    editions: Array<{
      edition: string;
      color: string;
      status: 'complete' | 'partial' | 'not_done';
      booklet_color?: string | null;
      foreign_language?: string | null;
      total_correct: number;
      total_questions: number;
      total_annulled: number;
      accuracy_percent: number | null;
      essay_total: number | null;
      matutino_percent: number | null;
      vespertino_percent: number | null;
    }>;
    byArea: Array<{
      area: ExamArea;
      name: string;
      short: string;
      color: string;
      shift?: string;
      examsCount: number;
      correct: number;
      validQuestions: number;
      annulled: number;
      percent: number | null;
    }>;
  };
  fuvestPast?: {
    editionsTotal: number;
    completedEditions: number;
    partialEditions: number;
    avgF1Percent: number | null;
    avgD1Total100: number | null;
    avgD2Total100: number | null;
    avgFinalScore1000: number | null;
    bestFinalScore1000: number | null;
    avgMinPerQuestion: number | null;
    eliminationsCount: number;
    editions: Array<{
      edition: string;
      format: FuvestFormat;
      color: string;
      status: 'complete' | 'partial' | 'not_done';
      latest_date: string;
      f1_percent: number | null;
      f1_correct: number | null;
      f1_questions: number | null;
      d1_total_100: number | null;
      d1_discursive_50: number | null;
      d1_essay_50: number | null;
      d2_total_100: number | null;
      ce_total_100: number | null;
      nota_final_estimada: number | null;
      eliminated: boolean;
      elimination_reasons: string[];
    }>;
    f1History: Array<{
      id: number;
      name: string;
      date: string;
      correct: number;
      questions: number;
      percent: number;
      is_simulado: boolean | number;
    }>;
    phase2History: Array<{
      id: number;
      name: string;
      phase: FuvestPhase | null;
      date: string;
      dayTotal100: number | null;
      discursive50: number | null;
      essay50: number | null;
      is_simulado: boolean | number;
    }>;
    finalScoreHistory: Array<{
      edition: string;
      date: string;
      nota_final_1000: number;
      f1_percent: number | null;
      d1_total_100: number | null;
      d2_total_100: number | null;
      ce_total_100: number | null;
      eliminated: boolean;
    }>;
    byDiscipline: Array<{
      area: ExamArea;
      name: string;
      short: string;
      color: string;
      phase: 'fase1' | 'fase2_dia1' | 'fase2_dia2';
      examsCount: number;
      correct: number;
      validQuestions: number;
      annulled: number;
      pointsSum: number;
      maxPointsSum: number;
      percent: number | null;
    }>;
  };
  vestibularComparison?: Array<{
    board: ExamBoard;
    name: string;
    short: string;
    color: string;
    objectiveQuestionsPerExam: number;
    examsCount: number;
    totalCorrect: number;
    totalQuestions: number;
    totalAnnulled: number;
    avgPercent: number | null;
    bestPercent: number | null;
    avgMinPerQuestion: number | null;
    essaysCount: number;
    essaysGradedCount: number;
    essayAvgNative: number | null;
    essayBestNative: number | null;
    essayMax: number;
    essayAvgPercent: number | null;
  }>;
  essays: {
    total: number;
    gradedCount: number;
    waitingCount: number;
    draftCount: number;
    zeroCount: number;
    avgTotal: number | null;
    medianTotal: number | null;
    bestTotal: number | null;
    worstTotal: number | null;
    stdDev: number | null;
    avgNormalizedPct?: number | null;
    recentAvg5: number | null;
    prevAvg5: number | null;
    trendDelta: number | null;
    avgTimeSpentSec: number | null;
    avgCorrectionDays: number | null;
    competencies: Array<{
      code: string;
      short: string;
      avg: number | null;
      min: number | null;
      max: number | null;
      count200: number;
      pctOfMax: number | null;
      recentAvg5: number | null;
    }>;
    byGrader: Array<{
      grader_id: number | null;
      name: string;
      color: string;
      type: string;
      count: number;
      graded_count: number;
      avg_total: number | null;
      best_total: number | null;
      avg_percent?: number | null;
      avg_correction_days: number | null;
    }>;
    byOrigin: Array<{ origin: string; label: string; count: number; avg_total: number | null; avg_percent?: number | null }>;
    byBoard?: Array<{
      board: ExamBoard;
      name: string;
      short: string;
      color: string;
      maxScore: number;
      count: number;
      gradedCount: number;
      avgNative: number | null;
      bestNative: number | null;
      avgPercent: number | null;
    }>;
    scoreDistribution: Array<{ band: string; count: number }>;
    evolution: Array<{
      id: number;
      exam_board?: ExamBoard;
      max_score?: number;
      line_count?: number | null;
      essay_title?: string | null;
      theme_option?: string | null;
      theme: string;
      done_date: string;
      graded_date: string | null;
      status: string;
      c1: number | null;
      c2: number | null;
      c3: number | null;
      c4: number | null;
      c5: number | null;
      total: number | null;
      normalizedPct?: number | null;
      grader_name: string | null;
      origin: string;
      origin_label: string;
      time_spent_sec: number | null;
    }>;
  };
  habits: {
    errors: {
      total: number;
      reviewedCount: number;
      pendingReviewCount: number;
      dueTodayCount: number;
      byReason: Record<string, number>;
      byArea: Record<string, number>;
      topTopics: Array<{ topic: string; area: string; count: number }>;
    };
    tasks: {
      total: number;
      doneCount: number;
      pendingCount: number;
      completionRate: number | null;
      overdueCount: number;
      scheduledMinutesTotal: number;
      byPriority: Record<string, { total: number; done: number }>;
      bySubjectTop: Array<{ name: string; color: string; total: number; done: number }>;
    };
    books: {
      total: number;
      readingCount: number;
      doneCount: number;
      pausedCount: number;
      wantCount: number;
      totalPagesAll: number;
      pagesReadAll: number;
      completionPct: number | null;
      totalReadingSec: number;
      items: Array<{
        id: number;
        title: string;
        author: string | null;
        total_pages: number;
        current_page: number;
        status: string;
        subject_name: string;
        subject_color: string;
        total_sec: number;
      }>;
    };
    questionStreak: QuestionStreakSummary;
    consistency: {
      currentStreak: number;
      bestStreak: number;
      minStreakMinutes: number;
      qualifiedDaysCount: number;
      activeStudyDaysCount: number;
      dayOffsCount: number;
      activeDaysLast14: number;
      recentDayOffs: Array<{ date: string; note: string | null }>;
    };
    library: {
      total: number;
      byKind: Array<{ kind: string; count: number }>;
    };
  };
  reading?: {
    todayIso: string;
    kpis: {
      totalBooks: number;
      want: number;
      reading: number;
      paused: number;
      done: number;
      abandoned: number;
      pagesToday: number;
      pagesWeek: number;
      pagesMonth: number;
      pagesYear: number;
      totalPagesReadOverall: number;
      totalPagesCatalog: number;
      secToday: number;
      secWeek: number;
      secMonth: number;
      secTotal: number;
      avgPagesPerHour: number | null;
      highlightsCount: number;
      highlightsConvertedCount: number;
      currentStreak: number;
      bestStreak: number;
      activeDaysTotal: number;
    };
    books: Array<
      Book & {
        pace?: {
          remainingPages: number;
          percent: number;
          daysUntilDeadline: number | null;
          pagesPerDayNeeded: number | null;
          overdue: boolean;
        };
      }
    >;
    velocity: {
      byMedium: Array<{ medium: ReadingMedium; pages: number; sec: number; pagesPerHour: number | null }>;
      byPurpose: Array<{ purpose: string; pages: number; sec: number; pagesPerHour: number | null }>;
      byGenre: Array<{ genre: string; pages: number; sec: number; pagesPerHour: number | null }>;
    };
    byMediumBooks: Array<{ medium: string; booksCount: number; pages: number; sec: number; pagesPerHour: number | null }>;
    byPurposeBooks: Array<{ purpose: string; booksCount: number; doneCount: number; pages: number; sec: number }>;
    dailySeries30d: Array<{ date: string; pages: number; minutes: number; level: 0 | 1 | 2 | 3 | 4 }>;
    coachInsights: Array<{ id: string; tone: 'info' | 'warning' | 'success'; title: string; text: string }>;
  };
  essaysByAxis?: {
    byAxis: Array<{
      axis_id: number;
      name: string;
      color: string;
      essaysCount: number;
      gradedCount: number;
      repertoiresCount: number;
      avgNormalizedPct: number | null;
      avgEnemTotal: number | null;
      avgC2: number | null;
      lastDoneDate: string | null;
    }>;
    unclassifiedCount: number;
    c2Impact: {
      withRepCount: number;
      withoutRepCount: number;
      avgWithRepC2: number | null;
      avgWithoutRepC2: number | null;
      deltaC2: number | null;
    };
  };
  questionBank?: QuestionBankStats;
}

const SECTION_TABS: Array<{ key: StatsTab; label: string }> = [
  { key: 'all', label: 'Todas as seções' },
  { key: 'overview', label: 'Visão Geral' },
  { key: 'study', label: 'Tempo Estudado' },
  { key: 'customExams', label: 'Simulados & Sessões' },
  { key: 'enemPast', label: 'ENEM Antigo' },
  { key: 'vestibulares', label: 'ENEM × UniRV × UFG × FUVEST' },
  { key: 'essays', label: 'Redações' },
  { key: 'reading', label: 'Leituras & Repertórios' },
  { key: 'habits', label: 'Erros & Hábitos' },
  { key: 'ranking', label: 'Ranking' },
];

const REASON_LABELS: Record<string, string> = {
  lacuna: 'Lacuna teórica',
  desatencao: 'Desatenção',
  tempo: 'Falta de tempo',
  interpretacao: 'Interpretação',
};

const LIB_LABELS: Record<string, string> = {
  pdf: 'PDFs',
  resumo: 'Resumos',
  link: 'Links',
  nota: 'Notas rápidas',
};

const TOOLTIP_STYLE = {
  backgroundColor: 'var(--surface-1)',
  border: '1px solid var(--border-hairline)',
  borderRadius: 12,
  fontSize: 12,
};

function MetricTile({
  label,
  value,
  sub,
  accent,
}: {
  label: string;
  value: string | number;
  sub?: string;
  accent?: boolean;
}) {
  return (
    <div className="rounded-xl bg-[var(--surface-2)]/45 px-3.5 py-3 space-y-1">
      <div className="text-[11px] text-[var(--text-tertiary)] truncate">{label}</div>
      <div className={`text-lg sm:text-xl font-display font-bold font-mono-tabular ${accent ? 'text-[var(--accent)]' : ''}`}>
        {value}
      </div>
      {sub && <div className="text-[11px] text-[var(--text-secondary)] truncate">{sub}</div>}
    </div>
  );
}

export function StatisticsPage() {
  const { navigate, dataVersion, pushToast } = useAppStore();
  const [range, setRange] = useState<StatsRange>('all');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [activeTab, setActiveTab] = useState<StatsTab>('all');
  const [data, setData] = useState<FullStatsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [expandedSessions, setExpandedSessions] = useState<Record<number, boolean>>({});

  const loadStats = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ range });
      if (range === 'custom' && customFrom && customTo) {
        qs.set('from', customFrom);
        qs.set('to', customTo);
      }
      const res = await api.get<FullStatsPayload>(`/stats/full?${qs.toString()}`);
      setData(res);
      if (!customFrom) setCustomFrom(res.meta.from);
      if (!customTo) setCustomTo(res.meta.to);
    } catch (err) {
      pushToast({ message: err instanceof Error ? err.message : 'Erro ao carregar estatísticas', tone: 'error' });
    } finally {
      setLoading(false);
    }
  }, [range, customFrom, customTo, pushToast]);

  useEffect(() => {
    if (range === 'custom' && (!customFrom || !customTo)) return;
    loadStats();
  }, [loadStats, dataVersion, range]);

  const showSection = (sec: StatsSectionKey) => activeTab === 'all' || activeTab === sec;

  if (loading && !data) {
    return (
      <div className="space-y-4">
        <div className="h-24 rounded-[22px] liquid-glass animate-pulse" />
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-28 rounded-[22px] liquid-glass animate-pulse" />
          ))}
        </div>
      </div>
    );
  }

  if (!data) return null;

  const { overview, study, customExams, enemPast, unirvPast, ufgPast, fuvestPast, vestibularComparison, essays, reading, essaysByAxis, habits, meta } = data;

  return (
    <div className="space-y-6">
      {/* Header & Global Controls */}
      <section className="rounded-[22px] liquid-glass p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <BarChart3 className="w-5 h-5 text-[var(--accent)]" />
            <h2 className="text-xl font-display font-bold tracking-tight">Estatísticas</h2>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => navigate('/ranking')}
              className="px-3 py-1.5 rounded-xl bg-[var(--accent)]/12 hover:bg-[var(--accent)]/20 text-[var(--accent)] border border-[var(--accent)]/25 text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap"
            >
              <Trophy className="w-3.5 h-3.5" />
              Ranking dos Usuários
            </button>
            <button
              type="button"
              onClick={() => navigate('/rendimento')}
              className="px-3 py-1.5 rounded-xl bg-[var(--accent)]/12 hover:bg-[var(--accent)]/20 text-[var(--accent)] border border-[var(--accent)]/25 text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap"
            >
              <TrendingUp className="w-3.5 h-3.5" />
              Análise de Rendimento
            </button>
            <p className="text-xs text-[var(--text-secondary)]">
              Período:{' '}
              <span className="font-mono-tabular font-semibold text-[var(--text-primary)]">
                {formatDateBR(meta.from)} — {formatDateBR(meta.to)}
              </span>{' '}
              · {meta.spanDays} dia(s)
            </p>
          </div>
        </div>

        {/* Filters Row */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[var(--border-hairline)]/50">
          <div className="flex flex-wrap items-center gap-1.5">
            <SegmentedPills
              groupId="stats-range"
              variant="soft"
              value={range}
              onChange={(k) => setRange(k)}
              buttonClassName="px-3 font-medium"
              options={[
                { value: 'all', label: 'Tudo' },
                { value: '7d', label: '7 dias' },
                { value: '30d', label: '30 dias' },
                { value: '90d', label: '90 dias' },
                { value: 'cycle', label: 'Ciclo' },
                { value: 'custom', label: 'Período' },
              ]}
            />

            <AnimatePresence initial={false}>
              {range === 'custom' && (
                <motion.div
                  key="stats-custom-dates"
                  initial={{ opacity: 0, x: -8, scale: 0.96 }}
                  animate={{ opacity: 1, x: 0, scale: 1 }}
                  exit={{ opacity: 0, x: -8, scale: 0.96 }}
                  transition={{ duration: 0.18, ease: IOS_ROUTE_EASE }}
                  className="flex items-center gap-1.5 ml-1"
                >
                  <LiquidDatePicker
                    compact
                    ariaLabel="Data inicial"
                    value={customFrom}
                    onChange={(iso) => setCustomFrom(iso)}
                  />
                  <span className="text-xs text-[var(--text-tertiary)]">até</span>
                  <LiquidDatePicker
                    compact
                    ariaLabel="Data final"
                    value={customTo}
                    onChange={(iso) => setCustomTo(iso)}
                  />
                  <button
                    type="button"
                    onClick={loadStats}
                    className="px-3 py-1 rounded-lg bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold whitespace-nowrap shrink-0"
                  >
                    Aplicar
                  </button>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          <div className="overflow-x-auto no-scrollbar max-w-full">
            <SegmentedPills
              groupId="stats-sections"
              variant="soft"
              tone="soft"
              value={activeTab}
              onChange={(k) => setActiveTab(k)}
              options={SECTION_TABS.map((t) => ({ value: t.key, label: t.label }))}
            />
          </div>
        </div>
      </section>

      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={activeTab}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={{ duration: 0.16, ease: IOS_ROUTE_EASE }}
          className="space-y-6"
        >
      {/* ==================== 1. VISÃO GERAL ==================== */}
      {showSection('overview') && (
        <section className="rounded-[24px] liquid-glass p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Activity className="w-4 h-4 text-[var(--accent)]" />
              <h3 className="text-base font-display font-bold">1. Visão Geral Consolidada</h3>
            </div>
            <span className="text-xs text-[var(--text-tertiary)]">Panorama global de todos os módulos</span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            <MetricTile
              label="Tempo Estudado"
              value={formatHM(overview.studyTotalSec)}
              sub={`${overview.studySessionsCount} sessões · ${overview.activeStudyDays}d ativos`}
              accent
            />
            <MetricTile
              label="Simulados Autorais"
              value={overview.customAvgPercent !== null ? `${overview.customAvgPercent}%` : '—'}
              sub={`${overview.customExamsDone}/${overview.customExamsTotal} concluídos`}
            />
            <MetricTile
              label="ENEM Anterior"
              value={overview.enemAvgTriWithoutEssay !== null ? overview.enemAvgTriWithoutEssay.toFixed(1) : '—'}
              sub={`${overview.enemYearsCompleted}/${overview.enemYearsStarted} edições · ${overview.enemAvgPercent ?? 0}%`}
            />
            <MetricTile
              label="Redações"
              value={overview.essaysAvg !== null ? `${overview.essaysAvg} pts` : '—'}
              sub={`${overview.essaysTotal} registrada(s)`}
            />
            <MetricTile
              label="Caderno de Erros"
              value={overview.errorsTotal}
              sub={`${overview.errorsDue} pendente(s) hoje`}
            />
            <MetricTile
              label="Consistência"
              value={`${overview.currentStreak}d`}
              sub={`Recorde ${overview.bestStreak}d · ${overview.dayOffsTotal} Day Off`}
            />
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <MetricTile
              label="Tarefas Concluídas"
              value={`${overview.tasksDone}/${overview.tasksTotal}`}
              sub={overview.tasksTotal > 0 ? `${Math.round((overview.tasksDone / overview.tasksTotal) * 100)}% execução` : 'Sem tarefas'}
            />
            <MetricTile label="Livros Cadastrados" value={overview.booksTotal} sub="Acompanhamento de leitura" />
            <MetricTile
              label="Ofensiva de Questões"
              value={`${overview.questionStreakCurrent}d`}
              sub={`${overview.questionStreakMonthTotal} questões no mês`}
            />
            <MetricTile label="Biblioteca" value={overview.libraryTotal} sub="PDFs, resumos, links e notas" />
          </div>

        </section>
      )}

      {/* ==================== 2. TEMPO ESTUDADO ==================== */}
      {showSection('study') && (
        <section className="rounded-[24px] liquid-glass p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Clock className="w-4 h-4 text-[var(--accent)]" />
              <h3 className="text-base font-display font-bold">2. Tempo Estudado, Matérias & Ritmo</h3>
            </div>
            <button
              type="button"
              onClick={() => navigate('/timer')}
              className="text-xs font-semibold text-[var(--accent)] hover:underline whitespace-nowrap"
            >
              Abrir Timer & Sessões →
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-5 gap-3">
            <MetricTile
              label="Total no Recorte"
              value={formatHM(study.totalSec)}
              sub={
                study.deltaPct !== null
                  ? `${study.deltaPct >= 0 ? '+' : ''}${study.deltaPct}% vs período ant.`
                  : `${study.sessionsCount} sessões`
              }
              accent
            />
            <MetricTile label="Média / Dia Ativo" value={formatHM(study.avgPerActiveDaySec)} sub={`${study.activeDays} de ${study.spanDays}d ativos`} />
            <MetricTile
              label="Duração Média / Sessão"
              value={formatHM(study.avgSessionSec)}
              sub={`Mediana ${formatHM(study.medianSessionSec)}`}
            />
            <MetricTile
              label="Sessão Mais Longa"
              value={formatHM(study.longestSessionSec)}
              sub={study.shortestSessionSec > 0 ? `Menor: ${formatHM(study.shortestSessionSec)}` : '—'}
            />
            <MetricTile
              label="Melhor Dia"
              value={study.bestDay ? formatHM(study.bestDay.total_sec) : '—'}
              sub={study.bestDay ? `${formatDateBR(study.bestDay.date)} · Pico: ${study.bestWeekday?.label ?? ''}` : 'Sem dados'}
            />
          </div>

          {/* Charts: Daily Evolution + 24h Circadian */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="rounded-xl bg-[var(--surface-2)]/35 p-4 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold">Horas por dia & Curva acumulada</span>
                <span className="text-[11px] text-[var(--text-tertiary)]">Últimos {study.dailySeries.length} dias</span>
              </div>
              <div className="h-56">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={study.dailySeries}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border-hairline)" vertical={false} />
                    <XAxis dataKey="label" tick={{ fill: 'var(--text-tertiary)', fontSize: 10 }} axisLine={false} tickLine={false} />
                    <YAxis yAxisId="left" tick={{ fill: 'var(--text-tertiary)', fontSize: 10 }} axisLine={false} tickLine={false} />
                    <YAxis yAxisId="right" orientation="right" tick={{ fill: 'var(--text-tertiary)', fontSize: 10 }} axisLine={false} tickLine={false} />
                    <Tooltip contentStyle={TOOLTIP_STYLE} />
                    <Bar yAxisId="left" dataKey="total_hours" name="Horas/dia" fill="var(--accent)" radius={[4, 4, 0, 0]} animationDuration={280} />
                    <Line yAxisId="right" type="monotone" dataKey="cumulative_hours" name="Acumulado (h)" stroke="#38BDF8" strokeWidth={2} dot={false} animationDuration={280} />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="rounded-xl bg-[var(--surface-2)]/35 p-4 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold">Padrão Circadiano (00h–23h)</span>
                <span className="text-[11px] text-[var(--text-tertiary)]">Minutos por hora do dia</span>
              </div>
              <div className="h-44">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={study.byHour}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border-hairline)" vertical={false} />
                    <XAxis dataKey="label" interval={2} tick={{ fill: 'var(--text-tertiary)', fontSize: 10 }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fill: 'var(--text-tertiary)', fontSize: 10 }} axisLine={false} tickLine={false} />
                    <Tooltip contentStyle={TOOLTIP_STYLE} />
                    <Bar dataKey="minutes" name="Minutos" fill="var(--accent)" radius={[4, 4, 0, 0]} animationDuration={280} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
                {study.byPeriod.map((p) => (
                  <div key={p.key} className="rounded-xl bg-[var(--surface-1)]/70 px-2.5 py-1.5 text-[11px]">
                    <div className="text-[var(--text-tertiary)] truncate">{p.label}</div>
                    <div className="font-mono-tabular font-semibold">{formatHM(p.minutes * 60)}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Area, Source, Weekday Breakdowns */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="rounded-xl bg-[var(--surface-2)]/35 p-4 space-y-2.5">
              <div className="text-xs font-semibold">Tempo por Área do Conhecimento</div>
              <div className="space-y-2">
                {study.byArea.map((a) => (
                  <div key={a.area} className="space-y-1 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-medium">{ENEM_AREA_LABELS[a.area]}</span>
                      <span className="font-mono-tabular text-[var(--text-secondary)]">
                        {formatHM(a.total_sec)} ({a.share_pct}%)
                      </span>
                    </div>
                    <div className="h-1.5 rounded-full bg-[var(--surface-3)] overflow-hidden">
                      <div className="h-full rounded-full bg-[var(--accent)]" style={{ width: `${Math.min(100, a.share_pct)}%` }} />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-xl bg-[var(--surface-2)]/35 p-4 space-y-2.5">
              <div className="text-xs font-semibold">Rendimento por Dia da Semana</div>
              <div className="space-y-2">
                {study.byWeekday.map((w) => {
                  const maxSec = Math.max(1, ...study.byWeekday.map((x) => x.total_sec));
                  const pct = Math.round((w.total_sec / maxSec) * 100);
                  return (
                    <div key={w.weekday} className="flex items-center gap-2 text-xs">
                      <span className="w-8 text-[var(--text-secondary)]">{w.label}</span>
                      <div className="flex-1 h-2 rounded-full bg-[var(--surface-3)] overflow-hidden">
                        <div className="h-full rounded-full bg-[var(--accent)]" style={{ width: `${pct}%` }} />
                      </div>
                      <span className="w-24 text-right font-mono-tabular text-[var(--text-secondary)]">
                        {formatHM(w.total_sec)} ({w.sessions_count})
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="rounded-xl bg-[var(--surface-2)]/35 p-4 space-y-2.5">
              <div className="text-xs font-semibold">Origem dos Registros & Meses</div>
              <div className="space-y-1.5">
                {study.bySource.length === 0 ? (
                  <div className="text-xs text-[var(--text-tertiary)]">Nenhuma sessão registrada.</div>
                ) : (
                  study.bySource.map((s) => (
                    <div key={s.source} className="flex items-center justify-between text-xs py-1 border-b border-[var(--border-hairline)]/40 last:border-0">
                      <span>{s.label}</span>
                      <span className="font-mono-tabular text-[var(--text-secondary)]">
                        {formatHM(s.total_sec)} · {s.sessions_count}x ({s.share_pct}%)
                      </span>
                    </div>
                  ))
                )}
              </div>
              {study.monthlySeries.length > 0 && (
                <div className="pt-2 border-t border-[var(--border-hairline)]/60 space-y-1">
                  <div className="text-[11px] font-semibold text-[var(--text-secondary)]">Histórico Mensal</div>
                  <div className="max-h-28 overflow-y-auto space-y-1 pr-1">
                    {study.monthlySeries.map((m) => (
                      <div key={m.monthKey} className="flex items-center justify-between text-[11px]">
                        <span className="font-mono-tabular">{m.label}</span>
                        <span className="font-mono-tabular text-[var(--text-secondary)]">
                          {formatHM(m.total_sec)} · {m.active_days}d ativos
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Complete Subject Table */}
          <div className="rounded-xl bg-[var(--surface-2)]/30 overflow-hidden">
            <div className="px-4 py-3 border-b border-[var(--border-hairline)] flex items-center justify-between">
              <span className="text-xs font-semibold">Detalhamento Completo por Matéria ({study.bySubject.length})</span>
              <span className="text-[11px] text-[var(--text-tertiary)]">Inclui matérias sem sessão recente para identificar lacunas</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-left text-[11px] text-[var(--text-tertiary)] border-b border-[var(--border-hairline)]/60">
                    <th className="py-2.5 px-4 font-medium">Matéria</th>
                    <th className="py-2.5 px-3 font-medium">Área</th>
                    <th className="py-2.5 px-3 font-medium text-right">Tempo Total</th>
                    <th className="py-2.5 px-3 font-medium">Participação</th>
                    <th className="py-2.5 px-3 font-medium text-right">Sessões</th>
                    <th className="py-2.5 px-3 font-medium text-right">Média/Sessão</th>
                    <th className="py-2.5 px-3 font-medium text-right">Meta Dia / Sem</th>
                    <th className="py-2.5 px-4 font-medium text-right">Último Estudo</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-hairline)]/40">
                  {study.bySubject.map((subj) => (
                    <tr key={subj.subject_id} className="hover:bg-[var(--surface-2)]/50">
                      <td className="py-2 px-4 font-medium">
                        <div className="flex items-center gap-2">
                          <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: subj.color }} />
                          <span>{subj.name}</span>
                        </div>
                      </td>
                      <td className="py-2 px-3 text-[var(--text-secondary)]">{ENEM_AREA_LABELS[subj.area]}</td>
                      <td className="py-2 px-3 text-right font-mono-tabular font-semibold">{formatHM(subj.total_sec)}</td>
                      <td className="py-2 px-3 w-36">
                        <div className="flex items-center gap-2">
                          <div className="flex-1 h-1.5 rounded-full bg-[var(--surface-3)] overflow-hidden">
                            <div className="h-full rounded-full" style={{ width: `${Math.min(100, subj.share_pct)}%`, backgroundColor: subj.color }} />
                          </div>
                          <span className="font-mono-tabular w-10 text-right text-[11px]">{subj.share_pct}%</span>
                        </div>
                      </td>
                      <td className="py-2 px-3 text-right font-mono-tabular">{subj.sessions_count}</td>
                      <td className="py-2 px-3 text-right font-mono-tabular text-[var(--text-secondary)]">
                        {subj.sessions_count > 0 ? formatHM(subj.avg_session_sec) : '—'}
                      </td>
                      <td className="py-2 px-3 text-right font-mono-tabular text-[var(--text-tertiary)]">
                        {subj.daily_goal_min ? `${subj.daily_goal_min}m` : 'Sem meta'} / {Math.round(subj.weekly_goal_min / 60)}h
                      </td>
                      <td className="py-2 px-4 text-right font-mono-tabular">
                        {subj.last_study_day ? (
                          <span className={subj.days_since_last !== null && subj.days_since_last >= 7 ? 'text-[var(--semantic-warning)] font-semibold' : 'text-[var(--text-secondary)]'}>
                            {formatDateBR(subj.last_study_day)} ({subj.days_since_last}d)
                          </span>
                        ) : (
                          <span className="text-[var(--text-tertiary)]">Nunca</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {data.questionBank && data.questionBank.total > 0 && (
            <div className="rounded-xl bg-[var(--surface-2)]/35 p-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold flex items-center gap-1.5">
                  <BookOpen className="w-3.5 h-3.5 text-[var(--accent)]" />
                  Banco de Questões · Análise por Dificuldade, Área e Tempo
                </span>
                <span className="font-mono-tabular text-xs text-[var(--text-secondary)]">
                  {data.questionBank.total} transcritas · {data.questionBank.answered} respondidas
                  {data.questionBank.accuracyPct !== null ? ` (${data.questionBank.accuracyPct}%)` : ''}
                  {typeof data.questionBank.conferidaCount === 'number' && data.questionBank.conferidaCount > 0
                    ? ` · ${data.questionBank.conferidaCount} conferidas`
                    : ''}
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs">
                <div className="rounded-xl bg-[var(--surface-1)]/70 p-2.5">
                  <div className="text-[10px] text-emerald-400">Fácil</div>
                  <div className="font-mono-tabular font-bold">
                    {data.questionBank.byDifficulty.facil.total} q.
                    {data.questionBank.byDifficulty.facil.accuracyPct !== null
                      ? ` · ${data.questionBank.byDifficulty.facil.accuracyPct}%`
                      : ''}
                  </div>
                  {data.questionBank.avgTimeByDifficulty?.facil !== null &&
                    data.questionBank.avgTimeByDifficulty?.facil !== undefined && (
                      <div className="text-[10px] text-[var(--text-tertiary)] font-mono-tabular mt-0.5">
                        Média {Math.round(data.questionBank.avgTimeByDifficulty.facil)}s/q
                      </div>
                    )}
                </div>
                <div className="rounded-xl bg-[var(--surface-1)]/70 p-2.5">
                  <div className="text-[10px] text-amber-400">Média</div>
                  <div className="font-mono-tabular font-bold">
                    {data.questionBank.byDifficulty.media.total} q.
                    {data.questionBank.byDifficulty.media.accuracyPct !== null
                      ? ` · ${data.questionBank.byDifficulty.media.accuracyPct}%`
                      : ''}
                  </div>
                  {data.questionBank.avgTimeByDifficulty?.media !== null &&
                    data.questionBank.avgTimeByDifficulty?.media !== undefined && (
                      <div className="text-[10px] text-[var(--text-tertiary)] font-mono-tabular mt-0.5">
                        Média {Math.round(data.questionBank.avgTimeByDifficulty.media)}s/q
                      </div>
                    )}
                </div>
                <div className="rounded-xl bg-[var(--surface-1)]/70 p-2.5">
                  <div className="text-[10px] text-red-400">Difícil</div>
                  <div className="font-mono-tabular font-bold">
                    {data.questionBank.byDifficulty.dificil.total} q.
                    {data.questionBank.byDifficulty.dificil.accuracyPct !== null
                      ? ` · ${data.questionBank.byDifficulty.dificil.accuracyPct}%`
                      : ''}
                  </div>
                  {data.questionBank.avgTimeByDifficulty?.dificil !== null &&
                    data.questionBank.avgTimeByDifficulty?.dificil !== undefined && (
                      <div className="text-[10px] text-[var(--text-tertiary)] font-mono-tabular mt-0.5">
                        Média {Math.round(data.questionBank.avgTimeByDifficulty.dificil)}s/q
                      </div>
                    )}
                </div>
                <div className="rounded-xl bg-[var(--surface-1)]/70 p-2.5">
                  <div className="text-[10px] text-[var(--text-tertiary)]">Erros de base</div>
                  <div className="font-mono-tabular font-bold text-red-400">
                    {data.questionBank.baseErrorsCount}
                  </div>
                </div>
                <div className="rounded-xl bg-[var(--surface-1)]/70 p-2.5">
                  <div className="text-[10px] text-[var(--text-tertiary)]">Acertos frágeis</div>
                  <div className="font-mono-tabular font-bold text-amber-400">
                    {data.questionBank.fragileHitsCount}
                  </div>
                </div>
              </div>

              {/* By Area & By Foreign Language */}
              {((data.questionBank.byArea && data.questionBank.byArea.length > 0) ||
                (data.questionBank.byLanguage &&
                  (data.questionBank.byLanguage.ingles.total > 0 ||
                    data.questionBank.byLanguage.espanhol.total > 0))) && (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 pt-2 border-t border-[var(--border-hairline)]/50">
                  {data.questionBank.byArea && data.questionBank.byArea.length > 0 && (
                    <div className="space-y-1.5">
                      <div className="text-[11px] font-medium text-[var(--text-secondary)]">
                        Desempenho por Área (Banco)
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 text-xs">
                        {data.questionBank.byArea.map((ar) => (
                          <div key={ar.area} className="rounded-lg bg-[var(--surface-1)]/60 p-2 font-mono-tabular">
                            <div className="text-[10px] text-[var(--text-tertiary)]">{ar.area}</div>
                            <div className="font-bold">
                              {ar.accuracyPct !== null ? `${ar.accuracyPct}%` : `${ar.total} q.`}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {data.questionBank.byLanguage &&
                    (data.questionBank.byLanguage.ingles.total > 0 ||
                      data.questionBank.byLanguage.espanhol.total > 0) && (
                      <div className="space-y-1.5">
                        <div className="text-[11px] font-medium text-[var(--text-secondary)]">
                          Língua Estrangeira (ENEM Q1–5)
                        </div>
                        <div className="grid grid-cols-2 gap-1.5 text-xs">
                          <div className="rounded-lg bg-[var(--surface-1)]/60 p-2 font-mono-tabular">
                            <div className="text-[10px] text-[var(--text-tertiary)]">Inglês</div>
                            <div className="font-bold">
                              {data.questionBank.byLanguage.ingles.total} q.
                              {data.questionBank.byLanguage.ingles.accuracyPct !== null
                                ? ` · ${data.questionBank.byLanguage.ingles.accuracyPct}%`
                                : ''}
                            </div>
                          </div>
                          <div className="rounded-lg bg-[var(--surface-1)]/60 p-2 font-mono-tabular">
                            <div className="text-[10px] text-[var(--text-tertiary)]">Espanhol</div>
                            <div className="font-bold">
                              {data.questionBank.byLanguage.espanhol.total} q.
                              {data.questionBank.byLanguage.espanhol.accuracyPct !== null
                                ? ` · ${data.questionBank.byLanguage.espanhol.accuracyPct}%`
                                : ''}
                            </div>
                          </div>
                        </div>
                      </div>
                    )}
                </div>
              )}

              {/* Hard Questions Evolution */}
              {data.questionBank.hardEvolution && data.questionBank.hardEvolution.length >= 2 && (
                <div className="pt-2 border-t border-[var(--border-hairline)]/50 space-y-1.5">
                  <div className="text-[11px] font-medium text-[var(--text-secondary)]">
                    Evolução em Questões Difíceis
                  </div>
                  <div className="h-32">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={data.questionBank.hardEvolution}>
                        <CartesianGrid stroke="var(--border-hairline)" strokeDasharray="3 3" />
                        <XAxis dataKey="label" tick={{ fontSize: 10, fill: 'var(--text-tertiary)' }} />
                        <YAxis domain={[0, 100]} tick={{ fontSize: 10, fill: 'var(--text-tertiary)' }} />
                        <Tooltip />
                        <Line
                          type="monotone"
                          dataKey="accuracyPct"
                          name="Acerto Difíceis (%)"
                          stroke="#EF4444"
                          strokeWidth={2}
                          dot={{ r: 3 }}
                        />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              )}

              {/* Top Topics & Top Weak Topics */}
              {((data.questionBank.byTopic && data.questionBank.byTopic.length > 0) ||
                data.questionBank.topWeakTopics.length > 0) && (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 pt-2 border-t border-[var(--border-hairline)]/50">
                  {data.questionBank.byTopic && data.questionBank.byTopic.length > 0 && (
                    <div className="space-y-1">
                      <div className="text-[11px] font-medium text-[var(--text-secondary)]">
                        Tópicos mais praticados no Banco
                      </div>
                      <div className="space-y-1 text-xs">
                        {data.questionBank.byTopic.slice(0, 4).map((tp) => (
                          <div
                            key={tp.syllabus_key}
                            className="flex items-center justify-between gap-2 bg-[var(--surface-1)]/60 rounded-lg px-2.5 py-1.5"
                          >
                            <span className="truncate">{tp.title}</span>
                            <span className="font-mono-tabular text-[11px] text-[var(--text-secondary)] shrink-0">
                              {tp.total} q.{tp.accuracyPct !== null ? ` · ${tp.accuracyPct}%` : ''}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {data.questionBank.topWeakTopics.length > 0 && (
                    <div className="space-y-1">
                      <div className="text-[11px] font-medium text-[var(--text-secondary)]">
                        Tópicos com mais erros no Banco
                      </div>
                      <div className="space-y-1 text-xs">
                        {data.questionBank.topWeakTopics.slice(0, 4).map((t) => (
                          <div key={t.syllabus_key} className="flex items-center justify-between gap-2 bg-[var(--surface-1)]/60 rounded-lg px-2.5 py-1.5">
                            <span className="truncate">{t.title}</span>
                            <span className="font-mono-tabular text-[11px] text-red-400 shrink-0">
                              {t.wrong} erro(s){t.easyWrong > 0 ? ` (${t.easyWrong} base)` : ''}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Active Base Errors */}
              {data.questionBank.activeBaseErrors && data.questionBank.activeBaseErrors.length > 0 && (
                <div className="pt-2 border-t border-[var(--border-hairline)]/50 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-medium text-red-400">
                      Erros de Base Ativos (Questões Fáceis Erradas)
                    </span>
                    <button
                      type="button"
                      onClick={() => navigate('/erros')}
                      className="text-[11px] font-semibold text-[var(--accent)] hover:underline"
                    >
                      Abrir Caderno de Erros →
                    </button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-xs">
                    {data.questionBank.activeBaseErrors.slice(0, 4).map((be) => (
                      <button
                        key={be.id}
                        type="button"
                        onClick={() => navigate('/erros')}
                        className="text-left flex items-center justify-between gap-2 bg-red-500/8 border border-red-500/20 hover:border-red-500/45 rounded-lg px-2.5 py-1.5 transition-colors"
                      >
                        <span className="truncate text-[var(--text-primary)]">
                          {be.question_number ? `Q.${be.question_number} · ` : ''}
                          {be.topic_title || be.statement.slice(0, 50)}
                        </span>
                        <span className="font-mono-tabular text-[10px] text-red-400 shrink-0">
                          {be.area || 'Base'}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

        </section>
      )}

      {/* ==================== 3. SIMULADOS & SESSÕES ==================== */}
      {showSection('customExams') && (
        <section className="rounded-[24px] liquid-glass p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ClipboardCheck className="w-4 h-4 text-[var(--accent)]" />
              <h3 className="text-base font-display font-bold">3. Simulados Autorais & Sessões</h3>
            </div>
            <button
              type="button"
              onClick={() => navigate('/simulados')}
              className="text-xs font-semibold text-[var(--accent)] hover:underline whitespace-nowrap"
            >
              Abrir Simulados →
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            <MetricTile
              label="Taxa Média Geral"
              value={customExams.avgPercent !== null ? `${customExams.avgPercent}%` : '—'}
              sub={`${customExams.totalCorrect}/${customExams.totalQuestions} válidas`}
              accent
            />
            <MetricTile
              label="Simulados"
              value={`${customExams.doneExams}/${customExams.totalExams}`}
              sub={`${customExams.sessionsCount} sessão(ões) · ${customExams.scheduledExams} agend.`}
            />
            <MetricTile
              label="Amplitude"
              value={customExams.bestPercent !== null ? `${customExams.bestPercent}%` : '—'}
              sub={customExams.worstPercent !== null ? `Menor: ${customExams.worstPercent}%` : 'Sem concluídos'}
            />
            <MetricTile
              label="Anuladas / Branco"
              value={`${customExams.totalAnnulled} / ${customExams.totalBlank}`}
              sub="Anuladas descontadas da base"
            />
            <MetricTile
              label="Impresso vs Digital"
              value={`${customExams.printedCount} / ${customExams.digitalCount}`}
              sub={`Imp: ${customExams.printedAvgPct ?? '—'}% · Dig: ${customExams.digitalAvgPct ?? '—'}%`}
            />
            <MetricTile
              label="Ritmo de Prova"
              value={customExams.avgMinPerQuestion !== null ? `${customExams.avgMinPerQuestion}m/q` : '—'}
              sub={customExams.totalDurationSec > 0 ? `Total ${formatHM(customExams.totalDurationSec)}` : 'Meta ENEM: 3,0m/q'}
            />
          </div>

          {/* Consolidated Areas Across Custom Sessions */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
            {customExams.areaTotals.map((a) => {
              const areaMeta = getExamBlockMeta(a.area);
              return (
                <div key={a.area} className="rounded-xl bg-[var(--surface-2)]/40 p-3.5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold truncate" style={{ color: areaMeta.color }}>
                      {areaMeta.short}
                    </span>
                    <span className="font-mono-tabular text-xs font-bold shrink-0">{a.percent !== null ? `${a.percent}%` : '—'}</span>
                  </div>
                  <div className="h-2 rounded-full bg-[var(--surface-3)] overflow-hidden">
                    <div
                      className="h-full rounded-full"
                      style={{ width: `${a.percent ?? 0}%`, backgroundColor: areaMeta.color }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-[var(--text-secondary)] font-mono-tabular">
                    <span>{a.correct}/{a.validQuestions} acertos</span>
                    <span>{a.avgTri ? `TRI ${a.avgTri}` : `${a.annulled} anul.`}</span>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Per-Session Detailed Cards */}
          <div className="space-y-4">
            <div className="text-xs font-semibold text-[var(--text-secondary)]">
              Desempenho Separado por Sessão ({customExams.sessions.length})
            </div>
            {customExams.sessions.length === 0 ? (
              <div className="rounded-xl bg-[var(--surface-2)]/30 p-5 text-xs text-[var(--text-tertiary)]">
                Nenhuma sessão de simulado criada ainda.
              </div>
            ) : (
              customExams.sessions.map((sess) => {
                const isOpen = expandedSessions[sess.id] ?? true;
                return (
                  <div key={sess.id} className="rounded-xl bg-[var(--surface-2)]/35 p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5">
                        <span className="w-3.5 h-3.5 rounded-full shrink-0" style={{ backgroundColor: sess.color }} />
                        <div>
                          <div className="text-sm font-display font-bold">{sess.name}</div>
                          <div className="text-[11px] text-[var(--text-secondary)]">
                            {sess.doneExams} concluído(s) · {sess.scheduledExams} agendado(s) · Impresso {sess.printedCount} / Digital {sess.digitalCount}
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-3 text-xs">
                        <div className="text-right">
                          <div className="text-[10px] text-[var(--text-tertiary)]">Acertos / Média</div>
                          <div className="font-mono-tabular font-bold text-[var(--accent)]">
                            {sess.totalCorrect}/{sess.totalQuestions} ({sess.avgPercent !== null ? `${sess.avgPercent}%` : '—'})
                          </div>
                        </div>
                        {sess.avgTri !== null && (
                          <div className="text-right">
                            <div className="text-[10px] text-[var(--text-tertiary)]">TRI Média</div>
                            <div className="font-mono-tabular font-semibold">{sess.avgTri}</div>
                          </div>
                        )}
                        {sess.bestPercent !== null && (
                          <div className="text-right">
                            <div className="text-[10px] text-[var(--text-tertiary)]">Melhor / Pior</div>
                            <div className="font-mono-tabular">
                              {sess.bestPercent}% / {sess.worstPercent ?? sess.bestPercent}%
                            </div>
                          </div>
                        )}
                        {sess.avgMinPerQuestion !== null && (
                          <div className="text-right">
                            <div className="text-[10px] text-[var(--text-tertiary)]">Ritmo</div>
                            <div className="font-mono-tabular">{sess.avgMinPerQuestion}m/q</div>
                          </div>
                        )}
                        <button
                          type="button"
                          onClick={() => setExpandedSessions((prev) => ({ ...prev, [sess.id]: !isOpen }))}
                          className="p-1.5 rounded-lg hover:bg-[var(--surface-3)]"
                          aria-label={`Alternar detalhes de ${sess.name}`}
                        >
                          {isOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>

                    {/* Area Breakdown inside this Session */}
                    {sess.areaBreakdown.length > 0 && (
                      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
                        {sess.areaBreakdown.map((ab) => {
                          const areaMeta = getExamBlockMeta(ab.area);
                          return (
                            <div key={ab.area} className="rounded-xl bg-[var(--surface-1)]/70 px-3 py-2 text-xs space-y-1">
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-semibold truncate" style={{ color: areaMeta.color }}>{areaMeta.short}</span>
                                <span className="font-mono-tabular font-bold shrink-0">{ab.percent !== null ? `${ab.percent}%` : '—'}</span>
                              </div>
                              <div className="text-[11px] text-[var(--text-secondary)] font-mono-tabular flex justify-between">
                                <span>{ab.correct}/{ab.questions}</span>
                                <span>{ab.avgTri ? `TRI ${ab.avgTri}` : ab.annulled > 0 ? `${ab.annulled} anul.` : ''}</span>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {/* Mini Evolution Chart inside Session */}
                    {isOpen && sess.evolution.length >= 2 && (
                      <div className="h-36 pt-1">
                        <ResponsiveContainer width="100%" height="100%">
                          <LineChart data={sess.evolution}>
                            <CartesianGrid strokeDasharray="3 3" stroke="var(--border-hairline)" vertical={false} />
                            <XAxis dataKey="name" tick={{ fill: 'var(--text-tertiary)', fontSize: 10 }} axisLine={false} tickLine={false} />
                            <YAxis domain={[0, 100]} tick={{ fill: 'var(--text-tertiary)', fontSize: 10 }} axisLine={false} tickLine={false} />
                            <Tooltip contentStyle={TOOLTIP_STYLE} />
                            <Line type="monotone" dataKey="percent" name="% Acertos" stroke={sess.color || 'var(--accent)'} strokeWidth={2.5} dot={{ r: 4 }} animationDuration={280} />
                          </LineChart>
                        </ResponsiveContainer>
                      </div>
                    )}

                    {/* Exams Table inside Session */}
                    {isOpen && sess.exams.length > 0 && (
                      <div className="overflow-x-auto rounded-xl bg-[var(--surface-1)]/35">
                        <table className="w-full text-xs">
                          <thead>
                            <tr className="text-left text-[11px] text-[var(--text-tertiary)] bg-[var(--surface-1)]/60 border-b border-[var(--border-hairline)]/60">
                              <th className="py-2 px-3 font-medium">Simulado</th>
                              <th className="py-2 px-2 font-medium">Data</th>
                              <th className="py-2 px-2 font-medium">Formato</th>
                              <th className="py-2 px-2 font-medium text-right">Acertos</th>
                              <th className="py-2 px-2 font-medium text-right">%</th>
                              <th className="py-2 px-2 font-medium text-right">TRI</th>
                              <th className="py-2 px-2 font-medium text-right">Redação</th>
                              <th className="py-2 px-2 font-medium text-right">Duração</th>
                              <th className="py-2 px-3 font-medium">Áreas</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[var(--border-hairline)]/40">
                            {sess.exams.map((ex) => (
                              <tr key={ex.id} className="hover:bg-[var(--surface-1)]/40">
                                <td className="py-2 px-3 font-medium">
                                  <button type="button" onClick={() => navigate(`/simulados/${ex.id}`)} className="hover:text-[var(--accent)] text-left">
                                    {ex.name}
                                  </button>
                                </td>
                                <td className="py-2 px-2 font-mono-tabular text-[var(--text-secondary)]">{formatDateBR(ex.date)}</td>
                                <td className="py-2 px-2 text-[var(--text-secondary)]">{ex.delivery_mode === 'printed' ? 'Impresso' : 'Digital'}</td>
                                <td className="py-2 px-2 text-right font-mono-tabular">
                                  {ex.status === 'done' ? `${ex.total_correct}/${ex.total_questions}` : 'Agendado'}
                                  {ex.total_annulled > 0 && <span className="text-[10px] text-[var(--text-tertiary)]"> (-{ex.total_annulled}a)</span>}
                                </td>
                                <td className="py-2 px-2 text-right font-mono-tabular font-semibold text-[var(--accent)]">
                                  {ex.percent !== null ? `${ex.percent}%` : '—'}
                                </td>
                                <td className="py-2 px-2 text-right font-mono-tabular">{ex.avg_tri !== null ? ex.avg_tri : '—'}</td>
                                <td className="py-2 px-2 text-right font-mono-tabular">{ex.essay_total !== null ? ex.essay_total : '—'}</td>
                                <td className="py-2 px-2 text-right font-mono-tabular text-[var(--text-secondary)]">
                                  {ex.duration_sec > 0 ? formatHM(ex.duration_sec) : '—'}
                                </td>
                                <td className="py-2 px-3 font-mono-tabular text-[11px] text-[var(--text-secondary)]">
                                  {ex.blocks.map((b) => `${b.area}:${b.correct}/${b.questions}`).join(' · ')}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>

        </section>
      )}

      {/* ==================== 4. ENEM — PROVAS ANTERIORES ==================== */}
      {showSection('enemPast') && (
        <section className="rounded-[24px] liquid-glass p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <GraduationCap className="w-4 h-4 text-[var(--accent)]" />
              <h3 className="text-base font-display font-bold">4. ENEM — Provas Anteriores</h3>
            </div>
            <button
              type="button"
              onClick={() => navigate('/enem')}
              className="text-xs font-semibold text-[var(--accent)] hover:underline whitespace-nowrap"
            >
              Abrir Provas Anteriores →
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            <MetricTile
              label="Edições Feitas"
              value={`${enemPast.completedYears}/${enemPast.yearsTotal}`}
              sub={`${enemPast.partialYears} parcial(is) · ${enemPast.notDoneYears} pendente(s)`}
            />
            <MetricTile
              label="Média s/ Redação"
              value={enemPast.avgWithoutEssay !== null ? enemPast.avgWithoutEssay.toFixed(1) : '—'}
              sub={enemPast.bestWithoutEssay !== null ? `Recorde: ${enemPast.bestWithoutEssay.toFixed(1)}` : 'Sem TRI'}
            />
            <MetricTile
              label="Média c/ Redação"
              value={enemPast.avgWithEssay !== null ? enemPast.avgWithEssay.toFixed(1) : '—'}
              sub={enemPast.bestWithEssay !== null ? `Recorde: ${enemPast.bestWithEssay.toFixed(1)}` : 'Sem redação'}
              accent
            />
            <MetricTile
              label="Acertos Totais"
              value={enemPast.avgAccuracyPercent !== null ? `${enemPast.avgAccuracyPercent}%` : '—'}
              sub={`${enemPast.totalCorrect}/${enemPast.totalQuestions} (${enemPast.totalAnnulled} anul.)`}
            />
            <MetricTile
              label="Impresso vs Digital"
              value={`${enemPast.printedCount} / ${enemPast.digitalCount}`}
              sub="Dias registrados"
            />
            <MetricTile
              label="Ritmo Médio"
              value={enemPast.avgMinPerQuestion !== null ? `${enemPast.avgMinPerQuestion}m/q` : '—'}
              sub={enemPast.totalDurationSec > 0 ? formatHM(enemPast.totalDurationSec) : 'Tempo total'}
            />
          </div>

          {/* Dia 1 vs Dia 2 & 4 Areas ENEM */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="rounded-xl bg-[var(--surface-2)]/35 p-4 space-y-3">
              <div className="text-xs font-semibold">Dia 1 vs Dia 2 & Cores de Caderno</div>
              <div className="grid grid-cols-2 gap-2.5 text-xs">
                <div className="rounded-xl bg-[var(--surface-1)]/70 p-3 space-y-1">
                  <div className="text-[11px] text-[var(--text-tertiary)]">Dia 1 (LC + CH + Red)</div>
                  <div className="font-mono-tabular font-bold text-sm">
                    {enemPast.dayComparison.day1.percent !== null ? `${enemPast.dayComparison.day1.percent}%` : '—'}
                  </div>
                  <div className="text-[11px] text-[var(--text-secondary)] font-mono-tabular">
                    {enemPast.dayComparison.day1.correct}/{enemPast.dayComparison.day1.questions} · {enemPast.dayComparison.day1.count}x
                  </div>
                </div>
                <div className="rounded-xl bg-[var(--surface-1)]/70 p-3 space-y-1">
                  <div className="text-[11px] text-[var(--text-tertiary)]">Dia 2 (CN + MT)</div>
                  <div className="font-mono-tabular font-bold text-sm">
                    {enemPast.dayComparison.day2.percent !== null ? `${enemPast.dayComparison.day2.percent}%` : '—'}
                  </div>
                  <div className="text-[11px] text-[var(--text-secondary)] font-mono-tabular">
                    {enemPast.dayComparison.day2.correct}/{enemPast.dayComparison.day2.questions} · {enemPast.dayComparison.day2.count}x
                  </div>
                </div>
              </div>

              {enemPast.byBookletColor.length > 0 && (
                <div className="space-y-1.5 pt-1 border-t border-[var(--border-hairline)]/60">
                  <div className="text-[11px] font-semibold text-[var(--text-secondary)]">Por Cor do Caderno</div>
                  <div className="flex flex-wrap gap-x-4 gap-y-1.5">
                    {enemPast.byBookletColor.map((bc) => {
                      const hex = ENEM_BOOKLET_COLORS.find((c) => c.name === bc.color)?.hex ?? '#888';
                      return (
                        <span key={bc.color} className="inline-flex items-center gap-1.5 text-[11px]">
                          <span className="w-2.5 h-2.5 rounded-full border border-black/20" style={{ backgroundColor: hex }} />
                          <span>{bc.color}</span>
                          <span className="font-mono-tabular text-[var(--text-secondary)]">
                            {bc.count}x · {bc.percent !== null ? `${bc.percent}%` : '—'}
                          </span>
                        </span>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            <div className="lg:col-span-2 rounded-xl bg-[var(--surface-2)]/35 p-4 space-y-3">
              <div className="text-xs font-semibold">Desempenho Consolidado nas 4 Áreas (ENEM Antigo)</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {enemPast.byArea.map((a) => {
                  const areaMeta = getExamBlockMeta(a.area);
                  return (
                    <div key={a.area} className="rounded-xl bg-[var(--surface-1)]/70 p-3 space-y-1.5 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold" style={{ color: areaMeta.color }}>
                          {areaMeta.name}
                        </span>
                        <span className="font-mono-tabular font-bold">{a.percent !== null ? `${a.percent}%` : '—'}</span>
                      </div>
                      <div className="h-1.5 rounded-full bg-[var(--surface-3)] overflow-hidden">
                        <div className="h-full rounded-full" style={{ width: `${a.percent ?? 0}%`, backgroundColor: areaMeta.color }} />
                      </div>
                      <div className="flex items-center justify-between text-[11px] text-[var(--text-secondary)] font-mono-tabular">
                        <span>{a.correct}/{a.validQuestions} ({a.examsCount} provas)</span>
                        <span>
                          TRI méd: {a.avgTri ?? '—'} {a.bestTri ? `· máx ${a.bestTri}` : ''}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Complete Table of All ENEM Years */}
          <div className="rounded-xl bg-[var(--surface-2)]/30 overflow-hidden">
            <div className="px-4 py-3 border-b border-[var(--border-hairline)] flex items-center justify-between">
              <span className="text-xs font-semibold">Todas as Edições do ENEM ({enemPast.years.length})</span>
              <span className="text-[11px] text-[var(--text-tertiary)]">Clique no ano para abrir o detalhamento dos dias e gabarito</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-left text-[11px] text-[var(--text-tertiary)] border-b border-[var(--border-hairline)]/60">
                    <th className="py-2.5 px-4 font-medium">Edição</th>
                    <th className="py-2.5 px-2 font-medium">Status</th>
                    <th className="py-2.5 px-3 font-medium">Acertos & Nível</th>
                    <th className="py-2.5 px-2 font-medium text-right">D1</th>
                    <th className="py-2.5 px-2 font-medium text-right">D2</th>
                    <th className="py-2.5 px-2 font-medium text-right">LC</th>
                    <th className="py-2.5 px-2 font-medium text-right">CH</th>
                    <th className="py-2.5 px-2 font-medium text-right">CN</th>
                    <th className="py-2.5 px-2 font-medium text-right">MT</th>
                    <th className="py-2.5 px-2 font-medium text-right">Red</th>
                    <th className="py-2.5 px-2 font-medium text-right">Méd s/ Red</th>
                    <th className="py-2.5 px-4 font-medium text-right">Méd c/ Red</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-hairline)]/40">
                  {enemPast.years.map((y) => {
                    const barColor =
                      y.level_tone === 'success'
                        ? 'bg-[var(--semantic-success)]'
                        : y.level_tone === 'accent'
                          ? 'bg-[var(--accent)]'
                          : y.level_tone === 'warning'
                            ? 'bg-[var(--semantic-warning)]'
                            : y.level_tone === 'error'
                              ? 'bg-[var(--semantic-error)]'
                              : 'bg-[var(--text-tertiary)]/30';
                    return (
                      <tr key={y.year} className="hover:bg-[var(--surface-2)]/50">
                        <td className="py-2 px-4 font-semibold">
                          <button type="button" onClick={() => navigate('/enem')} className="inline-flex items-center gap-2 hover:text-[var(--accent)]">
                            <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: y.color }} />
                            <span>ENEM {y.year}</span>
                          </button>
                        </td>
                        <td className="py-2 px-2">
                          <span
                            className={`text-[11px] font-medium ${
                              y.status === 'complete'
                                ? 'text-[var(--semantic-success)]'
                                : y.status === 'partial'
                                  ? 'text-[var(--semantic-warning)]'
                                  : 'text-[var(--text-tertiary)]'
                            }`}
                          >
                            {y.status === 'complete' ? 'Completa' : y.status === 'partial' ? 'Parcial' : 'Pendente'}
                          </span>
                        </td>
                        <td className="py-2 px-3 min-w-[170px]">
                          <div className="space-y-1">
                            <div className="flex items-center justify-between text-[11px]">
                              <span className="font-mono-tabular">
                                {y.accuracy_percent !== null ? `${y.total_correct}/${y.total_questions} (${y.accuracy_percent}%)` : '—'}
                              </span>
                              <span className="text-[10px] text-[var(--text-secondary)]">{y.level_label}</span>
                            </div>
                            <div className="h-1.5 rounded-full bg-[var(--surface-3)] overflow-hidden">
                              <div className={`h-full rounded-full ${barColor}`} style={{ width: `${y.accuracy_percent ?? 0}%` }} />
                            </div>
                          </div>
                        </td>
                        <td className="py-2 px-2 text-right font-mono-tabular text-[var(--text-secondary)]">
                          {y.day1_correct}/{y.day1_questions}
                        </td>
                        <td className="py-2 px-2 text-right font-mono-tabular text-[var(--text-secondary)]">
                          {y.day2_correct}/{y.day2_questions}
                        </td>
                        {(['LC', 'CH', 'CN', 'MT'] as ExamArea[]).map((area) => {
                          const h = y.area_hits[area];
                          const tri = y.tri_by_area[area];
                          return (
                            <td key={area} className="py-2 px-2 text-right font-mono-tabular text-[11px]">
                              {h ? (
                                <div>
                                  <span className="font-semibold">{h.correct}/{h.questions}</span>
                                  {tri ? <div className="text-[10px] text-[var(--text-tertiary)]">{tri}</div> : null}
                                </div>
                              ) : (
                                <span className="text-[var(--text-tertiary)]">—</span>
                              )}
                            </td>
                          );
                        })}
                        <td className="py-2 px-2 text-right font-mono-tabular">{y.essay_total ?? '—'}</td>
                        <td className="py-2 px-2 text-right font-mono-tabular">{y.media_sem_redacao !== null ? y.media_sem_redacao.toFixed(1) : '—'}</td>
                        <td className="py-2 px-4 text-right font-mono-tabular font-bold text-[var(--accent)]">
                          {y.media_com_redacao !== null ? y.media_com_redacao.toFixed(1) : '—'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

        </section>
      )}

      {/* ==================== 4B. ENEM × UNIRV × UFG (COMPARATIVO DE VESTIBULARES) ==================== */}
      {showSection('vestibulares') && vestibularComparison && (
        <section className="rounded-[24px] liquid-glass p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <GraduationCap className="w-4 h-4 text-[var(--accent)]" />
              <h3 className="text-base font-display font-bold">4B. ENEM × UniRV × UFG × FUVEST — Comparativo de Vestibulares</h3>
            </div>
            <button
              type="button"
              onClick={() => navigate('/enem')}
              className="text-xs font-semibold text-[var(--accent)] hover:underline whitespace-nowrap"
            >
              Abrir Provas & Vestibulares →
            </button>
          </div>

          {/* 4 Board Comparison Cards */}
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
            {vestibularComparison.map((b) => (
              <div key={b.board} className="rounded-2xl bg-[var(--surface-2)]/40 p-4 space-y-3 border border-[var(--border-hairline)]/60">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="w-3 h-3 rounded-full" style={{ backgroundColor: b.color }} />
                    <span className="text-sm font-display font-bold">{b.name}</span>
                  </div>
                  <BoardBadge board={b.board} />
                </div>

                <div className="grid grid-cols-2 gap-2.5 text-xs">
                  <div className="rounded-xl bg-[var(--surface-1)]/70 p-2.5 space-y-0.5">
                    <div className="text-[10px] text-[var(--text-tertiary)]">Objetiva ({b.objectiveQuestionsPerExam}q)</div>
                    <div className="text-lg font-mono-tabular font-bold" style={{ color: b.color }}>
                      {b.avgPercent !== null ? `${b.avgPercent}%` : '—'}
                    </div>
                    <div className="text-[10px] text-[var(--text-secondary)] font-mono-tabular">
                      {b.totalCorrect}/{b.totalQuestions} · {b.examsCount} prova(s)
                    </div>
                  </div>
                  <div className="rounded-xl bg-[var(--surface-1)]/70 p-2.5 space-y-0.5">
                    <div className="text-[10px] text-[var(--text-tertiary)]">Redação (/{b.essayMax})</div>
                    <div className="text-lg font-mono-tabular font-bold">
                      {b.essayAvgNative !== null ? formatEssayScore(b.essayAvgNative, b.essayMax, b.board) : '—'}
                    </div>
                    <div className="text-[10px] text-[var(--text-secondary)] font-mono-tabular">
                      {b.essayAvgPercent !== null ? `${b.essayAvgPercent}% norm.` : `${b.essaysCount} red.`}
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between text-[11px] text-[var(--text-secondary)] font-mono-tabular pt-1 border-t border-[var(--border-hairline)]/40">
                  <span>Melhor obj.: {b.bestPercent !== null ? `${b.bestPercent}%` : '—'}</span>
                  <span>Ritmo: {b.avgMinPerQuestion !== null ? `${b.avgMinPerQuestion} m/q` : '—'}</span>
                </div>
              </div>
            ))}
          </div>

          {/* Comparative Bar Chart (Normalized %) */}
          <div className="rounded-xl bg-[var(--surface-2)]/35 p-4 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold">Aproveitamento Normalizado entre Bancas (%)</span>
              <span className="text-[11px] text-[var(--text-tertiary)]">Objetiva (%) vs Redação (%)</span>
            </div>
            <div className="h-52">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={vestibularComparison.map((b) => ({
                    banca: b.short,
                    objetiva: b.avgPercent ?? 0,
                    redacao: b.essayAvgPercent ?? 0,
                  }))}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border-hairline)" vertical={false} />
                  <XAxis dataKey="banca" tick={{ fill: 'var(--text-tertiary)', fontSize: 11 }} axisLine={false} tickLine={false} />
                  <YAxis domain={[0, 100]} unit="%" tick={{ fill: 'var(--text-tertiary)', fontSize: 10 }} axisLine={false} tickLine={false} />
                  <Tooltip contentStyle={TOOLTIP_STYLE} />
                  <Bar dataKey="objetiva" name="Objetiva (%)" fill="var(--accent)" radius={[6, 6, 0, 0]} animationDuration={280} />
                  <Bar dataKey="redacao" name="Redação (%)" fill="#0EA5E9" radius={[6, 6, 0, 0]} animationDuration={280} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* UniRV & UFG Detailed Breakdowns */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* UniRV Medicina */}
            {unirvPast && (
              <div className="rounded-xl bg-[var(--surface-2)]/35 p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold">UniRV — Medicina (9 Disciplinas)</span>
                    <BoardBadge board="UNIRV" />
                  </div>
                  <span className="font-mono-tabular text-xs font-bold text-[#10B981]">
                    {unirvPast.avgAccuracyPercent !== null ? `${unirvPast.avgAccuracyPercent}%` : '—'}
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                  <div className="rounded-xl bg-[var(--surface-1)]/70 p-2.5">
                    <div className="text-[10px] text-[var(--text-tertiary)]">Edições</div>
                    <div className="font-mono-tabular font-bold">{unirvPast.completedEditions}/{unirvPast.editionsTotal}</div>
                  </div>
                  <div className="rounded-xl bg-[var(--surface-1)]/70 p-2.5">
                    <div className="text-[10px] text-[var(--text-tertiary)]">Parciais</div>
                    <div className="font-mono-tabular font-bold">{unirvPast.partialEditions}</div>
                  </div>
                  <div className="rounded-xl bg-[var(--surface-1)]/70 p-2.5">
                    <div className="text-[10px] text-[var(--text-tertiary)]">Média Obj.</div>
                    <div className="font-mono-tabular font-bold">{unirvPast.avgAccuracyPercent !== null ? `${unirvPast.avgAccuracyPercent}%` : '—'}</div>
                  </div>
                  <div className="rounded-xl bg-[var(--surface-1)]/70 p-2.5">
                    <div className="text-[10px] text-[var(--text-tertiary)]">Ritmo Médio</div>
                    <div className="font-mono-tabular font-bold">
                      {unirvPast.avgMinPerQuestion !== null && unirvPast.avgMinPerQuestion !== undefined ? `${unirvPast.avgMinPerQuestion}m/q` : '—'}
                    </div>
                  </div>
                </div>

                {unirvPast.byModel && (
                  <div className="grid grid-cols-2 gap-2 text-[11px]">
                    <div className="rounded-xl bg-[var(--surface-1)]/60 p-2.5 flex items-center justify-between gap-2">
                      <div>
                        <div className="text-[10px] text-[var(--text-tertiary)]">Múltipla escolha (50q)</div>
                        <div className="font-mono-tabular font-semibold">{unirvPast.byModel.multiple_choice.count} prova(s)</div>
                      </div>
                      <span className="font-mono-tabular font-bold text-[var(--accent)]">
                        {unirvPast.byModel.multiple_choice.percent !== null ? `${unirvPast.byModel.multiple_choice.percent}%` : '—'}
                      </span>
                    </div>
                    <div className="rounded-xl bg-[var(--surface-1)]/60 p-2.5 flex items-center justify-between gap-2">
                      <div>
                        <div className="text-[10px] text-[var(--text-tertiary)]">V/F (18q × 4 = 72 itens)</div>
                        <div className="font-mono-tabular font-semibold">{unirvPast.byModel.true_false.count} prova(s)</div>
                      </div>
                      <span className="font-mono-tabular font-bold text-[#10B981]">
                        {unirvPast.byModel.true_false.percent !== null ? `${unirvPast.byModel.true_false.percent}%` : '—'}
                      </span>
                    </div>
                  </div>
                )}

                <div className="space-y-1.5">
                  {unirvPast.byDiscipline.map((d) => (
                    <div key={d.area} className="space-y-1 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="font-medium truncate">{d.name}</span>
                        <span className="font-mono-tabular text-[11px] text-[var(--text-secondary)]">
                          {d.validQuestions > 0 ? `${d.correct}/${d.validQuestions} (${d.percent ?? 0}%)` : '—'}
                        </span>
                      </div>
                      <div className="h-1.5 rounded-full bg-[var(--surface-3)] overflow-hidden">
                        <div className="h-full rounded-full" style={{ width: `${d.percent ?? 0}%`, backgroundColor: d.color }} />
                      </div>
                    </div>
                  ))}
                </div>

                {(unirvPast.byDeliveryMode || (unirvPast.byForeignLanguage && unirvPast.byForeignLanguage.length > 0)) && (
                  <div className="pt-2 border-t border-[var(--border-hairline)]/40 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-[var(--text-secondary)]">
                    {unirvPast.byDeliveryMode && (
                      <span>
                        Imp: {unirvPast.byDeliveryMode.printed.count} ({unirvPast.byDeliveryMode.printed.percent ?? '—'}%) · Dig:{' '}
                        {unirvPast.byDeliveryMode.digital.count} ({unirvPast.byDeliveryMode.digital.percent ?? '—'}%)
                      </span>
                    )}
                    {unirvPast.byForeignLanguage?.map((fl) => (
                      <span key={fl.language} className="font-mono-tabular">
                        {fl.language}: {fl.count}× ({fl.percent ?? '—'}%)
                      </span>
                    ))}
                  </div>
                )}

                {unirvPast.essayCorrelation && unirvPast.essayCorrelation.length > 0 && (
                  <div className="pt-2 border-t border-[var(--border-hairline)]/40 space-y-1">
                    <div className="text-[10px] uppercase tracking-wide text-[var(--text-tertiary)] font-semibold">
                      Correlação Objetiva × Redação (/8)
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {unirvPast.essayCorrelation.map((c, idx) => (
                        <div key={idx} className="rounded-lg bg-[var(--surface-1)]/60 px-2.5 py-1 text-[11px] font-mono-tabular">
                          {c.edition}: <strong className="text-[#10B981]">{c.objPercent}%</strong> × <strong>{formatEssayScore(c.essayScore, 8, 'UNIRV')}</strong>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {unirvPast.editions.length > 0 && (
                  <div className="pt-2 border-t border-[var(--border-hairline)]/50 space-y-1 text-xs">
                    {unirvPast.editions.map((ed) => (
                      <div key={ed.edition} className="flex items-center justify-between py-1 gap-2">
                        <button type="button" onClick={() => navigate(`/enem?board=unirv&edition=${encodeURIComponent(ed.edition)}`)} className="font-medium hover:text-[var(--accent)] text-left truncate">
                          UniRV {ed.edition}{' '}
                          <span className="text-[10px] text-[var(--text-tertiary)]">
                            ({ed.unirv_model === 'true_false' ? 'V/F 72 itens' : '50q'})
                          </span>
                        </button>
                        <span className="font-mono-tabular text-[11px] text-[var(--text-secondary)] shrink-0">
                          {ed.accuracy_percent !== null ? `${ed.total_correct}/${ed.total_questions} (${ed.accuracy_percent}%)` : 'Não feita'}
                          {ed.essay_total !== null ? ` · Red: ${formatEssayScore(ed.essay_total, 8, 'UNIRV')}` : ''}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* UFG Verbena */}
            {ufgPast && (
              <div className="rounded-xl bg-[var(--surface-2)]/35 p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold">UFG — Verbena (Matutino 24q + Vespertino 72q)</span>
                    <BoardBadge board="UFG" />
                  </div>
                  <span className="font-mono-tabular text-xs font-bold text-[#0EA5E9]">
                    {ufgPast.avgAccuracyPercent !== null ? `${ufgPast.avgAccuracyPercent}%` : '—'}
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                  <div className="rounded-xl bg-[var(--surface-1)]/70 p-2.5">
                    <div className="text-[10px] text-[var(--text-tertiary)]">Edições</div>
                    <div className="font-mono-tabular font-bold">{ufgPast.completedEditions}/{ufgPast.editionsTotal}</div>
                  </div>
                  <div className="rounded-xl bg-[var(--surface-1)]/70 p-2.5">
                    <div className="text-[10px] text-[var(--text-tertiary)]">Matutino</div>
                    <div className="font-mono-tabular font-bold">{ufgPast.matutinoAvgPct !== null ? `${ufgPast.matutinoAvgPct}%` : '—'}</div>
                  </div>
                  <div className="rounded-xl bg-[var(--surface-1)]/70 p-2.5">
                    <div className="text-[10px] text-[var(--text-tertiary)]">Vespertino</div>
                    <div className="font-mono-tabular font-bold">{ufgPast.vespertinoAvgPct !== null ? `${ufgPast.vespertinoAvgPct}%` : '—'}</div>
                  </div>
                  <div className="rounded-xl bg-[var(--surface-1)]/70 p-2.5">
                    <div className="text-[10px] text-[var(--text-tertiary)]">Ritmo Médio</div>
                    <div className="font-mono-tabular font-bold">
                      {ufgPast.avgMinPerQuestion !== null && ufgPast.avgMinPerQuestion !== undefined ? `${ufgPast.avgMinPerQuestion}m/q` : '—'}
                    </div>
                  </div>
                </div>

                <div className="space-y-2">
                  {ufgPast.byArea.map((a) => (
                    <div key={a.area} className="space-y-1 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium truncate">
                          {a.name}{' '}
                          <span className="text-[10px] text-[var(--text-tertiary)]">
                            ({a.shift === 'matutino' ? 'Matutino' : 'Vespertino'})
                          </span>
                        </span>
                        <span className="font-mono-tabular text-[11px] text-[var(--text-secondary)] shrink-0">
                          {a.validQuestions > 0 ? `${a.correct}/${a.validQuestions} (${a.percent ?? 0}%)` : '—'}
                        </span>
                      </div>
                      <div className="h-1.5 rounded-full bg-[var(--surface-3)] overflow-hidden">
                        <div className="h-full rounded-full" style={{ width: `${a.percent ?? 0}%`, backgroundColor: a.color }} />
                      </div>
                    </div>
                  ))}
                </div>

                {(ufgPast.byDeliveryMode || (ufgPast.byBookletColor && ufgPast.byBookletColor.length > 0) || (ufgPast.byForeignLanguage && ufgPast.byForeignLanguage.length > 0)) && (
                  <div className="pt-2 border-t border-[var(--border-hairline)]/40 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-[var(--text-secondary)]">
                    {ufgPast.byDeliveryMode && (
                      <span>
                        Imp: {ufgPast.byDeliveryMode.printed.count} ({ufgPast.byDeliveryMode.printed.percent ?? '—'}%) · Dig:{' '}
                        {ufgPast.byDeliveryMode.digital.count} ({ufgPast.byDeliveryMode.digital.percent ?? '—'}%)
                      </span>
                    )}
                    {ufgPast.byBookletColor?.map((bc) => (
                      <span key={bc.booklet} className="font-mono-tabular">
                        {bc.booklet}: {bc.count}× ({bc.percent ?? '—'}%)
                      </span>
                    ))}
                    {ufgPast.byForeignLanguage?.map((fl) => (
                      <span key={fl.language} className="font-mono-tabular">
                        {fl.language}: {fl.count}× ({fl.percent ?? '—'}%)
                      </span>
                    ))}
                  </div>
                )}

                {ufgPast.editions.length > 0 && (
                  <div className="pt-2 border-t border-[var(--border-hairline)]/50 space-y-1 text-xs">
                    {ufgPast.editions.map((ed) => (
                      <div key={ed.edition} className="flex items-center justify-between py-1 gap-2">
                        <button type="button" onClick={() => navigate(`/enem?board=ufg&edition=${encodeURIComponent(ed.edition)}`)} className="font-medium hover:text-[var(--accent)] text-left truncate">
                          UFG {ed.edition}
                          {ed.booklet_color ? <span className="text-[10px] text-[var(--text-tertiary)]"> · {ed.booklet_color}</span> : null}
                        </button>
                        <span className="font-mono-tabular text-[11px] text-[var(--text-secondary)] shrink-0">
                          {ed.accuracy_percent !== null ? `${ed.total_correct}/${ed.total_questions} (${ed.accuracy_percent}%)` : 'Não feita'}
                          {ed.essay_total !== null ? ` · Red: ${formatEssayScore(ed.essay_total, 24, 'UFG')}` : ''}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* FUVEST Detailed Breakdown + Final Score Calculator */}
          {fuvestPast && (
            <div className="space-y-4">
              <div className="rounded-xl bg-[var(--surface-2)]/35 p-4 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold">FUVEST — USP (1ª Fase + 2ª Fase Discursiva & Redação)</span>
                    <BoardBadge board="FUVEST" />
                  </div>
                  <div className="flex items-center gap-3 text-xs font-mono-tabular">
                    {fuvestPast.eliminationsCount > 0 && (
                      <span className="text-[var(--semantic-error)] font-semibold">
                        {fuvestPast.eliminationsCount} edição(ões) com eliminação
                      </span>
                    )}
                    <span className="font-bold text-[#F59E0B]">
                      {fuvestPast.bestFinalScore1000 !== null ? `Recorde NF: ${fuvestPast.bestFinalScore1000.toFixed(2)} / 1000` : 'Sem NF completa'}
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 text-xs">
                  <div className="rounded-xl bg-[var(--surface-1)]/70 p-2.5">
                    <div className="text-[10px] text-[var(--text-tertiary)]">Edições</div>
                    <div className="font-mono-tabular font-bold">{fuvestPast.completedEditions}/{fuvestPast.editionsTotal}</div>
                  </div>
                  <div className="rounded-xl bg-[var(--surface-1)]/70 p-2.5">
                    <div className="text-[10px] text-[var(--text-tertiary)]">Média 1ª Fase</div>
                    <div className="font-mono-tabular font-bold text-[#F59E0B]">
                      {fuvestPast.avgF1Percent !== null ? `${fuvestPast.avgF1Percent}%` : '—'}
                    </div>
                  </div>
                  <div className="rounded-xl bg-[var(--surface-1)]/70 p-2.5">
                    <div className="text-[10px] text-[var(--text-tertiary)]">Média D1 (/100)</div>
                    <div className="font-mono-tabular font-bold">
                      {fuvestPast.avgD1Total100 !== null ? fuvestPast.avgD1Total100.toFixed(1) : '—'}
                    </div>
                  </div>
                  <div className="rounded-xl bg-[var(--surface-1)]/70 p-2.5">
                    <div className="text-[10px] text-[var(--text-tertiary)]">Média D2 (/100)</div>
                    <div className="font-mono-tabular font-bold">
                      {fuvestPast.avgD2Total100 !== null ? fuvestPast.avgD2Total100.toFixed(1) : '—'}
                    </div>
                  </div>
                  <div className="rounded-xl bg-[var(--surface-1)]/70 p-2.5">
                    <div className="text-[10px] text-[var(--text-tertiary)]">Média NF (/1000)</div>
                    <div className="font-mono-tabular font-bold">
                      {fuvestPast.avgFinalScore1000 !== null ? fuvestPast.avgFinalScore1000.toFixed(2) : '—'}
                    </div>
                  </div>
                  <div className="rounded-xl bg-[var(--surface-1)]/70 p-2.5">
                    <div className="text-[10px] text-[var(--text-tertiary)]">Ritmo Médio</div>
                    <div className="font-mono-tabular font-bold">
                      {fuvestPast.avgMinPerQuestion !== null ? `${fuvestPast.avgMinPerQuestion}m/q` : '—'}
                    </div>
                  </div>
                </div>

                {(fuvestPast.f1History.length > 0 || fuvestPast.finalScoreHistory.length > 0) && (
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    <div className="rounded-xl bg-[var(--surface-1)]/60 p-3 space-y-2">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold">Evolução 1ª Fase (%)</span>
                        <span className="text-[10px] text-[var(--text-tertiary)]">Corte mínimo eliminação: 30%</span>
                      </div>
                      <div className="h-44">
                        <ResponsiveContainer width="100%" height="100%">
                          <LineChart data={fuvestPast.f1History}>
                            <CartesianGrid strokeDasharray="3 3" stroke="var(--border-hairline)" vertical={false} />
                            <XAxis dataKey="name" tick={{ fill: 'var(--text-tertiary)', fontSize: 10 }} axisLine={false} tickLine={false} />
                            <YAxis domain={[0, 100]} unit="%" tick={{ fill: 'var(--text-tertiary)', fontSize: 10 }} axisLine={false} tickLine={false} />
                            <Tooltip contentStyle={TOOLTIP_STYLE} />
                            <Line type="monotone" dataKey="percent" name="1ª Fase (%)" stroke="#F59E0B" strokeWidth={2.5} dot={{ r: 3.5 }} />
                          </LineChart>
                        </ResponsiveContainer>
                      </div>
                    </div>

                    <div className="rounded-xl bg-[var(--surface-1)]/60 p-3 space-y-2">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold">Nota Final Estimada (0–1000)</span>
                        <span className="text-[10px] text-[var(--text-tertiary)]">Edições completas</span>
                      </div>
                      {fuvestPast.finalScoreHistory.length > 0 ? (
                        <div className="h-44">
                          <ResponsiveContainer width="100%" height="100%">
                            <BarChart data={fuvestPast.finalScoreHistory}>
                              <CartesianGrid strokeDasharray="3 3" stroke="var(--border-hairline)" vertical={false} />
                              <XAxis dataKey="edition" tick={{ fill: 'var(--text-tertiary)', fontSize: 10 }} axisLine={false} tickLine={false} />
                              <YAxis domain={[0, 1000]} tick={{ fill: 'var(--text-tertiary)', fontSize: 10 }} axisLine={false} tickLine={false} />
                              <Tooltip contentStyle={TOOLTIP_STYLE} />
                              <Bar dataKey="nota_final_1000" name="NF Estimada (/1000)" fill="#F59E0B" radius={[6, 6, 0, 0]} animationDuration={280} />
                            </BarChart>
                          </ResponsiveContainer>
                        </div>
                      ) : (
                        <div className="h-44 flex items-center justify-center text-xs text-[var(--text-tertiary)] text-center px-4">
                          Complete 1ª Fase + D1 + D2 de pelo menos uma edição FUVEST para ver a evolução da Nota Final estimada.
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {fuvestPast.byDiscipline.some((d) => d.examsCount > 0 || d.maxPointsSum > 0) && (
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-semibold text-[var(--text-secondary)]">Desempenho por Bloco / Disciplina FUVEST</div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-2">
                      {fuvestPast.byDiscipline
                        .filter((d) => d.examsCount > 0 || d.maxPointsSum > 0)
                        .map((d) => (
                          <div key={d.area} className="space-y-1 text-xs">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-medium truncate">{d.name}</span>
                              <span className="font-mono-tabular text-[11px] text-[var(--text-secondary)] shrink-0">
                                {d.maxPointsSum > 0
                                  ? `${d.pointsSum}/${d.maxPointsSum} pts (${d.percent ?? 0}%)`
                                  : d.validQuestions > 0
                                    ? `${d.correct}/${d.validQuestions} (${d.percent ?? 0}%)`
                                    : '—'}
                              </span>
                            </div>
                            <div className="h-1.5 rounded-full bg-[var(--surface-3)] overflow-hidden">
                              <div className="h-full rounded-full" style={{ width: `${d.percent ?? 0}%`, backgroundColor: d.color }} />
                            </div>
                          </div>
                        ))}
                    </div>
                  </div>
                )}

                {fuvestPast.editions.length > 0 && (
                  <div className="pt-2 border-t border-[var(--border-hairline)]/50 space-y-1 text-xs">
                    {fuvestPast.editions.map((ed) => (
                      <div key={ed.edition} className="flex flex-wrap items-center justify-between py-1 gap-2">
                        <button
                          type="button"
                          onClick={() => navigate(`/enem?board=fuvest&edition=${encodeURIComponent(ed.edition)}`)}
                          className="font-medium hover:text-[#F59E0B] text-left truncate"
                        >
                          FUVEST {ed.edition}{' '}
                          <span className="text-[10px] text-[var(--text-tertiary)]">({ed.format})</span>
                        </button>
                        <span className="font-mono-tabular text-[11px] text-[var(--text-secondary)] shrink-0">
                          F1: {ed.f1_percent !== null ? `${ed.f1_percent}%` : '—'} · D1:{' '}
                          {ed.d1_total_100 !== null ? ed.d1_total_100.toFixed(1) : '—'} · D2:{' '}
                          {ed.d2_total_100 !== null ? ed.d2_total_100.toFixed(1) : '—'}
                          {ed.nota_final_estimada !== null ? ` · NF ${ed.nota_final_estimada.toFixed(2)}` : ''}
                          {ed.eliminated ? ' · Eliminada' : ''}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <FuvestFinalScoreCalculator
                compact
                editions={fuvestPast.editions.map((ed) => ({
                  edition: ed.edition,
                  fase1_correct: ed.f1_correct,
                  fase1_questions: ed.f1_questions,
                  d1_total: ed.d1_total_100,
                  d2_total: ed.d2_total_100,
                  ce_score: ed.ce_total_100,
                }))}
              />
            </div>
          )}
        </section>
      )}

      {/* ==================== 5. REDAÇÕES & CORRETORES ==================== */}
      {showSection('essays') && (
        <section className="rounded-[24px] liquid-glass p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <FileText className="w-4 h-4 text-[var(--accent)]" />
              <h3 className="text-base font-display font-bold">5. Redações, Competências C1–C5 & Bancas</h3>
            </div>
            <button
              type="button"
              onClick={() => navigate('/redacoes')}
              className="text-xs font-semibold text-[var(--accent)] hover:underline whitespace-nowrap"
            >
              Abrir Redações →
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            <MetricTile
              label="Média ENEM"
              value={essays.avgTotal !== null ? `${essays.avgTotal} pts` : '—'}
              sub={
                essays.avgNormalizedPct !== null && essays.avgNormalizedPct !== undefined
                  ? `Global ${essays.avgNormalizedPct}% norm.`
                  : essays.medianTotal !== null
                    ? `Mediana ${essays.medianTotal} pts`
                    : 'Sem correções'
              }
              accent
            />
            <MetricTile
              label="Total & Status"
              value={essays.total}
              sub={`${essays.gradedCount} corrig. · ${essays.waitingCount} aguard. · ${essays.draftCount} rasc.`}
            />
            <MetricTile
              label="Recorde / Piso"
              value={essays.bestTotal !== null ? `${essays.bestTotal}` : '—'}
              sub={essays.worstTotal !== null ? `Menor: ${essays.worstTotal} · σ ${essays.stdDev ?? 0}` : '—'}
            />
            <MetricTile
              label="Tendência (5 últ.)"
              value={essays.recentAvg5 !== null ? `${essays.recentAvg5} pts` : '—'}
              sub={essays.trendDelta !== null ? `${essays.trendDelta >= 0 ? '+' : ''}${essays.trendDelta} vs 5 ant.` : 'Acumule 6+ corrig.'}
            />
            <MetricTile
              label="Tempo Médio Escrita"
              value={essays.avgTimeSpentSec !== null ? formatHM(essays.avgTimeSpentSec) : '—'}
              sub="Tempo cronometrado"
            />
            <MetricTile
              label="Retorno Corretor"
              value={essays.avgCorrectionDays !== null ? `${essays.avgCorrectionDays}d` : '—'}
              sub="Prazo médio de correção"
            />
          </div>

          {essays.byBoard && essays.byBoard.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {essays.byBoard.map((bb) => (
                <div key={bb.board} className="rounded-xl bg-[var(--surface-2)]/40 px-4 py-3 flex items-center justify-between gap-2 text-xs">
                  <div className="space-y-0.5 min-w-0">
                    <div className="flex items-center gap-2">
                      <BoardBadge board={bb.board} />
                      <span className="text-[var(--text-secondary)]">{bb.count} red.</span>
                    </div>
                    <div className="text-[11px] text-[var(--text-tertiary)] truncate">
                      Melhor: {bb.bestNative !== null ? formatEssayScore(bb.bestNative, bb.maxScore, bb.board) : '—'}
                    </div>
                  </div>
                  <div className="text-right font-mono-tabular shrink-0">
                    <div className="font-bold text-sm" style={{ color: bb.color }}>
                      {bb.avgNative !== null ? formatEssayScore(bb.avgNative, bb.maxScore, bb.board) : '—'}
                    </div>
                    <div className="text-[10px] text-[var(--text-secondary)]">
                      {bb.avgPercent !== null ? `${bb.avgPercent}%` : 'Sem nota'}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* C1-C5 Detailed + Evolution Chart */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="rounded-xl bg-[var(--surface-2)]/35 p-4 space-y-3">
              <div className="text-xs font-semibold">Detalhamento por Competência (C1–C5)</div>
              <div className="space-y-2.5">
                {essays.competencies.map((c) => (
                  <div key={c.code} className="space-y-1 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium truncate">
                        <strong className="text-[var(--accent)]">{c.code}</strong> · {c.short}
                      </span>
                      <span className="font-mono-tabular whitespace-nowrap">
                        {c.avg !== null ? `${c.avg}/200` : '—'}
                        {c.count200 > 0 && <span className="text-[11px] text-[var(--semantic-success)]"> ({c.count200}× 200)</span>}
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-[var(--surface-3)] overflow-hidden">
                      <div className="h-full rounded-full bg-[var(--accent)]" style={{ width: `${c.pctOfMax ?? 0}%` }} />
                    </div>
                    {c.avg !== null && (
                      <div className="text-[10px] text-[var(--text-tertiary)] font-mono-tabular flex justify-between">
                        <span>Mín: {c.min} · Máx: {c.max}</span>
                        <span>Últimas 5: {c.recentAvg5 ?? '—'}</span>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-xl bg-[var(--surface-2)]/35 p-4 space-y-3">
              <div className="text-xs font-semibold">Evolução ENEM (0–1000) & Distribuição por Faixa</div>
              <div className="h-44">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={essays.evolution.filter((e) => (!e.exam_board || e.exam_board === 'ENEM') && typeof e.total === 'number')}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border-hairline)" vertical={false} />
                    <XAxis dataKey="done_date" tick={{ fill: 'var(--text-tertiary)', fontSize: 10 }} axisLine={false} tickLine={false} />
                    <YAxis domain={[0, 1000]} tick={{ fill: 'var(--text-tertiary)', fontSize: 10 }} axisLine={false} tickLine={false} />
                    <Tooltip contentStyle={TOOLTIP_STYLE} />
                    <Line type="monotone" dataKey="total" name="Nota Total" stroke="var(--accent)" strokeWidth={2.5} dot={{ r: 4 }} animationDuration={280} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
              <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5 pt-1">
                {essays.scoreDistribution.map((b) => (
                  <div key={b.band} className="rounded-xl bg-[var(--surface-1)]/70 p-2 text-center text-[11px]">
                    <div className="text-[var(--text-tertiary)]">{b.band}</div>
                    <div className="font-mono-tabular font-bold">{b.count}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* By Grader & By Origin */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="rounded-xl bg-[var(--surface-2)]/35 p-4 space-y-2.5">
              <div className="text-xs font-semibold">Comparativo por Corretor ({essays.byGrader.length})</div>
              {essays.byGrader.length === 0 ? (
                <div className="text-xs text-[var(--text-tertiary)]">Nenhuma redação associada a corretores.</div>
              ) : (
                <div className="space-y-1.5">
                  {essays.byGrader.map((g, i) => (
                    <div key={`${g.grader_id ?? 'none'}_${i}`} className="flex items-center justify-between text-xs py-1.5 border-b border-[var(--border-hairline)]/40 last:border-0">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: g.color }} />
                        <span className="font-medium truncate">{g.name}</span>
                        <span className="text-[10px] text-[var(--text-tertiary)]">({g.type})</span>
                      </div>
                      <div className="font-mono-tabular text-[var(--text-secondary)] shrink-0">
                        {g.count} red. · {g.avg_percent != null ? `${g.avg_percent}%` : `méd ${g.avg_total ?? '—'}`} · máx {g.best_total ?? '—'}
                        {g.avg_correction_days !== null ? ` · ${g.avg_correction_days}d` : ''}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-xl bg-[var(--surface-2)]/35 p-4 space-y-2.5">
              <div className="text-xs font-semibold">Por Origem da Redação</div>
              <div className="space-y-1.5">
                {essays.byOrigin.map((o) => (
                  <div key={o.origin} className="flex items-center justify-between text-xs py-1.5 border-b border-[var(--border-hairline)]/40 last:border-0">
                    <span className="font-medium">{o.label}</span>
                    <span className="font-mono-tabular text-[var(--text-secondary)]">
                      {o.count} redação(ões) · {o.avg_percent != null ? `${o.avg_percent}%` : `média ${o.avg_total ?? '—'}`}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Eixos Temáticos & Impacto de Repertórios na C2 */}
          {essaysByAxis && (
            <div className="rounded-xl bg-[var(--surface-2)]/35 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-semibold">Desempenho por Eixo Temático & Impacto na Competência 2 (ENEM)</div>
                <button
                  type="button"
                  onClick={() => navigate('/repertorios')}
                  className="text-xs font-semibold text-[var(--accent)] hover:underline whitespace-nowrap"
                >
                  Banco de Eixos & Repertórios →
                </button>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
                <div className="rounded-xl bg-[var(--surface-1)]/70 p-3">
                  <div className="text-[10px] text-[var(--text-tertiary)]">C2 c/ Repertório Vinculado</div>
                  <div className="font-mono-tabular font-bold text-sm text-[var(--semantic-success)]">
                    {essaysByAxis.c2Impact.avgWithRepC2 !== null ? `${essaysByAxis.c2Impact.avgWithRepC2}/200` : '—'}
                  </div>
                  <div className="text-[10px] text-[var(--text-secondary)]">{essaysByAxis.c2Impact.withRepCount} redação(ões)</div>
                </div>
                <div className="rounded-xl bg-[var(--surface-1)]/70 p-3">
                  <div className="text-[10px] text-[var(--text-tertiary)]">C2 sem Repertório</div>
                  <div className="font-mono-tabular font-bold text-sm">
                    {essaysByAxis.c2Impact.avgWithoutRepC2 !== null ? `${essaysByAxis.c2Impact.avgWithoutRepC2}/200` : '—'}
                  </div>
                  <div className="text-[10px] text-[var(--text-secondary)]">{essaysByAxis.c2Impact.withoutRepCount} redação(ões)</div>
                </div>
                <div className="rounded-xl bg-[var(--surface-1)]/70 p-3">
                  <div className="text-[10px] text-[var(--text-tertiary)]">Delta C2</div>
                  <div
                    className={`font-mono-tabular font-bold text-sm ${
                      (essaysByAxis.c2Impact.deltaC2 ?? 0) >= 0 ? 'text-[var(--semantic-success)]' : 'text-[var(--semantic-warning)]'
                    }`}
                  >
                    {essaysByAxis.c2Impact.deltaC2 !== null
                      ? `${essaysByAxis.c2Impact.deltaC2 >= 0 ? '+' : ''}${essaysByAxis.c2Impact.deltaC2} pts`
                      : '—'}
                  </div>
                  <div className="text-[10px] text-[var(--text-secondary)]">Impacto na C2</div>
                </div>
                <div className="rounded-xl bg-[var(--surface-1)]/70 p-3">
                  <div className="text-[10px] text-[var(--text-tertiary)]">Sem Eixo Definido</div>
                  <div className="font-mono-tabular font-bold text-sm">{essaysByAxis.unclassifiedCount}</div>
                  <div className="text-[10px] text-[var(--text-secondary)]">Classifique em Redações</div>
                </div>
              </div>

              {essaysByAxis.byAxis.some((ax) => ax.essaysCount > 0 || ax.repertoiresCount > 0) && (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 pt-1">
                  {essaysByAxis.byAxis
                    .filter((ax) => ax.essaysCount > 0 || ax.repertoiresCount > 0)
                    .map((ax) => (
                      <div key={ax.axis_id} className="rounded-xl bg-[var(--surface-1)]/65 p-3 space-y-1.5 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 font-semibold truncate">
                            <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: ax.color }} />
                            <span className="truncate">{ax.name}</span>
                          </span>
                          <span className="font-mono-tabular font-bold shrink-0">
                            {ax.avgNormalizedPct !== null ? `${ax.avgNormalizedPct}%` : '—'}
                          </span>
                        </div>
                        <div className="flex items-center justify-between text-[11px] text-[var(--text-secondary)] font-mono-tabular">
                          <span>{ax.essaysCount} red. · {ax.repertoiresCount} rep.</span>
                          <span>{ax.avgC2 !== null ? `C2 ${ax.avgC2}` : ax.avgEnemTotal !== null ? `ENEM ${ax.avgEnemTotal}` : '—'}</span>
                        </div>
                      </div>
                    ))}
                </div>
              )}
            </div>
          )}

          {/* All Essays Table */}
          {essays.evolution.length > 0 && (
            <div className="rounded-xl bg-[var(--surface-2)]/30 overflow-hidden">
              <div className="px-4 py-3 border-b border-[var(--border-hairline)] text-xs font-semibold">
                Histórico Detalhado de Redações ({essays.evolution.length})
              </div>
              <div className="overflow-x-auto max-h-80">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="text-left text-[11px] text-[var(--text-tertiary)] border-b border-[var(--border-hairline)]/60">
                      <th className="py-2 px-4 font-medium">Data</th>
                      <th className="py-2 px-3 font-medium">Tema / Banca</th>
                      <th className="py-2 px-2 font-medium">Corretor</th>
                      <th className="py-2 px-2 font-medium">Origem</th>
                      <th className="py-2 px-1.5 font-medium text-right">C1</th>
                      <th className="py-2 px-1.5 font-medium text-right">C2</th>
                      <th className="py-2 px-1.5 font-medium text-right">C3</th>
                      <th className="py-2 px-1.5 font-medium text-right">C4</th>
                      <th className="py-2 px-1.5 font-medium text-right">C5</th>
                      <th className="py-2 px-4 font-medium text-right">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-hairline)]/40">
                    {[...essays.evolution].reverse().map((e) => {
                      const board: ExamBoard = e.exam_board ?? 'ENEM';
                      return (
                        <tr key={e.id} className="hover:bg-[var(--surface-2)]/50">
                          <td className="py-2 px-4 font-mono-tabular text-[var(--text-secondary)] whitespace-nowrap">{formatDateBR(e.done_date)}</td>
                          <td className="py-2 px-3 font-medium max-w-xs">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <BoardBadge board={board} />
                              <span className="truncate">{e.theme}</span>
                            </div>
                            {(e.essay_title || e.line_count) && (
                              <div className="text-[10px] text-[var(--text-tertiary)] truncate">
                                {e.essay_title ? `Título: "${e.essay_title}"` : ''}
                                {e.essay_title && e.line_count ? ' · ' : ''}
                                {e.line_count ? `${e.line_count} linhas` : ''}
                              </div>
                            )}
                          </td>
                          <td className="py-2 px-2 text-[var(--text-secondary)]">{e.grader_name || '—'}</td>
                          <td className="py-2 px-2 text-[var(--text-secondary)]">{e.origin_label}</td>
                          <td className="py-2 px-1.5 text-right font-mono-tabular">{board === 'ENEM' ? (e.c1 ?? '—') : '—'}</td>
                          <td className="py-2 px-1.5 text-right font-mono-tabular">{board === 'ENEM' ? (e.c2 ?? '—') : '—'}</td>
                          <td className="py-2 px-1.5 text-right font-mono-tabular">{board === 'ENEM' ? (e.c3 ?? '—') : '—'}</td>
                          <td className="py-2 px-1.5 text-right font-mono-tabular">{board === 'ENEM' ? (e.c4 ?? '—') : '—'}</td>
                          <td className="py-2 px-1.5 text-right font-mono-tabular">{board === 'ENEM' ? (e.c5 ?? '—') : '—'}</td>
                          <td className="py-2 px-4 text-right font-mono-tabular font-bold text-[var(--accent)] whitespace-nowrap">
                            {e.total !== null
                              ? formatEssayScore(e.total, e.max_score, board)
                              : e.status === 'waiting'
                                ? 'Aguard.'
                                : 'Rasc.'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

        </section>
      )}

      {/* ==================== 5B. LEITURAS & REPERTÓRIOS ==================== */}
      {showSection('reading') && reading && (
        <section className="rounded-[24px] liquid-glass p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <BookOpen className="w-4 h-4 text-[var(--accent)]" />
              <h3 className="text-base font-display font-bold">5B. Leituras, Livros & Repertórios Socioculturais</h3>
            </div>
            <div className="flex items-center gap-3 text-xs">
              <button type="button" onClick={() => navigate('/leituras')} className="font-semibold text-[var(--accent)] hover:underline whitespace-nowrap">
                Abrir Leituras →
              </button>
              <button type="button" onClick={() => navigate('/repertorios')} className="font-semibold text-[var(--accent)] hover:underline whitespace-nowrap">
                Abrir Repertórios →
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            <MetricTile
              label="Livros (Lendo / Concl.)"
              value={`${reading.kpis.reading} / ${reading.kpis.done}`}
              sub={`${reading.kpis.totalBooks} no catálogo`}
              accent
            />
            <MetricTile
              label="Páginas (Semana / Ano)"
              value={`${reading.kpis.pagesWeek} / ${reading.kpis.pagesYear}`}
              sub={`Hoje: ${reading.kpis.pagesToday} págs`}
            />
            <MetricTile
              label="Tempo Total Lido"
              value={formatHM(reading.kpis.secTotal)}
              sub={`Semana: ${formatHM(reading.kpis.secWeek)}`}
            />
            <MetricTile
              label="Velocidade Média"
              value={reading.kpis.avgPagesPerHour !== null ? `${reading.kpis.avgPagesPerHour} p/h` : '—'}
              sub="Páginas por hora"
            />
            <MetricTile
              label="Sequência de Leitura"
              value={`${reading.kpis.currentStreak}d`}
              sub={`Recorde: ${reading.kpis.bestStreak}d`}
            />
            <MetricTile
              label="Destaques → Repertório"
              value={`${reading.kpis.highlightsConvertedCount}/${reading.kpis.highlightsCount}`}
              sub="Citações aproveitadas"
            />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div className="lg:col-span-7 rounded-xl bg-[var(--surface-2)]/35 p-4 space-y-2">
              <div className="flex items-center justify-between text-xs font-semibold">
                <span>Páginas Lidas nos Últimos 30 Dias</span>
                <span className="text-[11px] font-mono-tabular text-[var(--text-secondary)]">
                  Total catálogo: {reading.kpis.totalPagesReadOverall}/{reading.kpis.totalPagesCatalog} págs
                </span>
              </div>
              <div className="h-48">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={reading.dailySeries30d}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border-hairline)" vertical={false} />
                    <XAxis dataKey="date" tickFormatter={(v) => String(v).slice(5)} tick={{ fill: 'var(--text-tertiary)', fontSize: 10 }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fill: 'var(--text-tertiary)', fontSize: 10 }} axisLine={false} tickLine={false} />
                    <Tooltip contentStyle={TOOLTIP_STYLE} />
                    <Bar dataKey="pages" name="Páginas" fill="var(--accent)" radius={[4, 4, 0, 0]} animationDuration={260} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="lg:col-span-5 rounded-xl bg-[var(--surface-2)]/35 p-4 space-y-3">
              <div className="text-xs font-semibold">Distribuição por Formato & Finalidade</div>
              <div className="space-y-1.5 text-xs">
                <div className="text-[11px] text-[var(--text-tertiary)] font-semibold">Por Meio de Leitura</div>
                {reading.byMediumBooks.length === 0 ? (
                  <div className="text-[var(--text-tertiary)]">Nenhum livro cadastrado.</div>
                ) : (
                  reading.byMediumBooks.map((m) => (
                    <div key={m.medium} className="flex items-center justify-between py-1 border-b border-[var(--border-hairline)]/40 last:border-0">
                      <span>{READING_MEDIA_META[m.medium as ReadingMedium]?.label ?? m.medium} ({m.booksCount})</span>
                      <span className="font-mono-tabular text-[var(--text-secondary)]">
                        {m.pages} págs · {formatHM(m.sec)}{m.pagesPerHour ? ` (${m.pagesPerHour} p/h)` : ''}
                      </span>
                    </div>
                  ))
                )}
              </div>

              {reading.byPurposeBooks.length > 0 && (
                <div className="space-y-1.5 text-xs pt-1 border-t border-[var(--border-hairline)]/40">
                  <div className="text-[11px] text-[var(--text-tertiary)] font-semibold">Por Finalidade</div>
                  {reading.byPurposeBooks.slice(0, 5).map((p) => (
                    <div key={p.purpose} className="flex items-center justify-between py-0.5">
                      <span className="truncate pr-2">{p.purpose}</span>
                      <span className="font-mono-tabular text-[var(--text-secondary)] shrink-0">
                        {p.doneCount}/{p.booksCount} livro(s) · {p.pages} págs
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {reading.coachInsights.length > 0 && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {reading.coachInsights.map((ins) => (
                <div key={ins.id} className="rounded-xl bg-[var(--surface-2)]/40 p-3.5 space-y-1 text-xs">
                  <div className="font-semibold text-[var(--accent)]">{ins.title}</div>
                  <p className="text-[var(--text-secondary)] leading-relaxed">{ins.text}</p>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* ==================== 6. ERROS, TAREFAS, LIVROS, METAS & CONSISTÊNCIA ==================== */}
      {showSection('habits') && (
        <section className="rounded-[24px] liquid-glass p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Layers className="w-4 h-4 text-[var(--accent)]" />
              <h3 className="text-base font-display font-bold">6. Caderno de Erros, Tarefas, Livros, Questões & Consistência</h3>
            </div>
            <div className="flex items-center gap-3 text-xs">
              <button type="button" onClick={() => navigate('/erros')} className="font-semibold text-[var(--accent)] hover:underline">
                Erros
              </button>
              <button type="button" onClick={() => navigate('/revisoes')} className="font-semibold text-[var(--accent)] hover:underline">
                Revisões
              </button>
              <button type="button" onClick={() => navigate('/ofensiva')} className="font-semibold text-[var(--accent)] hover:underline">
                Ofensiva
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Caderno de Erros */}
            <div className="rounded-xl bg-[var(--surface-2)]/35 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold">Caderno de Erros & Revisões Espaçadas</span>
                <span className="font-mono-tabular text-xs font-bold">{habits.errors.total} registrados</span>
              </div>
              <div className="grid grid-cols-3 gap-2 text-xs">
                <div className="rounded-xl bg-[var(--surface-1)]/70 p-2.5">
                  <div className="text-[10px] text-[var(--text-tertiary)]">P/ revisar hoje</div>
                  <div className="font-mono-tabular font-bold text-[var(--semantic-warning)]">{habits.errors.dueTodayCount}</div>
                </div>
                <div className="rounded-xl bg-[var(--surface-1)]/70 p-2.5">
                  <div className="text-[10px] text-[var(--text-tertiary)]">Já revisados</div>
                  <div className="font-mono-tabular font-bold text-[var(--semantic-success)]">{habits.errors.reviewedCount}</div>
                </div>
                <div className="rounded-xl bg-[var(--surface-1)]/70 p-2.5">
                  <div className="text-[10px] text-[var(--text-tertiary)]">Nunca revisados</div>
                  <div className="font-mono-tabular font-bold">{habits.errors.pendingReviewCount}</div>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3 text-xs">
                <div className="space-y-1">
                  <div className="text-[11px] font-semibold text-[var(--text-secondary)]">Por Causa</div>
                  {Object.entries(habits.errors.byReason).length === 0 ? (
                    <div className="text-[var(--text-tertiary)]">Nenhum erro registrado.</div>
                  ) : (
                    Object.entries(habits.errors.byReason).map(([reason, count]) => (
                      <div key={reason} className="flex justify-between">
                        <span>{REASON_LABELS[reason] ?? reason}</span>
                        <span className="font-mono-tabular font-semibold">{count}</span>
                      </div>
                    ))
                  )}
                </div>
                <div className="space-y-1">
                  <div className="text-[11px] font-semibold text-[var(--text-secondary)]">Por Área</div>
                  {Object.entries(habits.errors.byArea).length === 0 ? (
                    <div className="text-[var(--text-tertiary)]">—</div>
                  ) : (
                    Object.entries(habits.errors.byArea).map(([area, count]) => (
                      <div key={area} className="flex justify-between gap-2">
                        <span className="truncate">{getExamBlockMeta(area).short}</span>
                        <span className="font-mono-tabular font-semibold shrink-0">{count}</span>
                      </div>
                    ))
                  )}
                </div>
              </div>
              {habits.errors.topTopics.length > 0 && (
                <div className="pt-2 border-t border-[var(--border-hairline)]/60 space-y-1 text-xs">
                  <div className="text-[11px] font-semibold text-[var(--text-secondary)]">Tópicos mais recorrentes</div>
                  <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-[var(--text-secondary)]">
                    {habits.errors.topTopics.map((t, i) => (
                      <span key={i}>
                        {getExamBlockMeta(t.area).short} · {t.topic} <strong className="font-mono-tabular text-[var(--text-primary)]">({t.count})</strong>
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Consistência + Tarefas */}
            <div className="space-y-4">
              <div className="rounded-xl bg-[var(--surface-2)]/35 p-4 space-y-3">
                <div className="flex items-center gap-2 text-xs font-semibold">
                  <Flame className="w-4 h-4 text-[var(--accent)]" /> Consistência & Descanso (Day Off)
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                  <div className="rounded-xl bg-[var(--surface-1)]/70 p-2.5">
                    <div className="text-[10px] text-[var(--text-tertiary)]">Sequência atual</div>
                    <div className="font-mono-tabular font-bold text-[var(--accent)]">{habits.consistency.currentStreak}d</div>
                  </div>
                  <div className="rounded-xl bg-[var(--surface-1)]/70 p-2.5">
                    <div className="text-[10px] text-[var(--text-tertiary)]">Recorde</div>
                    <div className="font-mono-tabular font-bold">{habits.consistency.bestStreak}d</div>
                  </div>
                  <div className="rounded-xl bg-[var(--surface-1)]/70 p-2.5">
                    <div className="text-[10px] text-[var(--text-tertiary)]">Últimos 14d</div>
                    <div className="font-mono-tabular font-bold">{habits.consistency.activeDaysLast14}/14d</div>
                  </div>
                  <div className="rounded-xl bg-[var(--surface-1)]/70 p-2.5">
                    <div className="text-[10px] text-[var(--text-tertiary)]">Day Offs</div>
                    <div className="font-mono-tabular font-bold">{habits.consistency.dayOffsCount}</div>
                  </div>
                </div>
                <div className="text-[11px] text-[var(--text-tertiary)]">
                  Mínimo para contar na sequência: {habits.consistency.minStreakMinutes} min/dia · Total de dias qualificados:{' '}
                  {habits.consistency.qualifiedDaysCount}
                </div>
              </div>

              <div className="rounded-xl bg-[var(--surface-2)]/35 p-4 space-y-3">
                <div className="flex items-center justify-between text-xs font-semibold">
                  <span>Execução de Tarefas (To-Do)</span>
                  <span className="font-mono-tabular">
                    {habits.tasks.doneCount}/{habits.tasks.total} ({habits.tasks.completionRate ?? 0}%)
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2 text-xs">
                  {(['high', 'medium', 'low'] as const).map((p) => (
                    <div key={p} className="rounded-xl bg-[var(--surface-1)]/70 p-2.5">
                      <div className="text-[10px] text-[var(--text-tertiary)]">
                        {p === 'high' ? 'Alta prior.' : p === 'medium' ? 'Média prior.' : 'Baixa prior.'}
                      </div>
                      <div className="font-mono-tabular font-semibold">
                        {habits.tasks.byPriority[p].done}/{habits.tasks.byPriority[p].total}
                      </div>
                    </div>
                  ))}
                </div>
                <div className="text-[11px] text-[var(--text-secondary)]">
                  Atrasadas em aberto: <strong className="font-mono-tabular">{habits.tasks.overdueCount}</strong> · Tempo planejado total:{' '}
                  <strong className="font-mono-tabular">{formatHM(habits.tasks.scheduledMinutesTotal * 60)}</strong>
                </div>
              </div>
            </div>
          </div>

          {/* Livros, Metas & Biblioteca */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="rounded-xl bg-[var(--surface-2)]/35 p-4 space-y-3">
              <div className="flex items-center justify-between text-xs font-semibold">
                <span className="inline-flex items-center gap-1.5">
                  <BookOpen className="w-3.5 h-3.5 text-[var(--accent)]" /> Leituras & Livros ({habits.books.total})
                </span>
                <span className="font-mono-tabular">
                  {habits.books.pagesReadAll}/{habits.books.totalPagesAll} págs ({habits.books.completionPct ?? 0}%)
                </span>
              </div>
              {habits.books.items.length === 0 ? (
                <div className="text-xs text-[var(--text-tertiary)]">Nenhum livro cadastrado.</div>
              ) : (
                <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                  {habits.books.items.map((b) => {
                    const pct = b.total_pages > 0 ? Math.min(100, Math.round((b.current_page / b.total_pages) * 100)) : 0;
                    return (
                      <div key={b.id} className="rounded-xl bg-[var(--surface-1)]/70 p-2.5 space-y-1 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-medium truncate">{b.title}</span>
                          <span className="font-mono-tabular text-[11px] shrink-0">
                            {b.current_page}/{b.total_pages} ({pct}%)
                          </span>
                        </div>
                        <div className="h-1.5 rounded-full bg-[var(--surface-3)] overflow-hidden">
                          <div className="h-full rounded-full" style={{ width: `${pct}%`, backgroundColor: b.subject_color }} />
                        </div>
                        <div className="text-[10px] text-[var(--text-tertiary)] flex justify-between">
                          <span>{b.subject_name}</span>
                          <span>{b.total_sec > 0 ? formatHM(b.total_sec) : b.status}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="rounded-xl bg-[var(--surface-2)]/35 p-4 space-y-3">
              <div className="flex items-center justify-between text-xs font-semibold">
                <span className="inline-flex items-center gap-1.5">
                  <Flame className="w-3.5 h-3.5 text-[var(--accent)]" /> Ofensiva de Questões & Biblioteca
                </span>
                <button type="button" onClick={() => navigate('/ofensiva')} className="font-mono-tabular text-[var(--accent)] hover:underline">
                  Meta: {habits.questionStreak.dailyGoal}/dia
                </button>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                <div className="rounded-xl bg-[var(--surface-1)]/70 p-2.5">
                  <div className="text-[10px] text-[var(--text-tertiary)]">Ofensiva atual</div>
                  <div className="font-mono-tabular font-bold text-sm">{habits.questionStreak.currentStreak}d</div>
                </div>
                <div className="rounded-xl bg-[var(--surface-1)]/70 p-2.5">
                  <div className="text-[10px] text-[var(--text-tertiary)]">Recorde</div>
                  <div className="font-mono-tabular font-bold text-sm">{habits.questionStreak.bestStreak}d</div>
                </div>
                <div className="rounded-xl bg-[var(--surface-1)]/70 p-2.5">
                  <div className="text-[10px] text-[var(--text-tertiary)]">Total no mês</div>
                  <div className="font-mono-tabular font-bold text-sm">{habits.questionStreak.totalQuestions}</div>
                </div>
                <div className="rounded-xl bg-[var(--surface-1)]/70 p-2.5">
                  <div className="text-[10px] text-[var(--text-tertiary)]">Dias na meta</div>
                  <div className="font-mono-tabular font-bold text-sm">
                    {habits.questionStreak.daysHit}/{habits.questionStreak.daysEligible}
                  </div>
                </div>
              </div>
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px] text-[var(--text-secondary)]">
                  <span>Progresso mensal ({habits.questionStreak.dailyAverage} q/dia)</span>
                  <span className="font-mono-tabular font-semibold text-[var(--accent)]">
                    {habits.questionStreak.monthlyProgressPct}%
                  </span>
                </div>
                <div className="h-1.5 rounded-full bg-[var(--surface-3)] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[var(--accent)]"
                    style={{ width: `${habits.questionStreak.monthlyProgressPct}%` }}
                  />
                </div>
              </div>

              <div className="pt-2 border-t border-[var(--border-hairline)]/50 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[var(--text-secondary)]">
                <span className="font-semibold text-[var(--text-primary)]">Biblioteca ({habits.library.total}):</span>
                {habits.library.byKind.map((k) => (
                  <span key={k.kind} className="font-mono-tabular">
                    {LIB_LABELS[k.kind] ?? k.kind}: {k.count}
                  </span>
                ))}
              </div>
            </div>
          </div>

        </section>
      )}
      {activeTab === 'ranking' && <RankingSection embedded />}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}
