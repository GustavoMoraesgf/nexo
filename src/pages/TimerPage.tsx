import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import {
  MoreVertical,
  LayoutGrid,
  HelpCircle,
  Plus,
  ChevronLeft,
  ChevronRight,
  Download,
  BookOpen,
  BedDouble,
  Trash2,
  Edit3,
  Clock,
  X,
  Flame,
  Hourglass,
  Timer as TimerIcon,
  Play,
  Pause,
  Award,
  Maximize2,
  Eye,
  EyeOff,
} from 'lucide-react';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid } from 'recharts';
import { api, ApiError } from '../lib/api';
import { ColorPicker } from '../components/ColorPicker';
import { StudiconDisplay } from '../components/StudiconDisplay';
import { LiveStudyingSection } from '../components/LiveStudyingSection';
import { NoiseTriggerButton } from '../components/NoiseTriggerButton';
import { MilestoneBadgeArt, getMilestoneVisualAuraStyle } from '../components/MilestoneBadgeArt';
import {
  SegmentedPills,
  SpringModal,
  StopActionIcon,
  TactileBackButton,
  UnderlineTabs,
} from '../components/MotionPrimitives';
import { LiquidDatePicker } from '../components/LiquidDatePicker';
import { LiquidSelect } from '../components/LiquidSelect';
import { LiquidTimePicker } from '../components/LiquidTimePicker';
import { TopicSelector, findSyllabusTopic } from '../components/TopicSelector';
import {
  type PopoverPositionResult,
  IOS_ICON_SPRING,
  IOS_ROUTE_EASE,
  IOS_SHEET_SPRING,
  computePopoverPosition,
} from '../components/motionConfig';
import { useAppStore } from '../stores/useAppStore';
import {
  ENEM_AREA_LABELS,
  EXAM_AREA_LABELS,
  READING_MEDIUM_OPTIONS,
  SUBJECT_COLOR_PALETTE,
  addDaysISO,
  computeDaysDiff,
  computePomodoroPhase,
  computeStudyDay,
  formatDateBR,
  formatHM,
  formatHMS,
  formatLongDayTitle,
  formatMonthShort,
  formatShortDayTitle,
  getMonthBounds,
  getWeekBounds,
  isLightColor,
  parseDateISO,
} from '../shared/rules';
import type { Book, EnemArea, ReadingMedium, Subject, Task } from '../shared/types';

type MainTab = 'timer' | 'livros' | 'estudando' | 'estatisticas' | 'planejador';
type StatsMode = 'period' | 'daily' | 'weekly' | 'monthly';

const HEAT_VARS = ['var(--heat-0)', 'var(--heat-1)', 'var(--heat-2)', 'var(--heat-3)', 'var(--heat-4)', 'var(--heat-5)'];

