import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { api, clearClientApiCaches, getBackendEngine, onApiUnauthorized } from '../lib/api';
import { playSoundEffect, playTimerChime, type SoundEffectType } from '../lib/sounds';
import { computeNavDirection, normalizeRoutePath, type NavDirection } from '../components/motionConfig';
import {
  DEFAULT_POMODORO_CONFIG,
  TIMER_HEARTBEAT_INTERVAL_MS,
  computeStudyDay,
  formatHMS,
  generateAccentCssVars,
  generateGlassCssVars,
  getNextRolloverMs,
  getStudiconForSeconds,
} from '../shared/rules';
import type {
  AppUpdatesPayload,
  AuthAuthenticatedUser,
  AuthMePayload,
  AuthProfilesPayload,
  AuthSessionInfo,
  BackupStatus,
  ContinuousGraceState,
  CountdownPresetRecord,
  Cycle,
  DDay,
  FeedbackNotificationsPayload,
  FeedbackStatus,
  GamificationAchievement,
  GamificationSummary,
  MilestoneStatus,
  MilestoneSummaryPayload,
  PomodoroConfig,
  ReadingMedium,
  RunningTimer,
  StudyStreakSummary,
  ThemeMode,
  TimerAutoStopNotice,
  UserProfilePublic,
} from '../shared/types';

function formatTimerAutoStopToast(notice: TimerAutoStopNotice): string {
  const sec = Math.max(0, Math.round(notice.totalSec));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const dur = sec < 60 ? `${sec}s` : h <= 0 ? `${m} min` : m > 0 ? `${h}h ${m}min` : `${h}h`;
  if (notice.reason === 'paused_rollover') {
    if (notice.discarded || notice.totalSec <= 0) {
      return `Timer pausado de ${notice.subjectName} expirou na virada do dia e foi removido.`;
    }
    return `Timer pausado de ${notice.subjectName} foi encerrado e salvo na virada do dia (${dur}).`;
  }
  if (notice.reason === 'disconnect') {
    if (notice.discarded || notice.totalSec <= 0) {
      return 'Timer encerrado automaticamente ao fechar o Nexo.';
    }
    return `Timer de ${notice.subjectName} encerrado e salvo ao fechar o Nexo (${dur}).`;
  }
  if (notice.reason === 'logout') {
    if (notice.discarded || notice.totalSec <= 0) {
      return 'Timer encerrado ao sair do perfil.';
    }
    return `Timer de ${notice.subjectName} encerrado e salvo ao sair do perfil (${dur}).`;
  }
  if (notice.discarded || notice.totalSec <= 0) {
    return 'Timer encerrado automaticamente por perda de conexão.';
  }
  return `Timer de ${notice.subjectName} encerrado e salvo por perda de conexão (${dur}).`;
}

export { playTimerChime };

export interface ToastItem {
  id: string;
  message: string;
  tone?: 'info' | 'success' | 'warning' | 'error';
  undoAction?: () => Promise<void> | void;
  actionLabel?: string;
  onAction?: () => void;
  durationMs?: number;
}

export type AuthStatus = 'loading' | 'unauthenticated' | 'authenticated';

interface AppContextValue {
  authStatus: AuthStatus;
  isGhost: boolean;
  currentUser: AuthAuthenticatedUser | null;
  currentSession: AuthSessionInfo | null;
  clientIp: string;
  clientDevice: string;
  profiles: UserProfilePublic[];
  needsAdminSetup: boolean;
  refreshAuth: () => Promise<void>;
  loginProfile: (opts: {
    profileId?: number;
    username?: string;
    password: string;
    rememberDevice: boolean;
    reactivate?: boolean;
  }) => Promise<AuthMePayload>;
  bootstrapAdmin: (opts: {
    profileId?: number;
    password: string;
    displayName?: string;
    rememberDevice: boolean;
  }) => Promise<AuthMePayload>;
  registerProfile: (opts: {
    displayName: string;
    username?: string;
    password: string;
    avatarColor?: string;
    bio?: string | null;
    rememberDevice: boolean;
  }) => Promise<AuthMePayload>;
  impersonateUser: (userId: number) => Promise<AuthMePayload>;
  exitGhostMode: () => Promise<AuthMePayload>;
  logout: () => Promise<void>;
  route: string;
  navigate: (to: string) => void;
  goBack: () => void;
  canGoBack: boolean;
  navDirection: NavDirection;
  theme: ThemeMode;
  setTheme: (mode: ThemeMode) => void;
  isDark: boolean;
  updateSettings: (patch: Record<string, unknown>) => Promise<void>;
  pomodoroConfig: PomodoroConfig;
  dockCustomizerOpen: boolean;
  setDockCustomizerOpen: (v: boolean) => void;
  runningTimer: RunningTimer | null;
  elapsedSec: number;
  continuousElapsedSec: number;
  continuousGrace: ContinuousGraceState | null;
  graceRemainingSec: number;
  resetContinuousSession: () => Promise<void>;
  refreshTimer: () => Promise<void>;
  startTimer: (
    subjectId?: number | null,
    bookId?: number | null,
    taskId?: number | null,
    mode?: 'stopwatch' | 'pomodoro',
    syllabusKey?: string | null
  ) => Promise<void>;
  pauseTimer: () => Promise<void>;
  resumeTimer: () => Promise<void>;
  stopTimer: (opts?: {
    note?: string;
    task_id?: number;
    complete_task?: boolean;
    syllabus_key?: string | null;
    questions_done?: number | null;
    book_end_page?: number | null;
    book_medium?: ReadingMedium | null;
    book_focus?: number | null;
    book_place?: string | null;
    book_note?: string | null;
    book_highlight?: string | null;
    save_to_reading_session?: boolean;
  }) => Promise<{ savedIds: number[]; discarded: boolean; totalSec?: number; questionsAdded?: number }>;
  discardTimer: () => Promise<void>;
  playSound: (type: SoundEffectType) => void;
  focusModeOpen: boolean;
  setFocusModeOpen: (v: boolean) => void;
  isNativeFullscreen: boolean;
  requestNativeFullscreen: () => Promise<void>;
  suppressedNotificationsCount: number;
  dayDrawerDate: string | null;
  setDayDrawerDate: (date: string | null) => void;
  searchOpen: boolean;
  setSearchOpen: (v: boolean) => void;
  toasts: ToastItem[];
  pushToast: (toast: Omit<ToastItem, 'id'>) => void;
  dismissToast: (id: string) => void;
  backupStatus: BackupStatus | null;
  refreshBackupStatus: () => Promise<void>;
  showBackupModal: boolean;
  setShowBackupModal: (v: boolean) => void;
  settings: Record<string, unknown>;
  activeCycle: Cycle | null;
  ddays: DDay[];
  countdownPresets: CountdownPresetRecord[];
  refreshCountdownPresets: () => Promise<void>;
  milestoneSummary: MilestoneSummaryPayload | null;
  gamificationSummary: GamificationSummary | null;
  studyStreak: StudyStreakSummary | null;
  refreshMilestones: () => Promise<void>;
  refreshMeta: () => Promise<void>;
  metaLoaded: boolean;
  dataVersion: number;
  bumpData: () => void;
  updatesPayload: AppUpdatesPayload | null;
  updatesModalOpen: boolean;
  setUpdatesModalOpen: (v: boolean) => void;
  onboardingModalOpen: boolean;
  setOnboardingModalOpen: (v: boolean) => void;
  markOnboardingSeen: () => Promise<void>;
  refreshUpdates: () => Promise<void>;
  markUpdatesSeen: (opts?: { updateId?: number; dismissPendingSurveys?: boolean }) => Promise<void>;
  respondToSurvey: (
    surveyId: number,
    body: { selectedOptions: string[]; textAnswer?: string | null }
  ) => Promise<AppUpdatesPayload>;
  dismissSurvey: (surveyId: number) => Promise<void>;
  feedbackNotificationsPayload: FeedbackNotificationsPayload | null;
  feedbacksVersion: number;
  bumpFeedbacks: () => void;
  refreshFeedbackNotifications: () => Promise<void>;
  markFeedbackNotificationsRead: (opts?: {
    notificationIds?: number[];
    feedbackId?: number;
    scope?: 'all' | 'admin' | 'user';
    all?: boolean;
  }) => Promise<void>;
}

