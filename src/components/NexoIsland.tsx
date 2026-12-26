import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  AlertCircle,
  CalendarClock,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Maximize2,
  Moon,
  Pause,
  Play,
  RotateCcw,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Sparkles,
  Target,
  Upload,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { api } from '../lib/api';
import { dismissUploadTask, subscribeUploadTasks, type UploadTask } from '../lib/uploadTracker';
import { useAppStore } from '../stores/useAppStore';
import { useNoiseStore } from '../stores/useNoiseStore';
import { NOISE_BY_ID } from '../shared/noiseCatalog';

const SLEEP_OPTIONS = [15, 30, 45, 60] as const;
import {
  buildIslandItemOrder,
  findUpcomingScheduleAlert,
  getMondayIso,
  getTodayIsoLocal,
  type IslandItemKind,
  type IslandScheduleAlert,
} from '../shared/islandLogic';
import { computePomodoroPhase, formatHMS } from '../shared/rules';
import type { PlannerOverviewPayload, WeeklyScheduleEntry, WeeklySchedulePayload } from '../shared/types';
import { NoiseCover, NoiseEqualizerBars } from './NoiseCover';
import { StopActionIcon } from './MotionPrimitives';
import { IOS_DOCK_MORPH_SPRING } from './motionConfig';

const ISLAND_SPRING = { type: 'spring' as const, stiffness: 330, damping: 28, mass: 0.84 };
const ISLAND_SWAP_EASE = [0.22, 1, 0.36, 1] as const;
const ISLAND_REDUCED = { duration: 0.01 };

function formatSleepShort(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function getSeenKey(userId: number | string | null | undefined, todayIso: string, kind: 'reviews' | 'daily_goal'): string {
  return `nexo:island-seen-v1:${userId ?? 'guest'}:${todayIso}:${kind}`;
}

function readSeenFlag(userId: number | string | null | undefined, todayIso: string, kind: 'reviews' | 'daily_goal'): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(getSeenKey(userId, todayIso, kind)) === '1';
  } catch {
    return false;
  }
}

function writeSeenFlag(userId: number | string | null | undefined, todayIso: string, kind: 'reviews' | 'daily_goal'): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(getSeenKey(userId, todayIso, kind), '1');
  } catch {
    // ignore storage errors
  }
}

function TimerProgressRing({
  progressPct,
  color,
  paused,
  size = 22,
}: {
  progressPct: number;
  color: string;
  paused: boolean;
  size?: number;
}) {
  const stroke = 2.4;
  const r = (size - stroke) / 2;
  const circ = 2 * Math.PI * r;
  const clamped = Math.max(0, Math.min(100, progressPct));
  const offset = circ * (1 - clamped / 100);
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="shrink-0 -rotate-90">
      <circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        stroke="currentColor"
        strokeWidth={stroke}
        className="text-[var(--border-hairline)] opacity-70"
      />
      <circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        stroke={color}
        strokeWidth={stroke}
        strokeLinecap="round"
        strokeDasharray={circ}
        strokeDashoffset={offset}
        style={{ opacity: paused ? 0.45 : 1 }}
      />
    </svg>
  );
}

export interface NexoIslandProps {
  /** Whether the main top bar is horizontal (island sits flush beside it). */
  hasHorizontalTopBar: boolean;
  /** Whether vertical left dock is active (shifts simple fallback control). */
  isVerticalDock?: boolean;
  /** Current dock visual state for synced compact/hide animations. */
  dockVisualState?: 'expanded' | 'compact' | 'hidden';
  /** Whether the island is rendered inline inside the top bar container. */
  embeddedInTopBar?: boolean;
}

