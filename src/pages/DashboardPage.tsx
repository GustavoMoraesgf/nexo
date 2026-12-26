import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  ArrowRight,
  ArrowUp,
  ArrowDown,
  Check,
  Calendar as CalIcon,
  CalendarDays,
  ClipboardCheck,
  HardDrive,
  SlidersHorizontal,
  Activity,
  RotateCcw,
  Eye,
  EyeOff,
  Clock,
  Flame,
  AlertCircle,
  GripVertical,
  Gauge,
  Coffee,
  Compass,
  Award,
  Play,
  Pause,
  BookOpen,
  Sparkles,
  Hourglass,
  HelpCircle,
  Plus,
  Info,
} from 'lucide-react';
import { SegmentedPills, StopActionIcon } from '../components/MotionPrimitives';
import { LiquidDatePicker } from '../components/LiquidDatePicker';
import { LiquidSelect } from '../components/LiquidSelect';
import { HomeSearchBar } from '../components/HomeSearchBar';
import { DailyReviewChecklist } from '../components/DailyReviewChecklist';
import { QuestionTrainModal } from '../components/QuestionTrainModal';
import { IOS_ICON_SPRING, IOS_SHEET_SPRING } from '../components/motionConfig';
import {
  ResponsiveContainer,
  LineChart,
  Line,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  BarChart,
  Bar,
  PieChart,
  Pie,
  Cell,
  RadarChart,
  PolarGrid,
  PolarAngleAxis,
  Radar,
  CartesianGrid,
} from 'recharts';
import { api } from '../lib/api';
import { useAppStore } from '../stores/useAppStore';
import {
  COMPETENCIES,
  DASHBOARD_LAYOUT_PRESETS,
  DEFAULT_DASHBOARD_WIDGETS,
  ENEM_AREA_LABELS,
  computeStudyDay,
  formatDateBR,
  formatEssayScore,
  formatHM,
  formatHMS,
  formatMonthShort,
  getEssayScoreBand,
  getExamBlockMeta,
  isLightColor,
  normalizeDashboardWidgets,
} from '../shared/rules';
import {
  ENEM_BOOKLET_COLORS,
  type DashboardGreetingContext,
  type DashboardWidgetConfig,
  type DDay,
  type ExamArea,
  type ExamBoard,
  type ExamQuestion,
  type GamificationSummary,
  type MentorOverviewPayload,
  type MilestoneSummaryPayload,
  type PlannerOverviewPayload,
  type QuestionBankStats,
  type QuestionStreakSummary,
  type StudyStreakSummary,
  type Subject,
  type SyllabusMasteryPayload,
  type WidgetSize,
} from '../shared/types';
import {
  BoardBadge,
} from '../components/BoardEssayRubricFields';
import { MilestoneBadgeArt, getMilestoneVisualAuraStyle } from '../components/MilestoneBadgeArt';
import { formatHeaderDate } from '../shared/dateFormats';
import { saudacao, type GreetingInputContext } from '../shared/greetings';

function renderTypedGreeting(
  fullText: string,
  visibleCount: number,
  rawStudentName?: string | null,
  prefersReduced?: boolean | null
): React.ReactNode {
  const name = rawStudentName ? rawStudentName.trim() : '';
  const hasCustomName = Boolean(name) && name.toLowerCase() !== 'estudante enem';
  const nameStart = hasCustomName ? fullText.toLowerCase().indexOf(name.toLowerCase()) : -1;
  const nameEnd = nameStart >= 0 ? nameStart + name.length : -1;

  if (prefersReduced) {
    if (nameStart < 0) return fullText;
    return (
      <>
        {fullText.slice(0, nameStart)}
        <span
          className="bg-gradient-to-r from-[var(--accent)] to-[var(--text-primary)] bg-clip-text text-transparent font-semibold"
          style={{ WebkitTextFillColor: 'transparent', color: 'var(--accent)' }}
        >
          {fullText.slice(nameStart, nameEnd)}
        </span>
        {fullText.slice(nameEnd)}
      </>
    );
  }

  const visible = fullText.slice(0, visibleCount);
  const parts = visible.split(/( +)/);
  let cursor = 0;

  return parts.map((part, pIdx) => {
    const startIdx = cursor;
    cursor += part.length;
    if (!part) return null;
    if (/^ +$/.test(part)) {
      return <React.Fragment key={`sp-${pIdx}`}>{part}</React.Fragment>;
    }
    return (
      <span key={`w-${pIdx}`} className="inline-block whitespace-nowrap">
        {Array.from(part).map((ch, cOffset) => {
          const absIdx = startIdx + cOffset;
          const isNameChar = nameStart >= 0 && absIdx >= nameStart && absIdx < nameEnd;
          return (
            <span
              key={`c-${absIdx}`}
              className={`greeting-char ${isNameChar ? 'text-[var(--accent)] font-bold' : ''}`}
            >
              {ch}
            </span>
          );
        })}
      </span>
    );
  });
}

interface DashboardPayload {
  todayIso: string;
  range: string;
  from: string;
  to: string;
  kpis: {
    study_sec: number;
    study_prev_sec: number;
    streak: number;
    essays_count: number;
    essays_avg: number | null;
    essays_avg_percent?: number | null;
    exams_count: number;
    exams_avg_percent: number | null;
    tasks_done: number;
    tasks_total: number;
    week_sec: number;
    weekly_goal_hours: number;
  };
  todayTasks: Array<{
    id: number;
    subject_id: number;
    subject_name: string;
    subject_color: string;
    title: string;
    start_time: string | null;
    duration_min: number | null;
    done: number;
  }>;
  upcoming: {
    exams: Array<{ id: number; name: string; date: string; color: string; status: string }>;
    events: Array<{ id: number; title: string; start_date: string; start_time: string | null; color: string }>;
    tasks: Array<{ id: number; title: string; date: string; subject_name: string; subject_color: string }>;
  };
  heatmap: {
    month: string;
    days: Record<string, { total_sec: number; level: number; essays: number; exams: number; isDayOff?: boolean; dayOffNote?: string | null }>;
  };
  bySubject: Array<{ subject_id: number; name: string; color: string; area: string; total_sec: number }>;
  dailySeries: Array<Record<string, unknown>>;
  essaysEvolution: Array<{
    id: number;
    theme: string;
    exam_board?: ExamBoard;
    max_score?: number;
    line_count?: number | null;
    done_date: string;
    c1: number | null;
    c2: number | null;
    c3: number | null;
    c4: number | null;
    c5: number | null;
    total: number | null;
    grader_name: string | null;
  }>;
  examsEvolution: Array<{
    id: number;
    name: string;
    date: string;
    exam_board?: ExamBoard;
    shift_kind?: string | null;
    foreign_language?: string | null;
    enem_year?: number | null;
    lc_correct: number;
    ch_correct: number;
    cn_correct: number;
    mt_correct: number;
    total_correct: number;
    total_questions: number;
    total_annulled?: number;
  }>;
  essaysRecent?: Array<{
    id: number;
    theme: string;
    exam_board?: ExamBoard;
    max_score?: number;
    line_count?: number | null;
    done_date: string;
    total: number | null;
    status: string;
    c1: number | null;
    c2: number | null;
    c3: number | null;
    c4: number | null;
    c5: number | null;
    grader_name: string | null;
    grader_color: string | null;
  }>;
  examsRecent?: Array<{
    id: number;
    name: string;
    date: string;
    status: string;
    exam_board?: ExamBoard;
    shift_kind?: string | null;
    foreign_language?: string | null;
    exam_edition?: string | null;
    enem_year: number | null;
    enem_day: number | null;
    delivery_mode: string;
    booklet_color: string | null;
    duration_sec?: number;
    total_correct: number;
    total_questions: number;
    total_annulled?: number;
    avg_tri: number | null;
  }>;
  areaPerformance?: Array<{
    area: ExamArea;
    study_sec: number;
    exams_count: number;
    correct: number;
    valid_questions: number;
    annulled: number;
    avg_pct: number | null;
    avg_tri: number | null;
    last_tri: number | null;
  }>;
  competencyStats?: {
    count: number;
    avgTotal: number | null;
    averages: Record<'c1' | 'c2' | 'c3' | 'c4' | 'c5', number>;
    weakest: { code: string; avg: number } | null;
    strongest: { code: string; avg: number } | null;
  } | null;
  deliveryStats?: {
    printed: number;
    digital: number;
    printedAvgPct: number | null;
    digitalAvgPct: number | null;
  };
  paceStats?: {
    totalExamSec: number;
    totalQuestionsAnswered: number;
    avgMinPerQuestion: number | null;
    enemBenchmarkMin: number;
  };
  dayOffStats?: {
    totalInMonth: number;
    totalAll: number;
    isTodayDayOff: boolean;
  };
  questionStreakSummary?: QuestionStreakSummary;
  questionBankSummary?: QuestionBankStats;
  errorStats?: {
    total: number;
    dueToday: number;
    reviewedCount: number;
    byReason: Record<string, number>;
    byArea: Record<string, number>;
  };
  hourlyDistribution?: Array<{ hour: number; label: string; minutes: number }>;
  areaStudyDistribution?: Array<{ area: string; total_sec: number }>;
  consistencyStats?: {
    currentStreak: number;
    bestStreak: number;
    activeDays14d: number;
    totalActiveDays: number;
  };
  readingSummary?: {
    activeCount: number;
    doneCount: number;
    pagesToday: number;
    pagesWeek: number;
    secWeek: number;
    streak: number;
    readingCountsTowardStudyGoal: boolean;
    activeBooks: Array<{
      id: number;
      title: string;
      author: string | null;
      current_page: number;
      total_pages: number;
      medium?: string;
      purpose?: string | null;
      cover_path?: string | null;
      color?: string | null;
      total_sec?: number;
    }>;
  };
  repertoireSummary?: {
    total: number;
    dueToday: number;
    axesCovered: number;
  };
  milestoneSummary?: MilestoneSummaryPayload;
  gamification?: GamificationSummary;
  studyStreak?: StudyStreakSummary;
  greetingContext?: DashboardGreetingContext;
  ddays: DDay[];
  recentActivity: Array<{ id: number; ts: number; entity: string; action: string; summary: string }>;
  backupStatus: {
    daysSinceLast: number | null;
    lastBackupAt: number | null;
    changesSince: number;
    level: 'ok' | 'warning' | 'overdue';
  };
  insights: Array<{ id: string; tone: string; text: string; route: string }>;
}

const HEAT_VARS = [
  'var(--heat-0)',
  'var(--heat-1)',
  'var(--heat-2)',
  'var(--heat-3)',
  'var(--heat-4)',
  'var(--heat-5)',
];

const REASON_LABELS: Record<string, string> = {
  desatencao: 'Desatenção',
  lacuna: 'Lacuna teórica',
  tempo: 'Tempo',
  interpretacao: 'Interpretação',
};


const SIZE_COL_SPAN: Record<WidgetSize, string> = {
  small: 'lg:col-span-4',
  medium: 'lg:col-span-6',
  large: 'lg:col-span-12',
};

const SIZE_LABELS: Record<WidgetSize, string> = {
  small: 'P',
  medium: 'M',
  large: 'G',
};

const SIZE_FULL_LABELS: Record<WidgetSize, string> = {
  small: 'Pequeno',
  medium: 'Médio',
  large: 'Grande',
};