const PAGE_TITLE_BY_PREFIX: ReadonlyArray<[prefix: string, label: string]> = [
  ['/plano', 'Plano Adaptativo'],
  ['/estatisticas', 'Estatísticas'],
  ['/conteudos', 'Conteúdos'],
  ['/rendimento', 'Rendimento'],
  ['/timer', 'Timer'],
  ['/contagem', 'Contagem Regressiva'],
  ['/marcos', 'Marcos'],
  ['/leituras', 'Leituras'],
  ['/todo', 'To-Do'],
  ['/simulados', 'Simulados'],
  ['/enem', 'Provas Anteriores'],
  ['/redacoes', 'Redação'],
  ['/repertorios', 'Repertórios'],
  ['/calendario', 'Calendário'],
  ['/cronograma', 'Cronograma Semanal'],
  ['/erros', 'Central de Erros'],
  ['/mentor', 'Mentor de Estudos'],
  ['/revisoes', 'Flashcards'],
  ['/revisao-conteudos', 'Revisão de Conteúdos'],
  ['/ofensiva', 'Ofensiva de Questões'],
  ['/biblioteca', 'Biblioteca'],
  ['/backup', 'Backup'],
  ['/lixeira', 'Lixeira'],
  ['/ajustes', 'Ajustes'],
  ['/ranking', 'Ranking dos Usuários'],
  ['/feedbacks', 'Feedbacks e Sugestões'],
  ['/como-funciona', 'Como Funciona'],
  ['/admin', 'Administração de Perfis'],
];

function getPageTitleForRoute(routeValue: string): string {
  const path = normalizeRoutePath(routeValue);
  if (path === '/' || path === '') return 'Nexo - Início';
  const match = PAGE_TITLE_BY_PREFIX.find(([prefix]) => path.startsWith(prefix));
  return match ? `Nexo - ${match[1]}` : 'Nexo - Início';
}

const AppContext = createContext<AppContextValue | null>(null);