export function TimerPage() {
  const {
    route,
    navigate,
    runningTimer,
    elapsedSec,
    continuousElapsedSec,
    continuousGrace,
    graceRemainingSec,
    resetContinuousSession,
    startTimer,
    pauseTimer,
    resumeTimer,
    stopTimer,
    playSound,
    setFocusModeOpen,
    setDayDrawerDate,
    ddays,
    settings,
    updateSettings,
    pomodoroConfig,
    milestoneSummary,
    gamificationSummary,
    studyStreak,
    refreshMeta,
    dataVersion,
    bumpData,
    pushToast,
  } = useAppStore();

  const showTimerStudicon = settings.showTimerStudicon !== false;
  const toggleTimerStudicon = () => {
    void updateSettings({ showTimerStudicon: !showTimerStudicon });
  };

  const urlParams = new URLSearchParams(route.split('?')[1] || '');
  const initialTab = (urlParams.get('tab') as MainTab) || 'timer';
  const [activeTab, setActiveTab] = useState<MainTab>(initialTab);
  const [selectedDay, setSelectedDay] = useState(() => computeStudyDay(Date.now(), 5));
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [books, setBooks] = useState<Book[]>([]);
  const [tasksToday, setTasksToday] = useState<Task[]>([]);

  // Display options (2x2 icon)
  const [displayMenuOpen, setDisplayMenuOpen] = useState(false);
  const [displayMenuPos, setDisplayMenuPos] = useState<PopoverPositionResult | null>(null);
  const displayMenuBtnRef = useRef<HTMLButtonElement | null>(null);
  const [viewLayout, setViewLayout] = useState<'list' | 'grid'>('list');
  const [sortMode, setSortMode] = useState<'manual' | 'most' | 'az'>('manual');
  const [hideZero, setHideZero] = useState(false);
  const [showTotalTooltip, setShowTotalTooltip] = useState(false);

  // Modals
  const [subjectMenuId, setSubjectMenuId] = useState<number | null>(null);
  const [subjectMenuPos, setSubjectMenuPos] = useState<PopoverPositionResult | null>(null);
  const subjectMenuBtnRefs = useRef<Record<number, HTMLButtonElement | null>>({});
  const [subjectModal, setSubjectModal] = useState<{ open: boolean; editing: Subject | null }>({ open: false, editing: null });
  const [subName, setSubName] = useState('');
  const [subColor, setSubColor] = useState(SUBJECT_COLOR_PALETTE[0]);
  const [subArea, setSubArea] = useState<EnemArea>('MT');
  const [subDailyGoal, setSubDailyGoal] = useState<string>('');

  const [ddayModalOpen, setDdayModalOpen] = useState(false);
  const [ddayTitle, setDdayTitle] = useState('');
  const [ddayDate, setDdayDate] = useState(selectedDay);
  const [ddayColor, setDdayColor] = useState('#FF7A1F');

  const [stopNoteModal, setStopNoteModal] = useState(false);
  const [stopNote, setStopNote] = useState('');
  const [stopTaskId, setStopTaskId] = useState<number | ''>('');
  const [stopCompleteTask, setStopCompleteTask] = useState(false);
  const [sessionQuestions, setSessionQuestions] = useState<number>(0);
  const [stopQuestionsDone, setStopQuestionsDone] = useState<string>('');
  const [selectedTopicKey, setSelectedTopicKey] = useState<string | null>(null);
  const [stopTopicKey, setStopTopicKey] = useState<string | null>(null);
  const [selectedBookId, setSelectedBookId] = useState<number | ''>('');
  const [stopBookEndPage, setStopBookEndPage] = useState<string>('');
  const [stopBookMedium, setStopBookMedium] = useState<ReadingMedium>('fisico');
  const [stopBookFocus, setStopBookFocus] = useState<number>(4);
  const [stopBookPlace, setStopBookPlace] = useState('');
  const [stopBookHighlight, setStopBookHighlight] = useState('');
  const [stopSaveReadingSession, setStopSaveReadingSession] = useState(true);

  // Timer Mode (Cronômetro vs Pomodoro) & Manual Session Modal
  const [timerMode, setTimerMode] = useState<'stopwatch' | 'pomodoro'>(() =>
    settings.defaultTimerMode === 'pomodoro' ? 'pomodoro' : 'stopwatch'
  );
  const lastPomoPhaseRef = React.useRef<string | null>(null);
  const [manualModalOpen, setManualModalOpen] = useState(false);
  const [manualSubjectId, setManualSubjectId] = useState<number>(0);
  const [manualTopicKey, setManualTopicKey] = useState<string | null>(null);
  const [manualDate, setManualDate] = useState(selectedDay);
  const [manualStart, setManualStart] = useState('14:00');
  const [manualMin, setManualMin] = useState(45);
  const [manualNote, setManualNote] = useState('');

  // Book modal
  const [bookModalOpen, setBookModalOpen] = useState(false);
  const [bookTitle, setBookTitle] = useState('');
  const [bookAuthor, setBookAuthor] = useState('');
  const [bookSubjectId, setBookSubjectId] = useState<number>(0);
  const [bookTotalPages, setBookTotalPages] = useState(200);
  const [bookCurrentPage, setBookCurrentPage] = useState(0);

  // Statistics view states (YPT Prints 2, 3, 4)
  const [statsMode, setStatsMode] = useState<StatsMode>('daily');
  const [statsMonth, setStatsMonth] = useState(() => selectedDay.slice(0, 7));
  const [statsYear, setStatsYear] = useState(() => Number(selectedDay.slice(0, 4)));
  const [statsQuarter, setStatsQuarter] = useState(() => Math.floor((Number(selectedDay.slice(5, 7)) - 1) / 3) + 1);
  const [statsSelectedWeekFrom, setStatsSelectedWeekFrom] = useState(() => getWeekBounds(selectedDay).from);
  const [statsPeriodFrom, setStatsPeriodFrom] = useState(() => addDaysISO(selectedDay, -29));
  const [statsPeriodTo, setStatsPeriodTo] = useState(() => selectedDay);
  const [statsFilterSubIds, setStatsFilterSubIds] = useState<number[]>([]);
  const [showInsightsSheet, setShowInsightsSheet] = useState(false);

  const [heatmapData, setHeatmapData] = useState<{ monthTotalSec: number; days: Record<string, { total_sec: number; level: number }> }>({
    monthTotalSec: 0,
    days: {},
  });
  const [dayStats, setDayStats] = useState<{
    total_sec: number;
    by_subject: Array<{ subject_id: number; name: string; color: string; total_sec: number }>;
    grid: Array<{
      hour: number;
      label: string;
      slots: Array<{ slotIndex: number; timeRange: string; subjectName: string | null; color: string | null }>;
    }>;
  } | null>(null);
  const [statsStudy, setStatsStudy] = useState<{
    total_sec: number;
    prev_total_sec: number;
    avg_daily_sec: number;
    active_days: number;
    best_day: { date: string; total_sec: number } | null;
    by_subject: Array<{ subject_id: number; name: string; color: string; total_sec: number }>;
    area_distribution?: Array<{ area: EnemArea; total_sec: number }>;
    hourly_distribution?: Array<{ hour: number; label: string; minutes: number }>;
    consistency_stats?: { currentStreak: number; bestStreak: number; activeDays14d: number; totalActiveDays: number };
    daily_series: Array<Record<string, unknown>>;
    months_grid: Array<{ month: number; monthKey: string; total_sec: number; level: number }>;
    weeks_grid: Array<{ from: string; to: string; label: string; total_sec: number; level: number }>;
    insights: Array<{ id: string; text: string }>;
  } | null>(null);
  const [selectedCellInfo, setSelectedCellInfo] = useState<string | null>(null);

  useEffect(() => {
    const qTab = new URLSearchParams(route.split('?')[1] || '').get('tab') as MainTab | null;
    if (qTab && ['timer', 'livros', 'estudando', 'estatisticas', 'planejador'].includes(qTab)) {
      setActiveTab(qTab);
    }
  }, [route]);

  useEffect(() => {
    if (subjectMenuId === null) return;
    const reposition = () => {
      const btn = subjectMenuBtnRefs.current[subjectMenuId];
      if (!btn) {
        setSubjectMenuId(null);
        return;
      }
      setSubjectMenuPos(
        computePopoverPosition(
          btn.getBoundingClientRect(),
          { width: window.innerWidth, height: window.innerHeight },
          176,
          196,
          'right'
        )
      );
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setSubjectMenuId(null);
      }
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', reposition);
    window.addEventListener('scroll', reposition, true);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', reposition);
      window.removeEventListener('scroll', reposition, true);
    };
  }, [subjectMenuId]);

  useEffect(() => {
    if (!displayMenuOpen) return;
    const reposition = () => {
      const btn = displayMenuBtnRef.current;
      if (!btn) {
        setDisplayMenuOpen(false);
        return;
      }
      setDisplayMenuPos(
        computePopoverPosition(
          btn.getBoundingClientRect(),
          { width: window.innerWidth, height: window.innerHeight },
          140,
          224,
          'right'
        )
      );
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setDisplayMenuOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', reposition);
    window.addEventListener('scroll', reposition, true);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', reposition);
      window.removeEventListener('scroll', reposition, true);
    };
  }, [displayMenuOpen]);

  const activeSubjectMenuTarget = useMemo(
    () => (subjectMenuId !== null ? subjects.find((item) => item.id === subjectMenuId) ?? null : null),
    [subjectMenuId, subjects]
  );

  useEffect(() => {
    if (!runningTimer && (settings.defaultTimerMode === 'pomodoro' || settings.defaultTimerMode === 'stopwatch')) {
      setTimerMode(settings.defaultTimerMode);
    }
  }, [settings.defaultTimerMode, runningTimer]);

  const pomodoroState = useMemo(() => {
    if (runningTimer?.mode !== 'pomodoro') return null;
    return computePomodoroPhase(elapsedSec, pomodoroConfig);
  }, [runningTimer?.mode, elapsedSec, pomodoroConfig]);

  useEffect(() => {
    if (!pomodoroState || runningTimer?.paused_at) {
      if (!runningTimer) lastPomoPhaseRef.current = null;
      return;
    }
    const key = `${pomodoroState.cycleIndex}-${pomodoroState.phase}`;
    if (lastPomoPhaseRef.current && lastPomoPhaseRef.current !== key) {
      playSound('pomodoro_phase');
      pushToast({ message: `Pomodoro: ${pomodoroState.phaseLabel} (Ciclo ${pomodoroState.cycleIndex}/${pomodoroState.totalCycles})`, tone: 'info' });
    }
    lastPomoPhaseRef.current = key;
  }, [pomodoroState, runningTimer, playSound, pushToast]);

  const baseReqIdRef = useRef(0);

  const loadBase = () => {
    const reqId = ++baseReqIdRef.current;
    Promise.all([
      api.get<Subject[]>(`/subjects?day=${selectedDay}`),
      api.get<Book[]>('/books'),
      api.get<{ tasks: Task[] }>(`/tasks?date=${selectedDay}`),
    ])
      .then(([subs, bks, tks]) => {
        if (reqId !== baseReqIdRef.current) return;
        setSubjects(subs);
        setBooks(bks);
        setTasksToday(tks.tasks);
        if (subs[0] && !bookSubjectId) setBookSubjectId(subs[0].id);
        if (subs[0] && !manualSubjectId) setManualSubjectId(subs[0].id);
      })
      .catch(() => {});
  };

  useEffect(() => {
    loadBase();
  }, [selectedDay, dataVersion]);

  useEffect(() => {
    const onNewSubject = (ev: Event) => {
      const prefill = (ev as CustomEvent<{ prefill?: { title?: string } }>).detail?.prefill;
      openCreateSubject();
      if (prefill?.title) setSubName(prefill.title);
    };
    const onNewDday = (ev: Event) => {
      const prefill = (ev as CustomEvent<{ prefill?: { title?: string; date?: string } }>).detail?.prefill;
      setDdayTitle(prefill?.title || '');
      setDdayDate(prefill?.date && /^\d{4}-\d{2}-\d{2}$/.test(prefill.date) ? prefill.date : selectedDay);
      setDdayModalOpen(true);
    };
    const onNewManualSession = (ev: Event) => {
      const prefill = (
        ev as CustomEvent<{
          prefill?: { date?: string; time?: string; duration?: number; subject?: { id?: number | null; name?: string } };
        }>
      ).detail?.prefill;
      if (prefill?.subject?.id && subjects.some((s) => s.id === prefill.subject?.id)) {
        setManualSubjectId(prefill.subject.id);
      } else if (prefill?.subject?.name) {
        const needle = prefill.subject.name.toLowerCase();
        const found = subjects.find((s) => s.name.toLowerCase().includes(needle));
        if (found) setManualSubjectId(found.id);
      } else if (subjects[0]) {
        setManualSubjectId((prev) => prev || subjects[0].id);
      }
      setManualDate(prefill?.date && /^\d{4}-\d{2}-\d{2}$/.test(prefill.date) ? prefill.date : selectedDay);
      setManualStart(prefill?.time || '14:00');
      setManualMin(typeof prefill?.duration === 'number' && prefill.duration > 0 ? prefill.duration : 45);
      setManualNote('');
      setManualModalOpen(true);
    };
    const onOpenDayoff = (ev: Event) => {
      const prefill = (ev as CustomEvent<{ prefill?: { date?: string } }>).detail?.prefill;
      const target = prefill?.date && /^\d{4}-\d{2}-\d{2}$/.test(prefill.date) ? prefill.date : selectedDay;
      setDayDrawerDate(target);
    };
    window.addEventListener('enemhub:new-subject', onNewSubject);
    window.addEventListener('enemhub:new-dday', onNewDday);
    window.addEventListener('enemhub:new-manual-session', onNewManualSession);
    window.addEventListener('enemhub:open-dayoff', onOpenDayoff);
    return () => {
      window.removeEventListener('enemhub:new-subject', onNewSubject);
      window.removeEventListener('enemhub:new-dday', onNewDday);
      window.removeEventListener('enemhub:new-manual-session', onNewManualSession);
      window.removeEventListener('enemhub:open-dayoff', onOpenDayoff);
    };
  }, [subjects, selectedDay, setDayDrawerDate]);

  useEffect(() => {
    if (activeTab !== 'estatisticas') return;
    const filterQs = statsFilterSubIds.length > 0 ? `&subjectIds=${statsFilterSubIds.join(',')}` : '';
    let from = statsPeriodFrom;
    let to = statsPeriodTo;
    if (statsMode === 'weekly') {
      from = statsSelectedWeekFrom;
      to = addDaysISO(statsSelectedWeekFrom, 6);
    } else if (statsMode === 'monthly') {
      const mb = getMonthBounds(statsYear, Number(statsMonth.slice(5, 7)) - 1);
      from = mb.from;
      to = mb.to;
    }

    Promise.all([
      api.get<{ monthTotalSec: number; days: Record<string, { total_sec: number; level: number }> }>(`/stats/heatmap?month=${statsMonth}`),
      api.get<typeof dayStats>(`/stats/day/${selectedDay}`),
      api.get<typeof statsStudy>(`/stats/study?granularity=${statsMode}&from=${from}&to=${to}&year=${statsYear}&quarter=${statsQuarter}${filterQs}`),
    ])
      .then(([hm, ds, ss]) => {
        setHeatmapData(hm);
        setDayStats(ds);
        setStatsStudy(ss);
      })
      .catch(() => {});
  }, [activeTab, statsMode, statsMonth, statsYear, statsQuarter, statsSelectedWeekFrom, statsPeriodFrom, statsPeriodTo, selectedDay, statsFilterSubIds, dataVersion]);

  // Compute total today including live running timer
  const totalTodaySec = useMemo(() => {
    const base = subjects.reduce((acc, s) => acc + (s.today_sec ?? 0), 0);
    const activeExtra = runningTimer ? elapsedSec : 0;
    return base + activeExtra;
  }, [subjects, runningTimer, elapsedSec]);

  const sortedSubjects = useMemo(() => {
    let list = [...subjects];
    if (hideZero) list = list.filter((s) => (s.today_sec ?? 0) > 0 || runningTimer?.subject_id === s.id);
    if (sortMode === 'az') list.sort((a, b) => a.name.localeCompare(b.name));
    else if (sortMode === 'most') list.sort((a, b) => (b.today_sec ?? 0) - (a.today_sec ?? 0));
    return list;
  }, [subjects, hideZero, sortMode, runningTimer]);

  const activeReadingBooks = useMemo(
    () => books.filter((b) => (b.status || 'reading') === 'reading' || b.status === 'want'),
    [books]
  );

  const runningBook = useMemo(
    () => (runningTimer?.book_id ? books.find((b) => b.id === runningTimer.book_id) ?? null : null),
    [books, runningTimer?.book_id]
  );

  const openCreateSubject = () => {
    setSubName('');
    setSubColor(SUBJECT_COLOR_PALETTE[0]);
    setSubArea('MT');
    setSubDailyGoal('');
    setSubjectModal({ open: true, editing: null });
  };

  const openEditSubject = (s: Subject) => {
    setSubName(s.name);
    setSubColor(s.color);
    setSubArea(s.area);
    setSubDailyGoal(s.daily_goal_min ? String(s.daily_goal_min) : '');
    setSubjectModal({ open: true, editing: s });
  };

  const handleSaveSubject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!subName.trim()) return;
    const rawGoal = subDailyGoal.trim();
    const parsedGoal = rawGoal ? Math.min(720, Math.max(1, Math.round(Number(rawGoal)))) : null;
    const finalGoal = parsedGoal !== null && Number.isFinite(parsedGoal) ? parsedGoal : null;
    try {
      if (subjectModal.editing) {
        await api.patch(`/subjects/${subjectModal.editing.id}`, {
          name: subName.trim(),
          color: subColor,
          area: subArea,
          daily_goal_min: finalGoal,
        });
        pushToast({ message: 'Matéria atualizada!', tone: 'success' });
      } else {
        await api.post('/subjects', {
          name: subName.trim(),
          color: subColor,
          area: subArea,
          daily_goal_min: finalGoal,
        });
        pushToast({ message: 'Matéria adicionada!', tone: 'success' });
      }
      playSound('save_item');
      setSubjectModal({ open: false, editing: null });
      bumpData();
    } catch (err) {
      pushToast({ message: (err as Error).message, tone: 'error' });
    }
  };

  const handleDeleteSubject = async (s: Subject) => {
    try {
      await api.del(`/subjects/${s.id}?mode=check`);
      pushToast({ message: `Matéria "${s.name}" movida para a lixeira.`, undoAction: async () => { await api.post(`/trash/subjects/${s.id}/restore`); bumpData(); } });
      bumpData();
    } catch {
      // Has sessions/tasks -> archive cleanly or confirm
      await api.del(`/subjects/${s.id}?mode=archive`);
      pushToast({ message: `Matéria "${s.name}" arquivada para preservar o histórico de estudos.`, tone: 'info' });
      bumpData();
    }
  };

  const handleSaveDday = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ddayTitle.trim()) return;
    await api.post('/ddays', { title: ddayTitle.trim(), date: ddayDate, color: ddayColor, pinned: true });
    setDdayTitle('');
    await refreshMeta();
    playSound('save_item');
    pushToast({ message: 'D-Day criado!', tone: 'success' });
  };

  const openStopSessionModal = () => {
    setStopTopicKey(runningTimer?.syllabus_key ?? null);
    setStopQuestionsDone(sessionQuestions > 0 ? String(sessionQuestions) : '');
    if (runningBook) {
      setStopBookEndPage(String(runningBook.current_page ?? 0));
      setStopBookMedium(runningBook.medium || 'fisico');
      setStopBookFocus(4);
      setStopBookPlace('');
      setStopBookHighlight('');
      setStopSaveReadingSession(true);
    }
    setStopNoteModal(true);
  };

  const handleConfirmStop = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsedPage = stopBookEndPage.trim() ? Math.max(0, Math.round(Number(stopBookEndPage))) : undefined;
    const parsedQuestions = stopQuestionsDone.trim()
      ? Math.max(0, Math.min(5000, Math.round(Number(stopQuestionsDone))))
      : 0;
    await stopTimer({
      note: stopNote || undefined,
      task_id: stopTaskId ? Number(stopTaskId) : undefined,
      complete_task: stopCompleteTask,
      syllabus_key: stopTopicKey || null,
      questions_done: Number.isFinite(parsedQuestions) && parsedQuestions > 0 ? parsedQuestions : undefined,
      ...(runningBook
        ? {
            book_end_page: Number.isFinite(parsedPage) ? parsedPage : undefined,
            book_medium: stopBookMedium,
            book_focus: stopBookFocus,
            book_place: stopBookPlace.trim() || undefined,
            book_note: stopNote.trim() || undefined,
            book_highlight: stopBookHighlight.trim() || undefined,
            save_to_reading_session: stopSaveReadingSession,
          }
        : {}),
    });
    setStopNote('');
    setStopTaskId('');
    setStopCompleteTask(false);
    setSessionQuestions(0);
    setStopQuestionsDone('');
    setStopTopicKey(null);
    setStopBookEndPage('');
    setStopBookPlace('');
    setStopBookHighlight('');
    setStopNoteModal(false);
  };

  const handleCreateBook = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bookTitle.trim() || !bookSubjectId) return;
    await api.post('/books', {
      title: bookTitle.trim(),
      author: bookAuthor.trim() || null,
      subject_id: bookSubjectId,
      total_pages: bookTotalPages,
      current_page: bookCurrentPage,
    });
    setBookTitle('');
    setBookAuthor('');
    setBookModalOpen(false);
    playSound('save_item');
    bumpData();
    pushToast({ message: 'Livro adicionado!', tone: 'success' });
  };

  const handleSaveManualSession = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualSubjectId || manualMin < 1) return;
    const [y, m, d] = manualDate.split('-').map(Number);
    const [hh, mm] = manualStart.split(':').map(Number);
    const startedAt = new Date(y, (m || 1) - 1, d || 1, hh || 0, mm || 0, 0, 0).getTime();
    const endedAt = startedAt + manualMin * 60_000;
    try {
      await api.post('/sessions', {
        subject_id: manualSubjectId,
        started_at: startedAt,
        ended_at: endedAt,
        syllabus_key: manualTopicKey || null,
        note: manualNote.trim() || null,
      });
      setManualNote('');
      setManualTopicKey(null);
      setManualModalOpen(false);
      playSound('save_item');
      bumpData();
      pushToast({ message: 'Tempo manual registrado no histórico!', tone: 'success' });
    } catch (err) {
      pushToast({ message: err instanceof ApiError ? err.message : 'Erro ao registrar tempo manual.', tone: 'error' });
    }
  };

  const shiftStatsMonth = (delta: number) => {
    const [y, m] = statsMonth.split('-').map(Number);
    const dt = new Date(y, m - 1 + delta, 1, 12);
    setStatsMonth(`${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`);
    setStatsYear(dt.getFullYear());
  };

  const statsCalendarCells = useMemo(() => {
    const [yr, mo] = statsMonth.split('-').map(Number);
    const first = new Date(yr, mo - 1, 1, 12);
    const startOffset = (first.getDay() + 6) % 7;
    const gridStart = new Date(first);
    gridStart.setDate(first.getDate() - startOffset);
    const todayIso = computeStudyDay(Date.now(), 5);
    const cells = [];
    for (let i = 0; i < 42; i++) {
      const d = new Date(gridStart);
      d.setDate(gridStart.getDate() + i);
      const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const info = heatmapData.days[iso];
      cells.push({
        iso,
        dayNum: d.getDate(),
        inMonth: d.getMonth() === mo - 1,
        isToday: iso === todayIso,
        isSelected: iso === selectedDay,
        level: info?.level ?? 0,
        total_sec: info?.total_sec ?? 0,
      });
    }
    return cells;
  }, [statsMonth, heatmapData, selectedDay]);

  const exportCsvStats = () => {
    if (!statsStudy) return;
    const rows = [['Data', 'Horas'].join(','), ...statsStudy.daily_series.map((d) => `${d.date},${d.total_hours}`)];
    const blob = new Blob([rows.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `estatisticas-nexo-${statsMonth}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const mIdx = Number(statsMonth.slice(5, 7)) - 1;
  const pinnedDday = ddays.find((d) => d.pinned === 1) ?? ddays[0] ?? null;
  const pinnedDdayDiff = pinnedDday ? computeDaysDiff(selectedDay, pinnedDday.date) : null;

  return (
    <AnimatePresence mode="wait" initial={false}>
      {activeTab === 'estatisticas' ? (
        <motion.div
          key="timer-stats-subview"
          initial={{ opacity: 0, x: 26 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: 26 }}
          transition={{ duration: 0.24, ease: IOS_ROUTE_EASE }}
          className="space-y-5 max-w-4xl mx-auto"
        >
          {/* Top bar: Back arrow | "Estatísticas" | Insights (AI) */}
          <div className="flex items-center justify-between">
            <TactileBackButton
              onClick={() => setActiveTab('timer')}
              ariaLabel="Voltar ao Timer"
              variant="arrow"
              className="p-2 rounded-full hover:bg-[var(--surface-2)]"
            />
            <h2 className="text-lg font-display font-bold">Estatísticas</h2>
            <div className="flex items-center gap-2">
              <motion.button
                type="button"
                whileHover={{ scale: 1.07 }}
                whileTap={{ scale: 0.9 }}
                transition={IOS_ICON_SPRING}
                onClick={exportCsvStats}
                aria-label="Exportar CSV"
                className="p-2 rounded-full hover:bg-[var(--surface-2)] text-[var(--text-secondary)]"
              >
                <Download className="w-4 h-4" />
              </motion.button>
              <motion.button
                type="button"
                whileHover={{ scale: 1.03 }}
                whileTap={{ scale: 0.94 }}
                transition={IOS_ICON_SPRING}
                onClick={() => setShowInsightsSheet((v) => !v)}
                className="px-3 py-1.5 rounded-full bg-[var(--surface-2)] border border-[var(--border-hairline)] text-xs font-semibold flex items-center gap-1"
              >
                <Flame className="w-3.5 h-3.5 text-[var(--accent)]" /> Insights
              </motion.button>
            </div>
          </div>

          <AnimatePresence initial={false}>
            {showInsightsSheet && statsStudy && (
              <motion.div
                key="stats-insights-sheet"
                initial={{ opacity: 0, y: -10, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -10, scale: 0.98 }}
                transition={IOS_SHEET_SPRING}
                className="rounded-[20px] bg-[var(--surface-1)] border border-[var(--border-hairline)] p-4 space-y-2"
              >
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold">Análises automáticas</span>
                  <button type="button" onClick={() => setShowInsightsSheet(false)} className="text-xs text-[var(--text-tertiary)]">Fechar</button>
                </div>
                {statsStudy.insights.length === 0 ? (
                  <p className="text-xs text-[var(--text-secondary)]">Ritmo consistente! Continue registrando suas sessões.</p>
                ) : (
                  statsStudy.insights.map((ins) => (
                    <p key={ins.id} className="text-xs text-[var(--text-secondary)] py-1 border-b border-[var(--border-hairline)] last:border-0">
                      {ins.text}
                    </p>
                  ))
                )}
              </motion.div>
            )}
          </AnimatePresence>

          {/* Segmented pills: Período · Diário · Semanal · Mensal (YPT style) */}
          <div className="flex justify-center">
            <div className="p-1 rounded-full bg-[var(--surface-1)] border border-[var(--border-hairline)]">
              <SegmentedPills
                groupId="timer-stats-mode"
                value={statsMode}
                onChange={(m) => setStatsMode(m)}
                buttonClassName="px-4"
                options={[
                  { value: 'period', label: 'Período' },
                  { value: 'daily', label: 'Diário' },
                  { value: 'weekly', label: 'Semanal' },
                  { value: 'monthly', label: 'Mensal' },
                ]}
              />
            </div>
          </div>

        {/* Subject filter chips */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          <button
            type="button"
            onClick={() => setStatsFilterSubIds([])}
            className={`px-3 py-1 rounded-full text-xs font-medium shrink-0 border ${
              statsFilterSubIds.length === 0
                ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--accent)]'
                : 'border-[var(--border-hairline)] text-[var(--text-secondary)]'
            }`}
          >
            Todas
          </button>
          {subjects.map((s) => {
            const active = statsFilterSubIds.includes(s.id);
            return (
              <button
                key={s.id}
                type="button"
                onClick={() =>
                  setStatsFilterSubIds((prev) => (prev.includes(s.id) ? prev.filter((x) => x !== s.id) : [...prev, s.id]))
                }
                className={`px-3 py-1 rounded-full text-xs font-medium shrink-0 border flex items-center gap-1.5 ${
                  active ? 'border-[var(--text-primary)] bg-[var(--surface-2)]' : 'border-[var(--border-hairline)] text-[var(--text-secondary)]'
                }`}
              >
                <span className="w-2 h-2 rounded-full" style={{ backgroundColor: s.color }} />
                {s.name}
              </button>
            );
          })}
        </div>

        {/* MODO DIÁRIO (Print 2) */}
        {statsMode === 'daily' && (
          <div className="space-y-4">
            <div className="rounded-[20px] bg-[var(--surface-1)] border border-[var(--border-hairline)] p-5 space-y-4">
              <div className="flex items-center justify-between">
                <button type="button" aria-label="Mês anterior" onClick={() => shiftStatsMonth(-1)} className="p-1.5 rounded-full hover:bg-[var(--surface-2)]">
                  <ChevronLeft className="w-5 h-5" />
                </button>
                <span className="text-base font-bold lowercase">{formatMonthShort(mIdx)} {statsMonth.slice(0, 4)}</span>
                <button type="button" aria-label="Próximo mês" onClick={() => shiftStatsMonth(1)} className="p-1.5 rounded-full hover:bg-[var(--surface-2)]">
                  <ChevronRight className="w-5 h-5" />
                </button>
              </div>

              <div className="grid grid-cols-7 gap-1.5 text-center text-xs text-[var(--text-secondary)]">
                {['seg.', 'ter.', 'qua.', 'qui.', 'sex.', 'sáb.', 'dom.'].map((d) => (
                  <div key={d} className={d === 'sáb.' ? 'text-[var(--text-tertiary)]' : ''}>{d}</div>
                ))}
              </div>

              <div className="grid grid-cols-7 gap-1.5">
                {statsCalendarCells.map((c) => (
                  <button
                    key={c.iso}
                    type="button"
                    onClick={() => setSelectedDay(c.iso)}
                    className={`h-11 rounded-xl flex items-center justify-center text-xs font-mono-tabular transition-all ${
                      !c.inMonth ? 'opacity-30' : ''
                    } ${c.isSelected ? 'ring-2 ring-[var(--text-primary)]' : ''}`}
                    style={{ backgroundColor: HEAT_VARS[c.level] }}
                  >
                    <span className={c.isToday ? 'px-1.5 py-0.5 rounded bg-[var(--text-primary)] text-[var(--bg-base)] font-bold' : ''}>
                      {c.dayNum}
                    </span>
                  </button>
                ))}
              </div>

              <div className="flex items-center justify-between pt-2 text-xs text-[var(--text-secondary)]">
                <div className="flex items-center gap-2">
                  {[['0+', 1], ['4+', 2], ['7+', 3], ['10+', 4], ['12+', 5]].map(([lbl, lvl]) => (
                    <span key={String(lbl)} className="flex items-center gap-1">
                      <span className="w-3 h-3 rounded-sm" style={{ backgroundColor: HEAT_VARS[Number(lvl)] }} />
                      {lbl}
                    </span>
                  ))}
                </div>
                <span className="font-mono-tabular font-semibold">
                  {formatMonthShort(mIdx)}: {formatHM(heatmapData.monthTotalSec)}
                </span>
              </div>
            </div>

            {/* Card do dia (Print 2 bottom: left subject list / empty bed, right 24x6 10-min block grid) */}
            <div className="rounded-[20px] bg-[var(--surface-1)] border border-[var(--border-hairline)] p-5 space-y-4">
              <div className="flex items-center justify-between border-b border-[var(--border-hairline)] pb-3">
                <h3 className="text-sm font-semibold capitalize">{formatLongDayTitle(selectedDay)}</h3>
                <button type="button" onClick={() => setDayDrawerDate(selectedDay)} className="text-xs text-[var(--accent)] hover:underline">
                  Editar sessões do dia
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-start">
                <div className="space-y-3">
                  {!dayStats || dayStats.by_subject.length === 0 ? (
                    <div className="py-10 flex flex-col items-center justify-center text-center text-[var(--text-tertiary)] space-y-2">
                      <BedDouble className="w-12 h-12 stroke-[1.5]" />
                      <div className="text-lg font-mono-tabular text-[var(--text-secondary)]">0:00:00</div>
                      <p className="text-xs">Nenhum registro neste dia.</p>
                    </div>
                  ) : (
                    <>
                      <div className="text-2xl font-mono-tabular font-semibold">{formatHMS(dayStats.total_sec)}</div>
                      <div className="space-y-2.5">
                        {dayStats.by_subject.map((s) => (
                          <div key={s.subject_id} className="space-y-1">
                            <div className="flex items-center justify-between text-xs">
                              <span className="font-medium">{s.name}</span>
                              <span className="font-mono-tabular text-[var(--text-secondary)]">{formatHMS(s.total_sec)}</span>
                            </div>
                            <div className="h-1.5 rounded-full bg-[var(--surface-2)] overflow-hidden">
                              <div
                                className="h-full rounded-full"
                                style={{
                                  width: `${Math.round((s.total_sec / Math.max(1, dayStats.total_sec)) * 100)}%`,
                                  backgroundColor: s.color,
                                }}
                              />
                            </div>
                          </div>
                        ))}
                      </div>
                    </>
                  )}
                </div>

                <div>
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-medium text-[var(--text-secondary)]">Grade de tempo (10 em 10 min)</span>
                    {selectedCellInfo && <span className="text-[11px] text-[var(--accent)] font-medium">{selectedCellInfo}</span>}
                  </div>
                  <div className="space-y-1 rounded-2xl bg-[var(--surface-2)] p-3">
                    {dayStats?.grid.map((row) => (
                      <div key={row.hour} className="flex items-center gap-2">
                        <span className="w-4 text-right text-[10px] font-mono-tabular text-[var(--text-tertiary)]">{row.label}</span>
                        <div className="grid grid-cols-6 gap-1 flex-1">
                          {row.slots.map((sl) => (
                            <button
                              key={sl.slotIndex}
                              type="button"
                              onClick={() =>
                                setSelectedCellInfo(sl.subjectName ? `${sl.timeRange} · ${sl.subjectName}` : `${sl.timeRange} · Sem estudo`)
                              }
                              className="h-2.5 rounded-[2px]"
                              style={{ backgroundColor: sl.color ?? 'var(--surface-3)', opacity: sl.color ? 1 : 0.4 }}
                            />
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* MODO SEMANAL (Print 3) */}
        {statsMode === 'weekly' && statsStudy && (
          <div className="space-y-4">
            <div className="rounded-[20px] bg-[var(--surface-1)] border border-[var(--border-hairline)] p-5 space-y-4">
              <div className="flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => {
                    if (statsQuarter === 1) { setStatsQuarter(4); setStatsYear((y) => y - 1); }
                    else setStatsQuarter((q) => q - 1);
                  }}
                  className="p-1.5 rounded-full hover:bg-[var(--surface-2)]"
                >
                  <ChevronLeft className="w-5 h-5" />
                </button>
                <span className="text-base font-bold">{statsYear} · {statsQuarter}º trimestre</span>
                <button
                  type="button"
                  onClick={() => {
                    if (statsQuarter === 4) { setStatsQuarter(1); setStatsYear((y) => y + 1); }
                    else setStatsQuarter((q) => q + 1);
                  }}
                  className="p-1.5 rounded-full hover:bg-[var(--surface-2)]"
                >
                  <ChevronRight className="w-5 h-5" />
                </button>
              </div>

              <div className="grid grid-cols-5 gap-2">
                {statsStudy.weeks_grid.map((w) => (
                  <button
                    key={w.from}
                    type="button"
                    onClick={() => setStatsSelectedWeekFrom(w.from)}
                    className={`p-2.5 rounded-xl text-center space-y-1 transition-all ${
                      statsSelectedWeekFrom === w.from ? 'ring-2 ring-[var(--text-primary)]' : ''
                    }`}
                    style={{ backgroundColor: HEAT_VARS[w.level] }}
                  >
                    <div className="text-[11px] font-medium">{w.label}</div>
                    <div className="text-xs font-mono-tabular font-semibold">{formatHMS(w.total_sec)}</div>
                  </button>
                ))}
              </div>
            </div>

            <div className="rounded-[20px] bg-[var(--surface-1)] border border-[var(--border-hairline)] p-5 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-semibold">
                    {formatShortDayTitle(statsSelectedWeekFrom)} ~ {formatShortDayTitle(addDaysISO(statsSelectedWeekFrom, 6))}
                  </h3>
                  <p className="text-xs text-[var(--text-secondary)]">
                    Total da semana: <span className="font-mono-tabular font-semibold text-[var(--text-primary)]">{formatHMS(statsStudy.total_sec)}</span>
                  </p>
                </div>
                <span className="text-xs text-[var(--text-secondary)]">Média diária: {formatHM(statsStudy.avg_daily_sec)}</span>
              </div>

              {statsStudy.total_sec === 0 ? (
                <p className="text-sm text-[var(--text-tertiary)] py-10 text-center">Não há registros de estudo</p>
              ) : (
                <div className="h-56">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={statsStudy.daily_series}>
                      <CartesianGrid stroke="var(--border-hairline)" strokeDasharray="3 3" vertical={false} />
                      <XAxis dataKey="label" tick={{ fill: 'var(--text-tertiary)', fontSize: 11 }} axisLine={false} tickLine={false} />
                      <YAxis tick={{ fill: 'var(--text-tertiary)', fontSize: 11 }} axisLine={false} tickLine={false} unit="h" />
                      <Tooltip contentStyle={{ backgroundColor: 'var(--surface-1)', border: '1px solid var(--border-hairline)', borderRadius: 12, fontSize: 12 }} />
                      {statsStudy.by_subject.map((s) => (
                        <Bar key={s.subject_id} dataKey={`sub_${s.subject_id}`} name={s.name} stackId="w" fill={s.color} isAnimationActive={false} />
                      ))}
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>
          </div>
        )}

        {/* MODO MENSAL (Print 4: 4x3 year grid) */}
        {statsMode === 'monthly' && statsStudy && (
          <div className="space-y-4">
            <div className="rounded-[20px] bg-[var(--surface-1)] border border-[var(--border-hairline)] p-5 space-y-4">
              <div className="flex items-center justify-between">
                <button type="button" onClick={() => setStatsYear((y) => y - 1)} className="p-1.5 rounded-full hover:bg-[var(--surface-2)]">
                  <ChevronLeft className="w-5 h-5" />
                </button>
                <span className="text-base font-bold">{statsYear}</span>
                <button type="button" onClick={() => setStatsYear((y) => y + 1)} className="p-1.5 rounded-full hover:bg-[var(--surface-2)]">
                  <ChevronRight className="w-5 h-5" />
                </button>
              </div>

              <div className="grid grid-cols-3 sm:grid-cols-4 gap-2.5">
                {statsStudy.months_grid.map((mg) => {
                  const isCurrent = mg.monthKey === statsMonth;
                  return (
                    <button
                      key={mg.monthKey}
                      type="button"
                      onClick={() => setStatsMonth(mg.monthKey)}
                      className={`p-3 rounded-2xl text-left space-y-1 transition-all ${
                        isCurrent ? 'ring-2 ring-[var(--text-primary)]' : ''
                      }`}
                      style={{ backgroundColor: mg.total_sec > 0 ? HEAT_VARS[Math.max(1, mg.level)] : 'var(--surface-2)' }}
                    >
                      <div className="text-xs font-medium lowercase">{formatMonthShort(mg.month)}</div>
                      <div className="text-sm font-mono-tabular font-semibold">
                        {mg.total_sec > 0 ? formatHMS(mg.total_sec) : '—'}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="rounded-[20px] bg-[var(--surface-1)] border border-[var(--border-hairline)] p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold">{formatMonthShort(mIdx)} de {statsYear}</h3>
                <span className="text-xs font-mono-tabular font-semibold">{formatHMS(statsStudy.total_sec)}</span>
              </div>
              {statsStudy.total_sec === 0 ? (
                <p className="text-sm text-[var(--text-tertiary)] py-8 text-center">Não há registros de estudo</p>
              ) : (
                <div className="h-52">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={statsStudy.daily_series}>
                      <CartesianGrid stroke="var(--border-hairline)" strokeDasharray="3 3" vertical={false} />
                      <XAxis dataKey="label" tick={{ fill: 'var(--text-tertiary)', fontSize: 10 }} axisLine={false} tickLine={false} />
                      <YAxis tick={{ fill: 'var(--text-tertiary)', fontSize: 10 }} axisLine={false} tickLine={false} unit="h" />
                      <Tooltip contentStyle={{ backgroundColor: 'var(--surface-1)', border: '1px solid var(--border-hairline)', borderRadius: 12, fontSize: 12 }} />
                      {statsStudy.by_subject.map((s) => (
                        <Bar key={s.subject_id} dataKey={`sub_${s.subject_id}`} name={s.name} stackId="m" fill={s.color} isAnimationActive={false} />
                      ))}
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>
          </div>
        )}

        {/* MODO PERÍODO */}
        {statsMode === 'period' && statsStudy && (
          <div className="space-y-4">
            <div className="rounded-[20px] bg-[var(--surface-1)] border border-[var(--border-hairline)] p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <LiquidDatePicker
                  compact
                  ariaLabel="Data inicial do período"
                  value={statsPeriodFrom}
                  onChange={(iso) => setStatsPeriodFrom(iso)}
                />
                <span>até</span>
                <LiquidDatePicker
                  compact
                  ariaLabel="Data final do período"
                  value={statsPeriodTo}
                  onChange={(iso) => setStatsPeriodTo(iso)}
                />
              </div>
              <div className="flex items-center gap-1.5">
                {[7, 30, 90].map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => {
                      const today = computeStudyDay(Date.now(), 5);
                      setStatsPeriodFrom(addDaysISO(today, -(d - 1)));
                      setStatsPeriodTo(today);
                    }}
                    className="px-3 py-1 rounded-full bg-[var(--surface-2)] text-xs hover:bg-[var(--surface-3)]"
                  >
                    {d} dias
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="rounded-[20px] bg-[var(--surface-1)] border border-[var(--border-hairline)] p-4">
                <span className="text-xs text-[var(--text-secondary)]">Total do período</span>
                <div className="text-lg font-mono-tabular font-bold mt-1">{formatHMS(statsStudy.total_sec)}</div>
              </div>
              <div className="rounded-[20px] bg-[var(--surface-1)] border border-[var(--border-hairline)] p-4">
                <span className="text-xs text-[var(--text-secondary)]">Média diária</span>
                <div className="text-lg font-mono-tabular font-bold mt-1">{formatHM(statsStudy.avg_daily_sec)}</div>
              </div>
              <div className="rounded-[20px] bg-[var(--surface-1)] border border-[var(--border-hairline)] p-4">
                <span className="text-xs text-[var(--text-secondary)]">Dias estudados</span>
                <div className="text-lg font-mono-tabular font-bold mt-1">{statsStudy.active_days}</div>
              </div>
              <div className="rounded-[20px] bg-[var(--surface-1)] border border-[var(--border-hairline)] p-4">
                <span className="text-xs text-[var(--text-secondary)]">Melhor dia</span>
                <div className="text-sm font-mono-tabular font-bold mt-1">
                  {statsStudy.best_day ? `${formatDateBR(statsStudy.best_day.date)} · ${formatHM(statsStudy.best_day.total_sec)}` : '—'}
                </div>
              </div>
            </div>

            <div className="rounded-[20px] liquid-glass p-5 space-y-3">
              <h3 className="text-sm font-semibold">Ranking de matérias no período</h3>
              {statsStudy.by_subject.map((s) => (
                <div key={s.subject_id} className="flex items-center justify-between text-sm py-1">
                  <span className="flex items-center gap-2">
                    <span className="w-3 h-3 rounded-full" style={{ backgroundColor: s.color }} />
                    {s.name}
                  </span>
                  <span className="font-mono-tabular text-xs text-[var(--text-secondary)]">{formatHMS(s.total_sec)}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* CONSISTÊNCIA, ÁREAS & DISTRIBUIÇÃO POR HORÁRIO (24H) */}
        {statsStudy && (
          <div className="space-y-4">
            {statsStudy.consistency_stats && (
              <div className="grid grid-cols-3 gap-3">
                <div className="rounded-[20px] liquid-glass p-4">
                  <div className="text-[11px] text-[var(--text-secondary)] flex items-center gap-1">
                    <Flame className="w-3.5 h-3.5 text-[var(--accent)]" /> Sequência atual
                  </div>
                  <div className="text-xl font-mono-tabular font-bold mt-1">{statsStudy.consistency_stats.currentStreak} dias</div>
                </div>
                <div className="rounded-[20px] liquid-glass p-4">
                  <div className="text-[11px] text-[var(--text-secondary)]">Recorde de sequência</div>
                  <div className="text-xl font-mono-tabular font-bold mt-1">{statsStudy.consistency_stats.bestStreak} dias</div>
                </div>
                <div className="rounded-[20px] liquid-glass p-4">
                  <div className="text-[11px] text-[var(--text-secondary)]">Dias ativos (14d)</div>
                  <div className="text-xl font-mono-tabular font-bold mt-1">{statsStudy.consistency_stats.activeDays14d}/14</div>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {statsStudy.hourly_distribution && (
                <div className="rounded-[20px] liquid-glass p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-semibold">Distribuição por Horário (24h)</h3>
                    <span className="text-[11px] text-[var(--text-tertiary)]">Minutos acumulados</span>
                  </div>
                  <div className="h-44">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={statsStudy.hourly_distribution}>
                        <CartesianGrid stroke="var(--border-hairline)" strokeDasharray="3 3" vertical={false} />
                        <XAxis dataKey="label" tick={{ fill: 'var(--text-tertiary)', fontSize: 10 }} interval={2} axisLine={false} tickLine={false} />
                        <YAxis tick={{ fill: 'var(--text-tertiary)', fontSize: 10 }} axisLine={false} tickLine={false} unit="m" />
                        <Tooltip contentStyle={{ backgroundColor: 'var(--surface-1)', border: '1px solid var(--border-hairline)', borderRadius: 12, fontSize: 12 }} />
                        <Bar dataKey="minutes" name="Minutos" fill="var(--accent)" radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              )}

              {statsStudy.area_distribution && (
                <div className="rounded-[20px] liquid-glass p-5 space-y-3">
                  <h3 className="text-sm font-semibold">Tempo por Área do Conhecimento</h3>
                  {statsStudy.area_distribution.length === 0 ? (
                    <p className="text-xs text-[var(--text-tertiary)] py-8 text-center">Sem sessões registradas neste filtro.</p>
                  ) : (
                    <div className="space-y-2.5 pt-1">
                      {statsStudy.area_distribution.map((ar) => {
                        const maxSec = Math.max(1, statsStudy.area_distribution![0]?.total_sec || 1);
                        const pct = Math.round((ar.total_sec / maxSec) * 100);
                        const col =
                          ar.area in EXAM_AREA_LABELS
                            ? EXAM_AREA_LABELS[ar.area as keyof typeof EXAM_AREA_LABELS].color
                            : 'var(--accent)';
                        return (
                          <div key={ar.area} className="space-y-1 text-xs">
                            <div className="flex items-center justify-between">
                              <span className="font-medium">{ENEM_AREA_LABELS[ar.area] || ar.area}</span>
                              <span className="font-mono-tabular text-[var(--text-secondary)]">{formatHM(ar.total_sec)}</span>
                            </div>
                            <div className="h-2 rounded-full bg-[var(--surface-2)] overflow-hidden">
                              <div className="h-full rounded-full" style={{ width: `${pct}%`, backgroundColor: col }} />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        )}
        </motion.div>
      ) : (
        <motion.div
          key="timer-main-shell"
          initial={{ opacity: 0, x: -20 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: -20 }}
          transition={{ duration: 0.22, ease: IOS_ROUTE_EASE }}
          className="space-y-6 max-w-4xl mx-auto"
        >
      {/* YPT Header: D-Day Pill | Date Selector | 2x2 Grid Menu */}
      <div className="flex items-center justify-between relative">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setDdayModalOpen(true)}
            className="px-3.5 py-1.5 rounded-full liquid-glass text-xs font-semibold hover:border-[var(--accent)] flex items-center gap-1.5"
          >
            {pinnedDday ? (
              <>
                <span className="w-2 h-2 rounded-full" style={{ backgroundColor: pinnedDday.color || 'var(--accent)' }} />
                <span className="max-w-[90px] truncate">{pinnedDday.title}</span>
                <span className="font-mono-tabular text-[var(--accent)]">
                  {pinnedDdayDiff === 0 ? 'Hoje' : pinnedDdayDiff! > 0 ? `D-${pinnedDdayDiff}` : `D+${Math.abs(pinnedDdayDiff!)}`}
                </span>
              </>
            ) : (
              'D-Day'
            )}
          </button>
        </div>

        <LiquidDatePicker
          required
          ariaLabel="Selecionar data do estudo"
          value={selectedDay}
          onChange={(iso) => iso && setSelectedDay(iso)}
          customTrigger={<span className="lowercase">{formatShortDayTitle(selectedDay)}</span>}
          customTriggerClassName="cursor-pointer flex items-center gap-1.5 text-2xl font-display font-bold tracking-tight hover:opacity-80 rounded-xl px-2 py-0.5 transition-opacity"
        />

        <div className="relative">
          <button
            ref={displayMenuBtnRef}
            type="button"
            aria-label="Opções de exibição das matérias"
            aria-expanded={displayMenuOpen}
            aria-haspopup="menu"
            onClick={() => {
              setDisplayMenuOpen((prev) => {
                const next = !prev;
                if (next && displayMenuBtnRef.current) {
                  setDisplayMenuPos(
                    computePopoverPosition(
                      displayMenuBtnRef.current.getBoundingClientRect(),
                      { width: window.innerWidth, height: window.innerHeight },
                      140,
                      224,
                      'right'
                    )
                  );
                }
                return next;
              });
            }}
            className="p-2 rounded-xl hover:bg-[var(--surface-2)] text-[var(--text-secondary)]"
          >
            <LayoutGrid className="w-5 h-5" />
          </button>

          {typeof document !== 'undefined' &&
            createPortal(
              <AnimatePresence>
                {displayMenuOpen && displayMenuPos && (
                  <div
                    key="timer-display-menu-dismiss"
                    className="fixed inset-0 z-[89]"
                    onClick={() => setDisplayMenuOpen(false)}
                  />
                )}
                {displayMenuOpen && displayMenuPos && (
                  <motion.div
                    key="timer-display-menu-popover"
                    role="menu"
                    aria-label="Opções de exibição das matérias"
                    initial={{ opacity: 1, scale: 0.94, y: displayMenuPos.placement === 'top' ? 6 : -6 }}
                    animate={{ opacity: 1, scale: 1, y: 0 }}
                    exit={{ opacity: 1, scale: 0.95, y: displayMenuPos.placement === 'top' ? 4 : -4 }}
                    transition={IOS_SHEET_SPRING}
                    style={{
                      position: 'fixed',
                      ...(displayMenuPos.top !== undefined ? { top: displayMenuPos.top } : {}),
                      ...(displayMenuPos.bottom !== undefined ? { bottom: displayMenuPos.bottom } : {}),
                      left: displayMenuPos.left,
                      width: displayMenuPos.minWidth,
                      transformOrigin: displayMenuPos.placement === 'top' ? 'bottom right' : 'top right',
                      zIndex: 90,
                    }}
                    className="rounded-2xl liquid-popover p-2 space-y-1 text-xs"
                  >
                    <button type="button" role="menuitem" onClick={() => { setViewLayout(viewLayout === 'list' ? 'grid' : 'list'); setDisplayMenuOpen(false); }} className="w-full text-left px-3 py-2 rounded-xl hover:bg-[var(--surface-2)]/80">
                      Exibição: {viewLayout === 'list' ? 'Mudar para Grade' : 'Mudar para Lista'}
                    </button>
                    <button type="button" role="menuitem" onClick={() => { setSortMode(sortMode === 'manual' ? 'most' : sortMode === 'most' ? 'az' : 'manual'); setDisplayMenuOpen(false); }} className="w-full text-left px-3 py-2 rounded-xl hover:bg-[var(--surface-2)]/80">
                      Ordenar: {sortMode === 'manual' ? 'Manual' : sortMode === 'most' ? 'Mais estudadas' : 'A–Z'}
                    </button>
                    <button type="button" role="menuitem" onClick={() => { setHideZero(!hideZero); setDisplayMenuOpen(false); }} className="w-full text-left px-3 py-2 rounded-xl hover:bg-[var(--surface-2)]/80">
                      {hideZero ? 'Mostrar matérias zeradas' : 'Ocultar matérias zeradas'}
                    </button>
                    <button type="button" role="menuitem" onClick={() => { toggleTimerStudicon(); setDisplayMenuOpen(false); }} className="w-full text-left px-3 py-2 rounded-xl hover:bg-[var(--surface-2)]/80">
                      {showTimerStudicon ? 'Ocultar ícone de estudo' : 'Mostrar ícone de estudo'}
                    </button>
                  </motion.div>
                )}
              </AnimatePresence>,
              document.body
            )}
        </div>
      </div>

      {/* Giant Centered Total Today + Studicon + 3-min Grace Readout */}
      <div className="text-center py-2 space-y-2">
        <div className="inline-flex items-center justify-center gap-4 sm:gap-6 flex-wrap relative">
          <div className="inline-flex items-center gap-2 relative">
            <button
              type="button"
              onClick={() => setDayDrawerDate(selectedDay)}
              className="text-6xl sm:text-[68px] leading-none font-mono-tabular font-medium tracking-tight hover:opacity-80"
            >
              {formatHMS(totalTodaySec)}
            </button>
            <button
              type="button"
              aria-label="Explicação do total do dia"
              onClick={() => setShowTotalTooltip((v) => !v)}
              className="w-6 h-6 rounded-full border border-[var(--border-hairline)] text-[var(--text-tertiary)] flex items-center justify-center"
            >
              <HelpCircle className="w-3.5 h-3.5" />
            </button>
            {showTotalTooltip && (
              <div className="absolute left-1/2 -translate-x-1/2 top-full mt-2 w-64 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] p-3 text-xs text-[var(--text-secondary)] z-20">
                Soma de todas as matérias hoje. O dia de estudo começa às 05:00.
              </div>
            )}
          </div>

          {showTimerStudicon && (
            <StudiconDisplay
              continuousSec={continuousElapsedSec}
              variant="timer"
              isRunning={Boolean(runningTimer)}
              isPaused={Boolean(runningTimer?.paused_at)}
              streakDays={studyStreak?.currentStreak ?? gamificationSummary?.streakDays ?? 0}
            />
          )}
        </div>

        {runningTimer && continuousElapsedSec > 0 && (
          <div className="text-xs text-[var(--text-secondary)] font-mono-tabular">
            Sessão contínua: <span className="font-semibold text-[var(--text-primary)]">{formatHMS(continuousElapsedSec)}</span>
          </div>
        )}

        {!runningTimer && continuousGrace && graceRemainingSec > 0 && (
          <div className="flex flex-wrap items-center justify-center gap-2 text-xs text-[var(--text-secondary)]">
            <span>
              Tolerância de 3 min ativa:{' '}
              <strong className="font-mono-tabular text-[var(--accent)]">{formatHMS(graceRemainingSec)}</strong> para continuar de{' '}
              <strong className="font-mono-tabular text-[var(--text-primary)]">{formatHMS(continuousGrace.accumulatedSec)}</strong>
            </span>
            <span aria-hidden="true">·</span>
            <button
              type="button"
              onClick={() => resetContinuousSession()}
              className="text-[var(--text-tertiary)] hover:text-[var(--text-primary)] underline"
            >
              Zerar sessão contínua
            </button>
          </div>
        )}
        <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
          {milestoneSummary && (
            <button
              type="button"
              onClick={() => navigate('/marcos')}
              style={getMilestoneVisualAuraStyle(milestoneSummary.equippedMilestone)}
              className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[var(--surface-2)]/75 border border-[var(--border-hairline)] text-[11px] hover:border-[var(--accent)] transition-all"
            >
              {(milestoneSummary.equippedMilestone || milestoneSummary.nextMilestone) && (
                <MilestoneBadgeArt
                  tier={(milestoneSummary.equippedMilestone ?? milestoneSummary.nextMilestone)!.tier}
                  unlocked={Boolean(milestoneSummary.equippedMilestone)}
                  equipped={Boolean(milestoneSummary.equippedMilestone)}
                  size={22}
                  idSuffix="timer-chip"
                />
              )}
              <Award className="w-3 h-3 text-[var(--accent)] shrink-0" />
              <span className="font-medium">
                {milestoneSummary.equippedMilestone
                  ? `${milestoneSummary.equippedMilestone.badgeName} (${milestoneSummary.unlockedCount}/${milestoneSummary.totalCount})`
                  : `${milestoneSummary.totalStudyHours.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}h · Marcos (${milestoneSummary.unlockedCount}/${milestoneSummary.totalCount})`}
              </span>
            </button>
          )}
          <button
            type="button"
            onClick={toggleTimerStudicon}
            aria-pressed={showTimerStudicon}
            aria-label={showTimerStudicon ? 'Ocultar ícone de estudo' : 'Mostrar ícone de estudo'}
            title={showTimerStudicon ? 'Ocultar ícone de estudo' : 'Mostrar ícone de estudo'}
            className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[var(--surface-2)]/75 border border-[var(--border-hairline)] text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--accent)] transition-colors"
          >
            {showTimerStudicon ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5 text-[var(--accent)]" />}
            <span>{showTimerStudicon ? 'Ocultar ícone' : 'Mostrar ícone'}</span>
          </button>
        </div>
      </div>

      {/* 5 Underlined Tabs: Timer · Livros · Estudando agora · Estatísticas · Planejador */}
      <UnderlineTabs
        groupId="timer-main"
        value={activeTab}
        onChange={(t) => setActiveTab(t)}
        options={[
          { value: 'timer', label: 'Timer' },
          { value: 'livros', label: 'Livros' },
          { value: 'estudando', label: 'Estudando agora' },
          { value: 'estatisticas', label: 'Estatísticas' },
          { value: 'planejador', label: 'Planejador' },
        ]}
      />

      {/* TAB 1: YPT SUBJECT LIST */}
      {activeTab === 'timer' && (
        <motion.div
          key="tab-timer-list"
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2, ease: IOS_ROUTE_EASE }}
          className="space-y-4"
        >
          {/* Mode Bar: Cronômetro vs Pomodoro + Tempo Manual */}
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="p-1 rounded-full liquid-glass text-xs">
              <SegmentedPills
                groupId="timer-mode"
                value={timerMode}
                onChange={(m) => setTimerMode(m)}
                options={[
                  { value: 'stopwatch', label: 'Cronômetro', icon: <TimerIcon className="w-3.5 h-3.5" /> },
                  {
                    value: 'pomodoro',
                    label: `Pomodoro (${pomodoroConfig.focusMin}/${pomodoroConfig.shortBreakMin}m)`,
                    icon: <Hourglass className="w-3.5 h-3.5" />,
                  },
                ]}
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <motion.button
                type="button"
                whileHover={{ scale: 1.03 }}
                whileTap={{ scale: 0.94 }}
                transition={IOS_ICON_SPRING}
                onClick={() => setFocusModeOpen(true)}
                data-timer-focus-btn="true"
                className="px-3.5 py-1.5 rounded-full liquid-glass text-xs font-semibold flex items-center gap-1.5 hover:border-[var(--accent)]"
              >
                <Maximize2 className="w-3.5 h-3.5 text-[var(--accent)]" /> Modo Foco
              </motion.button>

              <NoiseTriggerButton label="Ruídos" />

              <motion.button
                type="button"
                whileHover={{ scale: 1.03 }}
                whileTap={{ scale: 0.94 }}
                transition={IOS_ICON_SPRING}
                onClick={() => {
                  setManualDate(selectedDay);
                  if (!manualSubjectId && subjects[0]) setManualSubjectId(subjects[0].id);
                  setManualTopicKey(selectedTopicKey);
                  setManualModalOpen(true);
                }}
                className="px-3.5 py-1.5 rounded-full liquid-glass text-xs font-semibold flex items-center gap-1.5 hover:border-[var(--accent)]"
              >
                <Clock className="w-3.5 h-3.5 text-[var(--accent)]" /> + Tempo manual
              </motion.button>

              <motion.button
                type="button"
                whileHover={{ scale: 1.03 }}
                whileTap={{ scale: 0.94 }}
                transition={IOS_ICON_SPRING}
                onClick={() =>
                  window.dispatchEvent(
                    new CustomEvent('nexo:open-practice-log', {
                      detail: {
                        syllabusKey: runningTimer?.syllabus_key ?? selectedTopicKey ?? null,
                        subjectId: runningTimer?.subject_id ?? null,
                      },
                    })
                  )
                }
                className="px-3.5 py-1.5 rounded-full liquid-glass text-xs font-semibold flex items-center gap-1.5 hover:border-[var(--accent)]"
              >
                <Plus className="w-3.5 h-3.5 text-[var(--accent)]" /> Registrar questões
              </motion.button>
            </div>
          </div>

          {/* Optional Syllabus Topic Indicator / Pre-Start Selector */}
          {runningTimer?.syllabus_key ? (
            (() => {
              const runningTopic = findSyllabusTopic(runningTimer.syllabus_key);
              if (!runningTopic) return null;
              return (
                <div className="rounded-2xl liquid-glass px-4 py-2.5 flex items-center justify-between gap-3 text-xs border border-[var(--accent)]/35">
                  <div className="min-w-0">
                    <span className="text-[var(--text-secondary)]">Tópico vinculado: </span>
                    <button
                      type="button"
                      onClick={() => navigate(`/conteudos/${encodeURIComponent(runningTopic.key)}`)}
                      className="font-semibold text-[var(--accent)] hover:underline truncate"
                    >
                      {runningTopic.title}
                    </button>
                    <span className="text-[var(--text-tertiary)]">
                      {' '}
                      · {runningTopic.board} · {runningTopic.discipline}
                    </span>
                  </div>
                </div>
              );
            })()
          ) : !runningTimer ? (
            <div className="rounded-2xl liquid-glass px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="text-[var(--text-secondary)] shrink-0">Tópico do edital (opcional):</span>
              <TopicSelector
                compact
                value={selectedTopicKey}
                onChange={(k) => setSelectedTopicKey(k)}
                placeholder="Selecionar assunto antes de dar Play..."
                className="min-w-[220px] flex-1 max-w-md"
              />
            </div>
          ) : null}

          {/* Optional Active Reading Book Launcher / Indicator */}
          {runningBook ? (
            <div className="rounded-2xl liquid-glass px-4 py-2.5 flex items-center justify-between gap-3 text-xs border border-[var(--accent)]/40">
              <div className="flex items-center gap-2 min-w-0">
                <BookOpen className="w-4 h-4 text-[var(--accent)] shrink-0" />
                <span className="truncate">
                  Lendo agora: <strong>{runningBook.title}</strong> ({runningBook.current_page}/{runningBook.total_pages} págs)
                </span>
              </div>
              <button
                type="button"
                onClick={() => navigate('/leituras')}
                className="text-[var(--accent)] font-semibold hover:underline shrink-0 whitespace-nowrap"
              >
                Abrir Leituras
              </button>
            </div>
          ) : activeReadingBooks.length > 0 ? (
            <div className="rounded-2xl liquid-glass px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 min-w-0 flex-1">
                <BookOpen className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
                <span className="text-[var(--text-secondary)] shrink-0">Livro opcional:</span>
                <LiquidSelect
                  ariaLabel="Selecionar livro ativo para o timer"
                  value={selectedBookId}
                  onChange={(v) => setSelectedBookId(v ? Number(v) : '')}
                  options={[
                    { value: '', label: 'Nenhum livro vinculado' },
                    ...activeReadingBooks.map((b) => ({
                      value: b.id,
                      label: `${b.title} (${b.current_page}/${b.total_pages}p)`,
                      dotColor: b.color || b.subject_color || undefined,
                    })),
                  ]}
                  className="min-w-[180px] flex-1 max-w-xs"
                />
              </div>
              {selectedBookId && (
                <button
                  type="button"
                  onClick={() => {
                    const b = activeReadingBooks.find((x) => x.id === Number(selectedBookId));
                    if (!b) return;
                    const subId = b.subject_id || subjects[0]?.id;
                    if (!subId) return;
                    startTimer(subId, b.id, null, timerMode, selectedTopicKey);
                  }}
                  className="px-3 py-1 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] font-semibold flex items-center gap-1 whitespace-nowrap"
                >
                  <Play className="w-3 h-3 fill-current" /> Ler agora
                </button>
              )}
            </div>
          ) : null}

          {/* Active Pomodoro Phase Card */}
          {pomodoroState && runningTimer && (
            <div className="rounded-[20px] liquid-glass p-4 space-y-2.5 border-[var(--accent)]/40">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                      pomodoroState.phase === 'focus'
                        ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                        : 'bg-[var(--semantic-success)]/20 text-[var(--semantic-success)]'
                    }`}
                  >
                    {pomodoroState.phaseLabel}
                  </span>
                  <span className="text-xs font-semibold">
                    {runningTimer.subject_name} · Ciclo {pomodoroState.cycleIndex}/{pomodoroState.totalCycles}
                  </span>
                </div>
                <span className="font-mono-tabular text-lg font-bold text-[var(--accent)]">
                  -{formatHMS(pomodoroState.phaseRemainingSec)}
                </span>
              </div>
              <div className="h-1.5 rounded-full bg-[var(--surface-2)] overflow-hidden">
                <div
                  className="h-full rounded-full bg-[var(--accent)] transition-all"
                  style={{ width: `${pomodoroState.progressPct}%` }}
                />
              </div>
            </div>
          )}

          <div className={viewLayout === 'grid' ? 'grid grid-cols-1 sm:grid-cols-2 gap-3' : 'space-y-3'}>
            {sortedSubjects.map((s) => {
              const isRunning = runningTimer?.subject_id === s.id;
              const displaySec = (s.today_sec ?? 0) + (isRunning ? elapsedSec : 0);
              const lightBg = isLightColor(s.color);
              const goalSec = Math.max(0, (s.daily_goal_min || 0) * 60);
              const goalPct = goalSec > 0 ? Math.min(100, Math.round((displaySec / goalSec) * 100)) : 0;

              return (
                <div
                  key={s.id}
                  style={isRunning ? { backgroundColor: `${s.color}22`, borderColor: s.color } : undefined}
                  className={`flex items-center justify-between gap-4 rounded-2xl transition-colors liquid-glass ${
                    viewLayout === 'grid' ? 'p-3.5' : 'px-3.5 py-2.5'
                  }`}
                >
                  <div className="flex items-center gap-4 min-w-0 flex-1">
                    {isRunning ? (
                      <div className="flex items-center gap-1.5 shrink-0">
                        <motion.button
                          type="button"
                          whileHover={{ scale: 1.07 }}
                          whileTap={{ scale: 0.88 }}
                          transition={IOS_ICON_SPRING}
                          aria-label={runningTimer.paused_at ? `Retomar ${s.name}` : `Pausar ${s.name}`}
                          onClick={() => (runningTimer.paused_at ? resumeTimer() : pauseTimer())}
                          className={`w-12 h-12 rounded-full flex items-center justify-center ${lightBg ? 'text-[#1A0E05]' : 'text-white'}`}
                          style={{ backgroundColor: s.color }}
                        >
                          {runningTimer.paused_at ? (
                            <Play className={`w-5 h-5 ml-0.5 fill-current ${lightBg ? 'text-[#1A0E05]' : 'text-white'}`} />
                          ) : (
                            <Pause className={`w-5 h-5 fill-current ${lightBg ? 'text-[#1A0E05]' : 'text-white'}`} />
                          )}
                        </motion.button>
                        <motion.button
                          type="button"
                          whileHover={{ scale: 1.08 }}
                          whileTap={{ scale: 0.88 }}
                          transition={IOS_ICON_SPRING}
                          aria-label={`Parar ${s.name}`}
                          onClick={openStopSessionModal}
                          className="w-9 h-9 rounded-full bg-[var(--surface-2)] border border-[var(--border-hairline)] flex items-center justify-center hover:text-[var(--semantic-error)]"
                        >
                          <StopActionIcon className="w-3.5 h-3.5 fill-current" />
                        </motion.button>
                        <motion.button
                          type="button"
                          whileHover={{ scale: 1.08 }}
                          whileTap={{ scale: 0.88 }}
                          transition={IOS_ICON_SPRING}
                          aria-label={`Modo Foco para ${s.name}`}
                          title="Abrir Modo Foco em tela cheia"
                          onClick={() => setFocusModeOpen(true)}
                          className="w-9 h-9 rounded-full bg-[var(--surface-2)] border border-[var(--border-hairline)] flex items-center justify-center hover:text-[var(--accent)]"
                        >
                          <Maximize2 className="w-3.5 h-3.5" />
                        </motion.button>
                      </div>
                    ) : (
                      <motion.button
                        type="button"
                        whileHover={{ scale: 1.07 }}
                        whileTap={{ scale: 0.88 }}
                        transition={IOS_ICON_SPRING}
                        aria-label={`Iniciar timer de ${s.name}`}
                        onClick={() =>
                          startTimer(s.id, selectedBookId ? Number(selectedBookId) : null, null, timerMode, selectedTopicKey)
                        }
                        className={`w-12 h-12 rounded-full flex items-center justify-center shrink-0 ${lightBg ? 'text-[#1A0E05]' : 'text-white'}`}
                        style={{ backgroundColor: s.color }}
                      >
                        <Play className={`w-5 h-5 ml-0.5 fill-current ${lightBg ? 'text-[#1A0E05]' : 'text-white'}`} />
                      </motion.button>
                    )}

                    <button
                      type="button"
                      onClick={() => (isRunning ? setFocusModeOpen(true) : setDayDrawerDate(selectedDay))}
                      className="text-left min-w-0 flex-1 space-y-1"
                    >
                      <div className="flex items-center gap-2">
                        <span className="text-base sm:text-lg font-medium truncate">{s.name}</span>
                        {(s.daily_goal_min ?? 0) > 0 ? (
                          <span className="text-[10px] font-mono-tabular text-[var(--text-tertiary)] shrink-0">
                            meta {s.daily_goal_min}m
                          </span>
                        ) : (
                          <span className="text-[10px] text-[var(--text-tertiary)] shrink-0">
                            Sem meta
                          </span>
                        )}
                      </div>
                      {goalSec > 0 && (
                        <div className="h-1 w-full max-w-[180px] rounded-full bg-[var(--surface-2)] overflow-hidden">
                          <div className="h-full rounded-full transition-all" style={{ width: `${goalPct}%`, backgroundColor: s.color }} />
                        </div>
                      )}
                    </button>
                  </div>

                  <div className="flex items-center gap-3 shrink-0 relative">
                    {isRunning && (
                      <div
                        className="hidden sm:flex items-center gap-1 rounded-full bg-[var(--surface-2)] border border-[var(--border-hairline)] px-2 py-1 text-[11px]"
                        title="Questões feitas nesta sessão (somam na Ofensiva ao salvar)"
                      >
                        <Flame className="w-3 h-3 text-[var(--accent)]" />
                        <span className="font-mono-tabular font-semibold min-w-[20px] text-center">
                          {sessionQuestions}q
                        </span>
                        <button
                          type="button"
                          onClick={() => setSessionQuestions((q) => Math.min(5000, q + 1))}
                          className="px-1.5 py-0.5 rounded-full bg-[var(--surface-1)] hover:bg-[var(--accent-soft)] hover:text-[var(--accent)] font-mono-tabular"
                        >
                          +1
                        </button>
                        <button
                          type="button"
                          onClick={() => setSessionQuestions((q) => Math.min(5000, q + 5))}
                          className="px-1.5 py-0.5 rounded-full bg-[var(--surface-1)] hover:bg-[var(--accent-soft)] hover:text-[var(--accent)] font-mono-tabular"
                        >
                          +5
                        </button>
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={() => (isRunning ? setFocusModeOpen(true) : setDayDrawerDate(selectedDay))}
                      className={`text-base font-mono-tabular ${
                        isRunning ? 'text-[var(--accent)] font-semibold' : 'text-[var(--text-secondary)]'
                      }`}
                    >
                      {formatHMS(displaySec)}
                    </button>

                    <button
                      ref={(el) => {
                        subjectMenuBtnRefs.current[s.id] = el;
                      }}
                      type="button"
                      aria-label={`Menu de ${s.name}`}
                      aria-expanded={subjectMenuId === s.id}
                      aria-haspopup="menu"
                      onClick={(e) => {
                        if (subjectMenuId === s.id) {
                          setSubjectMenuId(null);
                          return;
                        }
                        const rect = e.currentTarget.getBoundingClientRect();
                        setSubjectMenuPos(
                          computePopoverPosition(
                            rect,
                            { width: window.innerWidth, height: window.innerHeight },
                            176,
                            196,
                            'right'
                          )
                        );
                        setSubjectMenuId(s.id);
                      }}
                      className="p-1.5 rounded-full text-[var(--text-tertiary)] hover:bg-[var(--surface-2)]"
                    >
                      <MoreVertical className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {typeof document !== 'undefined' &&
            createPortal(
              <AnimatePresence>
                {activeSubjectMenuTarget && subjectMenuPos && (
                  <div
                    key="timer-subject-menu-dismiss"
                    className="fixed inset-0 z-[89]"
                    onClick={() => setSubjectMenuId(null)}
                  />
                )}
                {activeSubjectMenuTarget && subjectMenuPos && (
                  <motion.div
                    key={`timer-subject-menu-${activeSubjectMenuTarget.id}`}
                    role="menu"
                    aria-label={`Ações para ${activeSubjectMenuTarget.name}`}
                    data-timer-subject-menu={activeSubjectMenuTarget.id}
                    initial={{ opacity: 1, scale: 0.94, y: subjectMenuPos.placement === 'top' ? 6 : -6 }}
                    animate={{ opacity: 1, scale: 1, y: 0 }}
                    exit={{ opacity: 1, scale: 0.95, y: subjectMenuPos.placement === 'top' ? 4 : -4 }}
                    transition={IOS_SHEET_SPRING}
                    style={{
                      position: 'fixed',
                      ...(subjectMenuPos.top !== undefined ? { top: subjectMenuPos.top } : {}),
                      ...(subjectMenuPos.bottom !== undefined ? { bottom: subjectMenuPos.bottom } : {}),
                      left: subjectMenuPos.left,
                      width: subjectMenuPos.minWidth,
                      transformOrigin: subjectMenuPos.placement === 'top' ? 'bottom right' : 'top right',
                      zIndex: 90,
                    }}
                    className="rounded-2xl liquid-popover p-1.5 text-xs space-y-0.5"
                  >
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        const target = activeSubjectMenuTarget;
                        setSubjectMenuId(null);
                        openEditSubject(target);
                      }}
                      className="w-full text-left px-3 py-2 rounded-xl hover:bg-[var(--surface-2)]/80 flex items-center gap-2"
                    >
                      <Edit3 className="w-3.5 h-3.5" /> Editar matéria
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        const target = activeSubjectMenuTarget;
                        setSubjectMenuId(null);
                        setManualSubjectId(target.id);
                        setManualDate(selectedDay);
                        setManualModalOpen(true);
                      }}
                      className="w-full text-left px-3 py-2 rounded-xl hover:bg-[var(--surface-2)]/80 flex items-center gap-2"
                    >
                      <Clock className="w-3.5 h-3.5" /> Adicionar tempo manual
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        const target = activeSubjectMenuTarget;
                        setSubjectMenuId(null);
                        setStatsFilterSubIds([target.id]);
                        setActiveTab('estatisticas');
                      }}
                      className="w-full text-left px-3 py-2 rounded-xl hover:bg-[var(--surface-2)]/80"
                    >
                      Estatísticas da matéria
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        const target = activeSubjectMenuTarget;
                        setSubjectMenuId(null);
                        handleDeleteSubject(target);
                      }}
                      className="w-full text-left px-3 py-2 rounded-xl hover:bg-[var(--surface-2)]/80 text-[var(--semantic-error)] flex items-center gap-2"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> Arquivar / Excluir
                    </button>
                  </motion.div>
                )}
              </AnimatePresence>,
              document.body
            )}

          <button
            type="button"
            onClick={openCreateSubject}
            className="w-full py-3.5 rounded-2xl border border-dashed border-[var(--border-hairline)] text-sm text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--text-tertiary)] flex items-center justify-center gap-2"
          >
            <Plus className="w-4 h-4" /> Adicionar matéria
          </button>
        </motion.div>
      )}

      {/* TAB 2: LIVROS */}
      {activeTab === 'livros' && (
        <motion.div
          key="tab-timer-books"
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2, ease: IOS_ROUTE_EASE }}
          className="space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-base font-semibold">Livros, apostilas e cursos</h3>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => navigate('/leituras')}
                className="px-3.5 py-2 rounded-full border border-[var(--border-hairline)] bg-[var(--surface-1)] hover:bg-[var(--surface-2)] text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap"
              >
                <BookOpen className="w-3.5 h-3.5 text-[var(--accent)]" /> Abrir Espaço Leituras
              </button>
              <button
                type="button"
                onClick={() => setBookModalOpen(true)}
                className="px-4 py-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap"
              >
                <Plus className="w-4 h-4" /> Adicionar livro
              </button>
            </div>
          </div>

          {books.length === 0 ? (
            <div className="rounded-[20px] bg-[var(--surface-1)] border border-[var(--border-hairline)] p-10 text-center space-y-3">
              <BookOpen className="w-10 h-10 mx-auto text-[var(--text-tertiary)]" />
              <p className="text-sm text-[var(--text-secondary)]">Nenhum livro cadastrado ainda.</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {books.map((b) => {
                const pct = Math.min(100, Math.round((b.current_page / Math.max(1, b.total_pages)) * 100));
                const bookRunning = runningTimer?.book_id === b.id;
                return (
                  <div key={b.id} className="rounded-[20px] bg-[var(--surface-1)] border border-[var(--border-hairline)] p-5 space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-xs text-[var(--text-secondary)] flex items-center gap-1.5">
                          <span className="w-2 h-2 rounded-full" style={{ backgroundColor: b.subject_color || '#FF7A1F' }} />
                          <span>{b.subject_name}</span>
                        </div>
                        <h4 className="text-base font-semibold truncate mt-0.5">{b.title}</h4>
                        {b.author && <p className="text-xs text-[var(--text-tertiary)]">{b.author}</p>}
                      </div>
                      <motion.button
                        type="button"
                        whileHover={{ scale: 1.07 }}
                        whileTap={{ scale: 0.88 }}
                        transition={IOS_ICON_SPRING}
                        aria-label={`Estudar ${b.title}`}
                        onClick={() => startTimer(b.subject_id, b.id)}
                        className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 ${isLightColor(b.subject_color || '#FF7A1F') ? 'text-[#1A0E05]' : 'text-white'}`}
                        style={{ backgroundColor: b.subject_color || '#FF7A1F' }}
                      >
                        {bookRunning && !runningTimer?.paused_at ? (
                          <Pause className={`w-4 h-4 fill-current ${isLightColor(b.subject_color || '#FF7A1F') ? 'text-[#1A0E05]' : 'text-white'}`} />
                        ) : (
                          <Play className={`w-4 h-4 ml-0.5 fill-current ${isLightColor(b.subject_color || '#FF7A1F') ? 'text-[#1A0E05]' : 'text-white'}`} />
                        )}
                      </motion.button>
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs text-[var(--text-secondary)] tabular-nums">
                        <span>Página {b.current_page} de {b.total_pages} ({pct}%)</span>
                        <span>Tempo: {formatHM(b.total_sec ?? 0)}</span>
                      </div>
                      <div className="h-2 rounded-full bg-[var(--surface-2)] overflow-hidden">
                        <div className="h-full rounded-full bg-[var(--accent)]" style={{ width: `${pct}%` }} />
                      </div>
                    </div>

                    <div className="flex items-center justify-between pt-1">
                      <div className="flex items-center gap-2 text-xs">
                        <button
                          type="button"
                          onClick={async () => {
                            await api.patch(`/books/${b.id}`, { current_page: Math.min(b.total_pages, b.current_page + 10) });
                            bumpData();
                          }}
                          className="px-2.5 py-1 rounded-full bg-[var(--surface-2)] hover:bg-[var(--surface-3)]"
                        >
                          +10 págs
                        </button>
                      </div>
                      <button
                        type="button"
                        aria-label={`Excluir livro ${b.title}`}
                        onClick={async () => {
                          await api.del(`/books/${b.id}`);
                          bumpData();
                        }}
                        className="text-xs text-[var(--text-tertiary)] hover:text-[var(--semantic-error)]"
                      >
                        Excluir
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </motion.div>
      )}

      {/* TAB 3: PESSOAS ESTUDANDO AGORA */}
      {activeTab === 'estudando' && (
        <motion.div
          key="tab-timer-live-studying"
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2, ease: IOS_ROUTE_EASE }}
        >
          <LiveStudyingSection runningTimer={runningTimer} />
        </motion.div>
      )}

      {/* TAB 4: PLANEJADOR SEMANAL */}
      {activeTab === 'planejador' && (
        <motion.div
          key="tab-timer-planner"
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2, ease: IOS_ROUTE_EASE }}
          className="rounded-[20px] bg-[var(--surface-1)] border border-[var(--border-hairline)] p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-base font-semibold">Planejador semanal</h3>
              <p className="text-xs text-[var(--text-secondary)]">Organize horários no To-Do e compare planejado × realizado na Visão Dia.</p>
            </div>
            <button
              type="button"
              onClick={() => navigate('/todo?view=dia')}
              className="px-4 py-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold"
            >
              Abrir Visão Dia
            </button>
          </div>
          <div className="grid grid-cols-7 gap-2 text-center">
            {getWeekBounds(selectedDay).days.map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setDayDrawerDate(d)}
                className={`p-3 rounded-2xl border text-xs space-y-1 ${
                  d === selectedDay ? 'border-[var(--accent)] bg-[var(--accent-soft)]' : 'border-[var(--border-hairline)] bg-[var(--surface-2)]'
                }`}
              >
                <div className="font-semibold capitalize">{formatShortDayTitle(d)}</div>
                <div className="text-[11px] text-[var(--text-tertiary)]">Ver blocos</div>
              </button>
            ))}
          </div>
        </motion.div>
      )}

      {/* Modal: Stop Session Quick Note + Task Link */}
      <SpringModal
        open={stopNoteModal}
        onClose={() => setStopNoteModal(false)}
        ariaLabel="Finalizar sessão"
        panelClassName="w-full max-w-md rounded-[22px] liquid-modal p-6"
      >
        <form onSubmit={handleConfirmStop} className="space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-semibold">Salvar sessão de estudo</h3>
            <span className="font-mono-tabular text-sm font-semibold text-[var(--accent)]">{formatHMS(elapsedSec)}</span>
          </div>
          <div>
            <label className="block text-xs text-[var(--text-secondary)] mb-1">O que você estudou? (opcional)</label>
            <input
              type="text"
              value={stopNote}
              onChange={(e) => setStopNote(e.target.value)}
              placeholder="Ex.: Lista de funções exponenciais"
              className="w-full rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] px-3 py-2 text-sm"
            />
          </div>
          <div className="rounded-2xl bg-[var(--surface-2)]/70 border border-[var(--border-hairline)] p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="timer-stop-questions" className="text-xs font-medium text-[var(--text-primary)] flex items-center gap-1.5">
                <Flame className="w-3.5 h-3.5 text-[var(--accent)]" />
                Questões feitas nesta sessão (opcional)
              </label>
              <span className="text-[10px] text-[var(--text-tertiary)]">Ofensiva de Questões</span>
            </div>
            <div className="flex items-center gap-2">
              <input
                id="timer-stop-questions"
                type="number"
                min={0}
                max={5000}
                step={1}
                value={stopQuestionsDone}
                onChange={(e) => setStopQuestionsDone(e.target.value)}
                placeholder="0"
                className="w-28 rounded-xl bg-[var(--surface-1)] border border-[var(--border-hairline)] px-3 py-1.5 text-sm font-mono-tabular font-semibold"
              />
              <div className="flex flex-wrap items-center gap-1">
                {[5, 10, 20].map((inc) => (
                  <button
                    key={inc}
                    type="button"
                    onClick={() => {
                      const cur = Math.max(0, Math.round(Number(stopQuestionsDone) || 0));
                      setStopQuestionsDone(String(cur + inc));
                    }}
                    className="px-2.5 py-1 rounded-full bg-[var(--surface-1)] hover:bg-[var(--surface-3)] border border-[var(--border-hairline)] text-[11px] font-mono-tabular"
                  >
                    +{inc}
                  </button>
                ))}
              </div>
            </div>
            <p className="text-[10px] text-[var(--text-tertiary)]">
              Soma automaticamente ao dia de hoje na Ofensiva de Questões (simulados não entram aqui).
            </p>
          </div>
          <div>
            <label className="block text-xs text-[var(--text-secondary)] mb-1">Conteúdo do edital (opcional)</label>
            <TopicSelector
              compact
              value={stopTopicKey}
              onChange={(k) => setStopTopicKey(k)}
              preferredArea={subjects.find((s) => s.id === runningTimer?.subject_id)?.area ?? null}
            />
          </div>
          {tasksToday.length > 0 && (
            <div className="space-y-2">
              <label className="block text-xs text-[var(--text-secondary)]">Vincular a uma tarefa de hoje</label>
              <LiquidSelect
                ariaLabel="Vincular a uma tarefa de hoje"
                value={stopTaskId}
                onChange={(v) => {
                  const nextTaskId = v ? Number(v) : '';
                  setStopTaskId(nextTaskId);
                  if (nextTaskId) {
                    const matched = tasksToday.find((t) => t.id === nextTaskId);
                    if (matched?.syllabus_key && !stopTopicKey) {
                      setStopTopicKey(matched.syllabus_key);
                    }
                  }
                }}
                options={[
                  { value: '', label: 'Nenhuma' },
                  ...tasksToday.map((t) => ({ value: t.id, label: t.title })),
                ]}
                className="w-full"
              />
              {stopTaskId && (
                <label className="flex items-center gap-2 text-xs">
                  <input type="checkbox" checked={stopCompleteTask} onChange={(e) => setStopCompleteTask(e.target.checked)} />
                  Marcar tarefa como concluída
                </label>
              )}
            </div>
          )}
          {runningBook && (
            <div className="p-3.5 rounded-2xl bg-[var(--surface-2)] border border-[var(--border-hairline)] space-y-3 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold flex items-center gap-1.5">
                  <BookOpen className="w-3.5 h-3.5 text-[var(--accent)]" />
                  {runningBook.title}
                </span>
                <span className="font-mono-tabular text-[var(--text-tertiary)]">
                  de {runningBook.current_page}/{runningBook.total_pages} págs
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[var(--text-secondary)] mb-1">Página atual</label>
                  <input
                    type="number"
                    min={0}
                    max={runningBook.total_pages}
                    value={stopBookEndPage}
                    onChange={(e) => setStopBookEndPage(e.target.value)}
                    className="w-full rounded-xl bg-[var(--surface-1)] border border-[var(--border-hairline)] px-2.5 py-1.5 text-xs font-mono-tabular"
                  />
                </div>
                <div>
                  <label className="block text-[var(--text-secondary)] mb-1">Meio de leitura</label>
                  <LiquidSelect
                    ariaLabel="Meio de leitura"
                    value={stopBookMedium}
                    onChange={(v) => setStopBookMedium(v as ReadingMedium)}
                    options={READING_MEDIUM_OPTIONS.map((m) => ({ value: m.value, label: m.label }))}
                    className="w-full"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[var(--text-secondary)] mb-1">Foco (1–5)</label>
                  <div className="flex items-center gap-1">
                    {[1, 2, 3, 4, 5].map((lv) => (
                      <button
                        key={lv}
                        type="button"
                        onClick={() => setStopBookFocus(lv)}
                        className={`flex-1 py-1 rounded-lg border font-mono-tabular ${
                          stopBookFocus === lv
                            ? 'bg-[var(--accent)] text-[var(--accent-fg)] border-transparent font-semibold'
                            : 'bg-[var(--surface-1)] border-[var(--border-hairline)] text-[var(--text-secondary)]'
                        }`}
                      >
                        {lv}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <label className="block text-[var(--text-secondary)] mb-1">Local</label>
                  <input
                    type="text"
                    value={stopBookPlace}
                    onChange={(e) => setStopBookPlace(e.target.value)}
                    placeholder="Ex.: Mesa, Ônibus..."
                    className="w-full rounded-xl bg-[var(--surface-1)] border border-[var(--border-hairline)] px-2.5 py-1.5 text-xs"
                  />
                </div>
              </div>
              <div>
                <label className="block text-[var(--text-secondary)] mb-1">Trecho / Citação marcante (opcional)</label>
                <input
                  type="text"
                  value={stopBookHighlight}
                  onChange={(e) => setStopBookHighlight(e.target.value)}
                  placeholder="Frase ou ideia para salvar como destaque"
                  className="w-full rounded-xl bg-[var(--surface-1)] border border-[var(--border-hairline)] px-2.5 py-1.5 text-xs"
                />
              </div>
              <label className="flex items-center gap-2 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={stopSaveReadingSession}
                  onChange={(e) => setStopSaveReadingSession(e.target.checked)}
                />
                Registrar também no histórico de Leituras
              </label>
            </div>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setStopNoteModal(false)} className="px-4 py-2 rounded-full text-xs border border-[var(--border-hairline)]">
              Voltar
            </button>
            <button type="submit" className="px-4 py-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold">
              Salvar e encerrar
            </button>
          </div>
        </form>
      </SpringModal>

      {/* Modal: Adicionar / Editar Matéria */}
      <SpringModal
        open={subjectModal.open}
        onClose={() => setSubjectModal({ open: false, editing: null })}
        ariaLabel="Matéria"
        panelClassName="w-full max-w-md rounded-[22px] liquid-modal p-6"
      >
        <form onSubmit={handleSaveSubject} className="space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-semibold">{subjectModal.editing ? 'Editar matéria' : 'Adicionar matéria'}</h3>
            <button type="button" onClick={() => setSubjectModal({ open: false, editing: null })}><X className="w-4 h-4" /></button>
          </div>
          <div>
            <label className="block text-xs text-[var(--text-secondary)] mb-1">Nome</label>
            <input type="text" required value={subName} onChange={(e) => setSubName(e.target.value)} className="w-full rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] px-3 py-2 text-sm" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-[var(--text-secondary)] mb-1">Área do Conhecimento</label>
              <LiquidSelect
                ariaLabel="Área do Conhecimento"
                value={subArea}
                onChange={(v) => setSubArea(v as EnemArea)}
                options={Object.entries(ENEM_AREA_LABELS).map(([k, v]) => ({ value: k, label: v }))}
                className="w-full"
              />
            </div>
            <div>
              <label className="block text-xs text-[var(--text-secondary)] mb-1">Meta diária (min, opcional)</label>
              <input
                type="number"
                min={1}
                max={720}
                placeholder="Sem meta"
                value={subDailyGoal}
                onChange={(e) => setSubDailyGoal(e.target.value)}
                className="w-full rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] px-3 py-2 text-sm"
              />
            </div>
          </div>
          <ColorPicker
            label="Cor da matéria"
            value={subColor}
            onChange={setSubColor}
            presets={SUBJECT_COLOR_PALETTE}
          />
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setSubjectModal({ open: false, editing: null })} className="px-4 py-2 rounded-full text-xs border border-[var(--border-hairline)]">Cancelar</button>
            <button type="submit" className="px-4 py-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold">Salvar</button>
          </div>
        </form>
      </SpringModal>

      {/* Modal: D-Day */}
      <SpringModal
        open={ddayModalOpen}
        onClose={() => setDdayModalOpen(false)}
        ariaLabel="D-Days"
        panelClassName="w-full max-w-md rounded-[22px] liquid-modal p-6 space-y-4"
      >
        <div className="flex items-center justify-between">
          <h3 className="text-base font-semibold">Contagens regressivas (D-Day)</h3>
          <button type="button" onClick={() => setDdayModalOpen(false)}><X className="w-4 h-4" /></button>
        </div>
        <div className="space-y-2 max-h-56 overflow-y-auto">
          {ddays.map((d) => {
            const diff = computeDaysDiff(selectedDay, d.date);
            return (
              <div key={d.id} className="flex items-center justify-between p-3 rounded-xl bg-[var(--surface-2)]">
                <div>
                  <div className="text-sm font-semibold">{d.title}</div>
                  <div className="text-xs text-[var(--text-secondary)]">{formatDateBR(d.date)}</div>
                </div>
                <div className="flex items-center gap-3">
                  <span className="font-mono-tabular text-sm font-bold text-[var(--accent)]">
                    {diff === 0 ? 'Hoje' : diff > 0 ? `D-${diff}` : `D+${Math.abs(diff)}`}
                  </span>
                  <button
                    type="button"
                    onClick={async () => { await api.del(`/ddays/${d.id}`); await refreshMeta(); }}
                    className="text-[var(--text-tertiary)] hover:text-[var(--semantic-error)]"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
        <form onSubmit={handleSaveDday} className="space-y-3 pt-2 border-t border-[var(--border-hairline)]">
          <div className="text-xs font-semibold">Novo D-Day</div>
          <input type="text" required placeholder="Ex.: Vestibular FUVEST" value={ddayTitle} onChange={(e) => setDdayTitle(e.target.value)} className="w-full rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] px-3 py-2 text-sm" />
          <ColorPicker
            label="Cor do D-Day"
            value={ddayColor}
            onChange={setDdayColor}
            presets={SUBJECT_COLOR_PALETTE.slice(0, 8)}
          />
          <div className="flex items-center gap-2">
            <LiquidDatePicker
              required
              ariaLabel="Data do D-Day"
              value={ddayDate}
              onChange={(iso) => setDdayDate(iso)}
              className="flex-1"
            />
            <button type="submit" className="px-4 py-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold">Criar</button>
          </div>
        </form>
      </SpringModal>

      {/* Modal: Adicionar Livro */}
      <SpringModal
        open={bookModalOpen}
        onClose={() => setBookModalOpen(false)}
        ariaLabel="Adicionar livro"
        panelClassName="w-full max-w-md rounded-[22px] liquid-modal p-6"
      >
        <form onSubmit={handleCreateBook} className="space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-semibold">Adicionar livro / apostila</h3>
            <button type="button" onClick={() => setBookModalOpen(false)}><X className="w-4 h-4" /></button>
          </div>
          <div>
            <label className="block text-xs text-[var(--text-secondary)] mb-1">Título</label>
            <input type="text" required value={bookTitle} onChange={(e) => setBookTitle(e.target.value)} className="w-full rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] px-3 py-2 text-sm" />
          </div>
          <div>
            <label className="block text-xs text-[var(--text-secondary)] mb-1">Autor (opcional)</label>
            <input type="text" value={bookAuthor} onChange={(e) => setBookAuthor(e.target.value)} className="w-full rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] px-3 py-2 text-sm" />
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div className="col-span-1">
              <label className="block text-xs text-[var(--text-secondary)] mb-1">Matéria</label>
              <LiquidSelect
                ariaLabel="Matéria do livro"
                value={bookSubjectId}
                onChange={(v) => setBookSubjectId(Number(v))}
                options={subjects.map((s) => ({ value: s.id, label: s.name, dotColor: s.color }))}
                className="w-full px-2.5 py-2 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs text-[var(--text-secondary)] mb-1">Total pág.</label>
              <input type="number" min={1} value={bookTotalPages} onChange={(e) => setBookTotalPages(Number(e.target.value))} className="w-full rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] px-2 py-2 text-xs" />
            </div>
            <div>
              <label className="block text-xs text-[var(--text-secondary)] mb-1">Atual</label>
              <input type="number" min={0} value={bookCurrentPage} onChange={(e) => setBookCurrentPage(Number(e.target.value))} className="w-full rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] px-2 py-2 text-xs" />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setBookModalOpen(false)} className="px-4 py-2 rounded-full text-xs border border-[var(--border-hairline)]">Cancelar</button>
            <button type="submit" className="px-4 py-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold">Salvar</button>
          </div>
        </form>
      </SpringModal>

      {/* Modal: Registrar Tempo Manual */}
      <SpringModal
        open={manualModalOpen}
        onClose={() => setManualModalOpen(false)}
        ariaLabel="Registrar tempo manual"
        panelClassName="w-full max-w-md rounded-[22px] liquid-modal p-6"
      >
        <form onSubmit={handleSaveManualSession} className="space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-semibold">Registrar tempo manual</h3>
            <button type="button" onClick={() => setManualModalOpen(false)}><X className="w-4 h-4" /></button>
          </div>
          <div>
            <label className="block text-xs text-[var(--text-secondary)] mb-1">Matéria</label>
            <LiquidSelect
              ariaLabel="Matéria do registro manual"
              value={manualSubjectId}
              onChange={(v) => setManualSubjectId(Number(v))}
              options={subjects.map((s) => ({ value: s.id, label: s.name, dotColor: s.color }))}
              className="w-full"
            />
          </div>
          <div className="grid grid-cols-3 gap-2.5">
            <div>
              <label className="block text-xs text-[var(--text-secondary)] mb-1">Data</label>
              <LiquidDatePicker
                compact
                required
                ariaLabel="Data da sessão manual"
                value={manualDate}
                onChange={(iso) => setManualDate(iso)}
                className="w-full"
              />
            </div>
            <div>
              <label className="block text-xs text-[var(--text-secondary)] mb-1">Início</label>
              <LiquidTimePicker
                compact
                required
                ariaLabel="Hora de início da sessão"
                value={manualStart}
                onChange={setManualStart}
                className="w-full"
              />
            </div>
            <div>
              <label className="block text-xs text-[var(--text-secondary)] mb-1">Duração (min)</label>
              <input type="number" min={1} max={720} required value={manualMin} onChange={(e) => setManualMin(Number(e.target.value))} className="w-full rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] px-2.5 py-2 text-xs font-mono-tabular" />
            </div>
          </div>
          <div>
            <label className="block text-xs text-[var(--text-secondary)] mb-1">Conteúdo do edital (opcional)</label>
            <TopicSelector
              compact
              value={manualTopicKey}
              onChange={(k) => setManualTopicKey(k)}
              preferredArea={subjects.find((s) => s.id === manualSubjectId)?.area ?? null}
            />
          </div>
          <div>
            <label className="block text-xs text-[var(--text-secondary)] mb-1">Observação (opcional)</label>
            <input
              type="text"
              placeholder="Ex.: Resolução de questões de Óptica"
              value={manualNote}
              onChange={(e) => setManualNote(e.target.value)}
              className="w-full rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] px-3 py-2 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setManualModalOpen(false)} className="px-4 py-2 rounded-full text-xs border border-[var(--border-hairline)]">Cancelar</button>
            <button type="submit" className="px-4 py-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold">Salvar sessão</button>
          </div>
        </form>
      </SpringModal>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