export function NexoIsland({
  hasHorizontalTopBar,
  isVerticalDock = false,
  dockVisualState = 'expanded',
  embeddedInTopBar = true,
}: NexoIslandProps) {
  const isCompact = dockVisualState === 'compact';
  const isHidden = dockVisualState === 'hidden';
  const {
    currentUser,
    runningTimer,
    elapsedSec,
    pomodoroConfig,
    pauseTimer,
    resumeTimer,
    stopTimer,
    startTimer,
    setFocusModeOpen,
    focusModeOpen,
    navigate,
    dataVersion,
    settings: appSettings,
    pushToast,
  } = useAppStore();
  const noise = useNoiseStore();
  const systemReducedMotion = useReducedMotion();
  const animateMotion = noise.settings.islandAnimations && !systemReducedMotion;
  const springTransition = animateMotion ? ISLAND_SPRING : ISLAND_REDUCED;

  const userId = currentUser?.id ?? null;
  const todayIso = useMemo(() => getTodayIsoLocal(), []);

  const [uploads, setUploads] = useState<UploadTask[]>([]);
  const [expanded, setExpanded] = useState(false);
  const [activeKind, setActiveKind] = useState<IslandItemKind | null>(null);
  const [slideDir, setSlideDir] = useState<1 | -1>(1);
  const [trackDir, setTrackDir] = useState<1 | -1>(1);
  const [tabVisible, setTabVisible] = useState(() =>
    typeof document === 'undefined' ? true : document.visibilityState !== 'hidden'
  );

  // Schedule & daily reminder lightweight state
  const [scheduleEntries, setScheduleEntries] = useState<WeeklyScheduleEntry[]>([]);
  const [scheduleAlert, setScheduleAlert] = useState<IslandScheduleAlert | null>(null);
  const [dismissedScheduleKey, setDismissedScheduleKey] = useState<string | null>(null);
  const [dueReviewsCount, setDueReviewsCount] = useState(0);
  const [todayStudySec, setTodayStudySec] = useState(0);
  const [seenReviewsToday, setSeenReviewsToday] = useState(() => readSeenFlag(userId, todayIso, 'reviews'));
  const [seenDailyGoalToday, setSeenDailyGoalToday] = useState(() => readSeenFlag(userId, todayIso, 'daily_goal'));

  const containerRef = useRef<HTMLDivElement | null>(null);
  const dragStartRef = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => subscribeUploadTasks(setUploads), []);

  useEffect(() => {
    const onVis = () => setTabVisible(document.visibilityState !== 'hidden');
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);

  // Reset daily-once flags on profile switch.
  useEffect(() => {
    setSeenReviewsToday(readSeenFlag(userId, todayIso, 'reviews'));
    setSeenDailyGoalToday(readSeenFlag(userId, todayIso, 'daily_goal'));
  }, [userId, todayIso]);

  // Fetch today's schedule (cached; refreshes on dataVersion changes).
  useEffect(() => {
    if (!currentUser || !noise.settings.islandEnabled || !noise.settings.islandSchedule) return;
    let cancelled = false;
    const weekStart = getMondayIso();
    api
      .get<WeeklySchedulePayload>(`/weekly-schedule?weekStart=${encodeURIComponent(weekStart)}`)
      .then((res) => {
        if (!cancelled && res && Array.isArray(res.entries)) {
          setScheduleEntries(res.entries);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [currentUser, dataVersion, noise.settings.islandEnabled, noise.settings.islandSchedule]);

  // Check every 30s if a scheduled block starts in 10 min or 5 min.
  useEffect(() => {
    if (!noise.settings.islandEnabled || !noise.settings.islandSchedule || scheduleEntries.length === 0) {
      setScheduleAlert(null);
      return;
    }
    const evaluate = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      const now = new Date();
      const nowMin = now.getHours() * 60 + now.getMinutes();
      const alert = findUpcomingScheduleAlert(scheduleEntries, getTodayIsoLocal(now), nowMin);
      setScheduleAlert(alert);
    };
    evaluate();
    const id = window.setInterval(evaluate, 30_000);
    return () => window.clearInterval(id);
  }, [scheduleEntries, noise.settings.islandEnabled, noise.settings.islandSchedule]);

  // Lightweight fetch for daily reminders (only if not yet seen today and not in exam/focus).
  useEffect(() => {
    if (!currentUser || !noise.settings.islandEnabled) return;
    if (noise.isExamModeActive || focusModeOpen) return;
    const needReviews = noise.settings.islandReviews && !seenReviewsToday;
    const needGoal = noise.settings.islandDailyGoal && !seenDailyGoalToday;
    if (!needReviews && !needGoal) return;

    let cancelled = false;
    if (needReviews) {
      api
        .get<PlannerOverviewPayload>('/planner')
        .then((res) => {
          if (!cancelled && res) {
            setDueReviewsCount(Math.max(0, Number(res.dueReviewsCount ?? 0)));
          }
        })
        .catch(() => {});
    }
    if (needGoal) {
      api
        .get<{ kpis?: { study_sec?: number } }>('/dashboard?range=today')
        .then((res) => {
          if (!cancelled && res?.kpis) {
            setTodayStudySec(Math.max(0, Number(res.kpis.study_sec ?? 0)));
          }
        })
        .catch(() => {});
    }
    return () => {
      cancelled = true;
    };
  }, [
    currentUser,
    dataVersion,
    noise.settings.islandEnabled,
    noise.settings.islandReviews,
    noise.settings.islandDailyGoal,
    noise.isExamModeActive,
    focusModeOpen,
    seenReviewsToday,
    seenDailyGoalToday,
  ]);

  const pomState = useMemo(
    () => (runningTimer?.mode === 'pomodoro' ? computePomodoroPhase(elapsedSec, pomodoroConfig) : null),
    [runningTimer?.mode, elapsedSec, pomodoroConfig]
  );

  const primaryUpload = uploads[0] ?? null;
  const dailyGoalHours = Math.max(0, Number(appSettings.dailyGoalHours ?? 4));
  const dailyGoalSec = dailyGoalHours * 3600;
  const dailyGoalMet = dailyGoalSec > 0 && todayStudySec >= dailyGoalSec;
  const currentScheduleKey = scheduleAlert ? `${scheduleAlert.entryId}-${scheduleAlert.threshold}` : null;

  const itemOrder = useMemo<IslandItemKind[]>(
    () =>
      buildIslandItemOrder({
        hasTimer: Boolean(runningTimer && !focusModeOpen),
        hasNoise: noise.isPlaying && noise.tracks.length > 0,
        hasUpload: Boolean(primaryUpload),
        hasSchedule: Boolean(scheduleAlert),
        hasReviews: dueReviewsCount > 0,
        hasDailyGoal: dailyGoalMet,
        isExamOrFocus: noise.isExamModeActive || focusModeOpen,
        settings: noise.settings,
        seenReviewsToday,
        seenDailyGoalToday,
        dismissedScheduleAlertKey: dismissedScheduleKey,
        currentScheduleAlertKey: currentScheduleKey,
      }),
    [
      runningTimer,
      focusModeOpen,
      noise.isPlaying,
      noise.tracks.length,
      primaryUpload,
      scheduleAlert,
      dueReviewsCount,
      dailyGoalMet,
      noise.isExamModeActive,
      noise.settings,
      seenReviewsToday,
      seenDailyGoalToday,
      dismissedScheduleKey,
      currentScheduleKey,
    ]
  );

  // Keep activeKind synced to available items.
  useEffect(() => {
    if (itemOrder.length === 0) {
      setExpanded(false);
      setActiveKind(null);
      return;
    }
    if (!activeKind || !itemOrder.includes(activeKind)) {
      setActiveKind(itemOrder[0]);
    }
  }, [itemOrder, activeKind]);

  // Collapse smoothly when the top bar hides on scroll.
  useEffect(() => {
    if (embeddedInTopBar && isHidden && expanded) {
      setExpanded(false);
    }
  }, [embeddedInTopBar, isHidden, expanded]);

  // Collapse on Escape or click outside without stopping anything.
  useEffect(() => {
    if (!expanded) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setExpanded(false);
      } else if (e.key === 'ArrowRight' && itemOrder.length > 1) {
        const idx = activeKind ? itemOrder.indexOf(activeKind) : 0;
        setActiveKind(itemOrder[(idx + 1) % itemOrder.length]);
      } else if (e.key === 'ArrowLeft' && itemOrder.length > 1) {
        const idx = activeKind ? itemOrder.indexOf(activeKind) : 0;
        setActiveKind(itemOrder[(idx - 1 + itemOrder.length) % itemOrder.length]);
      }
    };
    const onPointerDown = (e: PointerEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setExpanded(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    document.addEventListener('pointerdown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('pointerdown', onPointerDown);
    };
  }, [expanded, itemOrder, activeKind]);

  const markReminderSeen = useCallback(
    (kind: 'reviews' | 'daily_goal') => {
      writeSeenFlag(userId, todayIso, kind);
      if (kind === 'reviews') setSeenReviewsToday(true);
      else setSeenDailyGoalToday(true);
    },
    [userId, todayIso]
  );

  const cycleActive = useCallback(
    (dir: 1 | -1) => {
      if (itemOrder.length <= 1) return;
      setSlideDir(dir);
      const idx = activeKind ? itemOrder.indexOf(activeKind) : 0;
      setActiveKind(itemOrder[(idx + dir + itemOrder.length) % itemOrder.length]);
    },
    [itemOrder, activeKind]
  );

  const handlePointerDownCard = (e: React.PointerEvent<HTMLDivElement>) => {
    const tag = (e.target as HTMLElement)?.tagName;
    if (tag === 'INPUT' || tag === 'BUTTON' || tag === 'SELECT') return;
    dragStartRef.current = { x: e.clientX, y: e.clientY };
  };

  const handlePointerUpCard = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragStartRef.current) return;
    const dx = e.clientX - dragStartRef.current.x;
    const dy = e.clientY - dragStartRef.current.y;
    dragStartRef.current = null;
    if (dy < -48 && Math.abs(dy) > Math.abs(dx)) {
      setExpanded(false);
      return;
    }
    if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) && itemOrder.length > 1) {
      cycleActive(dx < 0 ? 1 : -1);
    }
  };

  // Fallback simple mini control when Ilha do Nexo is turned OFF in Settings
  if (!noise.settings.islandEnabled) {
    const showSimpleTimer = Boolean(runningTimer && !focusModeOpen);
    const showSimpleNoise = noise.isPlaying && noise.tracks.length > 0 && !focusModeOpen;
    if (!showSimpleTimer && !showSimpleNoise) return null;

    if (typeof document === 'undefined') return null;
    const firstSound = noise.tracks[0] ? NOISE_BY_ID[noise.tracks[0].id] : null;
    return createPortal(
      <AnimatePresence>
        <motion.div
          key="simple-mini-control"
          initial={{ opacity: 0, y: 18 }}
          animate={{
            opacity: 1,
            y:
              !isVerticalDock && dockVisualState === 'hidden'
                ? 68
                : !isVerticalDock && dockVisualState === 'compact'
                  ? 8
                  : 0,
          }}
          exit={{ opacity: 0, y: 18 }}
          transition={springTransition}
          className={`no-print fixed z-40 right-4 sm:right-6 rounded-2xl liquid-popover px-3.5 py-2.5 flex items-center gap-3 ${
            isVerticalDock ? 'bottom-5 left-[78px] sm:left-auto' : 'bottom-24 left-4 sm:left-auto'
          }`}
        >
          {showSimpleTimer && runningTimer && (
            <div className="flex items-center gap-2 min-w-0">
              <button type="button" onClick={() => setFocusModeOpen(true)} className="flex items-center gap-2 min-w-0 text-left">
                <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: runningTimer.subject_color || '#FF7A1F' }} />
                <span className="text-xs font-mono-tabular font-semibold text-[var(--accent)]">
                  {pomState ? formatHMS(pomState.phaseRemainingSec) : formatHMS(elapsedSec)}
                </span>
              </button>
              <button
                type="button"
                aria-label={runningTimer.paused_at ? 'Retomar timer' : 'Pausar timer'}
                onClick={() => (runningTimer.paused_at ? resumeTimer() : pauseTimer())}
                className="p-1.5 rounded-full bg-[var(--surface-2)] hover:bg-[var(--surface-3)]"
              >
                {runningTimer.paused_at ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
              </button>
              <button
                type="button"
                aria-label="Finalizar timer"
                onClick={() => stopTimer()}
                className="p-1.5 rounded-full bg-[var(--surface-2)] hover:text-[var(--semantic-error)]"
              >
                <StopActionIcon className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
          {showSimpleTimer && showSimpleNoise && <span className="w-px h-5 bg-[var(--border-hairline)]" />}
          {showSimpleNoise && firstSound && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => noise.setQuickModalOpen(true)}
                className="flex items-center gap-1.5 text-xs font-medium"
                aria-label="Abrir controles de ruídos"
              >
                <NoiseEqualizerBars playing={tabVisible && noise.isPlaying} animated={noise.settings.animatedCovers} />
                <span className="hidden sm:inline truncate max-w-[96px]">{firstSound.name}</span>
              </button>
              <button
                type="button"
                aria-label={noise.isPlaying ? 'Pausar ruído' : 'Tocar ruído'}
                onClick={noise.togglePlayPause}
                className="p-1.5 rounded-full bg-[var(--surface-2)] hover:bg-[var(--surface-3)]"
              >
                {noise.isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              </button>
            </div>
          )}
        </motion.div>
      </AnimatePresence>,
      document.body
    );
  }

  if (itemOrder.length === 0) return null;

  const currentKind = activeKind && itemOrder.includes(activeKind) ? activeKind : itemOrder[0];
  const primaryPillKind = itemOrder[0];
  const secondaryPillKind = itemOrder.length >= 2 ? itemOrder[1] : null;
  const activeSoundIds = noise.tracks.map((t) => t.id);
  const firstSoundMeta = noise.tracks[0] ? NOISE_BY_ID[noise.tracks[0].id] : null;

  const renderCollapsedBubbleContent = (kind: IslandItemKind) => {
    if (kind === 'timer' && runningTimer) {
      const progressPct = pomState
        ? pomState.progressPct
        : ((elapsedSec % 3600) / 3600) * 100;
      const color = runningTimer.subject_color || '#FF7A1F';
      return (
        <div className={`flex items-center min-w-0 ${isCompact ? 'gap-1.5' : 'gap-2'}`}>
          <TimerProgressRing
            progressPct={progressPct}
            color={color}
            paused={Boolean(runningTimer.paused_at)}
            size={isCompact ? 18 : 20}
          />
          <span className={`font-mono-tabular font-semibold tracking-tight text-[var(--text-primary)] whitespace-nowrap ${isCompact ? 'text-[11px]' : 'text-xs'}`}>
            {pomState ? formatHMS(pomState.phaseRemainingSec) : formatHMS(elapsedSec)}
          </span>
          {pomState && !isCompact && (
            <span className="hidden md:inline text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-[var(--accent-soft)] text-[var(--accent)]">
              {pomState.phase === 'focus' ? 'Foco' : 'Pausa'}
            </span>
          )}
        </div>
      );
    }
    if (kind === 'noise' && firstSoundMeta) {
      return (
        <div className={`flex items-center min-w-0 ${isCompact ? 'gap-1.5' : 'gap-2'}`}>
          {!isCompact && (
            <span className="text-xs font-medium text-[var(--text-primary)] truncate max-w-[88px] hidden md:inline">
              {noise.tracks.length > 1 ? `Mix (${noise.tracks.length})` : firstSoundMeta.name}
            </span>
          )}
          <NoiseEqualizerBars
            playing={noise.isPlaying && tabVisible}
            animated={noise.settings.animatedCovers}
          />
        </div>
      );
    }
    if (kind === 'upload' && primaryUpload) {
      return (
        <div className="flex items-center gap-2 min-w-0">
          {primaryUpload.stage === 'concluido' ? (
            <CheckCircle2 className="w-4 h-4 text-[var(--semantic-success)] shrink-0" />
          ) : primaryUpload.stage === 'erro' ? (
            <AlertCircle className="w-4 h-4 text-[var(--semantic-error)] shrink-0" />
          ) : (
            <Upload className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
          )}
          <div className="w-16 h-1.5 rounded-full bg-[var(--surface-3)] overflow-hidden relative shrink-0">
            {primaryUpload.progress === null && primaryUpload.stage !== 'concluido' && primaryUpload.stage !== 'erro' ? (
              <div className="absolute inset-y-0 left-0 w-1/3 rounded-full bg-[var(--accent)] nexo-island-indeterminate" />
            ) : (
              <div
                className={`h-full rounded-full transition-transform duration-150 ${
                  primaryUpload.stage === 'erro'
                    ? 'bg-[var(--semantic-error)]'
                    : primaryUpload.stage === 'concluido'
                      ? 'bg-[var(--semantic-success)]'
                      : 'bg-[var(--accent)]'
                }`}
                style={{
                  transformOrigin: 'left center',
                  transform: `scaleX(${Math.max(0.05, Math.min(1, (primaryUpload.progress ?? 0) / 100))})`,
                }}
              />
            )}
          </div>
          {primaryUpload.progress !== null && primaryUpload.stage === 'enviando' && (
            <span className="text-[11px] font-mono-tabular text-[var(--text-secondary)]">
              {primaryUpload.progress}%
            </span>
          )}
        </div>
      );
    }
    if (kind === 'schedule' && scheduleAlert) {
      return (
        <div className="flex items-center gap-2 min-w-0">
          <CalendarClock className="w-3.5 h-3.5 shrink-0" style={{ color: scheduleAlert.subjectColor }} />
          <span className="text-xs font-medium truncate max-w-[115px]">{scheduleAlert.title}</span>
          <span className="text-[10px] font-mono-tabular font-semibold px-1.5 py-0.5 rounded-full bg-[var(--accent-soft)] text-[var(--accent)]">
            {scheduleAlert.minutesUntil}m
          </span>
        </div>
      );
    }
    if (kind === 'reviews') {
      return (
        <div className="flex items-center gap-2">
          <Sparkles className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
          <span className="text-xs font-medium whitespace-nowrap">{dueReviewsCount} revisões</span>
        </div>
      );
    }
    return (
      <div className="flex items-center gap-2">
        <Target className="w-3.5 h-3.5 text-[var(--semantic-success)] shrink-0" />
        <span className="text-xs font-medium whitespace-nowrap">Meta batida</span>
      </div>
    );
  };

  const renderExpandedContent = () => {
    if (currentKind === 'timer' && runningTimer) {
      const color = runningTimer.subject_color || '#FF7A1F';
      return (
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <TimerProgressRing
                progressPct={pomState ? pomState.progressPct : ((elapsedSec % 3600) / 3600) * 100}
                color={color}
                paused={Boolean(runningTimer.paused_at)}
                size={44}
              />
              <div className="min-w-0">
                <div className="text-xs font-semibold truncate text-[var(--text-primary)]">
                  {runningTimer.book_title
                    ? `${runningTimer.subject_name} · ${runningTimer.book_title}`
                    : runningTimer.subject_name}
                </div>
                <div className="flex items-center gap-2 mt-0.5">
                  <span className="text-lg font-mono-tabular font-bold text-[var(--accent)] leading-none">
                    {pomState ? formatHMS(pomState.phaseRemainingSec) : formatHMS(elapsedSec)}
                  </span>
                  {pomState && (
                    <span className="px-2 py-0.5 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] text-[10px] font-semibold">
                      {pomState.phaseLabel} {pomState.cycleIndex}/{pomState.totalCycles}
                    </span>
                  )}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setExpanded(false)}
              aria-label="Recolher ilha"
              className="p-1.5 rounded-full hover:bg-[var(--surface-2)] text-[var(--text-tertiary)] shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => (runningTimer.paused_at ? resumeTimer() : pauseTimer())}
              className="flex-1 h-9 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold flex items-center justify-center gap-1.5"
            >
              {runningTimer.paused_at ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
              {runningTimer.paused_at ? 'Retomar' : 'Pausar'}
            </button>
            <button
              type="button"
              onClick={() => {
                stopTimer();
                setExpanded(false);
              }}
              aria-label="Finalizar timer"
              className="h-9 px-3.5 rounded-full bg-[var(--surface-2)] hover:text-[var(--semantic-error)] text-xs font-semibold flex items-center gap-1.5"
            >
              <StopActionIcon className="w-3.5 h-3.5" />
              Finalizar
            </button>
            <button
              type="button"
              onClick={() => {
                setExpanded(false);
                setFocusModeOpen(true);
              }}
              aria-label="Abrir modo foco"
              className="h-9 w-9 rounded-full bg-[var(--surface-2)] hover:bg-[var(--surface-3)] flex items-center justify-center shrink-0"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      );
    }

    if (currentKind === 'noise' && firstSoundMeta) {
      const trackKey = activeSoundIds.join(',') || firstSoundMeta.id;
      const displayName =
        noise.tracks.length > 1
          ? noise.tracks.map((t) => NOISE_BY_ID[t.id]?.name ?? t.id).join(' + ')
          : firstSoundMeta.name;
      return (
        <div className="space-y-3">
          <div className="flex items-center gap-3">
            <div className="w-14 h-14 rounded-2xl overflow-hidden shrink-0 ring-1 ring-white/15 shadow-sm relative">
              <AnimatePresence mode="wait" initial={false} custom={trackDir}>
                <motion.div
                  key={trackKey}
                  custom={trackDir}
                  initial={animateMotion ? { opacity: 0, x: trackDir * 16, scale: 0.92 } : false}
                  animate={{ opacity: 1, x: 0, scale: 1 }}
                  exit={animateMotion ? { opacity: 0, x: trackDir * -16, scale: 0.92 } : { opacity: 0 }}
                  transition={animateMotion ? { duration: 0.22, ease: ISLAND_SWAP_EASE } : ISLAND_REDUCED}
                  className="w-full h-full"
                >
                  <NoiseCover
                    ids={activeSoundIds}
                    playing={noise.isPlaying && tabVisible}
                    animated={noise.settings.animatedCovers}
                    size="fill"
                  />
                </motion.div>
              </AnimatePresence>
            </div>
            <div className="min-w-0 flex-1 overflow-hidden">
              <div className="flex items-start justify-between gap-2">
                <AnimatePresence mode="wait" initial={false} custom={trackDir}>
                  <motion.div
                    key={trackKey}
                    custom={trackDir}
                    initial={animateMotion ? { opacity: 0, x: trackDir * 14 } : false}
                    animate={{ opacity: 1, x: 0 }}
                    exit={animateMotion ? { opacity: 0, x: trackDir * -14 } : { opacity: 0 }}
                    transition={animateMotion ? { duration: 0.2, ease: ISLAND_SWAP_EASE } : ISLAND_REDUCED}
                    className="min-w-0"
                  >
                    <div className="text-sm font-semibold truncate text-[var(--text-primary)]">{displayName}</div>
                    <div className="text-[11px] text-[var(--text-tertiary)] flex items-center gap-1.5 mt-0.5">
                      <NoiseEqualizerBars playing={noise.isPlaying && tabVisible} animated={noise.settings.animatedCovers} />
                      <span>{noise.isPlaying ? 'Tocando agora' : 'Pausado'}</span>
                      {noise.sleepRemainingSec !== null && noise.isPlaying && (
                        <span className="text-[var(--accent)] font-mono-tabular">
                          · {formatSleepShort(noise.sleepRemainingSec)}
                        </span>
                      )}
                    </div>
                  </motion.div>
                </AnimatePresence>
                <button
                  type="button"
                  onClick={() => setExpanded(false)}
                  aria-label="Recolher ilha"
                  className="p-1.5 rounded-full hover:bg-[var(--surface-2)] text-[var(--text-tertiary)] shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>

          <div className="flex items-center justify-center gap-3">
            <motion.button
              type="button"
              whileHover={animateMotion ? { scale: 1.07 } : undefined}
              whileTap={animateMotion ? { scale: 0.88, x: -2 } : undefined}
              transition={springTransition}
              onClick={() => {
                setTrackDir(-1);
                noise.playPrev();
              }}
              aria-label="Som anterior"
              className="w-9 h-9 rounded-full bg-[var(--surface-2)] hover:bg-[var(--surface-3)] flex items-center justify-center transition-colors"
            >
              <SkipBack className="w-4 h-4" />
            </motion.button>
            <motion.button
              type="button"
              whileHover={animateMotion ? { scale: 1.06 } : undefined}
              whileTap={animateMotion ? { scale: 0.9 } : undefined}
              transition={springTransition}
              onClick={noise.togglePlayPause}
              aria-label={noise.isPlaying ? 'Pausar ruído' : 'Tocar ruído'}
              className="w-11 h-11 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] flex items-center justify-center shadow-sm"
            >
              <AnimatePresence mode="wait" initial={false}>
                <motion.span
                  key={noise.isPlaying ? 'pause' : 'play'}
                  initial={animateMotion ? { opacity: 0, scale: 0.65, rotate: -15 } : false}
                  animate={{ opacity: 1, scale: 1, rotate: 0 }}
                  exit={animateMotion ? { opacity: 0, scale: 0.65, rotate: 15 } : { opacity: 0 }}
                  transition={animateMotion ? { duration: 0.14, ease: ISLAND_SWAP_EASE } : ISLAND_REDUCED}
                  className="inline-flex items-center justify-center"
                >
                  {noise.isPlaying ? <Pause className="w-5 h-5" /> : <Play className="w-5 h-5 ml-0.5" />}
                </motion.span>
              </AnimatePresence>
            </motion.button>
            <motion.button
              type="button"
              whileHover={animateMotion ? { scale: 1.07 } : undefined}
              whileTap={animateMotion ? { scale: 0.88, x: 2 } : undefined}
              transition={springTransition}
              onClick={() => {
                setTrackDir(1);
                noise.playNext();
              }}
              aria-label="Próximo som"
              className="w-9 h-9 rounded-full bg-[var(--surface-2)] hover:bg-[var(--surface-3)] flex items-center justify-center transition-colors"
            >
              <SkipForward className="w-4 h-4" />
            </motion.button>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              aria-label={noise.masterVolume === 0 ? 'Ativar som' : 'Silenciar volume'}
              onClick={() => noise.setMasterVolume(noise.masterVolume === 0 ? 0.65 : 0)}
              className="text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              {noise.masterVolume === 0 ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            </button>
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={noise.masterVolume}
              onChange={(e) => noise.setMasterVolume(Number(e.target.value))}
              aria-label="Volume dos ruídos"
              className="flex-1 accent-[var(--accent)] h-1.5 cursor-pointer"
            />
            <span className="text-[11px] font-mono-tabular text-[var(--text-tertiary)] w-8 text-right">
              {Math.round(noise.masterVolume * 100)}%
            </span>
          </div>

          <div className="flex items-center justify-between gap-2 pt-1 border-t border-[var(--border-hairline)]">
            <div className="flex items-center gap-1 overflow-x-auto">
              <Moon className="w-3.5 h-3.5 text-[var(--text-tertiary)] shrink-0 mr-0.5" />
              {SLEEP_OPTIONS.map((min) => {
                const active = noise.sleepMinutes === min;
                return (
                  <button
                    key={min}
                    type="button"
                    onClick={() => noise.setSleepTimer(active ? null : min)}
                    className={`px-2 py-1 rounded-full text-[10px] font-semibold transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                        : 'bg-[var(--surface-2)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {min}m
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              onClick={() => {
                setExpanded(false);
                noise.setQuickModalOpen(true);
              }}
              className="px-2.5 py-1 rounded-full bg-[var(--surface-2)] hover:bg-[var(--surface-3)] text-[11px] font-semibold flex items-center gap-1 shrink-0"
            >
              <SlidersHorizontal className="w-3 h-3" />
              Sons
            </button>
          </div>
        </div>
      );
    }

    if (currentKind === 'upload' && primaryUpload) {
      const stageLabel =
        primaryUpload.stage === 'enviando'
          ? 'Enviando arquivo...'
          : primaryUpload.stage === 'processando'
            ? 'Processando...'
            : primaryUpload.stage === 'concluido'
              ? 'Concluído'
              : 'Falha no envio';

      return (
        <div className="space-y-2.5">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              {primaryUpload.stage === 'concluido' ? (
                <motion.span
                  initial={animateMotion ? { scale: 0.4, opacity: 0 } : false}
                  animate={{ scale: 1, opacity: 1 }}
                  transition={springTransition}
                  className="text-[var(--semantic-success)] shrink-0"
                >
                  <CheckCircle2 className="w-5 h-5" />
                </motion.span>
              ) : primaryUpload.stage === 'erro' ? (
                <AlertCircle className="w-5 h-5 text-[var(--semantic-error)] shrink-0" />
              ) : (
                <Upload className="w-4 h-4 text-[var(--accent)] shrink-0" />
              )}
              <div className="min-w-0">
                <div className="text-xs font-semibold truncate text-[var(--text-primary)]">
                  {primaryUpload.filename}
                </div>
                <div className="text-[11px] text-[var(--text-tertiary)] flex items-center gap-2">
                  <span>{stageLabel}</span>
                  {primaryUpload.progress !== null && primaryUpload.stage === 'enviando' && (
                    <span className="font-mono-tabular font-semibold text-[var(--accent)]">
                      {primaryUpload.progress}%
                    </span>
                  )}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                if (primaryUpload.stage === 'erro' || primaryUpload.stage === 'concluido') {
                  dismissUploadTask(primaryUpload.id);
                } else {
                  setExpanded(false);
                }
              }}
              aria-label="Fechar card de envio"
              className="p-1.5 rounded-full hover:bg-[var(--surface-2)] text-[var(--text-tertiary)]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="w-full h-2 rounded-full bg-[var(--surface-3)] overflow-hidden relative">
            {primaryUpload.progress === null &&
            primaryUpload.stage !== 'concluido' &&
            primaryUpload.stage !== 'erro' ? (
              <div className="absolute inset-y-0 left-0 w-1/3 rounded-full bg-[var(--accent)] nexo-island-indeterminate" />
            ) : (
              <div
                className={`h-full rounded-full transition-transform duration-150 ${
                  primaryUpload.stage === 'erro'
                    ? 'bg-[var(--semantic-error)]'
                    : primaryUpload.stage === 'concluido'
                      ? 'bg-[var(--semantic-success)]'
                      : 'bg-[var(--accent)]'
                }`}
                style={{
                  transformOrigin: 'left center',
                  transform: `scaleX(${Math.max(0.03, Math.min(1, (primaryUpload.progress ?? 0) / 100))})`,
                }}
              />
            )}
          </div>

          {primaryUpload.stage === 'erro' && (
            <div className="flex items-center justify-between gap-2 pt-0.5">
              <span className="text-[11px] text-[var(--semantic-error)] truncate">
                {primaryUpload.error || 'Tente novamente.'}
              </span>
              {primaryUpload.retry && (
                <button
                  type="button"
                  onClick={() => {
                    dismissUploadTask(primaryUpload.id);
                    primaryUpload.retry?.();
                  }}
                  className="px-2.5 py-1 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-[11px] font-semibold flex items-center gap-1 shrink-0"
                >
                  <RotateCcw className="w-3 h-3" />
                  Tentar de novo
                </button>
              )}
            </div>
          )}
        </div>
      );
    }

    if (currentKind === 'schedule' && scheduleAlert) {
      return (
        <div className="space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div
                className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
                style={{ backgroundColor: `${scheduleAlert.subjectColor}22`, color: scheduleAlert.subjectColor }}
              >
                <CalendarClock className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-semibold truncate">{scheduleAlert.title}</div>
                <div className="text-[11px] text-[var(--text-tertiary)]">
                  {scheduleAlert.startTime} – {scheduleAlert.endTime} · começa em{' '}
                  <strong className="text-[var(--accent)]">{scheduleAlert.minutesUntil} min</strong>
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setExpanded(false)}
              aria-label="Recolher"
              className="p-1.5 rounded-full hover:bg-[var(--surface-2)] text-[var(--text-tertiary)]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setDismissedScheduleKey(currentScheduleKey);
                setExpanded(false);
                void startTimer(scheduleAlert.subjectId ?? null).catch(() => {
                  pushToast({ message: 'Não foi possível iniciar o timer.', tone: 'error' });
                });
              }}
              className="flex-1 h-9 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold flex items-center justify-center gap-1.5"
            >
              <Play className="w-3.5 h-3.5" />
              Iniciar timer
            </button>
            <button
              type="button"
              onClick={() => {
                setDismissedScheduleKey(currentScheduleKey);
                setExpanded(false);
              }}
              className="h-9 px-3 rounded-full bg-[var(--surface-2)] text-xs font-medium text-[var(--text-secondary)]"
            >
              Dispensar
            </button>
          </div>
        </div>
      );
    }

    if (currentKind === 'reviews') {
      return (
        <div className="space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center shrink-0">
                <Sparkles className="w-4 h-4" />
              </div>
              <div>
                <div className="text-xs font-semibold">Revisões pendentes hoje</div>
                <div className="text-[11px] text-[var(--text-tertiary)]">
                  Você tem {dueReviewsCount} {dueReviewsCount === 1 ? 'item' : 'itens'} aguardando revisão.
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                markReminderSeen('reviews');
                setExpanded(false);
              }}
              aria-label="Dispensar lembrete"
              className="p-1.5 rounded-full hover:bg-[var(--surface-2)] text-[var(--text-tertiary)]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                markReminderSeen('reviews');
                setExpanded(false);
                navigate('/revisoes');
              }}
              className="flex-1 h-9 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold"
            >
              Ir para revisões
            </button>
            <button
              type="button"
              onClick={() => {
                markReminderSeen('reviews');
                setExpanded(false);
              }}
              className="h-9 px-3 rounded-full bg-[var(--surface-2)] text-xs font-medium text-[var(--text-secondary)]"
            >
              Depois
            </button>
          </div>
        </div>
      );
    }

    return (
      <div className="space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[var(--semantic-success)]/15 text-[var(--semantic-success)] flex items-center justify-center shrink-0">
              <Target className="w-4 h-4" />
            </div>
            <div>
              <div className="text-xs font-semibold">Meta do dia concluída</div>
              <div className="text-[11px] text-[var(--text-tertiary)]">
                Você já alcançou sua meta de {dailyGoalHours}h hoje.
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              markReminderSeen('daily_goal');
              setExpanded(false);
            }}
            aria-label="Dispensar lembrete"
            className="p-1.5 rounded-full hover:bg-[var(--surface-2)] text-[var(--text-tertiary)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <button
          type="button"
          onClick={() => {
            markReminderSeen('daily_goal');
            setExpanded(false);
            navigate('/estatisticas');
          }}
          className="w-full h-9 rounded-full bg-[var(--surface-2)] hover:bg-[var(--surface-3)] text-xs font-semibold"
        >
          Ver estatísticas de hoje
        </button>
      </div>
    );
  };

  const pillHeightClass = isCompact
    ? 'h-9 sm:h-10 px-2.5 sm:px-3'
    : 'h-10 sm:h-11 px-3 sm:px-3.5';

  const morphTransition = animateMotion ? IOS_DOCK_MORPH_SPRING : ISLAND_REDUCED;

  return (
    <div
      ref={containerRef}
      className={
        embeddedInTopBar
          ? `no-print relative flex items-center shrink-0 ${
              isHidden ? 'pointer-events-none' : 'pointer-events-auto'
            } ${hasHorizontalTopBar ? '' : 'flex-col items-end'}`
          : `no-print fixed left-1/2 -translate-x-1/2 z-50 ${
              hasHorizontalTopBar ? 'top-[62px] sm:top-[68px]' : 'top-3'
            } flex flex-col items-center pointer-events-none max-w-[calc(100vw-24px)]`
      }
    >
      <motion.div
        layout={animateMotion}
        transition={morphTransition}
        className={`flex items-center gap-1.5 sm:gap-2 ${
          hasHorizontalTopBar ? 'flex-row' : 'flex-col items-end'
        } ${embeddedInTopBar ? '' : 'pointer-events-auto'}`}
      >
        <motion.button
          type="button"
          layout={animateMotion}
          initial={animateMotion ? { opacity: 0, scale: 0.84 } : false}
          animate={{ opacity: 1, scale: expanded ? 0.98 : 1 }}
          whileTap={animateMotion ? { scale: 0.95 } : undefined}
          transition={morphTransition}
          onClick={() => {
            if (expanded && activeKind === primaryPillKind) {
              setExpanded(false);
            } else {
              setActiveKind(primaryPillKind);
              setExpanded(true);
            }
          }}
          aria-expanded={expanded && currentKind === primaryPillKind}
          aria-label="Expandir Ilha do Nexo"
          className={`${pillHeightClass} rounded-full liquid-dock shadow-lg flex items-center gap-2 border border-white/15 cursor-pointer whitespace-nowrap transition-colors`}
        >
          {renderCollapsedBubbleContent(primaryPillKind)}
        </motion.button>

        <AnimatePresence initial={false}>
          {secondaryPillKind && (
            <motion.button
              key={`island-bubble-${secondaryPillKind}`}
              type="button"
              layout={animateMotion}
              initial={animateMotion ? { opacity: 0, scale: 0.65, x: -10 } : false}
              animate={{ opacity: 1, scale: expanded && currentKind === secondaryPillKind ? 0.98 : 1, x: 0 }}
              exit={animateMotion ? { opacity: 0, scale: 0.65, x: -10 } : { opacity: 0 }}
              whileTap={animateMotion ? { scale: 0.93 } : undefined}
              transition={morphTransition}
              onClick={() => {
                if (expanded && activeKind === secondaryPillKind) {
                  setExpanded(false);
                } else {
                  setActiveKind(secondaryPillKind);
                  setExpanded(true);
                }
              }}
              aria-expanded={expanded && currentKind === secondaryPillKind}
              aria-label="Expandir segunda atividade na Ilha do Nexo"
              className={`${pillHeightClass} rounded-full liquid-dock shadow-lg flex items-center gap-2 border border-white/15 cursor-pointer whitespace-nowrap transition-colors`}
            >
              {renderCollapsedBubbleContent(secondaryPillKind)}
            </motion.button>
          )}
        </AnimatePresence>
      </motion.div>

      <AnimatePresence>
        {expanded && (
          <motion.div
            key="island-expanded"
            initial={animateMotion ? { opacity: 0, scale: 0.92, y: -10 } : false}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={animateMotion ? { opacity: 0, scale: 0.93, y: -8 } : { opacity: 0 }}
            transition={springTransition}
            style={{ transformOrigin: hasHorizontalTopBar ? 'top right' : 'top right' }}
            onPointerDown={handlePointerDownCard}
            onPointerUp={handlePointerUpCard}
            role="region"
            aria-label="Ilha do Nexo expandida"
            className={`${
              embeddedInTopBar
                ? hasHorizontalTopBar
                  ? 'fixed sm:absolute top-[60px] sm:top-[calc(100%+10px)] left-1/2 -translate-x-1/2 sm:left-auto sm:translate-x-0 sm:right-0 z-[70]'
                  : 'fixed sm:absolute top-14 sm:top-[calc(100%+10px)] right-3 sm:right-0 z-[70]'
                : 'mt-2 pointer-events-auto'
            } w-[min(360px,calc(100vw-24px))] rounded-[26px] liquid-popover p-4 border border-white/15 shadow-2xl touch-pan-y select-none overflow-hidden`}
          >
            <AnimatePresence mode="wait" initial={false} custom={slideDir}>
              <motion.div
                key={currentKind}
                custom={slideDir}
                initial={animateMotion ? { opacity: 0, x: slideDir * 22, scale: 0.97 } : false}
                animate={{ opacity: 1, x: 0, scale: 1 }}
                exit={animateMotion ? { opacity: 0, x: slideDir * -22, scale: 0.97 } : { opacity: 0 }}
                transition={animateMotion ? { duration: 0.2, ease: ISLAND_SWAP_EASE } : ISLAND_REDUCED}
              >
                {renderExpandedContent()}
              </motion.div>
            </AnimatePresence>

            {itemOrder.length > 1 && (
              <div className="flex items-center justify-between mt-3 pt-2 border-t border-[var(--border-hairline)]">
                <motion.button
                  type="button"
                  whileTap={animateMotion ? { scale: 0.85, x: -2 } : undefined}
                  transition={springTransition}
                  onClick={() => cycleActive(-1)}
                  aria-label="Atividade anterior"
                  className="p-1 rounded-full hover:bg-[var(--surface-2)] text-[var(--text-secondary)]"
                >
                  <ChevronLeft className="w-4 h-4" />
                </motion.button>
                <div className="flex items-center gap-1.5">
                  {itemOrder.map((kind) => {
                    const active = kind === currentKind;
                    return (
                      <button
                        key={kind}
                        type="button"
                        onClick={() => {
                          const curIdx = itemOrder.indexOf(currentKind);
                          const nextIdx = itemOrder.indexOf(kind);
                          if (curIdx !== nextIdx) {
                            setSlideDir(nextIdx > curIdx ? 1 : -1);
                          }
                          setActiveKind(kind);
                        }}
                        aria-label={`Ver ${kind}`}
                        className={`h-1.5 rounded-full transition-all duration-200 ${
                          active ? 'w-5 bg-[var(--accent)]' : 'w-1.5 bg-[var(--text-tertiary)]/50'
                        }`}
                      />
                    );
                  })}
                </div>
                <motion.button
                  type="button"
                  whileTap={animateMotion ? { scale: 0.85, x: 2 } : undefined}
                  transition={springTransition}
                  onClick={() => cycleActive(1)}
                  aria-label="Próxima atividade"
                  className="p-1 rounded-full hover:bg-[var(--surface-2)] text-[var(--text-secondary)]"
                >
                  <ChevronRight className="w-4 h-4" />
                </motion.button>
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