const DEFAULT_SETTINGS_SNAPSHOT: Record<string, unknown> = {
  glassTransparency: 72,
  accentColor: null,
};

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [authStatus, setAuthStatus] = useState<AuthStatus>('loading');
  const [isGhost, setIsGhost] = useState<boolean>(false);
  const [currentUser, setCurrentUser] = useState<AuthAuthenticatedUser | null>(null);
  const [currentSession, setCurrentSession] = useState<AuthSessionInfo | null>(null);
  const [clientIp, setClientIp] = useState<string>('');
  const [clientDevice, setClientDevice] = useState<string>('');
  const [profiles, setProfiles] = useState<UserProfilePublic[]>([]);
  const [needsAdminSetup, setNeedsAdminSetup] = useState<boolean>(false);

  const [route, setRoute] = useState<string>(() => window.location.pathname + window.location.search || '/');
  const [routeHistory, setRouteHistory] = useState<string[]>(() => [window.location.pathname + window.location.search || '/']);
  const [navDirection, setNavDirection] = useState<NavDirection>(1);
  const routeRef = useRef<string>(route);
  routeRef.current = route;
  const [theme, setThemeState] = useState<ThemeMode>('dark');
  const [isDark, setIsDark] = useState<boolean>(true);
  const [dockCustomizerOpen, setDockCustomizerOpen] = useState(false);
  const [runningTimer, setRunningTimer] = useState<RunningTimer | null>(null);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [continuousGrace, setContinuousGrace] = useState<ContinuousGraceState | null>(null);
  const [graceRemainingSec, setGraceRemainingSec] = useState(0);
  const [focusModeOpen, setFocusModeOpenState] = useState(false);
  const focusModeOpenRef = useRef(false);
  focusModeOpenRef.current = focusModeOpen;
  const nativeFullscreenEnteredRef = useRef(false);
  const [isNativeFullscreen, setIsNativeFullscreen] = useState(false);
  const [suppressedNotificationsCount, setSuppressedNotificationsCount] = useState(0);
  const [dayDrawerDate, setDayDrawerDate] = useState<string | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [backupStatus, setBackupStatus] = useState<BackupStatus | null>(null);
  const [showBackupModal, setShowBackupModal] = useState(false);
  const [settings, setSettings] = useState<Record<string, unknown>>(DEFAULT_SETTINGS_SNAPSHOT);
  const [activeCycle, setActiveCycle] = useState<Cycle | null>(null);
  const [ddays, setDdays] = useState<DDay[]>([]);
  const [countdownPresets, setCountdownPresets] = useState<CountdownPresetRecord[]>([]);
  const [milestoneSummary, setMilestoneSummary] = useState<MilestoneSummaryPayload | null>(null);
  const [gamificationSummary, setGamificationSummary] = useState<GamificationSummary | null>(null);
  const [studyStreak, setStudyStreak] = useState<StudyStreakSummary | null>(null);
  const [metaLoaded, setMetaLoaded] = useState(false);
  const [dataVersion, setDataVersion] = useState(0);
  const [updatesPayload, setUpdatesPayload] = useState<AppUpdatesPayload | null>(null);
  const [updatesModalOpen, setUpdatesModalOpen] = useState(false);
  const [onboardingModalOpen, setOnboardingModalOpen] = useState(false);
  const [feedbackNotificationsPayload, setFeedbackNotificationsPayload] = useState<FeedbackNotificationsPayload | null>(
    null
  );
  const [feedbacksVersion, setFeedbacksVersion] = useState(0);

  const lastStudiconLevelRef = useRef<number | null>(null);
  const autoOpenedSignatureRef = useRef<string | null>(null);
  const autoOpenedOnboardingUserIdRef = useRef<number | null>(null);
  const feedbackNotifHydratedUserIdRef = useRef<number | null>(null);
  const seenFeedbackNotifIdsRef = useRef<Set<number>>(new Set());

  const bumpData = useCallback(() => setDataVersion((v) => v + 1), []);
  const bumpFeedbacks = useCallback(() => setFeedbacksVersion((v) => v + 1), []);

  const resetWorkspaceClientState = useCallback(() => {
    setRunningTimer(null);
    setElapsedSec(0);
    setContinuousGrace(null);
    setGraceRemainingSec(0);
    setFocusModeOpenState(false);
    focusModeOpenRef.current = false;
    setDayDrawerDate(null);
    setSearchOpen(false);
    setShowBackupModal(false);
    setBackupStatus(null);
    setSettings(DEFAULT_SETTINGS_SNAPSHOT);
    setThemeState('dark');
    setActiveCycle(null);
    setDdays([]);
    setCountdownPresets([]);
    setMilestoneSummary(null);
    setGamificationSummary(null);
    setStudyStreak(null);
    setMetaLoaded(false);
    setUpdatesPayload(null);
    setUpdatesModalOpen(false);
    setOnboardingModalOpen(false);
    setFeedbackNotificationsPayload(null);
    setFeedbacksVersion(0);
    autoOpenedSignatureRef.current = null;
    autoOpenedOnboardingUserIdRef.current = null;
    lastStudiconLevelRef.current = null;
    feedbackNotifHydratedUserIdRef.current = null;
    seenFeedbackNotifIdsRef.current = new Set();
  }, []);

  const playSound = useCallback(
    (type: SoundEffectType) => {
      if (settings.timerSoundEnabled === false) return;
      playSoundEffect(type);
    },
    [settings.timerSoundEnabled]
  );

  const navigate = useCallback((to: string) => {
    const current = window.location.pathname + window.location.search || '/';
    if (to === current) return;
    setNavDirection(computeNavDirection(current, to, 'push'));
    window.history.pushState({}, '', to);
    setRoute(to);
    setRouteHistory((prev) => [...prev.slice(-19), to]);
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, []);

  const canGoBack = routeHistory.length > 1 || normalizeRoutePath(route) !== '/';

  const goBack = useCallback(() => {
    const current = window.location.pathname + window.location.search || '/';
    setNavDirection(-1);
    if (routeHistory.length > 1) {
      const nextStack = routeHistory.slice(0, -1);
      const target = nextStack[nextStack.length - 1] || '/';
      setRouteHistory(nextStack);
      window.history.pushState({}, '', target);
      setRoute(target);
      window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
      return;
    }
    if (normalizeRoutePath(current) !== '/') {
      window.history.pushState({}, '', '/');
      setRoute('/');
      setRouteHistory(['/']);
      window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
    }
  }, [routeHistory]);

  useEffect(() => {
    const onPop = () => {
      const next = window.location.pathname + window.location.search || '/';
      setNavDirection(computeNavDirection(routeRef.current, next, 'back'));
      setRoute(next);
      setRouteHistory((prev) => (prev.length > 1 ? prev.slice(0, -1) : [next]));
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  // Theme + Accent + Glass CSS Vars synchronization
  const applyVisualVars = useCallback(
    (mode: ThemeMode, accentColor: string | null | undefined, glassTransparency: number) => {
      const prefersDark = window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? true;
      const dark = mode === 'dark' || (mode === 'auto' && prefersDark);
      setIsDark(dark);
      document.documentElement.classList.toggle('dark', dark);

      const accentVars = generateAccentCssVars(accentColor, dark);
      const glassVars = generateGlassCssVars(glassTransparency, dark);
      const allVars = { ...accentVars, ...glassVars };
      for (const [k, v] of Object.entries(allVars)) {
        document.documentElement.style.setProperty(k, v);
      }
    },
    []
  );

  useEffect(() => {
    const accent = typeof settings.accentColor === 'string' ? settings.accentColor : null;
    const glass = typeof settings.glassTransparency === 'number' ? settings.glassTransparency : 72;
    applyVisualVars(theme, accent, glass);
  }, [theme, settings.accentColor, settings.glassTransparency, applyVisualVars]);

  useEffect(() => {
    if (theme !== 'auto' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const listener = () => {
      const accent = typeof settings.accentColor === 'string' ? settings.accentColor : null;
      const glass = typeof settings.glassTransparency === 'number' ? settings.glassTransparency : 72;
      applyVisualVars('auto', accent, glass);
    };
    mq.addEventListener?.('change', listener);
    return () => mq.removeEventListener?.('change', listener);
  }, [theme, settings.accentColor, settings.glassTransparency, applyVisualVars]);

  const updateSettings = useCallback(async (patch: Record<string, unknown>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
    if (typeof patch.theme === 'string') {
      setThemeState(patch.theme as ThemeMode);
    }
    try {
      await api.patch('/settings', patch);
    } catch {
      // ignore offline glitch
    }
  }, []);

  const setTheme = useCallback(
    async (mode: ThemeMode) => {
      setThemeState(mode);
      await updateSettings({ theme: mode });
    },
    [updateSettings]
  );

  const pomodoroConfig = useMemo<PomodoroConfig>(
    () => ({
      focusMin: Number(settings.pomodoroFocusMin ?? DEFAULT_POMODORO_CONFIG.focusMin),
      shortBreakMin: Number(settings.pomodoroShortBreakMin ?? DEFAULT_POMODORO_CONFIG.shortBreakMin),
      longBreakMin: Number(settings.pomodoroLongBreakMin ?? DEFAULT_POMODORO_CONFIG.longBreakMin),
      cyclesBeforeLong: Number(settings.pomodoroCyclesBeforeLong ?? DEFAULT_POMODORO_CONFIG.cyclesBeforeLong),
      autoStartBreak: Boolean(settings.pomodoroAutoStartBreak ?? DEFAULT_POMODORO_CONFIG.autoStartBreak),
    }),
    [settings]
  );

  const requestNativeFullscreen = useCallback(async () => {
    try {
      const root = document.documentElement;
      if (!document.fullscreenElement && typeof root.requestFullscreen === 'function') {
        await root.requestFullscreen();
        nativeFullscreenEnteredRef.current = true;
        setIsNativeFullscreen(true);
      }
    } catch {
      nativeFullscreenEnteredRef.current = false;
      setIsNativeFullscreen(false);
    }
  }, []);

  const setFocusModeOpen = useCallback(
    (next: boolean) => {
      focusModeOpenRef.current = next;
      setFocusModeOpenState(next);
      if (next) {
        setToasts([]);
        setSuppressedNotificationsCount(0);
        setShowBackupModal(false);
        setSearchOpen(false);
        setDockCustomizerOpen(false);
        setDayDrawerDate(null);
        void requestNativeFullscreen();
      } else {
        if (document.fullscreenElement && typeof document.exitFullscreen === 'function') {
          document.exitFullscreen().catch(() => {});
        }
        nativeFullscreenEnteredRef.current = false;
        setIsNativeFullscreen(false);
      }
    },
    [requestNativeFullscreen]
  );

  useEffect(() => {
    const handleFullscreenChange = () => {
      const active = Boolean(document.fullscreenElement);
      setIsNativeFullscreen(active);
      if (active) {
        nativeFullscreenEnteredRef.current = true;
      } else if (nativeFullscreenEnteredRef.current && focusModeOpenRef.current) {
        nativeFullscreenEnteredRef.current = false;
        focusModeOpenRef.current = false;
        setFocusModeOpenState(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && focusModeOpenRef.current) {
        setFocusModeOpen(false);
      }
    };
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [setFocusModeOpen]);

  useEffect(() => {
    if (!focusModeOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [focusModeOpen]);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushToast = useCallback((toast: Omit<ToastItem, 'id'>) => {
    if (focusModeOpenRef.current) {
      setSuppressedNotificationsCount((c) => c + 1);
      return;
    }
    const id = Math.random().toString(36).slice(2);
    setToasts((prev) => [...prev.slice(-3), { ...toast, id }]);
    const ttl = toast.durationMs ?? (toast.undoAction ? 8000 : 4500);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, ttl);
  }, []);

  const computeElapsed = useCallback((rt: RunningTimer | null) => {
    if (!rt) return 0;
    const refEnd = rt.paused_at ?? Date.now();
    return Math.max(0, Math.floor((refEnd - rt.started_at) / 1000) - rt.paused_total_sec);
  }, []);

  const refreshTimer = useCallback(async () => {
    try {
      const [rt, grace, noticeRes] = await Promise.all([
        api.get<RunningTimer | null>('/timer'),
        api.get<ContinuousGraceState | null>('/timer/grace'),
        api.get<{ notice: TimerAutoStopNotice | null }>('/timer/notice').catch(() => ({ notice: null })),
      ]);
      setRunningTimer(rt);
      const sec = computeElapsed(rt);
      setElapsedSec(sec);
      if (rt) {
        const contSec = Math.max(0, Number(rt.continuous_base_sec ?? 0)) + sec;
        lastStudiconLevelRef.current = getStudiconForSeconds(contSec).level;
        setContinuousGrace(null);
        setGraceRemainingSec(0);
      } else {
        lastStudiconLevelRef.current = null;
        if (grace && grace.expiresAt > Date.now() && grace.accumulatedSec > 0) {
          setContinuousGrace(grace);
          setGraceRemainingSec(Math.max(0, Math.ceil((grace.expiresAt - Date.now()) / 1000)));
        } else {
          setContinuousGrace(null);
          setGraceRemainingSec(0);
        }
      }
      if (noticeRes?.notice) {
        pushToast({
          message: formatTimerAutoStopToast(noticeRes.notice),
          tone: noticeRes.notice.discarded ? 'warning' : 'info',
          durationMs: 7000,
        });
        setDataVersion((v) => v + 1);
      }
    } catch {
      // ignore
    }
  }, [computeElapsed, pushToast]);

  const refreshBackupStatus = useCallback(async () => {
    try {
      const st = await api.get<BackupStatus>('/backups/status');
      setBackupStatus(st);
    } catch {
      // ignore
    }
  }, []);

  const refreshUpdates = useCallback(async () => {
    try {
      const payload = await api.get<AppUpdatesPayload>('/auth/updates');
      setUpdatesPayload(payload);
    } catch {
      // ignore
    }
  }, []);

  const markUpdatesSeen = useCallback(
    async (opts?: { updateId?: number; dismissPendingSurveys?: boolean }) => {
      try {
        const payload = await api.post<AppUpdatesPayload>('/auth/updates/mark-seen', {
          ...(opts?.updateId ? { updateId: opts.updateId } : { markAll: true }),
          ...(opts?.dismissPendingSurveys ? { dismissPendingSurveys: true } : {}),
        });
        setUpdatesPayload(payload);
      } catch {
        // ignore
      }
    },
    []
  );

  const respondToSurvey = useCallback(
    async (surveyId: number, body: { selectedOptions: string[]; textAnswer?: string | null }) => {
      const payload = await api.post<AppUpdatesPayload>(`/auth/surveys/${surveyId}/respond`, body);
      setUpdatesPayload(payload);
      return payload;
    },
    []
  );

  const dismissSurvey = useCallback(async (surveyId: number) => {
    try {
      const payload = await api.post<AppUpdatesPayload>(`/auth/surveys/${surveyId}/dismiss`, {});
      setUpdatesPayload(payload);
    } catch {
      // ignore
    }
  }, []);

  const markFeedbackNotificationsRead = useCallback(
    async (opts?: {
      notificationIds?: number[];
      feedbackId?: number;
      scope?: 'all' | 'admin' | 'user';
      all?: boolean;
    }) => {
      try {
        const payload = await api.post<FeedbackNotificationsPayload>('/auth/feedbacks/notifications/read', opts ?? { all: true });
        setFeedbackNotificationsPayload(payload);
        for (const n of payload.notifications) {
          seenFeedbackNotifIdsRef.current.add(n.id);
        }
        bumpFeedbacks();
      } catch {
        // ignore
      }
    },
    [bumpFeedbacks]
  );

  const refreshFeedbackNotifications = useCallback(async () => {
    const activeUserId = currentUser?.id;
    if (!activeUserId) return;
    try {
      const payload = await api.get<FeedbackNotificationsPayload>('/auth/feedbacks/notifications');
      setFeedbackNotificationsPayload(payload);

      const unreadItems = payload.notifications.filter((n) => n.read_at === null);
      const statusLabelMap: Record<FeedbackStatus, string> = {
        novo: 'Novo',
        em_analise: 'Em análise',
        planejado: 'Planejado',
        implementado: 'Implementado',
        arquivado: 'Arquivado',
      };

      if (feedbackNotifHydratedUserIdRef.current !== activeUserId) {
        feedbackNotifHydratedUserIdRef.current = activeUserId;
        seenFeedbackNotifIdsRef.current = new Set(payload.notifications.map((n) => n.id));
        if (payload.unreadCount > 0 && !focusModeOpenRef.current) {
          if (currentUser?.role === 'admin' && payload.unreadAdminCount > 0) {
            pushToast({
              message:
                payload.unreadAdminCount === 1
                  ? '1 nova atividade na barra de feedbacks'
                  : `${payload.unreadAdminCount} novas atividades na barra de feedbacks`,
              tone: 'info',
              durationMs: 6500,
              actionLabel: 'Abrir',
              onAction: () => navigate('/admin?tab=feedbacks'),
            });
          } else if (payload.unreadUserCount > 0) {
            pushToast({
              message:
                payload.unreadUserCount === 1
                  ? '1 atualização no seu feedback'
                  : `${payload.unreadUserCount} atualizações nos seus feedbacks`,
              tone: 'info',
              durationMs: 6500,
              actionLabel: 'Ver',
              onAction: () => navigate('/feedbacks'),
            });
          }
        }
        return;
      }

      const freshUnread = unreadItems.filter((n) => !seenFeedbackNotifIdsRef.current.has(n.id));
      for (const n of payload.notifications) {
        seenFeedbackNotifIdsRef.current.add(n.id);
      }

      if (freshUnread.length === 0) return;
      bumpFeedbacks();

      if (freshUnread.length >= 3) {
        const hasAdminInbox = freshUnread.some(
          (n) => n.event_type === 'new_feedback' || n.event_type === 'user_comment'
        );
        pushToast({
          message: `${freshUnread.length} novas atualizações na barra de feedbacks`,
          tone: 'info',
          durationMs: 6000,
          actionLabel: 'Abrir',
          onAction: () => navigate(hasAdminInbox ? '/admin?tab=feedbacks' : '/feedbacks'),
        });
        return;
      }

      for (const item of freshUnread.slice(0, 2)) {
        const isAdminInboxEvent = item.event_type === 'new_feedback' || item.event_type === 'user_comment';
        const targetRoute = isAdminInboxEvent
          ? `/admin?tab=feedbacks&feedback=${item.feedback_id}`
          : `/feedbacks?feedback=${item.feedback_id}`;

        let msg = `Atualização em "${item.feedback_title}"`;
        if (item.event_type === 'new_feedback') {
          msg = `Novo feedback de ${item.actor_display_name || 'usuário'}: "${item.feedback_title}"`;
        } else if (item.event_type === 'user_comment') {
          msg = `Novo comentário de ${item.actor_display_name || 'usuário'} em "${item.feedback_title}"`;
        } else if (item.event_type === 'admin_comment') {
          msg = `Resposta em "${item.feedback_title}"`;
        } else if (item.event_type === 'status_changed') {
          const nextLabel = statusLabelMap[item.to_status || item.feedback_status] || 'Atualizado';
          msg = `"${item.feedback_title}" → ${nextLabel}`;
        }

        pushToast({
          message: msg,
          tone: item.to_status === 'implementado' ? 'success' : 'info',
          durationMs: 6000,
          actionLabel: 'Abrir',
          onAction: () => {
            void markFeedbackNotificationsRead({ notificationIds: [item.id] });
            navigate(targetRoute);
          },
        });
      }
    } catch {
      // ignore transient network errors
    }
  }, [bumpFeedbacks, currentUser?.id, currentUser?.role, markFeedbackNotificationsRead, navigate, pushToast]);

  const markOnboardingSeen = useCallback(async () => {
    setOnboardingModalOpen(false);
    setCurrentUser((prev) => (prev ? { ...prev, has_seen_onboarding: true } : prev));
    try {
      const res = await api.post<{ ok?: boolean; user?: AuthAuthenticatedUser }>('/auth/onboarding/seen', {});
      if (res?.user) {
        setCurrentUser(res.user);
      }
    } catch {
      // ignore network error; local flag prevents showing again during this session
    }
  }, []);

  const refreshMilestones = useCallback(async () => {
    try {
      const ms = await api.get<
        MilestoneSummaryPayload & { gamification?: GamificationSummary; studyStreak?: StudyStreakSummary }
      >('/milestones');
      setMilestoneSummary(ms);
      if (ms.gamification) setGamificationSummary(ms.gamification);
      if (ms.studyStreak) setStudyStreak(ms.studyStreak);
    } catch {
      // ignore
    }
  }, []);

  const refreshCountdownPresets = useCallback(async () => {
    try {
      const res = await api.get<{ presets: CountdownPresetRecord[] }>('/auth/countdown-presets');
      setCountdownPresets(Array.isArray(res?.presets) ? res.presets : []);
    } catch {
      // ignore
    }
  }, []);

  const refreshMeta = useCallback(async () => {
    try {
      const [cfg, ddayList, presetsRes, ms] = await Promise.all([
        api.get<{ settings: Record<string, unknown>; cycles: Cycle[] }>('/settings'),
        api.get<DDay[]>('/ddays'),
        api.get<{ presets: CountdownPresetRecord[] }>('/auth/countdown-presets').catch(() => null),
        api
          .get<MilestoneSummaryPayload & { gamification?: GamificationSummary; studyStreak?: StudyStreakSummary }>(
            '/milestones'
          )
          .catch(() => null),
      ]);
      setSettings(cfg.settings);
      const tMode = (cfg.settings.theme as ThemeMode) || 'dark';
      setThemeState(tMode);
      setActiveCycle(cfg.cycles.find((c) => c.active === 1) ?? cfg.cycles[0] ?? null);
      setDdays(ddayList);
      if (presetsRes && Array.isArray(presetsRes.presets)) {
        setCountdownPresets(presetsRes.presets);
      }
      if (ms) {
        setMilestoneSummary(ms);
        if (ms.gamification) setGamificationSummary(ms.gamification);
        if (ms.studyStreak) setStudyStreak(ms.studyStreak);
      }
    } catch {
      // ignore
    } finally {
      setMetaLoaded(true);
    }
  }, []);

  const refreshAuth = useCallback(async () => {
    try {
      const payload = await api.get<AuthProfilesPayload>('/auth/profiles');
      setProfiles(payload.profiles || []);
      setNeedsAdminSetup(Boolean(payload.needsAdminSetup));
      setClientIp(payload.session.clientIp || '');
      setClientDevice(payload.session.clientDevice || '');
      if (payload.session.authenticated && payload.session.user) {
        setCurrentUser(payload.session.user);
        setCurrentSession(payload.session.currentSession);
        setIsGhost(Boolean(payload.session.isGhost));
        setAuthStatus('authenticated');
      } else {
        setCurrentUser(null);
        setCurrentSession(null);
        setIsGhost(false);
        setAuthStatus('unauthenticated');
      }
    } catch {
      setCurrentUser(null);
      setCurrentSession(null);
      setIsGhost(false);
      setAuthStatus('unauthenticated');
    }
  }, []);

  const applyAuthenticatedPayload = useCallback(
    async (payload: AuthMePayload) => {
      await clearClientApiCaches();
      resetWorkspaceClientState();
      setCurrentUser(payload.user);
      setCurrentSession(payload.currentSession);
      setIsGhost(Boolean(payload.isGhost));
      setClientIp(payload.clientIp || '');
      setClientDevice(payload.clientDevice || '');
      setAuthStatus('authenticated');
      bumpData();
      void refreshAuth();
    },
    [bumpData, refreshAuth, resetWorkspaceClientState]
  );

  const loginProfile = useCallback(
    async (opts: { profileId?: number; username?: string; password: string; rememberDevice: boolean; reactivate?: boolean }) => {
      const payload = await api.post<AuthMePayload>('/auth/login', opts);
      await applyAuthenticatedPayload(payload);
      return payload;
    },
    [applyAuthenticatedPayload]
  );

  const bootstrapAdmin = useCallback(
    async (opts: { profileId?: number; password: string; displayName?: string; rememberDevice: boolean }) => {
      const payload = await api.post<AuthMePayload>('/auth/bootstrap-admin', opts);
      await applyAuthenticatedPayload(payload);
      return payload;
    },
    [applyAuthenticatedPayload]
  );

  const registerProfile = useCallback(
    async (opts: {
      displayName: string;
      username?: string;
      password: string;
      avatarColor?: string;
      bio?: string | null;
      rememberDevice: boolean;
    }) => {
      const payload = await api.post<AuthMePayload>('/auth/register', opts);
      await applyAuthenticatedPayload(payload);
      return payload;
    },
    [applyAuthenticatedPayload]
  );

  const impersonateUser = useCallback(
    async (userId: number) => {
      const payload = await api.post<AuthMePayload>(`/admin/users/${userId}/impersonate`, {});
      await applyAuthenticatedPayload(payload);
      return payload;
    },
    [applyAuthenticatedPayload]
  );

  const exitGhostMode = useCallback(async () => {
    const payload = await api.post<AuthMePayload>('/auth/exit-ghost', {});
    await applyAuthenticatedPayload(payload);
    return payload;
  }, [applyAuthenticatedPayload]);

  const logout = useCallback(async () => {
    try {
      await api.post('/timer/stop', { reason: 'logout' });
    } catch {
      // ignore if no timer or offline
    }
    try {
      await api.post('/auth/logout', {});
    } catch {
      // ignore network error during logout
    }
    await clearClientApiCaches();
    resetWorkspaceClientState();
    setCurrentUser(null);
    setCurrentSession(null);
    setIsGhost(false);
    setAuthStatus('unauthenticated');
    window.history.pushState({}, '', '/');
    setRoute('/');
    setRouteHistory(['/']);
    await refreshAuth();
  }, [refreshAuth, resetWorkspaceClientState]);

  useEffect(() => {
    void refreshAuth();
  }, [refreshAuth]);

  useEffect(() => {
    return onApiUnauthorized(() => {
      resetWorkspaceClientState();
      setCurrentUser(null);
      setCurrentSession(null);
      setIsGhost(false);
      setAuthStatus('unauthenticated');
      void refreshAuth();
    });
  }, [refreshAuth, resetWorkspaceClientState]);

  useEffect(() => {
    if (authStatus !== 'authenticated') return;
    refreshMeta();
    refreshTimer();
    void refreshUpdates();
    refreshBackupStatus().then(() => {
      const snoozedUntil = Number(localStorage.getItem('enemhub_backup_snooze_until') || 0);
      if (Date.now() > snoozedUntil) {
        api
          .get<BackupStatus>('/backups/status')
          .then((st) => {
            if (st.reason === 'weekly' && st.level !== 'ok' && !focusModeOpenRef.current) {
              setShowBackupModal(true);
            }
          })
          .catch(() => {});
      }
    });
  }, [authStatus, currentUser?.id, refreshMeta, refreshTimer, refreshUpdates, refreshBackupStatus]);

  // Auto-open one-time Onboarding modal on first login before showing UpdatesModal (suppressed in ghost mode)
  useEffect(() => {
    if (authStatus !== 'authenticated' || !currentUser || !metaLoaded || isGhost) return;
    if (focusModeOpenRef.current) return;
    if (currentUser.has_seen_onboarding !== false) return;
    if (autoOpenedOnboardingUserIdRef.current === currentUser.id) return;
    autoOpenedOnboardingUserIdRef.current = currentUser.id;
    setUpdatesModalOpen(false);
    setOnboardingModalOpen(true);
  }, [authStatus, currentUser, metaLoaded, isGhost]);

  // Auto-open platform updates & surveys modal when there are unseen updates or pending surveys (suppressed in ghost mode)
  useEffect(() => {
    if (authStatus !== 'authenticated' || !currentUser || !metaLoaded || !updatesPayload || isGhost) return;
    if (focusModeOpenRef.current || showBackupModal) return;
    if (currentUser.has_seen_onboarding === false || onboardingModalOpen) return;
    const pendingSurveysCount = updatesPayload.pendingSurveysCount ?? 0;
    if (updatesPayload.unreadCount <= 0 && pendingSurveysCount <= 0) return;
    const sig = `${currentUser.id}:${updatesPayload.latestUnread?.id ?? 0}:${updatesPayload.pendingSurveys?.[0]?.id ?? 0}`;
    if (autoOpenedSignatureRef.current === sig) return;
    autoOpenedSignatureRef.current = sig;
    setUpdatesModalOpen(true);
  }, [authStatus, currentUser, metaLoaded, updatesPayload, showBackupModal, onboardingModalOpen, isGhost]);

  useEffect(() => {
    if (authStatus !== 'authenticated') return;
    const onFocus = () => {
      refreshTimer();
      void refreshMeta();
      void refreshFeedbackNotifications();
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [authStatus, refreshTimer, refreshMeta, refreshFeedbackNotifications]);

  // Minimalist real-time & return polling for feedback bar notifications + global countdown sync
  useEffect(() => {
    if (authStatus !== 'authenticated' || !currentUser?.id) return;
    void refreshFeedbackNotifications();
    const intervalId = window.setInterval(() => {
      if (typeof document === 'undefined' || !document.hidden) {
        void refreshFeedbackNotifications();
        void refreshMeta();
      }
    }, 15_000);
    const onVisibility = () => {
      if (typeof document !== 'undefined' && !document.hidden) {
        void refreshFeedbackNotifications();
        void refreshMeta();
      }
    };
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisibility);
    }
    return () => {
      window.clearInterval(intervalId);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibility);
      }
    };
  }, [authStatus, currentUser?.id, refreshFeedbackNotifications, refreshMeta]);

  // Real-time online presence & device access tracking (Computador / Celular) - disabled in ghost mode
  useEffect(() => {
    if (authStatus !== 'authenticated' || !currentUser?.id || isGhost) return;
    const userId = currentUser.id;
    const visitKey = `nexo_visit_ping_${userId}`;
    let sentVisit = false;
    try {
      sentVisit = sessionStorage.getItem(visitKey) === '1';
      if (!sentVisit) sessionStorage.setItem(visitKey, '1');
    } catch {
      sentVisit = false;
    }

    const ping = (isVisit: boolean) => {
      api.post('/auth/presence/ping', { isVisit }).catch(() => {});
    };

    ping(!sentVisit);

    const intervalId = window.setInterval(() => {
      if (typeof document === 'undefined' || !document.hidden) {
        ping(false);
      }
    }, 30_000);

    const onVisibility = () => {
      if (typeof document !== 'undefined' && !document.hidden) {
        ping(false);
      }
    };
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisibility);
    }

    return () => {
      window.clearInterval(intervalId);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibility);
      }
    };
  }, [authStatus, currentUser?.id, isGhost]);

  // Keep browser/app tab title cleanly synchronized with current route ("Nexo - <Página>")
  useEffect(() => {
    document.title = getPageTitleForRoute(route);
  }, [route]);

  // Active timer ticker + hourly Studicon level-up milestone chime (never alters document.title)
  useEffect(() => {
    if (!runningTimer) {
      return;
    }
    const update = () => {
      const sec = computeElapsed(runningTimer);
      setElapsedSec(sec);
      const contSec = Math.max(0, Number(runningTimer.continuous_base_sec ?? 0)) + sec;
      const studicon = getStudiconForSeconds(contSec);
      if (lastStudiconLevelRef.current !== null && studicon.level > lastStudiconLevelRef.current && !runningTimer.paused_at) {
        lastStudiconLevelRef.current = studicon.level;
        playSound('hour_milestone');
        pushToast({
          message: `Studicon Nível ${studicon.level}/10 desbloqueado — ${studicon.title} (${studicon.rangeLabel})!`,
          tone: 'success',
        });
      } else if (lastStudiconLevelRef.current === null) {
        lastStudiconLevelRef.current = studicon.level;
      }
    };
    update();
    if (runningTimer.paused_at) return;
    const id = window.setInterval(update, 500);
    return () => window.clearInterval(id);
  }, [runningTimer, computeElapsed, playSound, pushToast]);

  // Keep running timer alive via heartbeat and auto-stop on tab/window close (with multi-tab safety)
  useEffect(() => {
    if (authStatus !== 'authenticated' || !runningTimer || runningTimer.paused_at) {
      return;
    }

    let disposed = false;
    let engine: 'node' | 'local-browser' = 'node';
    void getBackendEngine().then((e) => {
      engine = e;
    });

    const channel =
      typeof BroadcastChannel !== 'undefined'
        ? new BroadcastChannel('nexo:timer-lifecycle')
        : null;

    const sendHeartbeat = () => {
      if (disposed) return;
      void api
        .post<{ timer: RunningTimer | null; autoStopped: boolean; notice: TimerAutoStopNotice | null }>(
          '/timer/heartbeat'
        )
        .then((res) => {
          if (disposed) return;
          if (res.autoStopped) {
            setRunningTimer(null);
            setElapsedSec(0);
            setFocusModeOpen(false);
            lastStudiconLevelRef.current = null;
            if (res.notice) {
              pushToast({
                message: formatTimerAutoStopToast(res.notice),
                tone: res.notice.discarded ? 'warning' : 'info',
                durationMs: 7000,
              });
            }
            bumpData();
            refreshMilestones();
            refreshBackupStatus();
          }
        })
        .catch(() => {
          // ignore transient network error; server stale timeout protects the DB
        });
    };

    // Ping immediately to clear any disconnected_at left by an F5 reload
    sendHeartbeat();

    const intervalId = window.setInterval(sendHeartbeat, TIMER_HEARTBEAT_INTERVAL_MS);

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        sendHeartbeat();
      }
    };
    const onOnline = () => sendHeartbeat();
    const onPageHide = () => {
      channel?.postMessage({ type: 'tab-closing' });
      if (engine === 'node') {
        try {
          void fetch('/api/timer/disconnect', {
            method: 'POST',
            keepalive: true,
            credentials: 'same-origin',
            headers: {
              'Content-Type': 'application/json',
              'X-Requested-With': 'Nexo',
            },
            body: '{}',
          });
        } catch {
          // ignore unload errors
        }
      } else {
        void api.post('/timer/disconnect').catch(() => {});
      }
    };

    if (channel) {
      channel.onmessage = (ev) => {
        if (ev.data?.type === 'tab-closing') {
          sendHeartbeat();
        }
      };
    }

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('online', onOnline);
    window.addEventListener('pagehide', onPageHide);

    return () => {
      disposed = true;
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('pagehide', onPageHide);
      channel?.close();
    };
  }, [authStatus, runningTimer, bumpData, pushToast, refreshBackupStatus, refreshMilestones]);

  // Paused timers only live within the current study day; auto-expire & save at day rollover
  useEffect(() => {
    if (authStatus !== 'authenticated' || !runningTimer || !runningTimer.paused_at) {
      return;
    }
    const rolloverHour = Number(settings.rolloverHour ?? 5);
    const pausedAt = Number(runningTimer.paused_at);

    const checkRollover = () => {
      if (computeStudyDay(pausedAt, rolloverHour) !== computeStudyDay(Date.now(), rolloverHour)) {
        void refreshTimer().then(() => {
          bumpData();
          refreshMilestones();
          refreshBackupStatus();
        });
      }
    };

    checkRollover();

    const nextRolloverMs = getNextRolloverMs(pausedAt, rolloverHour);
    const delayMs = Math.min(2_147_000_000, Math.max(1000, nextRolloverMs - Date.now() + 500));
    const timeoutId = window.setTimeout(checkRollover, delayMs);

    const onFocusOrVisible = () => {
      if (document.visibilityState === 'visible') {
        checkRollover();
      }
    };
    window.addEventListener('focus', onFocusOrVisible);
    document.addEventListener('visibilitychange', onFocusOrVisible);

    return () => {
      window.clearTimeout(timeoutId);
      window.removeEventListener('focus', onFocusOrVisible);
      document.removeEventListener('visibilitychange', onFocusOrVisible);
    };
  }, [authStatus, runningTimer, settings.rolloverHour, refreshTimer, bumpData, refreshMilestones, refreshBackupStatus]);

  // 3-minute continuous grace window countdown ticker
  useEffect(() => {
    if (runningTimer || !continuousGrace) {
      setGraceRemainingSec(0);
      return;
    }
    const tick = () => {
      const rem = Math.max(0, Math.ceil((continuousGrace.expiresAt - Date.now()) / 1000));
      setGraceRemainingSec(rem);
      if (rem <= 0) {
        setContinuousGrace(null);
      }
    };
    tick();
    const id = window.setInterval(tick, 500);
    return () => window.clearInterval(id);
  }, [runningTimer, continuousGrace]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (focusModeOpenRef.current) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const continuousElapsedSec = useMemo(() => {
    if (runningTimer) {
      return Math.max(0, Number(runningTimer.continuous_base_sec ?? 0)) + elapsedSec;
    }
    if (continuousGrace && graceRemainingSec > 0) {
      return Math.max(0, continuousGrace.accumulatedSec);
    }
    return 0;
  }, [runningTimer, elapsedSec, continuousGrace, graceRemainingSec]);

  const startTimer = useCallback(
    async (
      subjectId?: number | null,
      bookId?: number | null,
      taskId?: number | null,
      mode: 'stopwatch' | 'pomodoro' = 'stopwatch',
      syllabusKey?: string | null
    ) => {
      const payload: Record<string, unknown> = {
        book_id: bookId ?? null,
        task_id: taskId ?? null,
        mode,
        syllabus_key: syllabusKey ?? null,
      };
      if (typeof subjectId === 'number' && subjectId > 0) {
        payload.subject_id = subjectId;
      }
      const res = await api.post<{
        timer: RunningTimer;
        resumedFromGrace?: boolean;
        continuousBaseSec?: number;
      }>('/timer/start', payload);
      setRunningTimer(res.timer);
      setElapsedSec(0);
      setContinuousGrace(null);
      setGraceRemainingSec(0);
      const baseSec = Math.max(0, Number(res.continuousBaseSec ?? res.timer.continuous_base_sec ?? 0));
      lastStudiconLevelRef.current = getStudiconForSeconds(baseSec).level;
      playSound('timer_start');
      if (res.resumedFromGrace && baseSec > 0) {
        pushToast({
          message: `Sessão contínua mantida a partir de ${formatHMS(baseSec)}!`,
          tone: 'info',
        });
      }
      bumpData();
    },
    [bumpData, playSound, pushToast]
  );

  const pauseTimer = useCallback(async () => {
    try {
      const rt = await api.post<RunningTimer>('/timer/pause');
      setRunningTimer(rt);
      playSound('timer_pause');
    } catch (err) {
      const e = err as { code?: string; message?: string };
      if (e?.code === 'TIMER_EXPIRED') {
        setRunningTimer(null);
        setElapsedSec(0);
        setFocusModeOpen(false);
        lastStudiconLevelRef.current = null;
        if (e.message) pushToast({ message: e.message, tone: 'info', durationMs: 7000 });
        bumpData();
        refreshMilestones();
        refreshBackupStatus();
        return;
      }
      throw err;
    }
  }, [bumpData, playSound, pushToast, refreshBackupStatus, refreshMilestones]);

  const resumeTimer = useCallback(async () => {
    try {
      const rt = await api.post<RunningTimer>('/timer/resume');
      setRunningTimer(rt);
      playSound('timer_resume');
    } catch (err) {
      const e = err as { code?: string; message?: string };
      if (e?.code === 'TIMER_EXPIRED') {
        setRunningTimer(null);
        setElapsedSec(0);
        setFocusModeOpen(false);
        lastStudiconLevelRef.current = null;
        if (e.message) pushToast({ message: e.message, tone: 'info', durationMs: 7000 });
        bumpData();
        refreshMilestones();
        refreshBackupStatus();
        return;
      }
      throw err;
    }
  }, [bumpData, playSound, pushToast, refreshBackupStatus, refreshMilestones]);

  const stopTimer = useCallback(
    async (opts?: {
      note?: string;
      task_id?: number;
      complete_task?: boolean;
      syllabus_key?: string | null;
      questions_done?: number | null;
      book_end_page?: number | null;
      book_medium?: ReadingMedium | null;
      book_focus?: number | null;
      book_place?: string | null;
      book_note?: string | null;
      book_highlight?: string | null;
      save_to_reading_session?: boolean;
    }) => {
      const res = await api.post<{
        savedIds: number[];
        discarded: boolean;
        totalSec?: number;
        questionsAdded?: number;
        continuousGrace?: ContinuousGraceState | null;
        newlyUnlockedMilestones?: MilestoneStatus[];
        newlyUnlockedAchievements?: GamificationAchievement[];
        xpGained?: number;
        leveledUp?: boolean;
        newLevel?: number;
        newRankTitle?: string;
      }>('/timer/stop', opts || {});
      setRunningTimer(null);
      setElapsedSec(0);
      setFocusModeOpen(false);
      lastStudiconLevelRef.current = null;

      if (res.continuousGrace && res.continuousGrace.expiresAt > Date.now()) {
        setContinuousGrace(res.continuousGrace);
        setGraceRemainingSec(Math.max(0, Math.ceil((res.continuousGrace.expiresAt - Date.now()) / 1000)));
      } else {
        setContinuousGrace(null);
        setGraceRemainingSec(0);
      }

      if (!res.discarded) {
        playSound('timer_stop');
      }
      if (res.discarded) {
        pushToast({ message: 'Sessão com menos de 5 segundos foi descartada.', tone: 'warning' });
      } else {
        const xpNote = res.xpGained && res.xpGained > 0 ? ` (+${res.xpGained} XP)` : '';
        const qNote =
          res.questionsAdded && res.questionsAdded > 0
            ? ` · +${res.questionsAdded} questões somadas na Ofensiva`
            : '';
        pushToast({
          message: `Sessão salva${xpNote}${qNote}! Você tem 3 min de tolerância para continuar sem zerar o tempo contínuo.`,
          tone: 'success',
        });
        if (Array.isArray(res.newlyUnlockedMilestones) && res.newlyUnlockedMilestones.length > 0) {
          const topUnlocked = res.newlyUnlockedMilestones[res.newlyUnlockedMilestones.length - 1];
          playSound('hour_milestone');
          pushToast({
            message: `Marco desbloqueado: ${topUnlocked.title} (${topUnlocked.hoursThreshold}h) · ${topUnlocked.badgeName}!`,
            tone: 'success',
            actionLabel: 'Ver marcos',
            onAction: () => navigate('/marcos'),
          });
        } else if (res.leveledUp && res.newLevel) {
          playSound('hour_milestone');
          pushToast({
            message: `Subiu para o Nível ${res.newLevel} (${res.newRankTitle || 'Novo patente'})!`,
            tone: 'success',
            actionLabel: 'Ver progresso',
            onAction: () => navigate('/marcos'),
          });
        } else if (Array.isArray(res.newlyUnlockedAchievements) && res.newlyUnlockedAchievements.length > 0) {
          const topAch = res.newlyUnlockedAchievements[0];
          pushToast({
            message: `Conquista desbloqueada: ${topAch.title} (+${topAch.xpReward} XP)!`,
            tone: 'success',
            actionLabel: 'Ver conquistas',
            onAction: () => navigate('/marcos'),
          });
        }
      }
      bumpData();
      refreshMilestones();
      refreshBackupStatus();
      return res;
    },
    [bumpData, navigate, playSound, pushToast, refreshBackupStatus, refreshMilestones]
  );

  const discardTimer = useCallback(async () => {
    await api.post('/timer/discard');
    setRunningTimer(null);
    setElapsedSec(0);
    setContinuousGrace(null);
    setGraceRemainingSec(0);
    lastStudiconLevelRef.current = null;
    setFocusModeOpen(false);
  }, []);

  const resetContinuousSession = useCallback(async () => {
    await api.post('/timer/grace/reset');
    setContinuousGrace(null);
    setGraceRemainingSec(0);
    pushToast({ message: 'Sessão contínua reiniciada para o nível 1.', tone: 'info' });
  }, [pushToast]);

  return (
    <AppContext.Provider
      value={{
        authStatus,
        isGhost,
        currentUser,
        currentSession,
        clientIp,
        clientDevice,
        profiles,
        needsAdminSetup,
        refreshAuth,
        loginProfile,
        bootstrapAdmin,
        registerProfile,
        impersonateUser,
        exitGhostMode,
        logout,
        route,
        navigate,
        goBack,
        canGoBack,
        navDirection,
        theme,
        setTheme,
        isDark,
        updateSettings,
        pomodoroConfig,
        dockCustomizerOpen,
        setDockCustomizerOpen,
        runningTimer,
        elapsedSec,
        continuousElapsedSec,
        continuousGrace,
        graceRemainingSec,
        resetContinuousSession,
        refreshTimer,
        startTimer,
        pauseTimer,
        resumeTimer,
        stopTimer,
        discardTimer,
        playSound,
        focusModeOpen,
        setFocusModeOpen,
        isNativeFullscreen,
        requestNativeFullscreen,
        suppressedNotificationsCount,
        dayDrawerDate,
        setDayDrawerDate,
        searchOpen,
        setSearchOpen,
        toasts,
        pushToast,
        dismissToast,
        backupStatus,
        refreshBackupStatus,
        showBackupModal,
        setShowBackupModal,
        settings,
        activeCycle,
        ddays,
        countdownPresets,
        refreshCountdownPresets,
        milestoneSummary,
        gamificationSummary,
        studyStreak,
        refreshMilestones,
        refreshMeta,
        metaLoaded,
        dataVersion,
        bumpData,
        updatesPayload,
        updatesModalOpen,
        setUpdatesModalOpen,
        onboardingModalOpen,
        setOnboardingModalOpen,
        markOnboardingSeen,
        refreshUpdates,
        markUpdatesSeen,
        respondToSurvey,
        dismissSurvey,
        feedbackNotificationsPayload,
        feedbacksVersion,
        bumpFeedbacks,
        refreshFeedbackNotifications,
        markFeedbackNotificationsRead,
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

export function useAppStore() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useAppStore must be used inside AppProvider');
  return ctx;
}