export function DashboardPage() {
  const {
    navigate,
    settings,
    updateSettings,
    runningTimer,
    elapsedSec,
    startTimer,
    pauseTimer,
    resumeTimer,
    stopTimer,
    setDayDrawerDate,
    dataVersion,
    bumpData,
    pushToast,
    ddays,
    milestoneSummary,
    gamificationSummary,
    studyStreak,
    metaLoaded,
    isDark,
    updatesPayload,
    setUpdatesModalOpen,
    currentUser,
  } = useAppStore();

  const prefersReduced = useReducedMotion();
  const [range, setRange] = useState<'today' | 'week' | 'month' | 'cycle' | 'all' | 'custom'>('week');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [data, setData] = useState<DashboardPayload | null>(null);
  const [masteryData, setMasteryData] = useState<SyllabusMasteryPayload | null>(null);
  const [plannerData, setPlannerData] = useState<PlannerOverviewPayload | null>(null);
  const [mentorOverview, setMentorOverview] = useState<MentorOverviewPayload | null>(null);
  const [expandedCoolingWhy, setExpandedCoolingWhy] = useState<string | null>(null);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [quickSubjectId, setQuickSubjectId] = useState<number>(0);
  const [areaFilter, setAreaFilter] = useState<string>('ALL');
  const [dailyChartMode, setDailyChartMode] = useState<'stacked' | 'cumulative'>('stacked');
  const [activeComps, setActiveComps] = useState<Record<string, boolean>>({
    c1: true,
    c2: true,
    c3: true,
    c4: true,
    c5: true,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showCustomize, setShowCustomize] = useState(false);
  const [draggedWidgetId, setDraggedWidgetId] = useState<string | null>(null);
  const [dragOverWidgetId, setDragOverWidgetId] = useState<string | null>(null);
  const [greetingText, setGreetingText] = useState<string | null>(null);
  const [dashTrainOpen, setDashTrainOpen] = useState(false);
  const [dashTrainQuestions, setDashTrainQuestions] = useState<ExamQuestion[]>([]);
  const [dashTrainLoading, setDashTrainLoading] = useState(false);

  const handleOpenDashboardTrain = async () => {
    if (dashTrainLoading) return;
    setDashTrainLoading(true);
    try {
      const list = await api.get<ExamQuestion[]>('/questions?limit=60');
      setDashTrainQuestions(Array.isArray(list) ? list : []);
      setDashTrainOpen(true);
    } catch {
      navigate('/ofensiva');
    } finally {
      setDashTrainLoading(false);
    }
  };
  const [typedGreetingCount, setTypedGreetingCount] = useState(0);
  const [showGreetingCursor, setShowGreetingCursor] = useState(false);
  const [greetingFontPx, setGreetingFontPx] = useState<number | null>(null);
  const greetingGeneratedRef = useRef(false);
  const lastGreetingNameRef = useRef<string | null>(null);
  const greetingContainerRef = useRef<HTMLDivElement | null>(null);
  const greetingMeasureRef = useRef<HTMLSpanElement | null>(null);
  const lastDateTapRef = useRef(0);
  const [countdownNowMs, setCountdownNowMs] = useState(() => Date.now());

  useEffect(() => {
    const id = window.setInterval(() => setCountdownNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const widgetsCfg = useMemo<DashboardWidgetConfig[]>(
    () => normalizeDashboardWidgets(settings.dashboardWidgets),
    [settings.dashboardWidgets]
  );

  const saveWidgets = async (next: DashboardWidgetConfig[]) => {
    await updateSettings({ dashboardWidgets: next });
  };

  const moveWidgetByIndex = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= widgetsCfg.length) return;
    const next = [...widgetsCfg];
    const [moved] = next.splice(index, 1);
    next.splice(target, 0, moved);
    saveWidgets(next);
  };

  const reorderWidgetById = (sourceId: string, targetId: string) => {
    if (sourceId === targetId) return;
    const fromIdx = widgetsCfg.findIndex((w) => w.id === sourceId);
    const toIdx = widgetsCfg.findIndex((w) => w.id === targetId);
    if (fromIdx < 0 || toIdx < 0) return;
    const next = [...widgetsCfg];
    const [moved] = next.splice(fromIdx, 1);
    next.splice(toIdx, 0, moved);
    saveWidgets(next);
  };

  const setWidgetSize = (id: string, size: WidgetSize) => {
    saveWidgets(widgetsCfg.map((w) => (w.id === id ? { ...w, size } : w)));
  };

  const toggleWidgetVisible = (id: string) => {
    saveWidgets(widgetsCfg.map((w) => (w.id === id ? { ...w, visible: !w.visible } : w)));
  };

  const applyPreset = (presetId: 'completo' | 'analitico' | 'compacto') => {
    const preset = DASHBOARD_LAYOUT_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    saveWidgets(preset.widgets.map((w) => ({ ...w })));
    pushToast({ message: `Layout "${preset.name}" aplicado.`, tone: 'success' });
  };

  const dashboardReqIdRef = useRef(0);

  const loadDashboard = () => {
    const reqId = ++dashboardReqIdRef.current;
    setLoading(true);
    setError(null);
    const qs =
      range === 'custom' && customFrom && customTo
        ? `range=custom&from=${customFrom}&to=${customTo}`
        : `range=${range}`;
    Promise.all([
      api.get<DashboardPayload>(`/dashboard?${qs}`),
      api.get<Subject[]>('/subjects'),
      api.get<SyllabusMasteryPayload>('/syllabus/mastery').catch(() => null),
      api.get<PlannerOverviewPayload>('/planner').catch(() => null),
      api.get<MentorOverviewPayload>('/mentor/overview').catch(() => null),
    ])
      .then(([dash, subs, mastery, planner, mentorRes]) => {
        if (reqId !== dashboardReqIdRef.current) return;
        if (!dash || typeof dash !== 'object' || !dash.kpis || !dash.heatmap?.month) {
          throw new Error('Dados do Dashboard incompletos ou inválidos.');
        }
        setData(dash);
        setMasteryData(mastery);
        setPlannerData(planner);
        setMentorOverview(mentorRes);
        const safeSubs = Array.isArray(subs) ? subs : [];
        setSubjects(safeSubs);
        if (safeSubs[0] && !quickSubjectId) setQuickSubjectId(safeSubs[0].id);
      })
      .catch((err) => {
        if (reqId === dashboardReqIdRef.current) setError((err as Error).message);
      })
      .finally(() => {
        if (reqId === dashboardReqIdRef.current) setLoading(false);
      });
  };

  useEffect(() => {
    loadDashboard();
  }, [range, customFrom, customTo, dataVersion]);

  const greetingInput = useMemo<GreetingInputContext | null>(() => {
    if (!data) return null;
    return {
      userId: currentUser?.id ?? null,
      studentName: typeof settings.studentName === 'string' ? settings.studentName : null,
      todayIso: data.todayIso,
      ddays: ddays.length > 0 ? ddays : data.ddays,
      milestoneSummary: data.milestoneSummary ?? milestoneSummary,
      gamification: data.gamification ?? gamificationSummary,
      studyStreak: data.studyStreak ?? studyStreak,
      greetingContext: data.greetingContext ?? null,
      kpis: data.kpis,
      errorStats: data.errorStats,
      repertoireSummary: data.repertoireSummary,
      readingSummary: data.readingSummary,
      upcoming: data.upcoming,
      consistencyStats: data.consistencyStats,
    };
  }, [
    data,
    currentUser?.id,
    settings.studentName,
    ddays,
    milestoneSummary,
    gamificationSummary,
    studyStreak,
  ]);

  const greetingInputRef = useRef<GreetingInputContext | null>(null);
  greetingInputRef.current = greetingInput;
  const stickyHolidayGreetingRef = useRef(false);

  useEffect(() => {
    if (loading || !greetingInput || !metaLoaded) return;
    const currentName = greetingInput.studentName ?? null;
    if (greetingGeneratedRef.current && lastGreetingNameRef.current === currentName) return;
    greetingGeneratedRef.current = true;
    lastGreetingNameRef.current = currentName;
    const nextText = saudacao(greetingInput, { minIntervalMin: 0 });
    stickyHolidayGreetingRef.current = /feliz ano novo|feliz 20\d\d/i.test(nextText);
    setGreetingText(nextText);
  }, [loading, greetingInput, metaLoaded]);

  useEffect(() => {
    if (!greetingText) return;
    const id = window.setInterval(() => {
      if (!greetingInputRef.current || stickyHolidayGreetingRef.current) return;
      setGreetingText(saudacao(greetingInputRef.current, { minIntervalMin: 0 }));
    }, 60_000);
    return () => window.clearInterval(id);
  }, [Boolean(greetingText)]);

  useEffect(() => {
    if (!greetingText) {
      setTypedGreetingCount(0);
      setShowGreetingCursor(false);
      return;
    }
    if (prefersReduced) {
      setTypedGreetingCount(greetingText.length);
      setShowGreetingCursor(false);
      return;
    }

    setTypedGreetingCount(0);
    setShowGreetingCursor(true);
    let idx = 0;
    let stepTimer: number | undefined;
    let hideCursorTimer: number | undefined;
    let cancelled = false;

    const tick = () => {
      if (cancelled) return;
      idx += 1;
      setTypedGreetingCount(idx);
      if (idx >= greetingText.length) {
        hideCursorTimer = window.setTimeout(() => {
          if (!cancelled) setShowGreetingCursor(false);
        }, 1100);
        return;
      }
      const prevChar = greetingText[idx - 1];
      const delay =
        prevChar === '.' || prevChar === '!' || prevChar === '?'
          ? 260
          : prevChar === ',' || prevChar === ';' || prevChar === ':'
            ? 150
            : 45;
      stepTimer = window.setTimeout(tick, delay);
    };

    stepTimer = window.setTimeout(tick, 160);
    return () => {
      cancelled = true;
      if (stepTimer) window.clearTimeout(stepTimer);
      if (hideCursorTimer) window.clearTimeout(hideCursorTimer);
    };
  }, [greetingText, prefersReduced]);

  useLayoutEffect(() => {
    if (typeof window === 'undefined' || !greetingText) return;

    const fitSingleLine = () => {
      const container = greetingContainerRef.current;
      const measureEl = greetingMeasureRef.current;
      if (!container || !measureEl) return;

      const vw = window.innerWidth;
      const baseSize = vw >= 768 ? 28 : vw >= 640 ? 24 : 20;
      measureEl.style.fontSize = `${baseSize}px`;

      const availableW = Math.max(180, container.clientWidth - 20);
      const fullTextW = measureEl.offsetWidth;
      if (fullTextW > availableW && fullTextW > 0) {
        const scaled = Math.max(13, Math.floor(baseSize * (availableW / fullTextW) * 10) / 10);
        setGreetingFontPx(scaled);
      } else {
        setGreetingFontPx(baseSize);
      }
    };

    fitSingleLine();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(fitSingleLine) : null;
    if (ro && greetingContainerRef.current) {
      ro.observe(greetingContainerRef.current);
    }
    window.addEventListener('resize', fitSingleLine);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', fitSingleLine);
    };
  }, [greetingText]);

  useEffect(() => {
    const onOpenWidgets = () => setShowCustomize(true);
    const onResetLayout = () => {
      updateSettings({ dashboardWidgets: DEFAULT_DASHBOARD_WIDGETS.map((x) => ({ ...x })) });
      pushToast({ message: 'Layout do Dashboard restaurado.', tone: 'success' });
    };
    const onSetRange = (e: Event) => {
      const detail = (e as CustomEvent<{ range?: 'day' | 'week' | 'month' | 'cycle' | 'all' }>).detail;
      if (!detail?.range) return;
      setRange(detail.range === 'day' ? 'today' : detail.range);
    };
    window.addEventListener('enemhub:open-widgets-editor', onOpenWidgets);
    window.addEventListener('enemhub:reset-dashboard-layout', onResetLayout);
    window.addEventListener('enemhub:set-dashboard-range', onSetRange);
    return () => {
      window.removeEventListener('enemhub:open-widgets-editor', onOpenWidgets);
      window.removeEventListener('enemhub:reset-dashboard-layout', onResetLayout);
      window.removeEventListener('enemhub:set-dashboard-range', onSetRange);
    };
  }, [updateSettings, pushToast]);

  const filteredSubjects = useMemo(() => {
    const list = data?.bySubject ?? [];
    if (areaFilter === 'ALL') return list;
    return list.filter((s) => s.area === areaFilter);
  }, [data, areaFilter]);

  const calendarCells = useMemo(() => {
    const fallbackMonth = computeStudyDay(Date.now(), Number(settings.rolloverHour ?? 5)).slice(0, 7);
    const monthStr = data?.heatmap?.month || fallbackMonth;
    const [rawYr, rawMo] = monthStr.split('-').map(Number);
    const nowDt = new Date();
    const yr = Number.isFinite(rawYr) && rawYr > 1900 ? rawYr : nowDt.getFullYear();
    const mo = Number.isFinite(rawMo) && rawMo >= 1 && rawMo <= 12 ? rawMo : nowDt.getMonth() + 1;
    const daysMap = data?.heatmap?.days ?? {};
    if (!data?.heatmap) return [];
    const first = new Date(yr, mo - 1, 1, 12);
    const startOffset = (first.getDay() + 6) % 7;
    const gridStart = new Date(first);
    gridStart.setDate(first.getDate() - startOffset);

    const cells: Array<{
      iso: string;
      dayNum: number;
      inMonth: boolean;
      total_sec: number;
      level: number;
      essays: number;
      exams: number;
      isDayOff: boolean;
      dayOffNote: string | null;
    }> = [];
    for (let i = 0; i < 42; i++) {
      const d = new Date(gridStart);
      d.setDate(gridStart.getDate() + i);
      const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const info = daysMap[iso];
      cells.push({
        iso,
        dayNum: d.getDate(),
        inMonth: d.getMonth() === mo - 1,
        total_sec: info?.total_sec ?? 0,
        level: info?.level ?? 0,
        essays: info?.essays ?? 0,
        exams: info?.exams ?? 0,
        isDayOff: Boolean(info?.isDayOff),
        dayOffNote: info?.dayOffNote ?? null,
      });
    }
    return cells;
  }, [data, settings.rolloverHour]);

  const essayRadarData = useMemo(() => {
    const list = (data?.essaysEvolution ?? []).filter((e) => !e.exam_board || e.exam_board === 'ENEM');
    if (list.length === 0) return [];
    const latest = list[list.length - 1];
    return COMPETENCIES.map((c) => {
      const vals = list.map((e) => Number(e[c.key] ?? 0));
      const avg = vals.reduce((a, b) => a + b, 0) / vals.length;
      const best = Math.max(...vals);
      return {
        comp: c.code,
        ultima: Number(latest[c.key] ?? 0),
        media: Math.round(avg),
        melhor: best,
      };
    });
  }, [data]);

  const dailyReviewCounts = useMemo(() => {
    const errorsDue = Math.max(0, Number(data?.errorStats?.dueToday ?? 0));
    const mentorRetestsDue = Math.max(
      0,
      Number((mentorOverview?.retestsOverdue.length ?? 0) + (mentorOverview?.retestsToday.length ?? 0))
    );
    const contentReviewsDue = Math.max(0, Number(plannerData?.dueReviewsBreakdown?.contentReviewsDue ?? 0));
    const reviewsDue = plannerData?.dueReviewsBreakdown
      ? Math.max(
          0,
          Number(
            plannerData.dueReviewsBreakdown.flashcardsDue +
              plannerData.dueReviewsBreakdown.repertoiresDue
          )
        )
      : Math.max(
          Number(data?.repertoireSummary?.dueToday ?? 0),
          Number(plannerData?.dueReviewsCount ?? 0) - errorsDue
        );
    return {
      errorsDue,
      mentorRetestsDue,
      contentReviewsDue,
      reviewsDue,
    };
  }, [data, mentorOverview, plannerData]);

  const toggleTodayTask = async (taskId: number, currentDone: number) => {
    if (!data) return;
    setData({
      ...data,
      todayTasks: (data.todayTasks ?? []).map((t) => (t.id === taskId ? { ...t, done: currentDone ? 0 : 1 } : t)),
      kpis: {
        ...data.kpis,
        tasks_done: data.kpis.tasks_done + (currentDone ? -1 : 1),
      },
    });
    try {
      await api.post(`/tasks/${taskId}/toggle`, { date: data.todayIso });
      bumpData();
    } catch (err) {
      pushToast({ message: (err as Error).message, tone: 'error' });
    }
  };

  if ((loading && !data) || !metaLoaded) {
    return (
      <div className="space-y-6">
        <div className="h-12 rounded-2xl liquid-glass" />
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-24 rounded-[20px] liquid-glass" />
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="h-72 rounded-[20px] liquid-glass" />
          <div className="h-72 rounded-[20px] liquid-glass" />
        </div>
      </div>
    );
  }

  if (error || !data || !data.kpis || !data.heatmap) {
    return (
      <div className="rounded-[20px] liquid-glass p-8 text-center space-y-3">
        <p className="text-sm text-[var(--semantic-error)]">{error || 'Não foi possível carregar o Dashboard.'}</p>
        <button
          type="button"
          onClick={loadDashboard}
          className="px-4 py-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold"
        >
          Tentar de novo
        </button>
      </div>
    );
  }

  const studyDeltaSec = data.kpis.study_sec - data.kpis.study_prev_sec;
  const studyDeltaLabel =
    range === 'all'
      ? 'Todo o histórico'
      : studyDeltaSec === 0
      ? 'Igual ao período anterior'
      : `${studyDeltaSec > 0 ? '+' : '−'}${formatHM(Math.abs(studyDeltaSec))} vs anterior`;

  const weekGoalPct = Math.min(
    100,
    Math.round((data.kpis.week_sec / 3600 / Math.max(1, data.kpis.weekly_goal_hours)) * 100)
  );
  const selectedSubject = subjects.find((s) => s.id === quickSubjectId) ?? subjects[0];

  const bandColor = (score: number | null, board: ExamBoard = 'ENEM') => {
    const b = getEssayScoreBand(score, board);
    if (b === 'success') return 'text-[var(--semantic-success)]';
    if (b === 'info') return 'text-[var(--semantic-info)]';
    if (b === 'warning') return 'text-[var(--semantic-warning)]';
    if (b === 'error') return 'text-[var(--semantic-error)]';
    return 'text-[var(--text-primary)]';
  };

  const recentEssays = data.essaysRecent ?? [];
  const recentExams = data.examsRecent ?? [];
  const hourlyDist = data.hourlyDistribution ?? [];
  const peakHour = hourlyDist.reduce(
    (best, cur) => (cur.minutes > best.minutes ? cur : best),
    { hour: 0, label: '—', minutes: 0 }
  );

  // Morning (06-12), Afternoon (12-18), Night (18-06) minutes
  const periodMinutes = hourlyDist.reduce(
    (acc, cur) => {
      if (cur.hour >= 6 && cur.hour < 12) acc.morning += cur.minutes;
      else if (cur.hour >= 12 && cur.hour < 18) acc.afternoon += cur.minutes;
      else acc.night += cur.minutes;
      return acc;
    },
    { morning: 0, afternoon: 0, night: 0 }
  );

  const areaPerf = data.areaPerformance ?? [];
  const compStats = data.competencyStats ?? null;
  const deliveryStats = data.deliveryStats;
  const paceStats = data.paceStats;
  const dayOffStats = data.dayOffStats;
  const questionStreakSummary = data.questionStreakSummary;

  const wrapWidget = (
    w: DashboardWidgetConfig,
    content: React.ReactNode,
    cardStyle?: React.CSSProperties
  ) => {
    const span = SIZE_COL_SPAN[w.size];
    const idx = widgetsCfg.findIndex((item) => item.id === w.id);
    const isDropTarget = dragOverWidgetId === w.id && draggedWidgetId !== w.id;
    const isDragging = draggedWidgetId === w.id;

    return (
      <section
        key={w.id}
        style={cardStyle}
        draggable={showCustomize}
        onDragStart={(e) => {
          if (!showCustomize) return;
          setDraggedWidgetId(w.id);
          e.dataTransfer.effectAllowed = 'move';
          e.dataTransfer.setData('text/plain', w.id);
        }}
        onDragOver={(e) => {
          if (!showCustomize || !draggedWidgetId || draggedWidgetId === w.id) return;
          e.preventDefault();
          setDragOverWidgetId(w.id);
        }}
        onDragLeave={() => {
          if (dragOverWidgetId === w.id) setDragOverWidgetId(null);
        }}
        onDrop={(e) => {
          if (!showCustomize) return;
          e.preventDefault();
          const sourceId = draggedWidgetId || e.dataTransfer.getData('text/plain');
          if (sourceId) reorderWidgetById(sourceId, w.id);
          setDraggedWidgetId(null);
          setDragOverWidgetId(null);
        }}
        onDragEnd={() => {
          setDraggedWidgetId(null);
          setDragOverWidgetId(null);
        }}
        className={`${span} rounded-[22px] liquid-glass p-5 flex flex-col justify-between space-y-4 transition-all ${
          showCustomize ? 'cursor-grab active:cursor-grabbing' : ''
        } ${isDropTarget ? 'ring-2 ring-[var(--accent)] scale-[1.01]' : ''} ${isDragging ? 'opacity-50' : ''}`}
      >
        {showCustomize && (
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-[var(--border-hairline)]">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[var(--accent)] min-w-0">
              <GripVertical className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{w.label}</span>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <div className="inline-flex rounded-full bg-[var(--surface-2)]/80 border border-[var(--border-hairline)] p-0.5 text-[10px]">
                {(['small', 'medium', 'large'] as const).map((sz) => (
                  <button
                    key={sz}
                    type="button"
                    aria-label={`${w.label} tamanho ${SIZE_FULL_LABELS[sz]}`}
                    onClick={() => setWidgetSize(w.id, sz)}
                    className={`px-2 py-0.5 rounded-full font-bold transition-colors ${
                      w.size === sz ? 'bg-[var(--accent)] text-[var(--accent-fg)]' : 'text-[var(--text-secondary)]'
                    }`}
                  >
                    {SIZE_LABELS[sz]}
                  </button>
                ))}
              </div>
              <button
                type="button"
                aria-label={`Mover ${w.label} para cima`}
                disabled={idx <= 0}
                onClick={() => moveWidgetByIndex(idx, -1)}
                className="p-1 rounded-lg hover:bg-[var(--surface-2)] disabled:opacity-30"
              >
                <ArrowUp className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                aria-label={`Mover ${w.label} para baixo`}
                disabled={idx >= widgetsCfg.length - 1}
                onClick={() => moveWidgetByIndex(idx, 1)}
                className="p-1 rounded-lg hover:bg-[var(--surface-2)] disabled:opacity-30"
              >
                <ArrowDown className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                aria-label={`Ocultar ${w.label}`}
                onClick={() => toggleWidgetVisible(w.id)}
                className="p-1 rounded-lg text-[var(--text-tertiary)] hover:text-[var(--semantic-error)]"
              >
                <EyeOff className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}
        {content}
      </section>
    );
  };

  const renderWidget = (w: DashboardWidgetConfig) => {
    const isSmall = w.size === 'small';
    const isLarge = w.size === 'large';

    switch (w.id) {
      case 'timer':
        return wrapWidget(
          w,
          <>
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-base font-display font-semibold">Timer rápido</h3>
              <button
                type="button"
                onClick={() => navigate('/timer')}
                className="text-xs text-[var(--accent)] flex items-center gap-1 hover:underline whitespace-nowrap"
              >
                Abrir Timer <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {runningTimer ? (
              <div className="p-4 rounded-2xl bg-[var(--surface-2)]/80 flex items-center justify-between gap-4">
                <div>
                  <div className="text-xs text-[var(--text-secondary)]">Estudando agora</div>
                  <div className="text-sm font-semibold mt-0.5 flex items-center gap-2">
                    <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: runningTimer.subject_color || '#FF7A1F' }} />
                    {runningTimer.subject_name}
                  </div>
                  <div className="text-3xl font-mono-tabular font-semibold text-[var(--accent)] mt-1">{formatHMS(elapsedSec)}</div>
                </div>
                <div className="flex items-center gap-2">
                  <motion.button
                    type="button"
                    whileHover={{ scale: 1.07 }}
                    whileTap={{ scale: 0.88 }}
                    transition={IOS_ICON_SPRING}
                    aria-label={runningTimer.paused_at ? 'Retomar' : 'Pausar'}
                    onClick={() => (runningTimer.paused_at ? resumeTimer() : pauseTimer())}
                    className="w-11 h-11 rounded-full bg-[var(--surface-1)] border border-[var(--border-hairline)] flex items-center justify-center"
                  >
                    {runningTimer.paused_at ? <Play className="w-5 h-5" /> : <Pause className="w-5 h-5" />}
                  </motion.button>
                  <motion.button
                    type="button"
                    whileHover={{ scale: 1.07 }}
                    whileTap={{ scale: 0.88 }}
                    transition={IOS_ICON_SPRING}
                    aria-label="Finalizar sessão"
                    onClick={() => stopTimer()}
                    className="w-11 h-11 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] flex items-center justify-center"
                  >
                    <StopActionIcon className="w-4 h-4" />
                  </motion.button>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="rounded-2xl bg-[var(--surface-2)]/75 px-4 py-3 flex items-center justify-between gap-3">
                  <div>
                    <div className="text-[11px] text-[var(--text-tertiary)]">Acumulado hoje na matéria</div>
                    <div className="text-2xl font-mono-tabular font-semibold tracking-tight mt-0.5">
                      {formatHMS(selectedSubject?.today_sec ?? 0)}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-[11px] text-[var(--text-tertiary)]">Meta diária</div>
                    <div className="text-xs font-semibold tabular-nums mt-0.5">
                      {selectedSubject?.daily_goal_min ? `${selectedSubject.daily_goal_min} min` : 'Sem meta'}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2.5">
                  <LiquidSelect
                    ariaLabel="Selecionar matéria para timer rápido"
                    value={quickSubjectId}
                    onChange={(v) => setQuickSubjectId(Number(v))}
                    options={subjects.map((s) => ({
                      value: s.id,
                      label: s.name,
                      dotColor: s.color,
                    }))}
                    className="flex-1 min-w-0 py-2.5"
                  />
                  {selectedSubject && (
                    <motion.button
                      type="button"
                      whileHover={{ scale: 1.07 }}
                      whileTap={{ scale: 0.88 }}
                      transition={IOS_ICON_SPRING}
                      aria-label={`Iniciar timer de ${selectedSubject.name}`}
                      onClick={() => startTimer(selectedSubject.id)}
                      className={`w-11 h-11 rounded-full flex items-center justify-center shrink-0 ${isLightColor(selectedSubject.color) ? 'text-[#1A0E05]' : 'text-white'}`}
                      style={{ backgroundColor: selectedSubject.color }}
                    >
                      <Play
                        className={`w-5 h-5 ml-0.5 fill-current ${isLightColor(selectedSubject.color) ? 'text-[#1A0E05]' : 'text-white'}`}
                      />
                    </motion.button>
                  )}
                </div>
                {!isSmall && (
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs text-[var(--text-secondary)]">
                    <button
                      type="button"
                      onClick={() =>
                        window.dispatchEvent(
                          new CustomEvent('nexo:open-practice-log', {
                            detail: { subjectId: selectedSubject?.id ?? null },
                          })
                        )
                      }
                      className="px-3 py-1 rounded-full bg-[var(--surface-2)] hover:bg-[var(--surface-3)] text-[var(--text-primary)] font-medium whitespace-nowrap"
                    >
                      + Registrar questões
                    </button>
                    {selectedSubject && (
                      <button
                        type="button"
                        onClick={() => startTimer(selectedSubject.id, null, null, 'pomodoro')}
                        className="px-3 py-1 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] font-semibold whitespace-nowrap"
                      >
                        Iniciar Pomodoro
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}
          </>
        );

      case 'countdown': {
        const sourceDdays = metaLoaded ? ddays : data.ddays;
        const todayStartMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(data.todayIso);
        const todayStartMs = todayStartMatch
          ? new Date(Number(todayStartMatch[1]), Number(todayStartMatch[2]) - 1, Number(todayStartMatch[3]), 0, 0, 0, 0).getTime()
          : countdownNowMs;

        const computed = sourceDdays
          .map((dd) => {
            const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dd.date);
            const targetStartMs = m
              ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 0, 0, 0, 0).getTime()
              : todayStartMs;
            const daysLeft = Math.round((targetStartMs - todayStartMs) / 86_400_000);
            const isToday = daysLeft === 0;
            const isPast = daysLeft < 0;
            const targetBoundaryMs = isToday ? todayStartMs + 86_400_000 : targetStartMs;
            const remSec = Math.max(0, Math.floor((targetBoundaryMs - countdownNowMs) / 1000));
            const h = Math.floor((remSec % 86400) / 3600);
            const min = Math.floor((remSec % 3600) / 60);
            const sec = remSec % 60;
            const hhmmss = `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
            const label = isToday
              ? 'É hoje'
              : daysLeft === 1
                ? 'Amanhã'
                : daysLeft > 1
                  ? `${daysLeft} dias`
                  : `Há ${Math.abs(daysLeft)}d`;
            return { dd, daysLeft, isToday, isPast, hhmmss, label };
          })
          .sort((a, b) => {
            if (a.isPast !== b.isPast) return a.isPast ? 1 : -1;
            if (Number(b.dd.pinned) !== Number(a.dd.pinned)) {
              return Number(b.dd.pinned) - Number(a.dd.pinned);
            }
            return a.daysLeft - b.daysLeft;
          });

        const featured = computed.find((c) => !c.isPast) ?? computed[0] ?? null;
        const secondaryLimit = isSmall ? 2 : isLarge ? 6 : 4;
        const secondaryList = featured ? computed.filter((c) => c.dd.id !== featured.dd.id).slice(0, secondaryLimit) : [];

        return wrapWidget(
          w,
          <>
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-base font-display font-semibold flex items-center gap-2">
                <Hourglass className="w-4 h-4 text-[var(--accent)] shrink-0" />
                <span>Contagem Regressiva</span>
              </h3>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    navigate('/contagem');
                    window.setTimeout(() => window.dispatchEvent(new CustomEvent('enemhub:new-dday')), 60);
                  }}
                  aria-label="Adicionar evento na contagem regressiva"
                  className="px-2.5 py-1 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] text-[11px] font-semibold inline-flex items-center gap-1 hover:opacity-90 whitespace-nowrap"
                >
                  <Plus className="w-3 h-3" />
                  <span>Novo</span>
                </button>
                <button
                  type="button"
                  onClick={() => navigate('/contagem')}
                  className="text-xs text-[var(--accent)] flex items-center gap-1 hover:underline whitespace-nowrap"
                >
                  Ver tudo <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {!featured ? (
              <div className="py-6 text-center space-y-2.5">
                <p className="text-xs text-[var(--text-tertiary)]">
                  Nenhuma prova ou compromisso cadastrado ainda.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    navigate('/contagem');
                    window.setTimeout(() => window.dispatchEvent(new CustomEvent('enemhub:new-dday')), 60);
                  }}
                  className="px-4 py-1.5 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Adicionar evento</span>
                </button>
              </div>
            ) : (
              <div className="space-y-2.5">
                <button
                  type="button"
                  onClick={() => navigate('/contagem')}
                  className="w-full text-left rounded-2xl bg-[var(--surface-2)]/75 hover:bg-[var(--surface-2)] px-4 py-3 flex items-center justify-between gap-3 transition-colors"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)] truncate">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: featured.dd.color || '#FF7A1F' }}
                      />
                      <span className="truncate">{featured.dd.title}</span>
                    </div>
                    <div className="text-[11px] text-[var(--text-tertiary)] font-mono-tabular">
                      {formatDateBR(featured.dd.date)}
                      {!featured.isPast ? ` · ${featured.hhmmss}` : ' · Encerrado'}
                    </div>
                  </div>
                  <div
                    className={`text-xl sm:text-2xl font-display font-bold font-mono-tabular shrink-0 ${
                      featured.isToday
                        ? 'text-[var(--semantic-warning)]'
                        : featured.isPast
                          ? 'text-[var(--text-tertiary)]'
                          : 'text-[var(--accent)]'
                    }`}
                  >
                    {featured.label}
                  </div>
                </button>

                {secondaryList.length > 0 && (
                  <div className={isLarge ? 'grid grid-cols-1 md:grid-cols-2 gap-2' : 'space-y-1.5'}>
                    {secondaryList.map(({ dd, label, isToday, isPast }) => (
                      <button
                        key={dd.id}
                        type="button"
                        onClick={() => navigate('/contagem')}
                        className="w-full text-left px-3 py-2 rounded-xl bg-[var(--surface-2)]/45 hover:bg-[var(--surface-2)]/80 flex items-center justify-between gap-2 text-xs transition-colors"
                      >
                        <span className="flex items-center gap-2 min-w-0">
                          <span
                            className="w-2 h-2 rounded-full shrink-0"
                            style={{ backgroundColor: dd.color || '#FF7A1F' }}
                          />
                          <span className="font-medium truncate">{dd.title}</span>
                          <span className="text-[11px] text-[var(--text-tertiary)] font-mono-tabular shrink-0">
                            {formatDateBR(dd.date).slice(0, 5)}
                          </span>
                        </span>
                        <span
                          className={`font-mono-tabular font-semibold shrink-0 ${
                            isToday
                              ? 'text-[var(--semantic-warning)]'
                              : isPast
                                ? 'text-[var(--text-tertiary)]'
                                : 'text-[var(--text-primary)]'
                          }`}
                        >
                          {label}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </>
        );
      }

      case 'essays': {
        const displayEssays = isSmall ? recentEssays.slice(0, 1) : isLarge ? recentEssays.slice(0, 5) : recentEssays.slice(0, 3);
        const enemEssaysEvo = (data.essaysEvolution ?? []).filter((e) => !e.exam_board || e.exam_board === 'ENEM');
        return wrapWidget(
          w,
          <>
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-display font-semibold">Redações & Bancas</h3>
                {!isSmall && ((compStats?.avgTotal ?? data.kpis.essays_avg) !== null || (data.kpis.essays_avg_percent ?? null) !== null) && (
                  <p className="text-xs text-[var(--text-secondary)]">
                    {(compStats?.avgTotal ?? data.kpis.essays_avg) !== null ? (
                      <>
                        Média ENEM:{' '}
                        <strong className={bandColor(compStats?.avgTotal ?? data.kpis.essays_avg)}>
                          {compStats?.avgTotal ?? data.kpis.essays_avg} pts
                        </strong>
                        {compStats?.weakest ? ` · Foco: ${compStats.weakest.code} (${compStats.weakest.avg})` : ''}
                        {data.kpis.essays_avg_percent !== null && data.kpis.essays_avg_percent !== undefined
                          ? ` · Global ${data.kpis.essays_avg_percent}%`
                          : ''}
                      </>
                    ) : (
                      <>
                        Média global: <strong>{data.kpis.essays_avg_percent}%</strong>
                      </>
                    )}
                  </p>
                )}
              </div>
              <button type="button" onClick={() => navigate('/redacoes')} className="text-xs text-[var(--accent)] flex items-center gap-1 hover:underline shrink-0 whitespace-nowrap">
                Ver Redações <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {recentEssays.length === 0 ? (
              <div className="py-8 text-center space-y-2">
                <p className="text-sm text-[var(--text-tertiary)]">Nenhuma redação registrada ainda.</p>
                <button
                  type="button"
                  onClick={() => navigate('/redacoes')}
                  className="px-4 py-1.5 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold"
                >
                  Adicionar primeira redação
                </button>
              </div>
            ) : isSmall ? (
              <div className="p-3.5 rounded-xl bg-[var(--surface-2)]/45 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-[10px] font-semibold uppercase tracking-wide text-[var(--text-tertiary)]">Última redação</span>
                      <BoardBadge board={displayEssays[0].exam_board ?? 'ENEM'} />
                    </div>
                    <div className="text-sm font-semibold truncate mt-0.5">{displayEssays[0].theme}</div>
                    <div className="text-[11px] text-[var(--text-secondary)]">
                      {formatDateBR(displayEssays[0].done_date)}
                      {displayEssays[0].line_count ? ` · ${displayEssays[0].line_count}L` : ''}
                      {displayEssays[0].grader_name ? ` · ${displayEssays[0].grader_name}` : ''}
                    </div>
                  </div>
                  <div className={`text-xl font-display font-bold tabular-nums shrink-0 ${bandColor(displayEssays[0].total, displayEssays[0].exam_board ?? 'ENEM')}`}>
                    {formatEssayScore(displayEssays[0].total, displayEssays[0].max_score, displayEssays[0].exam_board ?? 'ENEM')}
                  </div>
                </div>
                {displayEssays[0].total !== null && (!displayEssays[0].exam_board || displayEssays[0].exam_board === 'ENEM') && (
                  <div className="grid grid-cols-5 gap-1 pt-1">
                    {(['c1', 'c2', 'c3', 'c4', 'c5'] as const).map((k, idx) => (
                      <div key={k} className="rounded-lg bg-[var(--surface-1)]/75 py-1 text-center">
                        <div className="text-[9px] text-[var(--text-tertiary)]">C{idx + 1}</div>
                        <div className="text-[11px] font-mono-tabular font-semibold">{displayEssays[0][k] ?? '—'}</div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-4">
                {compStats && (
                  <div className="grid grid-cols-5 gap-2">
                    {(['c1', 'c2', 'c3', 'c4', 'c5'] as const).map((k, idx) => {
                      const val = compStats.averages[k];
                      const isWeakest = compStats.weakest?.code === `C${idx + 1}`;
                      const pct = Math.min(100, Math.round((val / 200) * 100));
                      return (
                        <div key={k} className="rounded-xl bg-[var(--surface-2)]/75 p-2 space-y-1">
                          <div className="flex items-center justify-between text-[10px]">
                            <span className={`font-bold ${isWeakest ? 'text-[var(--semantic-warning)]' : 'text-[var(--text-secondary)]'}`}>
                              C{idx + 1}
                            </span>
                            <span className="font-mono-tabular font-semibold">{val}</span>
                          </div>
                          <div className="h-1.5 rounded-full bg-[var(--surface-1)] overflow-hidden">
                            <div
                              className="h-full rounded-full"
                              style={{
                                width: `${pct}%`,
                                backgroundColor: isWeakest ? 'var(--semantic-warning)' : 'var(--accent)',
                              }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {isLarge && enemEssaysEvo.length > 0 && (
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                    <div className="lg:col-span-4 h-52">
                      <ResponsiveContainer width="100%" height="100%">
                        <LineChart data={enemEssaysEvo}>
                          <CartesianGrid stroke="var(--border-hairline)" strokeDasharray="3 3" vertical={false} />
                          <XAxis dataKey="done_date" tickFormatter={(v) => formatDateBR(String(v)).slice(0, 5)} tick={{ fill: 'var(--text-tertiary)', fontSize: 10 }} axisLine={false} tickLine={false} />
                          <YAxis domain={[0, 1000]} tick={{ fill: 'var(--text-tertiary)', fontSize: 10 }} axisLine={false} tickLine={false} />
                          <Tooltip contentStyle={{ backgroundColor: 'var(--surface-1)', border: '1px solid var(--border-hairline)', borderRadius: 12, fontSize: 12 }} />
                          <Line type="monotone" dataKey="total" name="Nota Total ENEM" stroke="var(--accent)" strokeWidth={2.5} dot={{ r: 4 }} animationDuration={300} />
                        </LineChart>
                      </ResponsiveContainer>
                    </div>

                    <div className="lg:col-span-4 h-52">
                      <ResponsiveContainer width="100%" height="100%">
                        <RadarChart data={essayRadarData}>
                          <PolarGrid stroke="var(--border-hairline)" />
                          <PolarAngleAxis dataKey="comp" tick={{ fill: 'var(--text-secondary)', fontSize: 11 }} />
                          <Radar name="Última" dataKey="ultima" stroke="var(--accent)" fill="var(--accent)" fillOpacity={0.28} animationDuration={300} />
                          <Radar name="Média" dataKey="media" stroke="#4DA3FF" fill="#4DA3FF" fillOpacity={0.14} animationDuration={300} />
                          <Tooltip contentStyle={{ backgroundColor: 'var(--surface-1)', border: '1px solid var(--border-hairline)', borderRadius: 12, fontSize: 12 }} />
                        </RadarChart>
                      </ResponsiveContainer>
                    </div>

                    <div className="lg:col-span-4 space-y-2">
                      <div className="flex items-center gap-1 flex-wrap">
                        {COMPETENCIES.map((c) => (
                          <button
                            key={c.key}
                            type="button"
                            onClick={() => setActiveComps((prev) => ({ ...prev, [c.key]: !prev[c.key] }))}
                            className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border ${
                              activeComps[c.key]
                                ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--accent)]'
                                : 'border-[var(--border-hairline)] text-[var(--text-tertiary)]'
                            }`}
                          >
                            {c.code}
                          </button>
                        ))}
                      </div>
                      <div className="h-44">
                        <ResponsiveContainer width="100%" height="100%">
                          <LineChart data={enemEssaysEvo}>
                            <CartesianGrid stroke="var(--border-hairline)" strokeDasharray="3 3" vertical={false} />
                            <XAxis dataKey="done_date" tickFormatter={(v) => formatDateBR(String(v)).slice(0, 5)} tick={{ fill: 'var(--text-tertiary)', fontSize: 10 }} axisLine={false} tickLine={false} />
                            <YAxis domain={[0, 200]} ticks={[0, 40, 80, 120, 160, 200]} tick={{ fill: 'var(--text-tertiary)', fontSize: 10 }} axisLine={false} tickLine={false} />
                            <Tooltip contentStyle={{ backgroundColor: 'var(--surface-1)', border: '1px solid var(--border-hairline)', borderRadius: 12, fontSize: 12 }} />
                            {activeComps.c1 && <Line type="monotone" dataKey="c1" name="C1" stroke="#FF7A1F" strokeWidth={2} dot={{ r: 2.5 }} animationDuration={260} />}
                            {activeComps.c2 && <Line type="monotone" dataKey="c2" name="C2" stroke="#4DA3FF" strokeWidth={2} dot={{ r: 2.5 }} animationDuration={260} />}
                            {activeComps.c3 && <Line type="monotone" dataKey="c3" name="C3" stroke="#4CC38A" strokeWidth={2} dot={{ r: 2.5 }} animationDuration={260} />}
                            {activeComps.c4 && <Line type="monotone" dataKey="c4" name="C4" stroke="#F5B942" strokeWidth={2} dot={{ r: 2.5 }} animationDuration={260} />}
                            {activeComps.c5 && <Line type="monotone" dataKey="c5" name="C5" stroke="#EC407A" strokeWidth={2} dot={{ r: 2.5 }} animationDuration={260} />}
                          </LineChart>
                        </ResponsiveContainer>
                      </div>
                    </div>
                  </div>
                )}

                <div className="space-y-2">
                  <div className="text-xs font-medium text-[var(--text-secondary)]">
                    Últimas {displayEssays.length} redações
                  </div>
                  <div className={`grid grid-cols-1 ${isLarge ? 'md:grid-cols-2 lg:grid-cols-3' : ''} gap-2`}>
                    {displayEssays.map((ess) => {
                      const board = ess.exam_board ?? 'ENEM';
                      return (
                        <div
                          key={ess.id}
                          className="rounded-xl bg-[var(--surface-2)]/45 px-3 py-2.5 flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <BoardBadge board={board} />
                              <span className="text-xs font-semibold truncate">{ess.theme}</span>
                            </div>
                            <div className="text-[11px] text-[var(--text-tertiary)] truncate mt-0.5">
                              {formatDateBR(ess.done_date)}
                              {ess.line_count ? ` · ${ess.line_count}L` : ''}
                              {ess.grader_name ? ` · ${ess.grader_name}` : ''}
                            </div>
                          </div>
                          <span className={`text-sm font-display font-bold tabular-nums shrink-0 ${bandColor(ess.total, board)}`}>
                            {ess.total !== null ? formatEssayScore(ess.total, ess.max_score, board) : 'Aguard.'}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
          </>
        );
      }

      case 'exams': {
        const displayExams = isSmall ? recentExams.slice(0, 1) : isLarge ? recentExams.slice(0, 5) : recentExams.slice(0, 3);
        const enemExamsEvo = (data.examsEvolution ?? []).filter((e) => !e.exam_board || e.exam_board === 'ENEM');
        return wrapWidget(
          w,
          <>
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-base font-display font-semibold">Simulados & Vestibulares</h3>
              <button type="button" onClick={() => navigate('/simulados')} className="text-xs text-[var(--accent)] flex items-center gap-1 hover:underline shrink-0 whitespace-nowrap">
                Ver Simulados <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {recentExams.length === 0 ? (
              <div className="py-8 text-center space-y-2">
                <p className="text-sm text-[var(--text-tertiary)]">Nenhum simulado concluído ainda.</p>
                <button
                  type="button"
                  onClick={() => navigate('/simulados')}
                  className="px-4 py-1.5 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold"
                >
                  Registrar simulado
                </button>
              </div>
            ) : (
              <div className="space-y-4">
                {isLarge && enemExamsEvo.length > 0 && (
                  <div className="h-56">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={enemExamsEvo}>
                        <CartesianGrid stroke="var(--border-hairline)" strokeDasharray="3 3" vertical={false} />
                        <XAxis dataKey="date" tickFormatter={(v) => formatDateBR(String(v)).slice(0, 5)} tick={{ fill: 'var(--text-tertiary)', fontSize: 10 }} axisLine={false} tickLine={false} />
                        <YAxis domain={[0, 45]} tick={{ fill: 'var(--text-tertiary)', fontSize: 10 }} axisLine={false} tickLine={false} />
                        <Tooltip contentStyle={{ backgroundColor: 'var(--surface-1)', border: '1px solid var(--border-hairline)', borderRadius: 12, fontSize: 12 }} />
                        <Line type="monotone" dataKey="lc_correct" name="Linguagens" stroke="#C8B560" strokeWidth={2} dot={{ r: 3 }} animationDuration={260} />
                        <Line type="monotone" dataKey="ch_correct" name="Humanas" stroke="#29B6F6" strokeWidth={2} dot={{ r: 3 }} animationDuration={260} />
                        <Line type="monotone" dataKey="cn_correct" name="Natureza" stroke="#43A047" strokeWidth={2} dot={{ r: 3 }} animationDuration={260} />
                        <Line type="monotone" dataKey="mt_correct" name="Matemática" stroke="#B71C1C" strokeWidth={2} dot={{ r: 3 }} animationDuration={260} />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                )}

                <div className={`grid grid-cols-1 ${isLarge ? 'md:grid-cols-2 lg:grid-cols-3' : ''} gap-2`}>
                  {displayExams.map((ex) => {
                    const pct = ex.total_questions > 0 ? Math.round((ex.total_correct / ex.total_questions) * 100) : 0;
                    const bookletCfg = ENEM_BOOKLET_COLORS.find((c) => c.name === ex.booklet_color);
                    const board = ex.exam_board ?? 'ENEM';
                    const targetRoute = ex.enem_year
                      ? `/enem?board=enem&year=${ex.enem_year}`
                      : board === 'UNIRV' && ex.exam_edition
                      ? `/enem?board=unirv&edition=${encodeURIComponent(ex.exam_edition)}`
                      : board === 'UFG' && ex.exam_edition
                      ? `/enem?board=ufg&edition=${encodeURIComponent(ex.exam_edition)}`
                      : board === 'FUVEST'
                      ? ex.exam_edition
                        ? `/enem?board=fuvest&edition=${encodeURIComponent(ex.exam_edition)}`
                        : '/enem?board=fuvest'
                      : `/simulados/${ex.id}`;
                    return (
                      <button
                        key={ex.id}
                        type="button"
                        onClick={() => navigate(targetRoute)}
                        className="w-full text-left rounded-xl bg-[var(--surface-2)]/45 hover:bg-[var(--surface-2)]/75 p-3 flex items-center justify-between gap-2 transition-colors"
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex items-center gap-1.5">
                            <BoardBadge board={board} />
                            <span className="text-xs font-semibold truncate">{ex.name}</span>
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-[var(--text-secondary)]">
                            <span>{formatDateBR(ex.date)}</span>
                            <span>· {ex.delivery_mode === 'printed' ? 'Impresso' : 'Digital'}</span>
                            {ex.shift_kind && (
                              <span className="capitalize">· {ex.shift_kind}</span>
                            )}
                            {ex.foreign_language && (
                              <span>· {ex.foreign_language}</span>
                            )}
                            {ex.duration_sec && ex.duration_sec > 0 ? (
                              <span className="font-mono-tabular">· {formatHM(ex.duration_sec)}</span>
                            ) : null}
                            {bookletCfg ? (
                              <span
                                className="px-1.5 py-0.2 rounded-full font-semibold"
                                style={{ backgroundColor: bookletCfg.hex, color: bookletCfg.textHex }}
                              >
                                {bookletCfg.name}
                              </span>
                            ) : ex.booklet_color ? (
                              <span className="px-1.5 py-0.2 rounded-full bg-[var(--surface-1)] border border-[var(--border-hairline)] font-semibold">
                                {ex.booklet_color}
                              </span>
                            ) : null}
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="text-sm font-display font-bold text-[var(--accent)] tabular-nums">{pct}%</div>
                          <div className="text-[10px] text-[var(--text-tertiary)] font-mono-tabular">
                            {ex.total_correct}/{ex.total_questions}
                            {ex.total_annulled && ex.total_annulled > 0 ? ` (-${ex.total_annulled})` : ''}
                            {ex.avg_tri ? ` · TRI ${Math.round(ex.avg_tri)}` : ''}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </>
        );
      }

      case 'areas':
        return wrapWidget(
          w,
          <>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Compass className="w-4 h-4 text-[var(--accent)]" />
                <div>
                  <h3 className="text-base font-display font-semibold">Raio-X das 4 Áreas ENEM</h3>
                  {!isSmall && (
                    <p className="text-xs text-[var(--text-secondary)]">
                      Tempo de estudo no período + precisão válida (descontando anuladas) e TRI
                    </p>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => navigate('/enem')}
                className="text-xs text-[var(--accent)] flex items-center gap-1 hover:underline whitespace-nowrap"
              >
                Provas Anteriores <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className={`grid grid-cols-2 ${isSmall ? 'gap-2' : 'lg:grid-cols-4 gap-3'}`}>
              {areaPerf.map((ap) => {
                const meta = getExamBlockMeta(ap.area);
                const color = meta.color;
                return (
                  <div
                    key={ap.area}
                    className="rounded-xl bg-[var(--surface-2)]/45 p-3.5 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: color }} />
                        <span className="text-xs font-bold truncate">{isSmall ? ap.area : meta.name}</span>
                      </div>
                      <span className="text-sm font-display font-bold tabular-nums" style={{ color }}>
                        {ap.avg_pct !== null ? `${ap.avg_pct}%` : '—'}
                      </span>
                    </div>

                    <div className="h-1.5 rounded-full bg-[var(--surface-1)] overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all"
                        style={{ width: `${ap.avg_pct ?? 0}%`, backgroundColor: color }}
                      />
                    </div>

                    <div className="flex items-center justify-between text-[11px] text-[var(--text-secondary)] font-mono-tabular">
                      <span>Estudo: {formatHM(ap.study_sec)}</span>
                      <span>
                        {ap.valid_questions > 0 ? `${ap.correct}/${ap.valid_questions}` : 'Sem prova'}
                        {ap.annulled > 0 ? ` (-${ap.annulled})` : ''}
                      </span>
                    </div>

                    {!isSmall && (
                      <div className="flex items-center justify-between text-[10px] text-[var(--text-tertiary)] pt-1 border-t border-[var(--border-hairline)] font-mono-tabular">
                        <span>Média TRI: {ap.avg_tri ?? '—'}</span>
                        <span>Última: {ap.last_tri ?? '—'}</span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {isLarge && areaPerf.some((a) => a.valid_questions > 0) && (
              <div className="h-44 pt-1">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={areaPerf.map((a) => ({
                      area: getExamBlockMeta(a.area).name,
                      aproveitamento: a.avg_pct ?? 0,
                      horas: Number((a.study_sec / 3600).toFixed(1)),
                    }))}
                  >
                    <CartesianGrid stroke="var(--border-hairline)" strokeDasharray="3 3" vertical={false} />
                    <XAxis dataKey="area" tick={{ fill: 'var(--text-tertiary)', fontSize: 11 }} axisLine={false} tickLine={false} />
                    <YAxis domain={[0, 100]} unit="%" tick={{ fill: 'var(--text-tertiary)', fontSize: 10 }} axisLine={false} tickLine={false} />
                    <Tooltip contentStyle={{ backgroundColor: 'var(--surface-1)', border: '1px solid var(--border-hairline)', borderRadius: 12, fontSize: 12 }} />
                    <Bar dataKey="aproveitamento" name="Aproveitamento válido (%)" fill="var(--accent)" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </>
        );

      case 'didactic': {
        const paceVal = paceStats?.avgMinPerQuestion;
        const paceGood = paceVal !== null && paceVal !== undefined && paceVal <= (paceStats?.enemBenchmarkMin ?? 3);
        return wrapWidget(
          w,
          <>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Gauge className="w-4 h-4 text-[var(--accent)]" />
                <h3 className="text-base font-display font-semibold">Coach Didático & Ritmo</h3>
              </div>
              {dayOffStats?.isTodayDayOff && (
                <span className="inline-flex items-center gap-1 text-[var(--semantic-info)] text-xs font-medium">
                  <Coffee className="w-3.5 h-3.5" /> Hoje: Day Off
                </span>
              )}
            </div>

            <div className={`grid ${isSmall ? 'grid-cols-1 gap-2' : 'grid-cols-2 gap-3'}`}>
              <div className="rounded-xl bg-[var(--surface-2)]/45 p-3 space-y-1">
                <div className="text-[11px] font-medium text-[var(--text-tertiary)]">Ritmo por questão</div>
                <div className="flex items-baseline gap-1.5">
                  <span className={`text-xl font-display font-bold tabular-nums ${paceVal ? (paceGood ? 'text-[var(--semantic-success)]' : 'text-[var(--semantic-warning)]') : ''}`}>
                    {paceVal !== null && paceVal !== undefined ? `${paceVal} min` : '—'}
                  </span>
                  <span className="text-[11px] text-[var(--text-tertiary)]">/ meta 3.0 min</span>
                </div>
                <p className="text-[11px] text-[var(--text-secondary)]">
                  {paceVal
                    ? paceGood
                      ? 'Ritmo competitivo dentro do padrão ENEM.'
                      : 'Treine blocos cronometrados para baixar de 3 min/q.'
                    : 'Use o cronômetro nos simulados para medir seu ritmo.'}
                </p>
              </div>

              <div className="rounded-xl bg-[var(--surface-2)]/45 p-3 space-y-1">
                <div className="text-[11px] font-medium text-[var(--text-tertiary)]">Impresso vs Digital</div>
                <div className="flex items-center justify-between text-xs pt-0.5">
                  <span>Impresso ({deliveryStats?.printed ?? 0})</span>
                  <strong className="font-mono-tabular text-[var(--accent)]">
                    {deliveryStats?.printedAvgPct !== null && deliveryStats?.printedAvgPct !== undefined ? `${deliveryStats.printedAvgPct}%` : '—'}
                  </strong>
                </div>
                <div className="flex items-center justify-between text-xs">
                  <span>Digital ({deliveryStats?.digital ?? 0})</span>
                  <strong className="font-mono-tabular text-[var(--semantic-info)]">
                    {deliveryStats?.digitalAvgPct !== null && deliveryStats?.digitalAvgPct !== undefined ? `${deliveryStats.digitalAvgPct}%` : '—'}
                  </strong>
                </div>
              </div>

              {!isSmall && (
                <>
                  <div className="rounded-xl bg-[var(--surface-2)]/45 p-3 space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] font-medium text-[var(--text-tertiary)]">
                      <span className="flex items-center gap-1"><Flame className="w-3 h-3 text-[var(--accent)]" /> Ofensiva de Questões</span>
                      <button type="button" onClick={() => navigate('/ofensiva')} className="text-[var(--accent)] hover:underline">
                        Abrir
                      </button>
                    </div>
                    <div className="flex items-baseline justify-between">
                      <span className="text-lg font-display font-bold tabular-nums">
                        {questionStreakSummary?.currentStreak ?? 0}d · {questionStreakSummary?.daysHit ?? 0}/{questionStreakSummary?.daysEligible ?? 0} meta
                      </span>
                      <span className="text-xs font-mono-tabular text-[var(--accent)]">{questionStreakSummary?.monthlyProgressPct ?? 0}%</span>
                    </div>
                    <div className="h-1.5 rounded-full bg-[var(--surface-1)] overflow-hidden">
                      <div className="h-full rounded-full bg-[var(--accent)]" style={{ width: `${questionStreakSummary?.monthlyProgressPct ?? 0}%` }} />
                    </div>
                  </div>

                  <div className="rounded-xl bg-[var(--surface-2)]/45 p-3 space-y-1">
                    <div className="flex items-center justify-between text-[11px] font-medium text-[var(--text-tertiary)]">
                      <span className="flex items-center gap-1"><Award className="w-3 h-3" /> Prioridade C1–C5</span>
                      <span className="text-[var(--text-tertiary)]">{dayOffStats?.totalInMonth ?? 0} Day Off(s)</span>
                    </div>
                    {compStats?.weakest ? (
                      <div className="text-xs space-y-0.5 pt-0.5">
                        <div>
                          Reforçar <strong className="text-[var(--semantic-warning)]">{compStats.weakest.code}</strong> ({compStats.weakest.avg}/200)
                        </div>
                        <div className="text-[var(--text-secondary)]">
                          Ponto forte: <strong className="text-[var(--semantic-success)]">{compStats.strongest?.code}</strong> ({compStats.strongest?.avg}/200)
                        </div>
                      </div>
                    ) : (
                      <p className="text-[11px] text-[var(--text-secondary)] pt-0.5">
                        Cadastre redações corrigidas para destravar prioridades C1–C5.
                      </p>
                    )}
                  </div>
                </>
              )}
            </div>
          </>
        );
      }

      case 'tasks':
        return wrapWidget(
          w,
          <>
            <div className="flex items-center justify-between">
              <h3 className="text-base font-display font-semibold">Afazeres & Próximos 7 dias</h3>
              <button type="button" onClick={() => navigate('/todo')} className="text-xs text-[var(--accent)] flex items-center gap-1 hover:underline whitespace-nowrap">
                Ver To-Do <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className={`grid grid-cols-1 ${isSmall ? '' : 'md:grid-cols-2'} gap-4`}>
              <div className="space-y-2">
                <div className="text-xs font-medium text-[var(--text-secondary)]">Hoje ({data.todayTasks.length})</div>
                {data.todayTasks.length === 0 ? (
                  <p className="text-xs text-[var(--text-tertiary)] py-3">Nenhuma tarefa para hoje.</p>
                ) : (
                  <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                    {(isSmall ? data.todayTasks.slice(0, 4) : data.todayTasks).map((t) => (
                      <div key={t.id} className="flex items-center gap-2.5 py-1.5 text-sm">
                        <button
                          type="button"
                          aria-label={`Marcar tarefa ${t.title}`}
                          onClick={() => toggleTodayTask(t.id, t.done)}
                          className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition-colors ${
                            t.done ? 'bg-[var(--accent)] border-[var(--accent)] text-[var(--accent-fg)]' : 'border-[var(--border-hairline)]'
                          }`}
                        >
                          {t.done === 1 && <Check className="w-3.5 h-3.5" />}
                        </button>
                        <span className="w-1 h-4 rounded-full shrink-0" style={{ backgroundColor: t.subject_color }} />
                        <span className={`truncate flex-1 ${t.done ? 'line-through text-[var(--text-tertiary)]' : ''}`}>{t.title}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {!isSmall && (
                <div className="space-y-2">
                  <div className="text-xs font-medium text-[var(--text-secondary)]">Próximos 7 dias</div>
                  <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                    {data.upcoming.exams.map((ex) => (
                      <button
                        key={`ex-${ex.id}`}
                        type="button"
                        onClick={() => navigate(`/simulados/${ex.id}`)}
                        className="w-full text-left px-3 py-2 rounded-xl bg-[var(--accent-soft)] border border-[var(--accent)]/30 flex items-center justify-between gap-2 text-xs"
                      >
                        <span className="flex items-center gap-2 font-medium truncate">
                          <ClipboardCheck className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
                          <span className="truncate">{ex.name}</span>
                        </span>
                        <span className="font-mono-tabular text-[var(--accent)] shrink-0">{formatDateBR(ex.date).slice(0, 5)}</span>
                      </button>
                    ))}
                    {data.upcoming.events.map((ev) => (
                      <button
                        key={`ev-${ev.id}`}
                        type="button"
                        onClick={() => navigate('/calendario')}
                        className="w-full text-left px-3 py-1.5 rounded-xl bg-[var(--surface-2)]/80 flex items-center justify-between gap-2 text-xs"
                      >
                        <span className="flex items-center gap-2 truncate">
                          <CalIcon className="w-3.5 h-3.5 text-[var(--text-tertiary)] shrink-0" />
                          <span className="truncate">{ev.title}</span>
                        </span>
                        <span className="font-mono-tabular text-[var(--text-tertiary)] shrink-0">{formatDateBR(ev.start_date).slice(0, 5)}</span>
                      </button>
                    ))}
                    {data.upcoming.tasks.map((ut) => (
                      <div key={`ut-${ut.id}`} className="px-3 py-1.5 rounded-xl bg-[var(--surface-2)]/80 flex items-center justify-between gap-2 text-xs">
                        <span className="truncate">{ut.title}</span>
                        <span className="font-mono-tabular text-[var(--text-tertiary)] shrink-0">{formatDateBR(ut.date).slice(0, 5)}</span>
                      </div>
                    ))}
                    {data.upcoming.exams.length === 0 && data.upcoming.events.length === 0 && data.upcoming.tasks.length === 0 && (
                      <p className="text-xs text-[var(--text-tertiary)] py-3">Nada agendado para os próximos 7 dias.</p>
                    )}
                  </div>
                </div>
              )}
            </div>
          </>
        );

      case 'heatmap':
        return wrapWidget(
          w,
          <>
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-display font-semibold">Mapa de Consistência & Day Off</h3>
                {!isSmall && (
                  <p className="text-xs text-[var(--text-secondary)]">Clique em qualquer dia para detalhar horas ou marcar Day Off</p>
                )}
              </div>
              <button type="button" onClick={() => navigate('/timer?tab=estatisticas')} className="text-xs text-[var(--accent)] flex items-center gap-1 hover:underline shrink-0 whitespace-nowrap">
                Estatísticas <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="grid grid-cols-7 gap-1 text-center text-[10px] text-[var(--text-tertiary)]">
              {['S', 'T', 'Q', 'Q', 'S', 'S', 'D'].map((wd, i) => (
                <div key={i}>{wd}</div>
              ))}
            </div>

            <div className="grid grid-cols-7 gap-1.5">
              {calendarCells.map((cell) => {
                const isToday = cell.iso === data.todayIso;
                return (
                  <button
                    key={cell.iso}
                    type="button"
                    onClick={() => setDayDrawerDate(cell.iso)}
                    title={
                      cell.isDayOff
                        ? `${formatDateBR(cell.iso)} · DAY OFF${cell.dayOffNote ? ` (${cell.dayOffNote})` : ''}`
                        : `${formatDateBR(cell.iso)} · ${formatHMS(cell.total_sec)}`
                    }
                    className={`${isSmall ? 'h-8' : 'h-10'} rounded-xl flex flex-col items-center justify-center relative transition-transform hover:scale-[1.03] ${
                      !cell.inMonth ? 'opacity-30' : ''
                    } ${isToday ? 'ring-1 ring-[var(--text-primary)]' : ''} ${
                      cell.isDayOff ? 'ring-1 ring-[var(--semantic-info)]/60' : ''
                    }`}
                    style={{
                      backgroundColor: cell.isDayOff && cell.level === 0 ? 'rgba(77, 163, 255, 0.16)' : HEAT_VARS[cell.level],
                    }}
                  >
                    <span className="text-[11px] font-mono-tabular font-medium leading-none">{cell.dayNum}</span>
                    {cell.isDayOff ? (
                      <span className="text-[8px] font-bold uppercase text-[var(--semantic-info)] leading-none mt-0.5">OFF</span>
                    ) : !isSmall && (cell.essays > 0 || cell.exams > 0) ? (
                      <div className="flex items-center gap-0.5 mt-0.5">
                        {cell.essays > 0 && <span className="w-1.5 h-1.5 rounded-full bg-[#EC407A]" />}
                        {cell.exams > 0 && <span className="w-1.5 h-1.5 rounded-full bg-[#4DA3FF]" />}
                      </div>
                    ) : null}
                  </button>
                );
              })}
            </div>

            {!isSmall && (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] text-[var(--text-secondary)]">
                <div className="flex items-center gap-2">
                  {[['0+', 1], ['4+', 2], ['7+', 3], ['10+', 4], ['12+', 5]].map(([lbl, lvl]) => (
                    <span key={String(lbl)} className="flex items-center gap-1">
                      <span className="w-2.5 h-2.5 rounded-sm inline-block" style={{ backgroundColor: HEAT_VARS[Number(lvl)] }} />
                      {lbl}
                    </span>
                  ))}
                </div>
                <div className="flex items-center gap-3">
                  <span className="flex items-center gap-1 text-[var(--semantic-info)] font-medium">
                    <Coffee className="w-3 h-3" /> Day Off ({dayOffStats?.totalInMonth ?? 0})
                  </span>
                  <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-[#EC407A]" /> Redação</span>
                  <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-[#4DA3FF]" /> Simulado</span>
                </div>
              </div>
            )}
          </>
        );

      case 'daily': {
        const series = isSmall ? data.dailySeries.slice(-7) : data.dailySeries;
        return wrapWidget(
          w,
          <>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-base font-display font-semibold">Horas por Dia</h3>
              <div className="inline-flex rounded-full bg-[var(--surface-2)]/80 border border-[var(--border-hairline)] p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setDailyChartMode('stacked')}
                  className={`px-2.5 py-0.5 rounded-full font-semibold whitespace-nowrap ${
                    dailyChartMode === 'stacked' ? 'bg-[var(--accent)] text-[var(--accent-fg)]' : 'text-[var(--text-secondary)]'
                  }`}
                >
                  Barras
                </button>
                <button
                  type="button"
                  onClick={() => setDailyChartMode('cumulative')}
                  className={`px-2.5 py-0.5 rounded-full font-semibold whitespace-nowrap ${
                    dailyChartMode === 'cumulative' ? 'bg-[var(--accent)] text-[var(--accent-fg)]' : 'text-[var(--text-secondary)]'
                  }`}
                >
                  Acumulado
                </button>
              </div>
            </div>
            <div className={isSmall ? 'h-44' : 'h-60'}>
              <ResponsiveContainer width="100%" height="100%">
                {dailyChartMode === 'cumulative' ? (
                  <AreaChart data={series}>
                    <CartesianGrid stroke="var(--border-hairline)" strokeDasharray="3 3" vertical={false} />
                    <XAxis dataKey="label" tick={{ fill: 'var(--text-tertiary)', fontSize: 10 }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fill: 'var(--text-tertiary)', fontSize: 10 }} axisLine={false} tickLine={false} unit="h" />
                    <Tooltip contentStyle={{ backgroundColor: 'var(--surface-1)', border: '1px solid var(--border-hairline)', borderRadius: 12, fontSize: 12 }} />
                    <Area
                      type="monotone"
                      dataKey="cumulative_hours"
                      name="Acumulado (h)"
                      stroke="var(--accent)"
                      fill="var(--accent)"
                      fillOpacity={0.22}
                      strokeWidth={2.5}
                    />
                  </AreaChart>
                ) : (
                  <BarChart data={series}>
                    <CartesianGrid stroke="var(--border-hairline)" strokeDasharray="3 3" vertical={false} />
                    <XAxis dataKey="label" tick={{ fill: 'var(--text-tertiary)', fontSize: 10 }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fill: 'var(--text-tertiary)', fontSize: 10 }} axisLine={false} tickLine={false} unit="h" />
                    <Tooltip contentStyle={{ backgroundColor: 'var(--surface-1)', border: '1px solid var(--border-hairline)', borderRadius: 12, fontSize: 12 }} />
                    {data.bySubject.map((s) => (
                      <Bar key={s.subject_id} dataKey={`sub_${s.subject_id}`} name={s.name} stackId="a" fill={s.color} radius={[2, 2, 0, 0]} isAnimationActive={false} />
                    ))}
                  </BarChart>
                )}
              </ResponsiveContainer>
            </div>
          </>
        );
      }

      case 'subjects':
        return wrapWidget(
          w,
          <>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-base font-display font-semibold">Tempo por Matéria & Área</h3>
              {!isSmall && (
                <div className="flex flex-wrap items-center gap-1">
                  {(['ALL', 'MT', 'CN', 'CH', 'LC', 'RED'] as const).map((ar) => (
                    <button
                      key={ar}
                      type="button"
                      onClick={() => setAreaFilter(ar)}
                      className={`px-2.5 py-1 rounded-full text-[11px] font-medium transition-colors whitespace-nowrap ${
                        areaFilter === ar ? 'bg-[var(--accent)] text-[var(--accent-fg)]' : 'bg-[var(--surface-2)]/80 text-[var(--text-secondary)]'
                      }`}
                    >
                      {ar === 'ALL' ? 'Todas' : ENEM_AREA_LABELS[ar]}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {filteredSubjects.length === 0 ? (
              <p className="text-sm text-[var(--text-tertiary)] py-8 text-center">Nenhum tempo registrado neste filtro.</p>
            ) : isSmall ? (
              <div className="space-y-2.5">
                {filteredSubjects.slice(0, 4).map((s) => {
                  const max = filteredSubjects[0]?.total_sec || 1;
                  const pct = Math.round((s.total_sec / max) * 100);
                  return (
                    <div key={s.subject_id} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium truncate pr-2">{s.name}</span>
                        <span className="font-mono-tabular text-[var(--text-secondary)]">{formatHM(s.total_sec)}</span>
                      </div>
                      <div className="h-1.5 rounded-full bg-[var(--surface-2)] overflow-hidden">
                        <div className="h-full rounded-full" style={{ width: `${pct}%`, backgroundColor: s.color }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-center">
                <div className="sm:col-span-5 h-48">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie data={filteredSubjects} dataKey="total_sec" nameKey="name" innerRadius={46} outerRadius={72} paddingAngle={2} isAnimationActive={false}>
                        {filteredSubjects.map((s) => (
                          <Cell key={s.subject_id} fill={s.color} stroke="none" />
                        ))}
                      </Pie>
                      <Tooltip
                        formatter={(val: unknown) => formatHMS(Number(val))}
                        contentStyle={{ backgroundColor: 'var(--surface-1)', border: '1px solid var(--border-hairline)', borderRadius: 12, fontSize: 12 }}
                      />
                    </PieChart>
                  </ResponsiveContainer>
                </div>

                <div className="sm:col-span-7 space-y-2.5 max-h-52 overflow-y-auto pr-1">
                  {filteredSubjects.slice(0, isLarge ? 10 : 7).map((s) => {
                    const max = filteredSubjects[0]?.total_sec || 1;
                    const pct = Math.round((s.total_sec / max) * 100);
                    return (
                      <div key={s.subject_id} className="space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-medium truncate pr-2">{s.name}</span>
                          <span className="font-mono-tabular text-[var(--text-secondary)]">{formatHM(s.total_sec)}</span>
                        </div>
                        <div className="h-1.5 rounded-full bg-[var(--surface-2)] overflow-hidden">
                          <div className="h-full rounded-full" style={{ width: `${pct}%`, backgroundColor: s.color }} />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </>
        );

      case 'hourly':
        return wrapWidget(
          w,
          <>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Clock className="w-4 h-4 text-[var(--accent)]" />
                <h3 className="text-base font-display font-semibold">Padrão por Horário (24h)</h3>
              </div>
              {peakHour.minutes > 0 && (
                <span className="text-[var(--accent)] text-xs font-semibold font-mono-tabular">
                  Pico: {peakHour.label} ({peakHour.minutes}m)
                </span>
              )}
            </div>

            {hourlyDist.every((h) => h.minutes === 0) ? (
              <p className="text-sm text-[var(--text-tertiary)] py-8 text-center">Estude com o timer para mapear seu horário nobre.</p>
            ) : isSmall ? (
              <div className="space-y-2">
                {hourlyDist
                  .filter((h) => h.minutes > 0)
                  .sort((a, b) => b.minutes - a.minutes)
                  .slice(0, 4)
                  .map((h) => (
                    <div key={h.hour} className="flex items-center justify-between text-xs px-3 py-2 rounded-xl bg-[var(--surface-2)]/75">
                      <span className="font-mono-tabular font-semibold">{h.label}</span>
                      <span className="text-[var(--accent)] font-mono-tabular">{h.minutes} min</span>
                    </div>
                  ))}
              </div>
            ) : (
              <div className="space-y-3">
                <div className="grid grid-cols-3 gap-2 text-center text-[11px]">
                  <div className="rounded-xl bg-[var(--surface-2)]/75 px-2 py-1.5">
                    <span className="text-[var(--text-tertiary)]">Manhã (06–12) </span>
                    <strong className="font-mono-tabular">{periodMinutes.morning}m</strong>
                  </div>
                  <div className="rounded-xl bg-[var(--surface-2)]/75 px-2 py-1.5">
                    <span className="text-[var(--text-tertiary)]">Tarde (12–18) </span>
                    <strong className="font-mono-tabular">{periodMinutes.afternoon}m</strong>
                  </div>
                  <div className="rounded-xl bg-[var(--surface-2)]/75 px-2 py-1.5">
                    <span className="text-[var(--text-tertiary)]">Noite (18–06) </span>
                    <strong className="font-mono-tabular">{periodMinutes.night}m</strong>
                  </div>
                </div>
                <div className="h-44">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={hourlyDist}>
                      <CartesianGrid stroke="var(--border-hairline)" strokeDasharray="3 3" vertical={false} />
                      <XAxis dataKey="label" tick={{ fill: 'var(--text-tertiary)', fontSize: 10 }} axisLine={false} tickLine={false} interval={2} />
                      <YAxis tick={{ fill: 'var(--text-tertiary)', fontSize: 10 }} axisLine={false} tickLine={false} unit="m" />
                      <Tooltip
                        formatter={(val: unknown) => [`${val} min`, 'Foco']}
                        contentStyle={{ backgroundColor: 'var(--surface-1)', border: '1px solid var(--border-hairline)', borderRadius: 12, fontSize: 12 }}
                      />
                      <Bar dataKey="minutes" fill="var(--accent)" radius={[4, 4, 0, 0]} animationDuration={260} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            )}
          </>
        );

      case 'errors': {
        const es = data.errorStats ?? { total: 0, dueToday: 0, reviewedCount: 0, byReason: {}, byArea: {} };
        const reasons = Object.entries(es.byReason).sort((a, b) => b[1] - a[1]);
        return wrapWidget(
          w,
          <>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-[var(--accent)]" />
                <h3 className="text-base font-display font-semibold">Caderno de Erros</h3>
              </div>
              <button type="button" onClick={() => navigate('/erros')} className="text-xs text-[var(--accent)] flex items-center gap-1 hover:underline whitespace-nowrap">
                Revisar <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div className="rounded-xl bg-[var(--surface-2)]/75 p-2.5 text-center">
                <div className="text-[10px] text-[var(--text-tertiary)]">Total</div>
                <div className="text-lg font-display font-bold tabular-nums">{es.total}</div>
              </div>
              <div className="rounded-xl bg-[var(--accent-soft)] p-2.5 text-center">
                <div className="text-[10px] text-[var(--accent)]">P/ hoje</div>
                <div className="text-lg font-display font-bold text-[var(--accent)] tabular-nums">{es.dueToday}</div>
              </div>
              <div className="rounded-xl bg-[var(--surface-2)]/75 p-2.5 text-center">
                <div className="text-[10px] text-[var(--text-tertiary)]">Revisados</div>
                <div className="text-lg font-display font-bold text-[var(--semantic-success)] tabular-nums">{es.reviewedCount}</div>
              </div>
            </div>

            {!isSmall && reasons.length > 0 && (
              <div className="space-y-1.5">
                {reasons.map(([reason, count]) => (
                  <div key={reason} className="space-y-1 text-xs">
                    <div className="flex justify-between">
                      <span>{REASON_LABELS[reason] || reason}</span>
                      <span className="font-mono-tabular text-[var(--text-secondary)]">{count}</span>
                    </div>
                    <div className="h-1.5 rounded-full bg-[var(--surface-2)] overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[var(--accent)]"
                        style={{ width: `${Math.round((count / Math.max(1, es.total)) * 100)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </>
        );
      }

      case 'mentor': {
        const pendingCount = mentorOverview?.pendingCorrections.length ?? 0;
        const retestsDueCount =
          (mentorOverview?.retestsOverdue.length ?? 0) + (mentorOverview?.retestsToday.length ?? 0);
        const activeRulesCount = mentorOverview?.activeRulesCount ?? 0;
        const topRule = mentorOverview?.topRule ?? null;
        return wrapWidget(
          w,
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Sparkles className="w-4 h-4 text-[var(--accent)] shrink-0" />
                <h3 className="text-base font-display font-semibold truncate">Mentor de Correção</h3>
              </div>
              <button
                type="button"
                onClick={() => navigate('/mentor')}
                className="text-xs text-[var(--accent)] flex items-center gap-1 hover:underline whitespace-nowrap shrink-0"
              >
                Abrir Mentor <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div className="rounded-xl bg-[var(--surface-2)]/75 p-2.5 text-center">
                <div className="text-[10px] text-[var(--text-tertiary)]">Pendentes</div>
                <div className="text-lg font-display font-bold tabular-nums">{pendingCount}</div>
              </div>
              <div className="rounded-xl bg-[var(--accent-soft)] p-2.5 text-center">
                <div className="text-[10px] text-[var(--accent)]">Retestes hoje</div>
                <div className="text-lg font-display font-bold text-[var(--accent)] tabular-nums">
                  {retestsDueCount}
                </div>
              </div>
              <div className="rounded-xl bg-[var(--surface-2)]/75 p-2.5 text-center">
                <div className="text-[10px] text-[var(--text-tertiary)]">Regras</div>
                <div className="text-lg font-display font-bold tabular-nums">{activeRulesCount}</div>
              </div>
            </div>

            {topRule && (
              <div className="rounded-xl bg-[var(--surface-2)]/60 border border-[var(--border-hairline)] px-3 py-2 text-xs">
                <div className="flex items-center justify-between gap-2 text-[10px] text-[var(--text-tertiary)]">
                  <span>Regra mais reforçada</span>
                  <span className="font-mono-tabular text-[var(--accent)] font-semibold">
                    {topRule.times_reinforced}x
                  </span>
                </div>
                <p className="text-[var(--text-primary)] font-medium line-clamp-2 mt-0.5">{topRule.text}</p>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2 pt-0.5">
              <button
                type="button"
                onClick={() => navigate('/mentor')}
                className="px-3 py-1.5 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold hover:opacity-95 transition-opacity"
              >
                {pendingCount > 0 ? 'Corrigir agora' : 'Ver retestes'}
              </button>
              <button
                type="button"
                onClick={() => {
                  navigate('/mentor');
                  window.setTimeout(() => {
                    window.dispatchEvent(new CustomEvent('nexo:open-quick-mentor-error'));
                  }, 60);
                }}
                className="px-3 py-1.5 rounded-full bg-[var(--surface-2)] hover:bg-[var(--surface-3)] text-xs font-medium text-[var(--text-primary)] transition-colors"
              >
                Errei uma questão agora
              </button>
            </div>
          </div>
        );
      }

      case 'milestones': {
        const ms = data.milestoneSummary;
        const gam = data.gamification;
        const badgeTarget = ms?.equippedMilestone ?? ms?.highestUnlocked ?? ms?.nextMilestone;
        return wrapWidget(
          w,
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Award className="w-4 h-4 text-[var(--accent)] shrink-0" />
                <h3 className="text-base font-display font-semibold truncate">Marcos & Gamificação</h3>
              </div>
              <button
                type="button"
                onClick={() => navigate('/marcos')}
                className="text-xs text-[var(--accent)] flex items-center gap-1 hover:underline whitespace-nowrap shrink-0"
              >
                Abrir central <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {ms ? (
              <>
                <div className="flex items-center gap-3">
                  {badgeTarget && (
                    <MilestoneBadgeArt
                      tier={badgeTarget.tier}
                      unlocked={Boolean(ms.equippedMilestone || ms.highestUnlocked)}
                      equipped={Boolean(ms.equippedMilestone)}
                      size={56}
                      idSuffix="dash-widget"
                    />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="text-xs text-[var(--text-secondary)] truncate font-mono-tabular">
                      {gam
                        ? `Nível ${gam.level} · ${gam.rankTitle} · ${gam.totalXp.toLocaleString('pt-BR')} XP`
                        : `${ms.unlockedCount}/${ms.totalCount} desbloqueados · ${ms.subjectsTrackedCount} matérias`}
                    </div>
                    <div className="text-lg font-display font-bold tabular-nums">
                      {ms.totalStudyHours.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}h acumuladas
                    </div>
                    <div className="text-[11px] font-medium truncate" style={{ color: ms.equippedMilestone?.colorHex || 'var(--text-tertiary)' }}>
                      {ms.equippedMilestone
                        ? `Equipado: ${ms.equippedMilestone.badgeName}`
                        : ms.nextMilestone
                          ? `Próximo: ${ms.nextMilestone.title} (${ms.nextMilestone.hoursThreshold}h)`
                          : 'Todos os marcos concluídos'}
                      {gam ? ` · ${ms.unlockedCount}/${ms.totalCount} marcos` : ''}
                    </div>
                  </div>
                </div>

                {gam && (
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px] text-[var(--text-secondary)]">
                      <span>Nível {gam.level} → {gam.level + 1}</span>
                      <span className="font-mono-tabular font-semibold text-[var(--accent)]">
                        {gam.xpIntoLevel.toLocaleString('pt-BR')} / {gam.xpNeededForLevel.toLocaleString('pt-BR')} XP
                      </span>
                    </div>
                    <div className="h-1.5 rounded-full bg-[var(--surface-2)] overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all bg-[var(--accent)]"
                        style={{ width: `${gam.levelProgressPct}%` }}
                      />
                    </div>
                  </div>
                )}

                {ms.nextMilestone && (
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px] text-[var(--text-secondary)]">
                      <span>Rumo a {ms.nextMilestone.hoursThreshold}h ({ms.nextMilestone.badgeName})</span>
                      <span className="font-mono-tabular font-semibold">{ms.progressToNextPct}%</span>
                    </div>
                    <div className="h-1.5 rounded-full bg-[var(--surface-2)] overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all"
                        style={{ width: `${ms.progressToNextPct}%`, backgroundColor: ms.nextMilestone.colorHex }}
                      />
                    </div>
                  </div>
                )}

                {gam && (
                  <div className="pt-2 border-t border-[var(--border-hairline)] flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-secondary)] font-mono-tabular">
                    <span>+{gam.todayXp} XP hoje</span>
                    <span>
                      {gam.completedDailyQuestsCount}/{gam.totalDailyQuestsCount} missões do dia · {gam.unlockedAchievementsCount}/{gam.totalAchievementsCount} conquistas
                    </span>
                  </div>
                )}
              </>
            ) : (
              <p className="text-xs text-[var(--text-tertiary)]">Carregando progresso acumulado...</p>
            )}
          </div>,
          getMilestoneVisualAuraStyle(ms?.equippedMilestone)
        );
      }

      case 'question_streak': {
        const qs = questionStreakSummary;
        const pct = qs?.monthlyProgressPct ?? 0;
        const todayDone = qs?.todayQuestions ?? 0;
        const todayGoal = qs?.todayGoal ?? 20;
        return wrapWidget(
          w,
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Flame className="w-4 h-4 text-[var(--accent)] shrink-0" />
                <h3 className="text-base font-display font-semibold truncate">Ofensiva de Questões</h3>
              </div>
              <button
                type="button"
                onClick={() => navigate('/ofensiva')}
                className="text-xs text-[var(--accent)] flex items-center gap-1 hover:underline whitespace-nowrap shrink-0"
              >
                Abrir grade <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div className="rounded-xl bg-[var(--accent-soft)] p-2.5 text-center">
                <div className="text-[10px] text-[var(--accent)]">Ofensiva</div>
                <div className="text-lg font-display font-bold text-[var(--accent)] tabular-nums">
                  {qs?.currentStreak ?? 0}d
                </div>
              </div>
              <div className="rounded-xl bg-[var(--surface-2)]/75 p-2.5 text-center">
                <div className="text-[10px] text-[var(--text-tertiary)]">Hoje</div>
                <div className="text-lg font-display font-bold tabular-nums">
                  {todayDone}/{todayGoal}
                </div>
              </div>
              <div className="rounded-xl bg-[var(--surface-2)]/75 p-2.5 text-center">
                <div className="text-[10px] text-[var(--text-tertiary)]">No mês</div>
                <div className="text-lg font-display font-bold tabular-nums">
                  {qs?.totalQuestions ?? 0}
                </div>
              </div>
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px] text-[var(--text-secondary)]">
                <span>
                  Meta: <strong className="font-mono-tabular">{qs?.dailyGoal ?? 20}q/dia</strong> · Recorde: {qs?.bestStreak ?? 0}d
                </span>
                <span className="font-mono-tabular font-semibold text-[var(--accent)]">{pct}% do mês</span>
              </div>
              <div className="h-1.5 rounded-full bg-[var(--surface-2)] overflow-hidden">
                <div className="h-full rounded-full bg-[var(--accent)] transition-all" style={{ width: `${pct}%` }} />
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--text-tertiary)]">
              <span>{qs?.daysHit ?? 0}/{qs?.daysEligible ?? 0} dias na meta</span>
              <button
                type="button"
                onClick={() => navigate('/ofensiva?logToday=1')}
                className="font-semibold text-[var(--accent)] hover:underline"
              >
                Registrar hoje
              </button>
            </div>
          </div>
        );
      }

      case 'readings': {
        const rs = data.readingSummary ?? {
          activeCount: 0,
          doneCount: 0,
          pagesToday: 0,
          pagesWeek: 0,
          secWeek: 0,
          streak: 0,
          readingCountsTowardStudyGoal: true,
          activeBooks: [],
        };
        const displayBooks = isSmall ? rs.activeBooks.slice(0, 2) : isLarge ? rs.activeBooks.slice(0, 6) : rs.activeBooks.slice(0, 3);
        return wrapWidget(
          w,
          <>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <BookOpen className="w-4 h-4 text-[var(--accent)]" />
                <h3 className="text-base font-display font-semibold">Leituras Ativas & Ritmo</h3>
              </div>
              <button
                type="button"
                onClick={() => navigate('/leituras')}
                className="text-xs text-[var(--accent)] flex items-center gap-1 hover:underline whitespace-nowrap"
              >
                Abrir Leituras <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div className="rounded-xl bg-[var(--surface-2)]/75 p-2.5 text-center">
                <div className="text-[10px] text-[var(--text-tertiary)]">Ativos / Concl.</div>
                <div className="text-base font-display font-bold tabular-nums">
                  {rs.activeCount} / {rs.doneCount}
                </div>
              </div>
              <div className="rounded-xl bg-[var(--accent-soft)] p-2.5 text-center">
                <div className="text-[10px] text-[var(--accent)]">Páginas semana</div>
                <div className="text-base font-display font-bold text-[var(--accent)] tabular-nums">{rs.pagesWeek}</div>
              </div>
              <div className="rounded-xl bg-[var(--surface-2)]/75 p-2.5 text-center">
                <div className="text-[10px] text-[var(--text-tertiary)]">Sequência</div>
                <div className="text-base font-display font-bold tabular-nums">{rs.streak}d</div>
              </div>
            </div>

            {displayBooks.length === 0 ? (
              <div className="py-4 text-center space-y-2">
                <p className="text-xs text-[var(--text-tertiary)]">Nenhum livro em leitura ativa no momento.</p>
                <button
                  type="button"
                  onClick={() => navigate('/leituras')}
                  className="px-3.5 py-1.5 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold"
                >
                  Cadastrar livro
                </button>
              </div>
            ) : (
              <div className={`grid grid-cols-1 ${isLarge ? 'md:grid-cols-2 lg:grid-cols-3' : ''} gap-2`}>
                {displayBooks.map((bk) => {
                  const pct = bk.total_pages > 0 ? Math.min(100, Math.round((bk.current_page / bk.total_pages) * 100)) : 0;
                  return (
                    <button
                      key={bk.id}
                      type="button"
                      onClick={() => navigate('/leituras')}
                      className="w-full text-left rounded-xl bg-[var(--surface-2)]/45 hover:bg-[var(--surface-2)]/75 p-2.5 space-y-1.5 transition-colors"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold truncate">{bk.title}</span>
                        <span className="text-[11px] font-mono-tabular font-bold text-[var(--accent)] shrink-0">{pct}%</span>
                      </div>
                      <div className="h-1.5 rounded-full bg-[var(--surface-1)] overflow-hidden">
                        <div
                          className="h-full rounded-full"
                          style={{ width: `${pct}%`, backgroundColor: bk.color || 'var(--accent)' }}
                        />
                      </div>
                      <div className="flex items-center justify-between text-[10px] text-[var(--text-tertiary)] font-mono-tabular">
                        <span className="truncate">{bk.purpose || bk.author || 'Leitura ativa'}</span>
                        <span className="shrink-0">{bk.current_page}/{bk.total_pages} págs</span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </>
        );
      }

      case 'repertoires': {
        const rep = data.repertoireSummary ?? { total: 0, dueToday: 0, axesCovered: 0 };
        return wrapWidget(
          w,
          <>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[var(--accent)]" />
                <h3 className="text-base font-display font-semibold">Eixos & Repertórios (SRS)</h3>
              </div>
              <button
                type="button"
                onClick={() => navigate('/repertorios')}
                className="text-xs text-[var(--accent)] flex items-center gap-1 hover:underline whitespace-nowrap"
              >
                Abrir Banco <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div className="rounded-xl bg-[var(--surface-2)]/75 p-2.5 text-center">
                <div className="text-[10px] text-[var(--text-tertiary)]">Repertórios</div>
                <div className="text-lg font-display font-bold tabular-nums">{rep.total}</div>
              </div>
              <div className="rounded-xl bg-[var(--accent-soft)] p-2.5 text-center">
                <div className="text-[10px] text-[var(--accent)]">SRS Hoje</div>
                <div className="text-lg font-display font-bold text-[var(--accent)] tabular-nums">{rep.dueToday}</div>
              </div>
              <div className="rounded-xl bg-[var(--surface-2)]/75 p-2.5 text-center">
                <div className="text-[10px] text-[var(--text-tertiary)]">Eixos ativos</div>
                <div className="text-lg font-display font-bold tabular-nums">{rep.axesCovered}/12</div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs text-[var(--text-secondary)]">
              <span>
                {rep.dueToday > 0
                  ? `${rep.dueToday} repertório(s) pronto(s) para revisão espaçada.`
                  : 'Todos os repertórios em dia na fila de revisão.'}
              </span>
              {rep.dueToday > 0 && (
                <button
                  type="button"
                  onClick={() => navigate('/revisoes')}
                  className="px-3 py-1 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] font-semibold whitespace-nowrap"
                >
                  Revisar agora
                </button>
              )}
            </div>
          </>
        );
      }

      case 'insights':
      default: {
        const cs = data.consistencyStats;
        return wrapWidget(
          w,
          <>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Activity className="w-4 h-4 text-[var(--accent)]" />
                <h3 className="text-base font-display font-semibold">Atividade & Consistência</h3>
              </div>
              {cs && (
                <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-secondary)]">
                  <span className="inline-flex items-center gap-1 text-[var(--accent)] font-semibold font-mono-tabular">
                    <Flame className="w-3.5 h-3.5" /> Atual: {cs.currentStreak}d
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono-tabular">Recorde: {cs.bestStreak}d</span>
                  {!isSmall && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono-tabular">14d ativos: {cs.activeDays14d}/14</span>
                    </>
                  )}
                </div>
              )}
            </div>

            <div className={`grid grid-cols-1 ${isSmall ? '' : 'lg:grid-cols-12'} gap-4`}>
              <div className={`${isSmall ? '' : 'lg:col-span-5'} space-y-2.5`}>
                {data.insights.length === 0 ? (
                  <p className="text-xs text-[var(--text-tertiary)] py-4">Continue registrando sessões, redações e simulados para gerar recomendações automáticas.</p>
                ) : (
                  (isSmall ? data.insights.slice(0, 2) : data.insights).map((ins) => (
                    <button
                      key={ins.id}
                      type="button"
                      onClick={() => navigate(ins.route)}
                      className="w-full text-left p-3 rounded-2xl bg-[var(--surface-2)]/75 hover:bg-[var(--surface-3)] transition-colors text-xs flex items-start justify-between gap-2"
                    >
                      <span>{ins.text}</span>
                      <ArrowRight className="w-3.5 h-3.5 text-[var(--accent)] shrink-0 mt-0.5" />
                    </button>
                  ))
                )}
              </div>

              {!isSmall && (
                <>
                  <div className="lg:col-span-3 p-3.5 rounded-xl bg-[var(--surface-2)]/45 flex flex-col justify-between gap-3">
                    <div className="flex items-center gap-2 text-xs font-medium text-[var(--text-secondary)]">
                      <HardDrive className="w-4 h-4 text-[var(--accent)]" /> Status do Backup
                    </div>
                    <div className="text-xs space-y-1">
                      <div className="font-semibold">
                        {data.backupStatus.lastBackupAt
                          ? `Último há ${data.backupStatus.daysSinceLast ?? 0} dia(s)`
                          : 'Nenhum backup realizado'}
                      </div>
                      <div className="text-[var(--text-tertiary)]">{data.backupStatus.changesSince} alterações desde o último</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => navigate('/backup')}
                      className="px-3 py-1.5 rounded-lg bg-[var(--surface-1)]/70 hover:bg-[var(--surface-1)] text-xs font-semibold transition-colors"
                    >
                      Gerenciar backups
                    </button>
                  </div>

                  <div className="lg:col-span-4 space-y-2">
                    <div className="text-xs font-medium text-[var(--text-secondary)]">Atividade recente</div>
                    <div className="space-y-1.5 max-h-36 overflow-y-auto pr-1">
                      {data.recentActivity.length === 0 ? (
                        <p className="text-xs text-[var(--text-tertiary)]">Nenhuma atividade registrada ainda.</p>
                      ) : (
                        data.recentActivity.slice(0, 6).map((act) => (
                          <div key={act.id} className="text-xs text-[var(--text-secondary)] flex items-center justify-between gap-2 py-1 border-b border-[var(--border-hairline)] last:border-0">
                            <span className="truncate">{act.summary}</span>
                            <span className="text-[10px] text-[var(--text-tertiary)] shrink-0 tabular-nums">
                              {new Date(act.ts).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
                            </span>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                </>
              )}
            </div>
          </>
        );
      }

      case 'cooling': {
        const coolingList = (masteryData?.coolingTopics ?? []).slice(0, isSmall ? 3 : 5);
        return wrapWidget(
          w,
          <>
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-display font-semibold">Conteúdos esfriando</h3>
                <p className="text-[11px] text-[var(--text-tertiary)]">
                  Retenção em queda por tempo sem prática
                </p>
              </div>
              <button
                type="button"
                onClick={() => navigate('/conteudos')}
                className="text-xs text-[var(--accent)] flex items-center gap-1 hover:underline whitespace-nowrap"
              >
                Ver edital <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {coolingList.length === 0 ? (
              <div className="rounded-xl bg-[var(--surface-2)]/55 p-3.5 space-y-2 text-xs">
                <div className="font-medium text-[var(--text-secondary)]">
                  Nenhum assunto esfriando agora.
                </div>
                <p className="text-[11px] text-[var(--text-tertiary)]">
                  Registre questões avulsas por tópico para acompanhar a retenção automática de cada conteúdo.
                </p>
                <button
                  type="button"
                  onClick={() => window.dispatchEvent(new CustomEvent('nexo:open-practice-log'))}
                  className="px-3 py-1.5 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] font-semibold"
                >
                  + Registrar questões
                </button>
              </div>
            ) : (
              <div className="space-y-2">
                {coolingList.map((item) => {
                  const whyOpen = expandedCoolingWhy === item.topicKey;
                  return (
                    <div
                      key={item.topicKey}
                      className="rounded-xl bg-[var(--surface-2)]/65 border border-[var(--border-hairline)] px-3 py-2.5 space-y-1.5 text-xs"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => navigate(`/conteudos/${encodeURIComponent(item.topicKey)}`)}
                          className="text-left font-semibold text-[var(--text-primary)] hover:text-[var(--accent)] hover:underline truncate flex-1"
                        >
                          {item.title}
                        </button>
                        <span className="font-mono-tabular font-bold text-[#D97706] shrink-0">
                          {Math.round(item.retrievability * 100)}%
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-tertiary)] font-mono-tabular">
                        <span>
                          {item.board} · {item.discipline}
                          {item.daysSinceLastPractice !== null ? ` · há ${item.daysSinceLastPractice}d` : ''}
                        </span>
                        <div className="flex items-center gap-2 font-sans">
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedCoolingWhy((prev) => (prev === item.topicKey ? null : item.topicKey))
                            }
                            className="text-[var(--accent)] hover:underline inline-flex items-center gap-0.5"
                          >
                            <HelpCircle className="w-3 h-3" /> Por quê?
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              window.dispatchEvent(
                                new CustomEvent('nexo:open-practice-log', {
                                  detail: { syllabusKey: item.topicKey },
                                })
                              )
                            }
                            className="font-semibold text-[var(--text-primary)] hover:text-[var(--accent)]"
                          >
                            Praticar
                          </button>
                        </div>
                      </div>
                      {whyOpen && (
                        <ul className="pt-1 border-t border-[var(--border-hairline)] text-[11px] text-[var(--text-secondary)] space-y-0.5">
                          {item.reasons.map((r, i) => (
                            <li key={i}>• {r}</li>
                          ))}
                        </ul>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </>
        );
      }

      case 'planner': {
        const proj = plannerData?.projection;
        const todayBlocks = (plannerData?.blocks ?? []).filter(
          (b) => b.plan_date === (plannerData?.todayIso ?? data.todayIso) && b.status !== 'skipped'
        );
        const topPriority = plannerData?.topPriorities?.[0] ?? null;
        const unit = plannerData?.config.board === 'ENEM' ? 'pts' : '%';
        return wrapWidget(
          w,
          <>
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-display font-semibold">Plano Adaptativo & Nota de Corte</h3>
                <p className="text-[11px] text-[var(--text-tertiary)] font-mono-tabular">
                  {plannerData
                    ? `${plannerData.config.target_course} (${plannerData.config.board}) · Corte ${plannerData.config.target_score} ${unit}`
                    : 'Agenda adaptativa e projeção'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => navigate('/plano')}
                className="text-xs text-[var(--accent)] flex items-center gap-1 hover:underline whitespace-nowrap"
              >
                Abrir Plano <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {!plannerData ? (
              <div className="rounded-xl bg-[var(--surface-2)]/60 p-3 text-xs text-[var(--text-secondary)]">
                Carregando recomendações e projeção...
              </div>
            ) : (
              <div className="space-y-2.5 text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div className="rounded-xl bg-[var(--surface-2)]/65 border border-[var(--border-hairline)] px-3 py-2.5 space-y-1">
                    <div className="text-[11px] text-[var(--text-tertiary)]">Projeção ({proj?.board})</div>
                    {proj?.status === 'insufficient_data' ? (
                      <div className="font-semibold text-[#D97706] font-mono-tabular">
                        Dados insuficientes ({proj.pointsCount}/{proj.minRequiredPoints} provas)
                      </div>
                    ) : (
                      <div className="font-display font-bold text-base font-mono-tabular text-[var(--accent)]">
                        {proj?.projectedScore?.toFixed(1)} {unit}
                        {proj?.margin !== null && proj?.margin !== undefined ? (
                          <span className="text-[11px] font-normal text-[var(--text-tertiary)]">
                            {' '}±{proj.margin.toFixed(1)}
                          </span>
                        ) : null}
                      </div>
                    )}
                    <div className="text-[11px] text-[var(--text-secondary)] line-clamp-2">
                      {proj?.status === 'insufficient_data'
                        ? 'Registre ao menos 4 provas avaliadas para projetar a tendência.'
                        : proj?.message}
                    </div>
                  </div>

                  <div className="rounded-xl bg-[var(--surface-2)]/65 border border-[var(--border-hairline)] px-3 py-2.5 space-y-1">
                    <div className="text-[11px] text-[var(--text-tertiary)]">Prioridade #1 hoje</div>
                    {topPriority ? (
                      <>
                        <button
                          type="button"
                          onClick={() => navigate(`/conteudos/${encodeURIComponent(topPriority.topicKey)}`)}
                          className="font-semibold text-[var(--text-primary)] hover:text-[var(--accent)] hover:underline truncate block w-full text-left"
                        >
                          {topPriority.title}
                        </button>
                        <div className="text-[11px] text-[var(--text-secondary)] font-mono-tabular">
                          {topPriority.discipline} · Domínio {topPriority.masteryScore}%
                        </div>
                      </>
                    ) : (
                      <div className="text-[11px] text-[var(--text-secondary)]">Nenhuma prioridade pendente.</div>
                    )}
                  </div>
                </div>

                <div className="rounded-xl bg-[var(--surface-2)]/55 px-3 py-2.5 space-y-1.5">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-semibold text-[var(--text-secondary)]">Blocos de hoje</span>
                    <span className="font-mono-tabular text-[var(--text-tertiary)]">
                      {todayBlocks.filter((b) => b.status === 'done').length}/{todayBlocks.length} concluído(s)
                    </span>
                  </div>
                  {todayBlocks.length === 0 ? (
                    <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--text-tertiary)]">
                      <span>Nenhum bloco programado para hoje.</span>
                      <button
                        type="button"
                        onClick={() => navigate('/plano')}
                        className="font-semibold text-[var(--accent)] hover:underline whitespace-nowrap"
                      >
                        Gerar semana
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-1">
                      {todayBlocks.slice(0, isSmall ? 2 : 3).map((b) => (
                        <div key={b.id} className="flex items-center justify-between gap-2 text-[11px]">
                          <span
                            className={`truncate ${
                              b.status === 'done'
                                ? 'line-through text-[var(--text-tertiary)]'
                                : 'text-[var(--text-primary)]'
                            }`}
                          >
                            • {b.title}
                          </span>
                          <span className="font-mono-tabular text-[var(--text-tertiary)] shrink-0">
                            {b.duration_min}m
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </>
        );
      }

      case 'questions': {
        const qb = data.questionBankSummary;
        const total = qb?.total ?? 0;
        return wrapWidget(
          w,
          <>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <BookOpen className="w-4 h-4 text-[var(--accent)] shrink-0" />
                <h3 className="text-base font-display font-semibold truncate">Banco de Questões</h3>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {total > 0 && (
                  <button
                    type="button"
                    disabled={dashTrainLoading}
                    onClick={() => void handleOpenDashboardTrain()}
                    className="px-2.5 py-1 rounded-lg bg-[var(--accent)] text-[var(--accent-fg)] text-[11px] font-semibold flex items-center gap-1 whitespace-nowrap shrink-0"
                  >
                    <Play className="w-3 h-3" />
                    <span>{dashTrainLoading ? 'Carregando...' : 'Treinar agora'}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => navigate('/ofensiva')}
                  className="text-xs text-[var(--accent)] flex items-center gap-1 hover:underline whitespace-nowrap shrink-0"
                >
                  Abrir <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {total === 0 ? (
              <p className="text-xs text-[var(--text-secondary)]">
                Anexe provas em Simulados, ENEM ou Questões Avulsas para transcrever com IA Gemini e classificar dificuldade.
              </p>
            ) : (
              <>
                <div className="grid grid-cols-3 gap-2 text-center">
                  <div className="rounded-xl bg-[var(--surface-2)]/75 p-2.5">
                    <div className="text-[10px] text-[var(--text-tertiary)]">Transcritas</div>
                    <div className="text-lg font-display font-bold tabular-nums">{total}</div>
                  </div>
                  <div className="rounded-xl bg-[var(--surface-2)]/75 p-2.5">
                    <div className="text-[10px] text-emerald-400">Aproveit.</div>
                    <div className="text-lg font-display font-bold tabular-nums text-emerald-400">
                      {qb?.accuracyPct !== null && qb?.accuracyPct !== undefined ? `${qb.accuracyPct}%` : '—'}
                    </div>
                  </div>
                  <div className="rounded-xl bg-[var(--surface-2)]/75 p-2.5">
                    <div className="text-[10px] text-red-400">Erros de base</div>
                    <div className="text-lg font-display font-bold tabular-nums text-red-400">
                      {qb?.baseErrorsCount ?? 0}
                    </div>
                  </div>
                </div>

                {!isSmall && qb && (
                  <div className="grid grid-cols-3 gap-2 text-[11px] font-mono-tabular">
                    <div className="rounded-lg bg-[var(--surface-2)]/50 px-2.5 py-1.5 flex items-center justify-between">
                      <span className="text-emerald-400">Fácil</span>
                      <strong>{qb.byDifficulty.facil.total}</strong>
                    </div>
                    <div className="rounded-lg bg-[var(--surface-2)]/50 px-2.5 py-1.5 flex items-center justify-between">
                      <span className="text-amber-400">Média</span>
                      <strong>{qb.byDifficulty.media.total}</strong>
                    </div>
                    <div className="rounded-lg bg-[var(--surface-2)]/50 px-2.5 py-1.5 flex items-center justify-between">
                      <span className="text-red-400">Difícil</span>
                      <strong>{qb.byDifficulty.dificil.total}</strong>
                    </div>
                  </div>
                )}
              </>
            )}
          </>
        );
      }
    }
  };

  const formattedHeaderDate = formatHeaderDate(data.todayIso, {
    dateHeaderFormat: typeof settings.dateHeaderFormat === 'string' ? settings.dateHeaderFormat : undefined,
    dateHeaderCustom: typeof settings.dateHeaderCustom === 'string' ? settings.dateHeaderCustom : undefined,
    dateHeaderCase:
      settings.dateHeaderCase === 'upper' || settings.dateHeaderCase === 'lower' || settings.dateHeaderCase === 'title'
        ? settings.dateHeaderCase
        : undefined,
    dateHeaderAbbrDot: typeof settings.dateHeaderAbbrDot === 'boolean' ? settings.dateHeaderAbbrDot : undefined,
  });

  const handleDatePillTap = () => {
    const now = Date.now();
    if (now - lastDateTapRef.current <= 300) {
      lastDateTapRef.current = 0;
      navigate('/ajustes?section=data-saudacao');
    } else {
      lastDateTapRef.current = now;
    }
  };

  return (
    <div className="space-y-6">
      {/* Centered Hero: Date Pill + Compact Greeting + Search & Action Bar */}
      <div className="w-full max-w-6xl mx-auto flex flex-col items-center gap-3 pt-1 pb-1 relative z-20 text-center">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-6 left-1/2 -translate-x-1/2 w-[640px] max-w-[95vw] h-[240px] rounded-full blur-2xl"
          style={{
            background: 'radial-gradient(ellipse at center, var(--accent) 0%, transparent 70%)',
            opacity: isDark ? 0.08 : 0.05,
          }}
        />

        {/* Hidden single-line width sizer so full greeting fits cleanly on one line from char 0 */}
        {greetingText && (
          <span
            ref={greetingMeasureRef}
            aria-hidden="true"
            className="fixed -left-[9999px] top-0 pointer-events-none invisible whitespace-nowrap font-display font-semibold"
            style={{ letterSpacing: '-0.015em', wordSpacing: '0.03em' }}
          >
            {greetingText}
          </span>
        )}

        {/* Configurable Date Pill + Platform Updates Trigger */}
        <motion.div
          initial={prefersReduced ? false : { opacity: 0, y: 8, filter: 'blur(6px)' }}
          animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
          transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1], delay: 0 }}
          className="flex flex-wrap items-center justify-center gap-2"
        >
          <motion.button
            type="button"
            whileHover={prefersReduced ? undefined : { scale: 1.02 }}
            transition={IOS_ICON_SPRING}
            onDoubleClick={() => navigate('/ajustes?section=data-saudacao')}
            onClick={handleDatePillTap}
            style={{ touchAction: 'manipulation' }}
            title="Clique duas vezes para mudar o formato da data"
            aria-label="Data de hoje. Clique duas vezes para mudar o formato da data"
            className="group relative inline-flex items-center justify-center gap-2 px-4 py-1.5 rounded-full liquid-glass border border-[var(--border-hairline)] text-[13px] md:text-sm font-semibold tracking-[0.04em] text-[var(--text-secondary)] hover:text-[var(--text-primary)] select-none cursor-pointer transition-colors leading-none"
          >
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-4 top-0 h-px bg-gradient-to-r from-transparent via-[var(--accent)]/45 to-transparent"
            />
            <CalendarDays className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
            <span className="leading-none">{formattedHeaderDate}</span>
          </motion.button>

          {updatesPayload &&
            (updatesPayload.updates.length > 0 || (updatesPayload.surveys?.length ?? 0) > 0) && (() => {
              const unread = updatesPayload.unreadCount ?? 0;
              const pending = updatesPayload.pendingSurveysCount ?? 0;
              const hasAttention = unread + pending > 0;
              const label =
                pending > 0 && unread === 0
                  ? 'Pesquisa'
                  : unread > 0
                    ? 'Novidade'
                    : 'Atualizações';
              return (
                <motion.button
                  type="button"
                  whileHover={prefersReduced ? undefined : { scale: 1.03 }}
                  whileTap={prefersReduced ? undefined : { scale: 0.96 }}
                  transition={IOS_ICON_SPRING}
                  onClick={() => setUpdatesModalOpen(true)}
                  aria-label="Ver novidades e pesquisas do Nexo"
                  title="Ver atualizações, comunicados e pesquisas"
                  className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full liquid-glass border text-xs font-semibold transition-colors leading-none cursor-pointer ${
                    hasAttention
                      ? 'border-[var(--accent)]/55 text-[var(--text-primary)]'
                      : 'border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <Info className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
                  <span className="max-w-[200px] truncate">{label}</span>
                  {hasAttention && <span className="w-2 h-2 rounded-full bg-[var(--accent)] shrink-0" />}
                </motion.button>
              );
            })()}
        </motion.div>

        {/* Typewriter Greeting (always single-line) */}
        <motion.div
          ref={greetingContainerRef}
          initial={prefersReduced ? false : { opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1], delay: 0.06 }}
          className="w-full min-h-[2.25rem] flex items-center justify-center px-2 overflow-hidden"
        >
          {greetingText && (
            <h1
              aria-label={greetingText}
              className="font-display text-xl sm:text-2xl md:text-[28px] font-semibold leading-tight whitespace-nowrap text-center text-[var(--text-primary)]"
              style={{
                letterSpacing: '-0.015em',
                wordSpacing: '0.03em',
                ...(greetingFontPx ? { fontSize: `${greetingFontPx}px` } : {}),
              }}
            >
              {renderTypedGreeting(
                greetingText,
                typedGreetingCount,
                typeof settings.studentName === 'string' ? settings.studentName : null,
                prefersReduced
              )}
              {showGreetingCursor && (
                <span
                  aria-hidden="true"
                  className="greeting-cursor inline-block w-[2px] h-[0.92em] ml-1 align-middle rounded-full bg-[var(--accent)]"
                />
              )}
            </h1>
          )}
        </motion.div>

        {/* Search & Command Bar */}
        <motion.div
          initial={prefersReduced ? false : { opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1], delay: 0.16 }}
          className="w-full max-w-3xl pt-1 relative z-20"
        >
          <HomeSearchBar setDashboardRange={(r) => setRange(r === 'day' ? 'today' : r)} />
        </motion.div>
      </div>

      {/* Header + Global Filter Segmented Pills */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mt-6">
        <div>
          <h2 className="text-sm font-medium text-[var(--text-secondary)]">Visão geral dos estudos</h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="p-1 rounded-full liquid-glass overflow-x-auto max-w-full no-scrollbar">
            <SegmentedPills
              groupId="dashboard-range"
              value={range}
              onChange={(val) => setRange(val)}
              buttonClassName="px-2.5 sm:px-3.5 text-[11px] sm:text-xs"
              options={[
                { value: 'today', label: 'Hoje' },
                { value: 'week', label: 'Semana' },
                { value: 'month', label: 'Mês' },
                { value: 'cycle', label: 'Ciclo' },
                { value: 'all', label: 'Tudo' },
                { value: 'custom', label: 'Período' },
              ]}
            />
          </div>

          <motion.button
            type="button"
            whileHover={{ scale: 1.03 }}
            whileTap={{ scale: 0.94 }}
            transition={IOS_ICON_SPRING}
            onClick={() => setShowCustomize((v) => !v)}
            aria-label="Editar widgets do Dashboard"
            className={`group px-3.5 py-2 rounded-full text-xs font-semibold flex items-center gap-1.5 border transition-colors whitespace-nowrap ${
              showCustomize
                ? 'bg-[var(--accent)] text-[var(--accent-fg)] border-transparent'
                : 'liquid-glass text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5 transition-transform duration-200 group-hover:rotate-12" />
            <span>{showCustomize ? 'Concluir edição' : 'Editar widgets'}</span>
          </motion.button>
        </div>
      </div>

      <AnimatePresence initial={false}>
        {range === 'custom' && (
          <motion.div
            key="dashboard-custom-period"
            initial={{ opacity: 0, y: -8, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.98 }}
            transition={IOS_SHEET_SPRING}
            className="flex flex-wrap items-center gap-3 p-3 rounded-2xl liquid-glass text-xs"
          >
            <div className="flex items-center gap-2">
              <span className="text-[var(--text-secondary)]">De:</span>
              <LiquidDatePicker
                compact
                ariaLabel="Data inicial"
                value={customFrom}
                onChange={(iso) => setCustomFrom(iso)}
              />
            </div>
            <div className="flex items-center gap-2">
              <span className="text-[var(--text-secondary)]">Até:</span>
              <LiquidDatePicker
                compact
                ariaLabel="Data final"
                value={customTo}
                onChange={(iso) => setCustomTo(iso)}
              />
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Modular Widget Editor (Presets, Drag-and-Drop Hint, Order, Visibility & Size P/M/G) */}
      <AnimatePresence initial={false}>
        {showCustomize && (
          <motion.div
            key="dashboard-widget-customizer"
            initial={{ opacity: 0, y: -12, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -10, scale: 0.98 }}
            transition={IOS_SHEET_SPRING}
            className="p-5 rounded-[22px] liquid-glass space-y-4"
          >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-display font-bold">Personalizar Widgets & Presets</h3>
              <p className="text-xs text-[var(--text-secondary)]">
                Arraste os cards diretamente abaixo para reordenar, ajuste P / M / G no próprio widget ou escolha um preset pronto.
              </p>
            </div>
            <button
              type="button"
              onClick={() => saveWidgets(DEFAULT_DASHBOARD_WIDGETS.map((x) => ({ ...x })))}
              className="text-xs text-[var(--accent)] flex items-center gap-1 hover:underline"
            >
              <RotateCcw className="w-3.5 h-3.5" /> Restaurar padrão
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
            {DASHBOARD_LAYOUT_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => applyPreset(preset.id)}
                className="text-left p-3 rounded-2xl bg-[var(--surface-2)]/75 border border-[var(--border-hairline)] hover:border-[var(--accent)] transition-colors space-y-0.5"
              >
                <div className="text-xs font-bold">{preset.name}</div>
                <div className="text-[11px] text-[var(--text-secondary)]">{preset.description}</div>
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2">
            {widgetsCfg.map((w, idx) => (
              <div
                key={w.id}
                className={`flex items-center justify-between gap-2 px-3 py-2 rounded-2xl border transition-opacity ${
                  w.visible
                    ? 'bg-[var(--surface-2)]/80 border-[var(--border-hairline)]'
                    : 'bg-[var(--surface-2)]/35 border-[var(--border-hairline)] opacity-60'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  <button
                    type="button"
                    aria-label={`${w.visible ? 'Ocultar' : 'Mostrar'} ${w.label}`}
                    onClick={() => toggleWidgetVisible(w.id)}
                    className={`p-1.5 rounded-lg shrink-0 ${w.visible ? 'bg-[var(--accent-soft)] text-[var(--accent)]' : 'bg-[var(--surface-3)] text-[var(--text-tertiary)]'}`}
                  >
                    {w.visible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                  </button>
                  <span className="text-xs font-semibold truncate">{w.label}</span>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <div className="inline-flex rounded-full bg-[var(--surface-1)] border border-[var(--border-hairline)] p-0.5 text-[10px]">
                    {(['small', 'medium', 'large'] as const).map((sz) => (
                      <button
                        key={sz}
                        type="button"
                        onClick={() => setWidgetSize(w.id, sz)}
                        className={`px-2 py-0.5 rounded-full font-bold transition-colors ${
                          w.size === sz
                            ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                            : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        {SIZE_LABELS[sz]}
                      </button>
                    ))}
                  </div>

                  <button
                    type="button"
                    aria-label={`Subir ${w.label}`}
                    disabled={idx === 0}
                    onClick={() => moveWidgetByIndex(idx, -1)}
                    className="p-1 rounded-lg hover:bg-[var(--surface-3)] disabled:opacity-30"
                  >
                    <ArrowUp className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    aria-label={`Descer ${w.label}`}
                    disabled={idx === widgetsCfg.length - 1}
                    onClick={() => moveWidgetByIndex(idx, 1)}
                    className="p-1 rounded-lg hover:bg-[var(--surface-3)] disabled:opacity-30"
                  >
                    <ArrowDown className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </motion.div>
        )}
      </AnimatePresence>

      {/* Checklist diário: Revisão de hoje */}
      <DailyReviewChecklist
        todayIso={data.todayIso}
        errorsDue={dailyReviewCounts.errorsDue}
        mentorRetestsDue={dailyReviewCounts.mentorRetestsDue}
        contentReviewsDue={dailyReviewCounts.contentReviewsDue}
        reviewsDue={dailyReviewCounts.reviewsDue}
        onNavigate={navigate}
      />

      {/* 6 KPI Cards */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
        <div className="rounded-[20px] liquid-glass p-4 flex flex-col justify-between">
          <span className="text-xs text-[var(--text-secondary)]">Tempo estudado</span>
          <div className="text-xl font-display font-bold tabular-nums mt-1">{formatHM(data.kpis.study_sec)}</div>
          <span className="text-[11px] text-[var(--text-tertiary)] mt-1 truncate">{studyDeltaLabel}</span>
        </div>

        <div className="rounded-[20px] liquid-glass p-4 flex flex-col justify-between">
          <span className="text-xs text-[var(--text-secondary)]">Sequência</span>
          <div className="text-xl font-display font-bold tabular-nums mt-1">{data.kpis.streak} dias</div>
          <span className="text-[11px] text-[var(--text-tertiary)] mt-1 truncate">
            {dayOffStats?.isTodayDayOff
              ? 'Day Off ativo hoje'
              : `mín. ${Number(settings.minStreakMinutes ?? 15)} min/dia`}
          </span>
        </div>

        <div className="rounded-[20px] liquid-glass p-4 flex flex-col justify-between">
          <span className="text-xs text-[var(--text-secondary)]">Redações</span>
          <div className={`text-xl font-display font-bold tabular-nums mt-1 ${bandColor(data.kpis.essays_avg)}`}>
            {data.kpis.essays_avg !== null
              ? `${data.kpis.essays_avg} pts`
              : data.kpis.essays_avg_percent !== null && data.kpis.essays_avg_percent !== undefined
              ? `${data.kpis.essays_avg_percent}%`
              : '—'}
          </div>
          <span className="text-[11px] text-[var(--text-tertiary)] mt-1 truncate">
            {data.kpis.essays_count} {range === 'all' ? 'no total' : 'no período'}
            {data.kpis.essays_avg_percent !== null && data.kpis.essays_avg_percent !== undefined && data.kpis.essays_avg !== null
              ? ` · ${data.kpis.essays_avg_percent}% norm.`
              : ''}
          </span>
        </div>

        <div className="rounded-[20px] liquid-glass p-4 flex flex-col justify-between">
          <span className="text-xs text-[var(--text-secondary)]">Simulados</span>
          <div className="text-xl font-display font-bold tabular-nums mt-1">
            {data.kpis.exams_avg_percent !== null ? `${data.kpis.exams_avg_percent}%` : '—'}
          </div>
          <span className="text-[11px] text-[var(--text-tertiary)] mt-1">{data.kpis.exams_count} concluído(s)</span>
        </div>

        <div className="rounded-[20px] liquid-glass p-4 flex flex-col justify-between">
          <span className="text-xs text-[var(--text-secondary)]">Tarefas de hoje</span>
          <div className="text-xl font-display font-bold tabular-nums mt-1">
            {data.kpis.tasks_done}/{data.kpis.tasks_total}
          </div>
          <span className="text-[11px] text-[var(--text-tertiary)] mt-1">concluídas hoje</span>
        </div>

        <div className="rounded-[20px] liquid-glass p-4 flex flex-col justify-between">
          <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
            <span>Meta semanal</span>
            <span className="tabular-nums font-medium">{weekGoalPct}%</span>
          </div>
          <div className="text-lg font-display font-bold tabular-nums mt-1">
            {(data.kpis.week_sec / 3600).toFixed(1)}h / {data.kpis.weekly_goal_hours}h
          </div>
          <div className="w-full h-1.5 rounded-full bg-[var(--surface-2)] overflow-hidden mt-2">
            <div className="h-full rounded-full bg-[var(--accent)]" style={{ width: `${weekGoalPct}%` }} />
          </div>
        </div>
      </div>

      {/* Modular Resizable & Reorderable Widgets Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {widgetsCfg.filter((w) => w.visible).map((w) => renderWidget(w))}
      </div>

      {/* D-Days Strip */}
      {data.ddays.length > 0 && (
        <div className="flex flex-wrap items-center gap-3">
          {data.ddays.map((dd) => (
            <button
              key={dd.id}
              type="button"
              onClick={() => navigate('/contagem')}
              className="px-4 py-2 rounded-full liquid-glass text-xs flex items-center gap-2 hover:border-[var(--accent)]"
            >
              <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: dd.color }} />
              <span className="font-medium">{dd.title}</span>
              <span className="text-[var(--text-tertiary)]">{formatMonthShort(Number(dd.date.slice(5, 7)) - 1)} {dd.date.slice(8, 10)}</span>
            </button>
          ))}
        </div>
      )}

      <QuestionTrainModal
        open={dashTrainOpen}
        onClose={() => setDashTrainOpen(false)}
        questions={dashTrainQuestions}
        title="Treino Rápido · Banco de Questões"
      />
    </div>
  );
}
