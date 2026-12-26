import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import {
  LayoutDashboard,
  Settings,
  Search,
  Plus,
  Sun,
  Moon,
  Maximize2,
  Minimize2,
  Filter,
  HelpCircle,
  Smartphone,
  X,
  HardDrive,
  Play,
  Pause,
  ChevronUp,
  ChevronDown,
  ChevronRight,
  BellOff,
  Eye,
  EyeOff,
  LogOut,
  ShieldCheck,
  UserCog,
  Trophy,
  MessageSquarePlus,
  Info,
  CheckCheck,
  Ghost,
  SquarePen,
} from 'lucide-react';
import { api } from '../lib/api';
import type {
  FeedbackNotificationRecord,
  FeedbackStatus,
  MonthlyRecapAvailability,
  Subject,
} from '../shared/types';
import { useAppStore } from '../stores/useAppStore';
import { useNoiseStore } from '../stores/useNoiseStore';
import { UserAvatar } from './UserAvatar';
import { RecapBanner } from './RecapBanner';

const RecapStoriesModal = React.lazy(() =>
  import('./RecapStoriesModal').then((m) => ({ default: m.RecapStoriesModal }))
);
import {
  ALL_APP_ROUTES_META,
  MAX_QUICK_DOCK_ITEMS,
  computePomodoroPhase,
  computeStudyDay,
  formatHMS,
  normalizeDockOrientation,
  normalizeDockScrollMode,
  normalizeQuickDock,
} from '../shared/rules';
import { DOCK_ICON_MAP } from './dockIcons';
import { OfflineIndicator } from './OfflineIndicator';
import { NexoIsland } from './NexoIsland';
import { NoiseTriggerButton } from './NoiseTriggerButton';
import { preloadRoute } from '../lib/routePreloader';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { StudiconDisplay } from './StudiconDisplay';
import { MilestoneBadgeArt } from './MilestoneBadgeArt';

const DayDetailDrawer = React.lazy(() =>
  import('./DayDetailDrawer').then((m) => ({ default: m.DayDetailDrawer }))
);
const GlobalSearchModal = React.lazy(() =>
  import('./GlobalSearchModal').then((m) => ({ default: m.GlobalSearchModal }))
);
const PracticeLogModal = React.lazy(() =>
  import('./PracticeLogModal').then((m) => ({ default: m.PracticeLogModal }))
);
const BackupReminderModal = React.lazy(() =>
  import('./BackupReminderModal').then((m) => ({ default: m.BackupReminderModal }))
);
const UpdatesModal = React.lazy(() =>
  import('./UpdatesModal').then((m) => ({ default: m.UpdatesModal }))
);
const OnboardingGuideModal = React.lazy(() =>
  import('./OnboardingGuideModal').then((m) => ({ default: m.OnboardingGuideModal }))
);
const DockCustomizerModal = React.lazy(() =>
  import('./DockCustomizerModal').then((m) => ({ default: m.DockCustomizerModal }))
);
const PWAInstallModal = React.lazy(() =>
  import('./PWAInstallUI').then((m) => ({ default: m.PWAInstallModal }))
);
const NoiseQuickModal = React.lazy(() =>
  import('./NoiseQuickModal').then((m) => ({ default: m.NoiseQuickModal }))
);
import { StopActionIcon, TactileBackButton } from './MotionPrimitives';
import {
  type DockScrollTracker,
  type PopoverPositionResult,
  IOS_DOCK_HIDE_EXIT,
  IOS_DOCK_HIDE_SPRING,
  IOS_DOCK_MORPH_SPRING,
  IOS_ICON_SPRING,
  IOS_PILL_SPRING,
  IOS_ROUTE_EASE,
  IOS_SHEET_SPRING,
  computePopoverPosition,
  createDockScrollTracker,
  expandDockManually,
  updateDockScrollTracker,
} from './motionConfig';

/** iOS App Library-style 2x2 rounded squares icon (replaces clunky ellipsis). */
function IosAppLibraryIcon({ className = 'w-[18px] h-[18px]' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <rect x="2.25" y="2.25" width="6.5" height="6.5" rx="2.1" fill="currentColor" />
      <rect x="11.25" y="2.25" width="6.5" height="6.5" rx="2.1" fill="currentColor" fillOpacity="0.48" />
      <rect x="2.25" y="11.25" width="6.5" height="6.5" rx="2.1" fill="currentColor" fillOpacity="0.48" />
      <rect x="11.25" y="11.25" width="6.5" height="6.5" rx="2.1" fill="currentColor" fillOpacity="0.78" />
    </svg>
  );
}

interface DockRecentRouteMeta {
  id: string;
  path: string;
  label: string;
  iconKey: string;
}

const EXTRA_RECENT_ROUTES: DockRecentRouteMeta[] = [
  { id: 'ranking', path: '/ranking', label: 'Ranking', iconKey: 'Trophy' },
  { id: 'feedbacks', path: '/feedbacks', label: 'Feedbacks', iconKey: 'MessageSquarePlus' },
  { id: 'admin', path: '/admin', label: 'Admin', iconKey: 'ShieldCheck' },
];

function getRecentDockStorageKey(userId?: number | null): string {
  return `nexo:recent_dock_paths:${userId ?? 'anon'}`;
}

function readRecentDockPaths(userId?: number | null): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(getRecentDockStorageKey(userId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((p): p is string => typeof p === 'string' && p.startsWith('/'));
  } catch {
    return [];
  }
}

function writeRecentDockPaths(userId: number | null | undefined, paths: string[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(getRecentDockStorageKey(userId), JSON.stringify(paths.slice(0, 12)));
  } catch {
    // ignore storage errors
  }
}

export function Layout({ children }: { children: React.ReactNode }) {
  const {
    route,
    navigate,
    canGoBack,
    goBack,
    setTheme,
    isDark,
    settings,
    pomodoroConfig,
    dockCustomizerOpen,
    setDockCustomizerOpen,
    runningTimer,
    elapsedSec,
    continuousElapsedSec,
    startTimer,
    pauseTimer,
    resumeTimer,
    stopTimer,
    focusModeOpen,
    setFocusModeOpen,
    isNativeFullscreen,
    requestNativeFullscreen,
    suppressedNotificationsCount,
    setSearchOpen,
    toasts,
    dismissToast,
    backupStatus,
    milestoneSummary,
    gamificationSummary,
    studyStreak,
    currentUser,
    isGhost,
    exitGhostMode,
    pushToast,
    clientIp,
    clientDevice,
    logout,
    updatesPayload,
    updatesModalOpen,
    setUpdatesModalOpen,
    onboardingModalOpen,
    searchOpen,
    dayDrawerDate,
    feedbackNotificationsPayload,
    markFeedbackNotificationsRead,
  } = useAppStore();
  const { quickModalOpen: noiseQuickModalOpen } = useNoiseStore();
  const { isInstallable: pwaInstallable, isInstalled: pwaInstalled, isIOS: pwaIsIOS, install: pwaInstall } = usePWAInstall();

  const [newMenuOpen, setNewMenuOpen] = useState(false);
  const [newMenuPos, setNewMenuPos] = useState<PopoverPositionResult | null>(null);
  const newBtnRef = useRef<HTMLButtonElement | null>(null);
  const [feedbackMenuOpen, setFeedbackMenuOpen] = useState(false);
  const [feedbackMenuPos, setFeedbackMenuPos] = useState<PopoverPositionResult | null>(null);
  const feedbackBtnRef = useRef<HTMLButtonElement | null>(null);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [accountMenuPos, setAccountMenuPos] = useState<PopoverPositionResult | null>(null);
  const accountBtnRef = useRef<HTMLButtonElement | null>(null);
  const [moreSheetOpen, setMoreSheetOpen] = useState(false);
  const [pwaModalOpen, setPwaModalOpen] = useState(false);
  const [focusPureMode, setFocusPureMode] = useState(false);
  const [focusSubjects, setFocusSubjects] = useState<Subject[]>([]);
  const [recapAvailability, setRecapAvailability] = useState<MonthlyRecapAvailability | null>(null);
  const [openRecapMonth, setOpenRecapMonth] = useState<string | null>(null);

  // Latch flags so heavy global modals download only on first use while preserving exit animations
  const [dockModalMounted, setDockModalMounted] = useState(false);
  const [pwaModalMounted, setPwaModalMounted] = useState(false);
  const [searchModalMounted, setSearchModalMounted] = useState(false);
  const [dayDrawerMounted, setDayDrawerMounted] = useState(false);
  const [onboardingModalMounted, setOnboardingModalMounted] = useState(false);
  const [updatesModalMounted, setUpdatesModalMounted] = useState(false);
  const [practiceModalMounted, setPracticeModalMounted] = useState(false);
  const pendingPracticeEventRef = useRef<{ name: string; detail: unknown } | null>(null);

  React.useEffect(() => {
    if (dockCustomizerOpen) setDockModalMounted(true);
  }, [dockCustomizerOpen]);
  React.useEffect(() => {
    if (pwaModalOpen) setPwaModalMounted(true);
  }, [pwaModalOpen]);
  React.useEffect(() => {
    if (searchOpen) setSearchModalMounted(true);
  }, [searchOpen]);
  React.useEffect(() => {
    if (dayDrawerDate) setDayDrawerMounted(true);
  }, [dayDrawerDate]);
  React.useEffect(() => {
    if (onboardingModalOpen) setOnboardingModalMounted(true);
  }, [onboardingModalOpen]);
  React.useEffect(() => {
    if (updatesModalOpen) setUpdatesModalMounted(true);
  }, [updatesModalOpen]);

  React.useEffect(() => {
    if (practiceModalMounted) {
      if (pendingPracticeEventRef.current) {
        const pending = pendingPracticeEventRef.current;
        pendingPracticeEventRef.current = null;
        window.setTimeout(() => {
          window.dispatchEvent(new CustomEvent(pending.name, { detail: pending.detail }));
        }, 0);
      }
      return;
    }
    const onOpenPractice = (ev: Event) => {
      pendingPracticeEventRef.current = {
        name: ev.type,
        detail: (ev as CustomEvent).detail,
      };
      setPracticeModalMounted(true);
    };
    window.addEventListener('nexo:open-practice-log', onOpenPractice);
    window.addEventListener('enemhub:open-practice-log', onOpenPractice);
    return () => {
      window.removeEventListener('nexo:open-practice-log', onOpenPractice);
      window.removeEventListener('enemhub:open-practice-log', onOpenPractice);
    };
  }, [practiceModalMounted]);

  const loadRecapAvailability = React.useCallback(async () => {
    if (!currentUser) {
      setRecapAvailability(null);
      return;
    }
    try {
      const data = await api.get<MonthlyRecapAvailability>('/recap/available');
      setRecapAvailability(data);
    } catch {
      // Keep UI quiet if recap fetch fails transiently
    }
  }, [currentUser]);

  React.useEffect(() => {
    void loadRecapAvailability();
    const handler = () => {
      void loadRecapAvailability();
    };
    window.addEventListener('nexo:recap-updated', handler);
    return () => window.removeEventListener('nexo:recap-updated', handler);
  }, [loadRecapAvailability]);

  const feedbackUnreadCount = feedbackNotificationsPayload?.unreadCount ?? 0;
  const feedbackUnreadAdminCount = feedbackNotificationsPayload?.unreadAdminCount ?? 0;
  const feedbackUnreadUserCount = feedbackNotificationsPayload?.unreadUserCount ?? 0;
  const feedbackNotifications = feedbackNotificationsPayload?.notifications ?? [];

  const FEEDBACK_STATUS_LABEL_SHORT: Record<FeedbackStatus, string> = {
    novo: 'Novo',
    em_analise: 'Em análise',
    planejado: 'Planejado',
    implementado: 'Implementado',
    arquivado: 'Arquivado',
  };

  const formatFeedbackNotifTime = (ts: number): string => {
    const diffMin = Math.floor((Date.now() - ts) / 60_000);
    if (diffMin < 1) return 'agora';
    if (diffMin < 60) return `${diffMin}m`;
    const diffHours = Math.floor(diffMin / 60);
    if (diffHours < 24) return `${diffHours}h`;
    try {
      return new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit' }).format(new Date(ts));
    } catch {
      return '';
    }
  };

  const describeFeedbackNotification = (n: FeedbackNotificationRecord): { label: string; route: string } => {
    const isAdminInbox = n.event_type === 'new_feedback' || n.event_type === 'user_comment';
    const targetRoute = isAdminInbox
      ? `/admin?tab=feedbacks&feedback=${n.feedback_id}`
      : `/feedbacks?feedback=${n.feedback_id}`;

    if (n.event_type === 'new_feedback') {
      return { label: `Novo feedback · ${n.actor_display_name || 'Usuário'}`, route: targetRoute };
    }
    if (n.event_type === 'user_comment') {
      return { label: `Comentário · ${n.actor_display_name || 'Usuário'}`, route: targetRoute };
    }
    if (n.event_type === 'admin_comment') {
      return { label: 'Resposta do administrador', route: targetRoute };
    }
    const fromLabel = n.from_status ? FEEDBACK_STATUS_LABEL_SHORT[n.from_status] : null;
    const toLabel = FEEDBACK_STATUS_LABEL_SHORT[n.to_status || n.feedback_status];
    return {
      label: fromLabel ? `Status: ${fromLabel} → ${toLabel}` : `Status: ${toLabel}`,
      route: targetRoute,
    };
  };

  React.useEffect(() => {
    if (!focusModeOpen || runningTimer) return;
    api
      .get<Subject[]>('/subjects')
      .then((list) => setFocusSubjects(list))
      .catch(() => {});
  }, [focusModeOpen, runningTimer]);

  const dockItems = useMemo(() => normalizeQuickDock(settings.quickDockItems), [settings.quickDockItems]);
  const dockScrollMode = normalizeDockScrollMode(settings.dockScrollMode);
  const dockOrientation = normalizeDockOrientation(settings.dockOrientation);
  const topBarOrientation = normalizeDockOrientation(settings.topBarOrientation);
  const isVerticalDock = dockOrientation === 'vertical';
  const isVerticalTopBar = topBarOrientation === 'vertical';
  const popoverSide = isVerticalTopBar ? 'left' : 'vertical';

  const recentRouteCatalog = useMemo<DockRecentRouteMeta[]>(() => {
    const base: DockRecentRouteMeta[] = ALL_APP_ROUTES_META.map((m) => ({
      id: m.id,
      path: m.path,
      label: m.label,
      iconKey: m.iconKey,
    }));
    const extras = EXTRA_RECENT_ROUTES.filter((r) => r.path !== '/admin' || currentUser?.role === 'admin');
    return [...base, ...extras];
  }, [currentUser?.role]);

  const [recentPaths, setRecentPaths] = useState<string[]>(() => readRecentDockPaths(currentUser?.id));

  React.useEffect(() => {
    setRecentPaths(readRecentDockPaths(currentUser?.id));
  }, [currentUser?.id]);

  const toggleNewMenu = () => {
    setFeedbackMenuOpen(false);
    setAccountMenuOpen(false);
    setNewMenuOpen((prev) => {
      const next = !prev;
      if (next && newBtnRef.current) {
        setNewMenuPos(
          computePopoverPosition(
            newBtnRef.current.getBoundingClientRect(),
            { width: window.innerWidth, height: window.innerHeight },
            280,
            210,
            'right',
            360,
            popoverSide
          )
        );
      }
      return next;
    });
  };

  React.useEffect(() => {
    const onOpenPwa = () => setPwaModalOpen(true);
    window.addEventListener('enemhub:open-pwa-modal', onOpenPwa);
    return () => window.removeEventListener('enemhub:open-pwa-modal', onOpenPwa);
  }, []);

  React.useEffect(() => {
    if (!newMenuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setNewMenuOpen(false);
      }
    };
    const onReposition = () => {
      if (newBtnRef.current) {
        setNewMenuPos(
          computePopoverPosition(
            newBtnRef.current.getBoundingClientRect(),
            { width: window.innerWidth, height: window.innerHeight },
            280,
            210,
            'right',
            360,
            popoverSide
          )
        );
      }
    };
    onReposition();
    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', onReposition);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onReposition);
    };
  }, [newMenuOpen, popoverSide]);

  const handleFeedbackBarClick = () => {
    if (feedbackUnreadCount === 0 && feedbackNotifications.length === 0) {
      navigate('/feedbacks');
      return;
    }
    setNewMenuOpen(false);
    setAccountMenuOpen(false);
    setFeedbackMenuOpen((prev) => {
      const next = !prev;
      if (next && feedbackBtnRef.current) {
        setFeedbackMenuPos(
          computePopoverPosition(
            feedbackBtnRef.current.getBoundingClientRect(),
            { width: window.innerWidth, height: window.innerHeight },
            340,
            320,
            'right',
            380,
            popoverSide
          )
        );
      }
      return next;
    });
  };

  React.useEffect(() => {
    if (!feedbackMenuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setFeedbackMenuOpen(false);
      }
    };
    const onReposition = () => {
      if (feedbackBtnRef.current) {
        setFeedbackMenuPos(
          computePopoverPosition(
            feedbackBtnRef.current.getBoundingClientRect(),
            { width: window.innerWidth, height: window.innerHeight },
            340,
            320,
            'right',
            380,
            popoverSide
          )
        );
      }
    };
    onReposition();
    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', onReposition);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onReposition);
    };
  }, [feedbackMenuOpen, popoverSide]);

  const toggleAccountMenu = () => {
    setNewMenuOpen(false);
    setFeedbackMenuOpen(false);
    setAccountMenuOpen((prev) => {
      const next = !prev;
      if (next && accountBtnRef.current) {
        setAccountMenuPos(
          computePopoverPosition(
            accountBtnRef.current.getBoundingClientRect(),
            { width: window.innerWidth, height: window.innerHeight },
            280,
            270,
            'right',
            380,
            popoverSide
          )
        );
      }
      return next;
    });
  };

  React.useEffect(() => {
    if (!accountMenuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setAccountMenuOpen(false);
      }
    };
    const onReposition = () => {
      if (accountBtnRef.current) {
        setAccountMenuPos(
          computePopoverPosition(
            accountBtnRef.current.getBoundingClientRect(),
            { width: window.innerWidth, height: window.innerHeight },
            280,
            270,
            'right',
            380,
            popoverSide
          )
        );
      }
    };
    onReposition();
    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', onReposition);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onReposition);
    };
  }, [accountMenuOpen, popoverSide]);

  React.useEffect(() => {
    if (!moreSheetOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setMoreSheetOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [moreSheetOpen]);

  React.useEffect(() => {
    if (!focusModeOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setFocusModeOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [focusModeOpen, setFocusModeOpen]);

  const currentPath = route.split('?')[0];
  const isHomePage = currentPath === '/' || currentPath === '';
  const todayIso = computeStudyDay(Date.now(), Number(settings.rolloverHour ?? 5));
  const todayDayNum = Number(todayIso.slice(8, 10));

  const isActive = (p: string) => (p === '/' ? currentPath === '/' : currentPath.startsWith(p));

  // Track visited modules for the macOS-style Recent section in the Dock
  React.useEffect(() => {
    if (!currentPath || currentPath === '/' || currentPath.startsWith('/auth')) return;
    const matched = recentRouteCatalog.find((m) => m.path !== '/' && currentPath.startsWith(m.path));
    if (!matched) return;
    setRecentPaths((prev) => {
      if (prev[0] === matched.path) return prev;
      const next = [matched.path, ...prev.filter((p) => p !== matched.path)].slice(0, 12);
      writeRecentDockPaths(currentUser?.id, next);
      return next;
    });
  }, [currentPath, recentRouteCatalog, currentUser?.id]);

  const pinnedPathSet = useMemo(() => new Set(dockItems.map((d) => d.path)), [dockItems]);

  const recentNonPinnedCandidates = useMemo<DockRecentRouteMeta[]>(() => {
    const out: DockRecentRouteMeta[] = [];
    for (const p of recentPaths) {
      if (pinnedPathSet.has(p)) continue;
      const meta = recentRouteCatalog.find((m) => m.path === p);
      if (!meta) continue;
      if (!out.some((x) => x.path === meta.path)) {
        out.push(meta);
      }
      if (out.length >= 2) break;
    }
    return out;
  }, [recentPaths, pinnedPathSet, recentRouteCatalog]);

  const dockForceExpanded =
    dockCustomizerOpen || moreSheetOpen || focusModeOpen || newMenuOpen || accountMenuOpen || feedbackMenuOpen;

  const [dockTracker, setDockTracker] = useState<DockScrollTracker>(() =>
    createDockScrollTracker(typeof window !== 'undefined' ? window.scrollY : 0)
  );

  // Reset dock smoothly on route switch or mode/orientation switch
  React.useEffect(() => {
    const y = typeof window !== 'undefined' ? window.scrollY : 0;
    setDockTracker(createDockScrollTracker(y));
  }, [currentPath, dockScrollMode, dockOrientation, topBarOrientation]);

  // Force expanded immediately if a sheet/modal opens
  React.useEffect(() => {
    if (dockForceExpanded) {
      const y = typeof window !== 'undefined' ? window.scrollY : 0;
      setDockTracker((prev) => updateDockScrollTracker(prev, y, dockScrollMode, true));
    }
  }, [dockForceExpanded, dockScrollMode]);

  // Passive requestAnimationFrame-throttled scroll listener for iOS-smooth dock behavior
  React.useEffect(() => {
    if (dockScrollMode === 'static') return;
    let rafId = 0;
    const onScroll = () => {
      if (rafId) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        const y = window.scrollY || document.documentElement.scrollTop || 0;
        setDockTracker((prev) => updateDockScrollTracker(prev, y, dockScrollMode, dockForceExpanded));
      });
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [dockScrollMode, dockForceExpanded]);

  const handleExpandCompactDock = () => {
    const y = typeof window !== 'undefined' ? window.scrollY || 0 : 0;
    setDockTracker((prev) => expandDockManually(prev, y));
  };

  const activeDockMeta = useMemo(() => {
    const matchedDock = dockItems.find((d) => (d.path === '/' ? currentPath === '/' : currentPath.startsWith(d.path)));
    if (matchedDock) return matchedDock;
    const matchedRoute = ALL_APP_ROUTES_META.find((m) =>
      m.path === '/' ? currentPath === '/' : currentPath.startsWith(m.path)
    );
    return matchedRoute ?? dockItems[0] ?? ALL_APP_ROUTES_META[0];
  }, [dockItems, currentPath]);

  const isCompactDock = dockTracker.visualState === 'compact';
  const isHiddenDock = dockTracker.visualState === 'hidden';

  const [isSmViewport, setIsSmViewport] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 640 : true
  );
  const [viewportSize, setViewportSize] = useState<{ w: number; h: number }>(() => ({
    w: typeof window !== 'undefined' ? window.innerWidth : 1280,
    h: typeof window !== 'undefined' ? window.innerHeight : 800,
  }));

  const topExpandedInnerRef = useRef<HTMLDivElement | null>(null);
  const topCompactMirrorRef = useRef<HTMLDivElement | null>(null);
  const bottomScrollRowRef = useRef<HTMLDivElement | null>(null);
  const bottomItemsContentRef = useRef<HTMLDivElement | null>(null);
  const bottomRightControlsRef = useRef<HTMLDivElement | null>(null);
  const bottomCompactMirrorRef = useRef<HTMLDivElement | null>(null);

  const [topDims, setTopDims] = useState<{ expandedW: number; compactW: number; expandedH: number; compactH: number }>({
    expandedW: 0,
    compactW: 0,
    expandedH: 0,
    compactH: 0,
  });
  const [bottomDims, setBottomDims] = useState<{ expandedW: number; compactW: number; expandedH: number; compactH: number }>({
    expandedW: 0,
    compactW: 0,
    expandedH: 0,
    compactH: 0,
  });

  useLayoutEffect(() => {
    if (typeof window === 'undefined') return;

    const measure = () => {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const sm = vw >= 640;
      setIsSmViewport(sm);
      setViewportSize((prev) => (prev.w === vw && prev.h === vh ? prev : { w: vw, h: vh }));

      const nextTopCompact = topCompactMirrorRef.current?.offsetWidth ?? 0;
      const nextTopExpandedRaw = topExpandedInnerRef.current
        ? topExpandedInnerRef.current.offsetWidth + 2
        : 0;
      const nextTopExpanded = nextTopExpandedRaw > 0 ? Math.min(nextTopExpandedRaw, vw - (sm ? 64 : 32)) : 0;
      const nextTopExpandedHRaw = topExpandedInnerRef.current ? topExpandedInnerRef.current.offsetHeight + 2 : 0;
      const nextTopExpandedH = nextTopExpandedHRaw > 0 ? Math.min(nextTopExpandedHRaw, vh - 28) : 0;
      const nextTopCompactH = sm ? 72 : 64;

      if (nextTopCompact > 0 || nextTopExpanded > 0 || nextTopExpandedH > 0) {
        setTopDims((prev) => {
          const compactW = isVerticalTopBar ? (sm ? 48 : 44) : nextTopCompact || prev.compactW;
          const expandedW = isVerticalTopBar ? (sm ? 48 : 44) : nextTopExpanded || prev.expandedW;
          const compactH = isVerticalTopBar ? nextTopCompactH : sm ? 40 : 36;
          const expandedH = isVerticalTopBar ? nextTopExpandedH || prev.expandedH : sm ? 44 : 40;
          if (
            prev.compactW === compactW &&
            prev.expandedW === expandedW &&
            prev.compactH === compactH &&
            prev.expandedH === expandedH
          ) {
            return prev;
          }
          return { compactW, expandedW, compactH, expandedH };
        });
      }

      const nextBottomCompact = bottomCompactMirrorRef.current?.offsetWidth ?? 0;
      const itemsW = bottomItemsContentRef.current?.offsetWidth ?? 0;
      const rightW = bottomRightControlsRef.current?.offsetWidth ?? 0;
      const itemsH = bottomItemsContentRef.current?.offsetHeight ?? 0;
      const rightH = bottomRightControlsRef.current?.offsetHeight ?? 0;
      // Generous concentric padding + gap + hairline border buffer so hovered active pills never clip
      const chromePad = sm ? 38 : 30;
      const nextBottomExpandedRaw = itemsW > 0 ? itemsW + rightW + chromePad : 0;
      const maxNavW = Math.max(200, vw - (sm ? 104 : 74));
      const nextBottomExpanded = nextBottomExpandedRaw > 0 ? Math.min(nextBottomExpandedRaw, maxNavW) : 0;

      const vChromePad = sm ? 32 : 24;
      const nextBottomExpandedHRaw = itemsH > 0 ? itemsH + rightH + vChromePad : 0;
      const maxNavH = Math.max(180, vh - (sm ? 112 : 92));
      const nextBottomExpandedH = nextBottomExpandedHRaw > 0 ? Math.min(nextBottomExpandedHRaw, maxNavH) : 0;

      if (nextBottomCompact > 0 || nextBottomExpanded > 0 || nextBottomExpandedH > 0) {
        setBottomDims((prev) => {
          const compactW = isVerticalDock ? (sm ? 52 : 46) : nextBottomCompact || prev.compactW;
          const expandedW = isVerticalDock ? (sm ? 76 : 66) : nextBottomExpanded || prev.expandedW;
          const compactH = isVerticalDock ? (sm ? 80 : 72) : sm ? 48 : 44;
          const expandedH = isVerticalDock ? nextBottomExpandedH || prev.expandedH : sm ? 64 : 58;
          if (
            prev.compactW === compactW &&
            prev.expandedW === expandedW &&
            prev.compactH === compactH &&
            prev.expandedH === expandedH
          ) {
            return prev;
          }
          return { compactW, expandedW, compactH, expandedH };
        });
      }
    };

    measure();

    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    if (ro) {
      if (topExpandedInnerRef.current) ro.observe(topExpandedInnerRef.current);
      if (topCompactMirrorRef.current) ro.observe(topCompactMirrorRef.current);
      if (bottomItemsContentRef.current) ro.observe(bottomItemsContentRef.current);
      if (bottomRightControlsRef.current) ro.observe(bottomRightControlsRef.current);
      if (bottomCompactMirrorRef.current) ro.observe(bottomCompactMirrorRef.current);
    }

    window.addEventListener('resize', measure);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [
    isCompactDock,
    isVerticalDock,
    isVerticalTopBar,
    canGoBack,
    dockItems,
    activeDockMeta.label,
    isHomePage,
    isGhost,
    recentPaths,
    currentUser?.display_name,
    currentUser?.role,
    currentUser?.avatar_color,
    currentUser?.avatar_url,
  ]);

  const backupDotColor =
    backupStatus?.level === 'overdue'
      ? 'bg-[var(--semantic-error)]'
      : backupStatus?.level === 'warning'
        ? 'bg-[var(--semantic-warning)]'
        : 'bg-[var(--semantic-success)]';

  const backupStatusText =
    backupStatus?.level === 'overdue' ? 'Atrasado' : backupStatus?.level === 'warning' ? 'Pendente' : 'Em dia';

  const pomState =
    runningTimer?.mode === 'pomodoro' ? computePomodoroPhase(elapsedSec, pomodoroConfig) : null;

  const renderContextButton = () => {
    if (currentPath.startsWith('/todo')) {
      return (
        <motion.button
          type="button"
          whileHover={{ scale: 1.06 }}
          whileTap={{ scale: 0.9 }}
          transition={IOS_ICON_SPRING}
          onClick={() => navigate('/todo?view=dia')}
          aria-label="Alternar para visão Dia"
          className="w-12 h-12 sm:w-14 sm:h-14 rounded-full liquid-dock flex flex-col items-center justify-center text-[11px] font-semibold shrink-0"
        >
          Dia
        </motion.button>
      );
    }
    if (currentPath.startsWith('/calendario')) {
      return (
        <motion.button
          type="button"
          whileHover={{ scale: 1.06 }}
          whileTap={{ scale: 0.9 }}
          transition={IOS_ICON_SPRING}
          onClick={() => window.dispatchEvent(new CustomEvent('enemhub:toggle-cal-filter'))}
          aria-label="Filtros do calendário"
          className="w-12 h-12 sm:w-14 sm:h-14 rounded-full liquid-dock flex items-center justify-center shrink-0"
        >
          <Filter className="w-5 h-5" />
        </motion.button>
      );
    }
    if (currentPath.startsWith('/redacoes')) {
      return (
        <motion.button
          type="button"
          whileHover={{ scale: 1.07, rotate: 90 }}
          whileTap={{ scale: 0.9 }}
          transition={IOS_ICON_SPRING}
          onClick={() => window.dispatchEvent(new CustomEvent('enemhub:new-essay'))}
          aria-label="Nova redação"
          className="w-12 h-12 sm:w-14 sm:h-14 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] shadow-lg flex items-center justify-center shrink-0"
        >
          <Plus className="w-5 h-5 sm:w-6 sm:h-6" />
        </motion.button>
      );
    }
    if (currentPath.startsWith('/simulados')) {
      return (
        <motion.button
          type="button"
          whileHover={{ scale: 1.07, rotate: 90 }}
          whileTap={{ scale: 0.9 }}
          transition={IOS_ICON_SPRING}
          onClick={() => window.dispatchEvent(new CustomEvent('enemhub:new-exam'))}
          aria-label="Novo simulado"
          className="w-12 h-12 sm:w-14 sm:h-14 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] shadow-lg flex items-center justify-center shrink-0"
        >
          <Plus className="w-5 h-5 sm:w-6 sm:h-6" />
        </motion.button>
      );
    }
    if (currentPath.startsWith('/leituras')) {
      return (
        <motion.button
          type="button"
          whileHover={{ scale: 1.07, rotate: 90 }}
          whileTap={{ scale: 0.9 }}
          transition={IOS_ICON_SPRING}
          onClick={() => window.dispatchEvent(new CustomEvent('enemhub:new-book'))}
          aria-label="Novo livro"
          className="w-12 h-12 sm:w-14 sm:h-14 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] shadow-lg flex items-center justify-center shrink-0"
        >
          <Plus className="w-5 h-5 sm:w-6 sm:h-6" />
        </motion.button>
      );
    }
    if (currentPath.startsWith('/repertorios')) {
      return (
        <motion.button
          type="button"
          whileHover={{ scale: 1.07, rotate: 90 }}
          whileTap={{ scale: 0.9 }}
          transition={IOS_ICON_SPRING}
          onClick={() => window.dispatchEvent(new CustomEvent('enemhub:new-repertoire'))}
          aria-label="Novo repertório"
          className="w-12 h-12 sm:w-14 sm:h-14 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] shadow-lg flex items-center justify-center shrink-0"
        >
          <Plus className="w-5 h-5 sm:w-6 sm:h-6" />
        </motion.button>
      );
    }
    if (currentPath.startsWith('/cronograma')) {
      return (
        <motion.button
          type="button"
          whileHover={{ scale: 1.07, rotate: 90 }}
          whileTap={{ scale: 0.9 }}
          transition={IOS_ICON_SPRING}
          onClick={() => window.dispatchEvent(new CustomEvent('enemhub:new-schedule-block'))}
          aria-label="Novo bloco no cronograma"
          className="w-12 h-12 sm:w-14 sm:h-14 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] shadow-lg flex items-center justify-center shrink-0"
        >
          <Plus className="w-5 h-5 sm:w-6 sm:h-6" />
        </motion.button>
      );
    }
    if (isHomePage) {
      return null;
    }
    return (
      <motion.button
        type="button"
        whileHover={{ scale: 1.06 }}
        whileTap={{ scale: 0.9 }}
        transition={IOS_ICON_SPRING}
        onClick={() => setSearchOpen(true)}
        aria-label="Busca rápida"
        className="w-12 h-12 sm:w-14 sm:h-14 rounded-full liquid-dock flex items-center justify-center shrink-0"
      >
        <HelpCircle className="w-5 h-5" />
      </motion.button>
    );
  };

  const contextButton = renderContextButton();
  const hasContextButton = contextButton !== null;

  const dockCount = dockItems.length;

  // Smart macOS-style space budgeting for Recent non-pinned dock apps (max 2).
  // Respects user screen size, dock orientation, pinned item count, and optional context button.
  const recentDockItems = useMemo<DockRecentRouteMeta[]>(() => {
    if (recentNonPinnedCandidates.length === 0) return [];
    const contextReserve = hasContextButton ? (isSmViewport ? 72 : 60) : 0;
    const rightControlsReserve = isVerticalDock ? (isSmViewport ? 116 : 96) : (isSmViewport ? 148 : 96);
    const outerMarginsReserve = isVerticalDock ? (isSmViewport ? 120 : 96) : (isSmViewport ? 110 : 78);

    if (isVerticalDock) {
      const slotH = isSmViewport ? 56 : 50;
      const availableH = viewportSize.h - outerMarginsReserve - contextReserve - rightControlsReserve;
      const maxSlots = Math.floor(availableH / slotH);
      const freeSlots = Math.max(0, maxSlots - dockCount);
      return recentNonPinnedCandidates.slice(0, Math.min(2, freeSlots));
    }

    const estPinnedSlotW = viewportSize.w >= 1024 ? 104 : isSmViewport ? 66 : 58;
    const recentSlotW = viewportSize.w >= 1024 ? 106 : isSmViewport ? 64 : 56;
    const dividerW = 18;
    const availableW = viewportSize.w - outerMarginsReserve - contextReserve - rightControlsReserve;
    const remainingW = availableW - dockCount * estPinnedSlotW - dividerW;
    if (remainingW >= recentSlotW * 2) return recentNonPinnedCandidates.slice(0, 2);
    if (remainingW >= recentSlotW) return recentNonPinnedCandidates.slice(0, 1);
    return [];
  }, [recentNonPinnedCandidates, hasContextButton, isSmViewport, isVerticalDock, viewportSize.w, viewportSize.h, dockCount]);

  const totalDockItemsCount = dockCount + recentDockItems.length;
  const dockTabPaddingClass =
    totalDockItemsCount <= 1
      ? 'px-4 sm:px-6 py-1.5 sm:py-2'
      : totalDockItemsCount <= 3
        ? 'px-3 sm:px-4 py-1.5 sm:py-2'
        : totalDockItemsCount <= 6
          ? 'px-2.5 sm:px-3.5 py-1.5 sm:py-2'
          : totalDockItemsCount <= 10
            ? 'px-2 sm:px-2.5 py-1.5 sm:py-2'
            : 'px-1.5 sm:px-2 py-1.5 sm:py-2';

  const resolveDockIcon = (iconKey: string): React.ComponentType<{ className?: string }> => {
    if (iconKey === 'Trophy') return Trophy;
    if (iconKey === 'MessageSquarePlus') return MessageSquarePlus;
    if (iconKey === 'ShieldCheck') return ShieldCheck;
    return DOCK_ICON_MAP[iconKey] ?? LayoutDashboard;
  };

  return (
    <div className="min-h-screen text-[var(--text-primary)] flex flex-col">
      {/* Main Content Area (hidden while Focus Mode is active so all other system UI is concealed) */}
      <div
        aria-hidden={focusModeOpen}
        className={focusModeOpen ? 'hidden' : 'flex-1 min-w-0 flex flex-col overflow-x-clip'}
      >
        {/* Hidden non-interactive layout sizers so compact <-> expanded pill morphing knows exact widths */}
        <div
          ref={topCompactMirrorRef}
          aria-hidden="true"
          className="fixed -left-[9999px] top-0 pointer-events-none invisible h-9 sm:h-10 px-3.5 border border-transparent inline-flex items-center gap-2 whitespace-nowrap"
        >
          <span className="w-6 h-6 shrink-0" />
          <span className="text-[11px] sm:text-xs font-semibold">Atalhos</span>
          <span className="w-3.5 h-3.5 shrink-0" />
        </div>
        <div
          ref={bottomCompactMirrorRef}
          aria-hidden="true"
          className="fixed -left-[9999px] top-0 pointer-events-none invisible h-11 sm:h-12 px-4 sm:px-5 border border-transparent inline-flex items-center gap-2.5 whitespace-nowrap"
        >
          <span className="w-7 h-7 shrink-0" />
          <span className="text-xs sm:text-[13px] font-semibold">{activeDockMeta.label}</span>
          <span className="w-3.5 h-3.5 shrink-0" />
        </div>

        {/* Floating Compact Liquid Glass Top Pill (Horizontal Top-Right or Vertical Right-Edge Rail) */}
        <motion.header
          key={topBarOrientation}
          data-topbar-orientation={topBarOrientation}
          data-topbar-scroll-mode={dockScrollMode}
          data-topbar-visual-state={dockTracker.visualState}
          initial={false}
          animate={
            isHiddenDock
              ? isVerticalTopBar
                ? { x: 96, y: 0, scale: 0.94 }
                : { x: 0, y: -88, scale: 0.94 }
              : { x: 0, y: 0, scale: 1 }
          }
          transition={isHiddenDock ? IOS_DOCK_HIDE_EXIT : IOS_DOCK_HIDE_SPRING}
          style={{ transformOrigin: 'top right' }}
          className={`no-print fixed top-3 z-40 pointer-events-none ${
            isVerticalTopBar ? 'right-2.5 sm:right-4 flex justify-end' : 'inset-x-0'
          } ${isHiddenDock ? 'select-none' : ''}`}
        >
          <div
            className={
              isVerticalTopBar
                ? 'flex flex-col items-end gap-2'
                : 'w-full max-w-[1320px] mx-auto px-4 lg:px-8 flex items-center justify-end gap-2.5'
            }
          >
            {!isVerticalTopBar && (
              <NexoIsland
                embeddedInTopBar
                hasHorizontalTopBar
                isVerticalDock={isVerticalDock}
                dockVisualState={dockTracker.visualState}
              />
            )}
            <motion.div
              initial={false}
              animate={{
                ...(topDims.expandedW > 0 && topDims.compactW > 0
                  ? { width: isCompactDock ? topDims.compactW : topDims.expandedW }
                  : {}),
                ...(topDims.expandedH > 0 && topDims.compactH > 0
                  ? { height: isCompactDock ? topDims.compactH : topDims.expandedH }
                  : { height: isCompactDock ? (isSmViewport ? 40 : 36) : isSmViewport ? 44 : 40 }),
              }}
              transition={IOS_DOCK_MORPH_SPRING}
              className={`rounded-full liquid-dock shadow-lg relative overflow-hidden ${
                isVerticalTopBar
                  ? 'flex flex-col items-center justify-center max-h-[calc(100vh-28px)]'
                  : 'inline-flex items-center justify-end max-w-full'
              } ${isHiddenDock ? 'pointer-events-none' : 'pointer-events-auto'}`}
            >
              <AnimatePresence mode="sync" initial={false}>
                {isCompactDock ? (
                  <motion.button
                    key="topbar-compact-inner"
                    type="button"
                    data-topbar-compact-pill="true"
                    aria-label="Expandir barra superior"
                    initial={{ opacity: 0, scale: 0.9, y: isVerticalTopBar ? 0 : -6 }}
                    animate={{ opacity: 1, scale: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.9, y: isVerticalTopBar ? 0 : -6 }}
                    whileHover={{ scale: 1.03 }}
                    whileTap={{ scale: 0.94 }}
                    transition={IOS_DOCK_MORPH_SPRING}
                    onClick={handleExpandCompactDock}
                    className={`group absolute inset-0 w-full h-full flex items-center justify-center cursor-pointer whitespace-nowrap ${
                      isVerticalTopBar ? 'flex-col gap-1.5 py-2' : 'px-3.5 gap-2'
                    }`}
                  >
                    <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] shrink-0">
                      <Search className="w-3.5 h-3.5" />
                    </span>
                    {!isVerticalTopBar && (
                      <span className="text-[11px] sm:text-xs font-semibold text-[var(--text-primary)] whitespace-nowrap">
                        Atalhos
                      </span>
                    )}
                    <ChevronDown className="w-3.5 h-3.5 text-[var(--text-tertiary)] group-hover:text-[var(--accent)] group-hover:translate-y-0.5 transition-all shrink-0" />
                  </motion.button>
                ) : (
                  <motion.div
                    key="topbar-expanded-inner"
                    ref={topExpandedInnerRef}
                    initial={{ opacity: 0, scale: 0.96, y: isVerticalTopBar ? 0 : 4 }}
                    animate={{ opacity: 1, scale: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.96, y: isVerticalTopBar ? 0 : 4 }}
                    transition={IOS_DOCK_MORPH_SPRING}
                    className={
                      isVerticalTopBar
                        ? 'w-full py-1.5 px-1 flex flex-col items-center gap-1 shrink-0 max-h-[calc(100vh-28px)] overflow-y-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden'
                        : 'h-full px-1.5 sm:px-2 inline-flex items-center gap-0.5 sm:gap-1 whitespace-nowrap shrink-0'
                    }
                  >
                    <AnimatePresence initial={false}>
                      {canGoBack && (
                        <motion.div
                          key="topbar-back"
                          initial={{ opacity: 0, scale: 0.85 }}
                          animate={{ opacity: 1, scale: 1 }}
                          exit={{ opacity: 0, scale: 0.85 }}
                          transition={IOS_ICON_SPRING}
                          className={`overflow-hidden shrink-0 flex items-center ${
                            isVerticalTopBar ? 'flex-col' : ''
                          }`}
                        >
                          <TactileBackButton
                            onClick={goBack}
                            ariaLabel="Voltar para tela anterior"
                            variant="chevron"
                            className="p-1.5 rounded-full text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-2)]/70"
                          />
                          <span
                            className={
                              isVerticalTopBar
                                ? 'w-5 h-px bg-[var(--border-hairline)]/60 my-0.5 shrink-0'
                                : 'h-4 w-px bg-[var(--border-hairline)]/60 mx-0.5 shrink-0'
                            }
                          />
                        </motion.div>
                      )}
                    </AnimatePresence>

                {!isHomePage && (
                  <motion.button
                    type="button"
                    whileHover={{ scale: 1.05 }}
                    whileTap={{ scale: 0.92 }}
                    transition={IOS_ICON_SPRING}
                    onClick={() => setSearchOpen(true)}
                    aria-label="Buscar (Ctrl+K)"
                    title="Buscar (Ctrl+K)"
                    className={`group flex items-center justify-center rounded-full text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-2)]/60 transition-colors whitespace-nowrap shrink-0 ${
                      isVerticalTopBar ? 'p-1.5 sm:p-2' : 'gap-1.5 p-1.5 sm:px-2.5 sm:py-1'
                    }`}
                  >
                    <Search className="w-3.5 h-3.5 sm:w-4 sm:h-4 transition-transform duration-200 group-hover:scale-110 group-hover:-rotate-6" />
                    {!isVerticalTopBar && (
                      <kbd className="hidden md:inline text-[10px] px-1.5 py-0.5 rounded-full bg-[var(--surface-2)]/70 font-mono text-[var(--text-tertiary)]">
                        Ctrl+K
                      </kbd>
                    )}
                  </motion.button>
                )}

                <motion.button
                  type="button"
                  aria-label="Alternar tema"
                  title={isDark ? 'Modo claro' : 'Modo escuro'}
                  whileHover={{ scale: 1.08 }}
                  whileTap={{ scale: 0.88 }}
                  transition={IOS_ICON_SPRING}
                  onClick={() => setTheme(isDark ? 'light' : 'dark')}
                  className="p-1.5 sm:p-2 w-8 h-8 sm:w-9 sm:h-9 flex items-center justify-center rounded-full text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-2)]/60 transition-colors overflow-hidden shrink-0"
                >
                  <AnimatePresence mode="wait" initial={false}>
                    {isDark ? (
                      <motion.span
                        key="sun"
                        initial={{ rotate: -65, scale: 0.5, opacity: 0 }}
                        animate={{ rotate: 0, scale: 1, opacity: 1 }}
                        exit={{ rotate: 65, scale: 0.5, opacity: 0 }}
                        transition={IOS_ICON_SPRING}
                        className="inline-flex items-center justify-center"
                      >
                        <Sun className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                      </motion.span>
                    ) : (
                      <motion.span
                        key="moon"
                        initial={{ rotate: 65, scale: 0.5, opacity: 0 }}
                        animate={{ rotate: 0, scale: 1, opacity: 1 }}
                        exit={{ rotate: -65, scale: 0.5, opacity: 0 }}
                        transition={IOS_ICON_SPRING}
                        className="inline-flex items-center justify-center"
                      >
                        <Moon className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                      </motion.span>
                    )}
                  </AnimatePresence>
                </motion.button>

                <div className="relative shrink-0">
                  <motion.button
                    ref={feedbackBtnRef}
                    type="button"
                    aria-label="Feedbacks e sugestões"
                    aria-expanded={feedbackMenuOpen}
                    aria-haspopup={feedbackNotifications.length > 0 ? 'menu' : undefined}
                    title={
                      feedbackUnreadCount > 0
                        ? `Feedbacks (${feedbackUnreadCount} notificaç${feedbackUnreadCount > 1 ? 'ões' : 'ão'})`
                        : 'Feedbacks e sugestões'
                    }
                    whileHover={{ scale: 1.08 }}
                    whileTap={{ scale: 0.9 }}
                    transition={IOS_ICON_SPRING}
                    onClick={handleFeedbackBarClick}
                    className={`relative flex p-1.5 sm:p-2 rounded-full transition-colors shrink-0 ${
                      isActive('/feedbacks') || feedbackMenuOpen
                        ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-2)]/60'
                    }`}
                  >
                    <MessageSquarePlus className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                    {feedbackUnreadCount > 0 && (
                      <span
                        aria-label={`${feedbackUnreadCount} não lidas`}
                        className="absolute -top-0.5 -right-0.5 min-w-[15px] h-[15px] px-1 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] ring-2 ring-[var(--surface-1)] text-[9.5px] leading-none font-mono-tabular font-bold flex items-center justify-center"
                      >
                        {feedbackUnreadCount > 9 ? '9+' : feedbackUnreadCount}
                      </span>
                    )}
                  </motion.button>

                  {typeof document !== 'undefined' &&
                    createPortal(
                      <AnimatePresence>
                        {feedbackMenuOpen && feedbackMenuPos && (
                          <div
                            key="feedback-menu-dismiss"
                            className="fixed inset-0 z-[89]"
                            onClick={() => setFeedbackMenuOpen(false)}
                          />
                        )}
                        {feedbackMenuOpen && feedbackMenuPos && (
                          <motion.div
                            key="feedback-menu-popover"
                            role="menu"
                            aria-label="Notificações de feedbacks"
                            initial={{ opacity: 0, scale: 0.93, y: -6 }}
                            animate={{ opacity: 1, scale: 1, y: 0 }}
                            exit={{ opacity: 0, scale: 0.95, y: -4 }}
                            transition={IOS_SHEET_SPRING}
                            style={{
                              position: 'fixed',
                              ...(feedbackMenuPos.top !== undefined ? { top: feedbackMenuPos.top } : {}),
                              ...(feedbackMenuPos.bottom !== undefined ? { bottom: feedbackMenuPos.bottom } : {}),
                              left: feedbackMenuPos.left,
                              width: feedbackMenuPos.minWidth,
                              maxHeight: feedbackMenuPos.maxHeight,
                              transformOrigin: 'top right',
                              zIndex: 90,
                            }}
                            className="rounded-2xl liquid-popover p-2.5 space-y-2 overflow-y-auto"
                          >
                            <div className="flex items-center justify-between gap-2 px-1.5 pt-0.5 pb-1.5 border-b border-[var(--border-hairline)]/60">
                              <div className="min-w-0">
                                <div className="text-xs font-bold truncate">Barra de feedbacks</div>
                                <div className="text-[10.5px] text-[var(--text-tertiary)] font-mono-tabular">
                                  {feedbackUnreadCount > 0
                                    ? `${feedbackUnreadCount} não lida${feedbackUnreadCount > 1 ? 's' : ''}`
                                    : 'Tudo lido'}
                                </div>
                              </div>
                              {feedbackUnreadCount > 0 && (
                                <button
                                  type="button"
                                  onClick={() => void markFeedbackNotificationsRead({ all: true })}
                                  className="px-2 py-1 rounded-full text-[10.5px] font-semibold text-[var(--accent)] hover:bg-[var(--accent-soft)] transition-colors inline-flex items-center gap-1 shrink-0"
                                >
                                  <CheckCheck className="w-3 h-3" />
                                  <span>Marcar lidas</span>
                                </button>
                              )}
                            </div>

                            {feedbackNotifications.length === 0 ? (
                              <div className="px-2 py-4 text-center text-[11px] text-[var(--text-tertiary)]">
                                Nenhuma notificação recente.
                              </div>
                            ) : (
                              <div className="space-y-1 max-h-64 overflow-y-auto pr-0.5">
                                {feedbackNotifications.slice(0, 8).map((n) => {
                                  const meta = describeFeedbackNotification(n);
                                  const isUnread = n.read_at === null;
                                  return (
                                    <button
                                      key={n.id}
                                      type="button"
                                      role="menuitem"
                                      onClick={() => {
                                        setFeedbackMenuOpen(false);
                                        if (isUnread) {
                                          void markFeedbackNotificationsRead({ notificationIds: [n.id] });
                                        }
                                        navigate(meta.route);
                                      }}
                                      className={`w-full text-left px-2.5 py-2 rounded-xl transition-colors flex items-start gap-2 ${
                                        isUnread
                                          ? 'bg-[var(--accent-soft)]/55 hover:bg-[var(--accent-soft)]'
                                          : 'hover:bg-[var(--surface-2)]/70'
                                      }`}
                                    >
                                      <span
                                        className={`mt-1.5 w-1.5 h-1.5 rounded-full shrink-0 ${
                                          isUnread ? 'bg-[var(--accent)]' : 'bg-transparent'
                                        }`}
                                      />
                                      <div className="min-w-0 flex-1 space-y-0.5">
                                        <div className="flex items-center justify-between gap-2 text-[10.5px]">
                                          <span
                                            className={`truncate font-semibold ${
                                              isUnread ? 'text-[var(--accent)]' : 'text-[var(--text-secondary)]'
                                            }`}
                                          >
                                            {meta.label}
                                          </span>
                                          <span className="font-mono-tabular text-[var(--text-tertiary)] shrink-0">
                                            {formatFeedbackNotifTime(n.created_at)}
                                          </span>
                                        </div>
                                        <div className="text-xs font-medium text-[var(--text-primary)] truncate">
                                          {n.feedback_title}
                                        </div>
                                        {n.preview_text && n.event_type !== 'status_changed' && n.event_type !== 'new_feedback' && (
                                          <div className="text-[11px] text-[var(--text-secondary)] line-clamp-1">
                                            “{n.preview_text}”
                                          </div>
                                        )}
                                      </div>
                                    </button>
                                  );
                                })}
                              </div>
                            )}

                            <div className="pt-1.5 border-t border-[var(--border-hairline)]/60 flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  setFeedbackMenuOpen(false);
                                  navigate('/feedbacks');
                                }}
                                className="flex-1 px-2.5 py-1.5 rounded-xl bg-[var(--surface-2)]/80 hover:bg-[var(--surface-2)] text-[11px] font-semibold flex items-center justify-center gap-1.5 transition-colors"
                              >
                                <span>Meus feedbacks</span>
                                {feedbackUnreadUserCount > 0 && (
                                  <span className="px-1.5 py-0.2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-[10px] font-mono-tabular">
                                    {feedbackUnreadUserCount}
                                  </span>
                                )}
                              </button>
                              {currentUser?.role === 'admin' && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setFeedbackMenuOpen(false);
                                    navigate('/admin?tab=feedbacks');
                                  }}
                                  className="flex-1 px-2.5 py-1.5 rounded-xl bg-[var(--accent-soft)] hover:opacity-90 text-[11px] font-semibold text-[var(--accent)] flex items-center justify-center gap-1.5 transition-opacity"
                                >
                                  <span>Caixa Admin</span>
                                  {feedbackUnreadAdminCount > 0 && (
                                    <span className="px-1.5 py-0.2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-[10px] font-mono-tabular">
                                      {feedbackUnreadAdminCount}
                                    </span>
                                  )}
                                </button>
                              )}
                            </div>
                          </motion.div>
                        )}
                      </AnimatePresence>,
                      document.body
                    )}
                </div>

                {currentUser && isGhost && (
                  <button
                    type="button"
                    onClick={() => {
                      void exitGhostMode()
                        .then(() => {
                          navigate('/admin');
                          pushToast({ message: 'Retornou ao perfil administrador.', tone: 'info' });
                        })
                        .catch(() => {
                          pushToast({ message: 'Não foi possível sair do modo fantasma.', tone: 'error' });
                        });
                    }}
                    title="Você está visualizando este perfil como fantasma. Clique para voltar ao Admin."
                    className={`rounded-full bg-[var(--accent-soft)] text-[var(--accent)] border border-[var(--accent)]/30 hover:opacity-90 text-[11px] font-semibold inline-flex items-center justify-center whitespace-nowrap shrink-0 transition-opacity ${
                      isVerticalTopBar ? 'w-8 h-8' : 'px-2 sm:px-2.5 py-1 gap-1'
                    }`}
                  >
                    <Ghost className="w-3.5 h-3.5 shrink-0" />
                    {!isVerticalTopBar && (
                      <>
                        <span className="hidden md:inline">Fantasma · Voltar</span>
                        <span className="md:hidden">Admin</span>
                      </>
                    )}
                  </button>
                )}

                {currentUser && (
                  <div className="relative shrink-0">
                    <motion.button
                      ref={accountBtnRef}
                      type="button"
                      whileHover={{ scale: 1.04 }}
                      whileTap={{ scale: 0.94 }}
                      transition={IOS_ICON_SPRING}
                      onClick={toggleAccountMenu}
                      aria-expanded={accountMenuOpen}
                      aria-haspopup="menu"
                      aria-label={`Conta: ${currentUser.display_name}`}
                      className={`flex items-center justify-center rounded-full hover:bg-[var(--surface-2)]/70 transition-colors whitespace-nowrap shrink-0 ${
                        isVerticalTopBar ? 'p-1' : 'gap-1.5 pl-1 pr-2 py-1'
                      }`}
                    >
                      <span className="relative inline-flex shrink-0">
                        <UserAvatar
                          displayName={currentUser.display_name}
                          color={currentUser.avatar_color}
                          avatarUrl={currentUser.avatar_url}
                          size="xs"
                        />
                        {((updatesPayload?.unreadCount ?? 0) + (updatesPayload?.pendingSurveysCount ?? 0) > 0 ||
                          (backupStatus && backupStatus.level !== 'ok')) && (
                          <span
                            aria-hidden="true"
                            className={`absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full ring-2 ring-[var(--surface-1)] ${
                              backupStatus?.level === 'overdue'
                                ? 'bg-[var(--semantic-error)]'
                                : backupStatus?.level === 'warning'
                                  ? 'bg-[var(--semantic-warning)]'
                                  : 'bg-[var(--accent)]'
                            }`}
                          />
                        )}
                      </span>
                      {!isVerticalTopBar && (
                        <span className="hidden sm:inline text-xs font-semibold text-[var(--text-primary)] max-w-[90px] truncate">
                          {currentUser.display_name.split(/\s+/)[0]}
                        </span>
                      )}
                    </motion.button>

                    {typeof document !== 'undefined' &&
                      createPortal(
                        <AnimatePresence>
                          {accountMenuOpen && accountMenuPos && (
                            <div
                              key="account-menu-dismiss"
                              className="fixed inset-0 z-[89]"
                              onClick={() => setAccountMenuOpen(false)}
                            />
                          )}
                          {accountMenuOpen && accountMenuPos && (
                            <motion.div
                              key="account-menu-popover"
                              role="menu"
                              aria-label="Menu do perfil"
                              initial={{ opacity: 0, scale: 0.93, y: -6 }}
                              animate={{ opacity: 1, scale: 1, y: 0 }}
                              exit={{ opacity: 0, scale: 0.95, y: -4 }}
                              transition={IOS_SHEET_SPRING}
                              style={{
                                position: 'fixed',
                                ...(accountMenuPos.top !== undefined ? { top: accountMenuPos.top } : {}),
                                ...(accountMenuPos.bottom !== undefined ? { bottom: accountMenuPos.bottom } : {}),
                                left: accountMenuPos.left,
                                width: accountMenuPos.minWidth,
                                maxHeight: accountMenuPos.maxHeight,
                                transformOrigin: 'top right',
                                zIndex: 90,
                              }}
                              className="rounded-2xl liquid-popover p-2 space-y-1 overflow-y-auto"
                            >
                              <div className="px-2.5 py-2 border-b border-[var(--border-hairline)]/60 space-y-0.5">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-xs font-bold truncate">{currentUser.display_name}</span>
                                  {currentUser.role === 'admin' && (
                                    <span className="text-[10px] font-semibold text-[var(--accent)] inline-flex items-center gap-0.5 shrink-0">
                                      <ShieldCheck className="w-3 h-3" /> Admin
                                    </span>
                                  )}
                                </div>
                                <div className="text-[11px] font-mono text-[var(--text-tertiary)] truncate">
                                  @{currentUser.username}
                                </div>
                                {(clientDevice || clientIp) && (
                                  <div className="text-[10.5px] text-[var(--text-tertiary)] truncate pt-0.5">
                                    {clientDevice || 'Navegador'}
                                    {clientIp ? ` · ${clientIp}` : ''}
                                  </div>
                                )}
                              </div>

                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  setAccountMenuOpen(false);
                                  navigate('/ranking');
                                }}
                                className="w-full text-left px-2.5 py-2 text-xs rounded-xl hover:bg-[var(--surface-2)]/80 transition-colors flex items-center gap-2"
                              >
                                <Trophy className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
                                <span>Ranking dos usuários</span>
                              </button>

                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  setAccountMenuOpen(false);
                                  navigate('/feedbacks');
                                }}
                                className="w-full text-left px-2.5 py-2 text-xs rounded-xl hover:bg-[var(--surface-2)]/80 transition-colors flex items-center justify-between gap-2"
                              >
                                <span className="flex items-center gap-2 min-w-0">
                                  <MessageSquarePlus className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
                                  <span className="truncate">Enviar feedback</span>
                                </span>
                                {feedbackUnreadUserCount > 0 && (
                                  <span className="px-1.5 py-0.5 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-[10px] font-mono-tabular font-bold shrink-0">
                                    {feedbackUnreadUserCount}
                                  </span>
                                )}
                              </button>

                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  setAccountMenuOpen(false);
                                  navigate('/como-funciona');
                                }}
                                className="w-full text-left px-2.5 py-2 text-xs rounded-xl hover:bg-[var(--surface-2)]/80 transition-colors flex items-center gap-2"
                              >
                                <HelpCircle className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
                                <span>Como funciona o sistema</span>
                              </button>

                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  setAccountMenuOpen(false);
                                  navigate('/ajustes?section=perfil-conta');
                                }}
                                className="w-full text-left px-2.5 py-2 text-xs rounded-xl hover:bg-[var(--surface-2)]/80 transition-colors flex items-center gap-2"
                              >
                                <UserCog className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
                                <span>Meu perfil e dispositivos</span>
                              </button>

                              <div className="pt-1 mt-1 border-t border-[var(--border-hairline)]/45 space-y-0.5">
                                <button
                                  type="button"
                                  role="menuitem"
                                  onClick={() => {
                                    setAccountMenuOpen(false);
                                    setUpdatesModalOpen(true);
                                  }}
                                  className="w-full text-left px-2.5 py-2 text-xs rounded-xl hover:bg-[var(--surface-2)]/80 transition-colors flex items-center justify-between gap-2"
                                >
                                  <span className="flex items-center gap-2 min-w-0">
                                    <Info className="w-3.5 h-3.5 text-[var(--text-secondary)] shrink-0" />
                                    <span className="truncate">Novidades e pesquisas</span>
                                  </span>
                                  {((updatesPayload?.unreadCount ?? 0) + (updatesPayload?.pendingSurveysCount ?? 0)) > 0 && (
                                    <span className="px-1.5 py-0.5 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-[10px] font-mono-tabular font-bold shrink-0">
                                      {(updatesPayload?.unreadCount ?? 0) + (updatesPayload?.pendingSurveysCount ?? 0)}
                                    </span>
                                  )}
                                </button>

                                <button
                                  type="button"
                                  role="menuitem"
                                  onClick={() => {
                                    setAccountMenuOpen(false);
                                    navigate('/backup');
                                  }}
                                  className="w-full text-left px-2.5 py-2 text-xs rounded-xl hover:bg-[var(--surface-2)]/80 transition-colors flex items-center justify-between gap-2"
                                >
                                  <span className="flex items-center gap-2 min-w-0">
                                    <HardDrive className="w-3.5 h-3.5 text-[var(--text-secondary)] shrink-0" />
                                    <span className="truncate">Backup</span>
                                  </span>
                                  <span className="inline-flex items-center gap-1.5 text-[10.5px] text-[var(--text-tertiary)] shrink-0">
                                    <span className={`w-1.5 h-1.5 rounded-full ${backupDotColor}`} />
                                    {backupStatusText}
                                  </span>
                                </button>

                                {!pwaInstalled && (
                                  <button
                                    type="button"
                                    role="menuitem"
                                    onClick={async () => {
                                      setAccountMenuOpen(false);
                                      if (pwaInstallable && !pwaIsIOS) {
                                        const ok = await pwaInstall();
                                        if (!ok) setPwaModalOpen(true);
                                        return;
                                      }
                                      setPwaModalOpen(true);
                                    }}
                                    className="w-full text-left px-2.5 py-2 text-xs rounded-xl hover:bg-[var(--surface-2)]/80 transition-colors flex items-center gap-2"
                                  >
                                    <Smartphone className="w-3.5 h-3.5 text-[var(--text-secondary)] shrink-0" />
                                    <span>{pwaInstallable ? 'Instalar app' : 'Instalar no celular'}</span>
                                  </button>
                                )}

                                <button
                                  type="button"
                                  role="menuitem"
                                  onClick={() => {
                                    setAccountMenuOpen(false);
                                    navigate('/ajustes');
                                  }}
                                  className="w-full text-left px-2.5 py-2 text-xs rounded-xl hover:bg-[var(--surface-2)]/80 transition-colors flex items-center gap-2"
                                >
                                  <Settings className="w-3.5 h-3.5 text-[var(--text-secondary)] shrink-0" />
                                  <span>Ajustes</span>
                                </button>
                              </div>

                              {currentUser.role === 'admin' && (
                                <>
                                  <button
                                    type="button"
                                    role="menuitem"
                                    onClick={() => {
                                      setAccountMenuOpen(false);
                                      navigate('/admin');
                                    }}
                                    className="w-full text-left px-2.5 py-2 text-xs rounded-xl hover:bg-[var(--surface-2)]/80 transition-colors flex items-center gap-2 font-medium text-[var(--accent)]"
                                  >
                                    <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                                    <span>Painel Admin · Usuários</span>
                                  </button>
                                  <button
                                    type="button"
                                    role="menuitem"
                                    onClick={() => {
                                      setAccountMenuOpen(false);
                                      navigate('/admin?tab=feedbacks');
                                    }}
                                    className="w-full text-left px-2.5 py-2 text-xs rounded-xl hover:bg-[var(--surface-2)]/80 transition-colors flex items-center justify-between gap-2 font-medium text-[var(--accent)]"
                                  >
                                    <span className="flex items-center gap-2 min-w-0">
                                      <MessageSquarePlus className="w-3.5 h-3.5 shrink-0" />
                                      <span className="truncate">Feedbacks recebidos (Admin)</span>
                                    </span>
                                    {feedbackUnreadAdminCount > 0 && (
                                      <span className="px-1.5 py-0.5 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-[10px] font-mono-tabular font-bold shrink-0">
                                        {feedbackUnreadAdminCount}
                                      </span>
                                    )}
                                  </button>
                                </>
                              )}

                              {isGhost && (
                                <button
                                  type="button"
                                  role="menuitem"
                                  onClick={() => {
                                    setAccountMenuOpen(false);
                                    void exitGhostMode()
                                      .then(() => {
                                        navigate('/admin');
                                        pushToast({ message: 'Retornou ao perfil administrador.', tone: 'info' });
                                      })
                                      .catch(() => {
                                        pushToast({ message: 'Não foi possível sair do modo fantasma.', tone: 'error' });
                                      });
                                  }}
                                  className="w-full text-left px-2.5 py-2 text-xs rounded-xl bg-[var(--accent-soft)] hover:opacity-90 transition-opacity flex items-center gap-2 font-semibold text-[var(--accent)]"
                                >
                                  <Ghost className="w-3.5 h-3.5 shrink-0" />
                                  <span>Voltar ao Admin (sair do fantasma)</span>
                                </button>
                              )}

                              <div className="pt-1 border-t border-[var(--border-hairline)]/60">
                                <button
                                  type="button"
                                  role="menuitem"
                                  onClick={() => {
                                    setAccountMenuOpen(false);
                                    void logout();
                                  }}
                                  className="w-full text-left px-2.5 py-2 text-xs rounded-xl hover:bg-[var(--semantic-error)]/10 text-[var(--semantic-error)] transition-colors flex items-center gap-2 font-medium"
                                >
                                  <LogOut className="w-3.5 h-3.5 shrink-0" />
                                  <span>Trocar perfil / Sair</span>
                                </button>
                              </div>
                            </motion.div>
                          )}
                        </AnimatePresence>,
                        document.body
                      )}
                  </div>
                )}

                <span
                  className={
                    isVerticalTopBar
                      ? 'w-5 h-px bg-[var(--border-hairline)]/45 my-0.5 shrink-0'
                      : 'h-4 w-px bg-[var(--border-hairline)]/45 mx-0.5 shrink-0'
                  }
                />

                <div className="relative shrink-0">
                  <motion.button
                    ref={newBtnRef}
                    type="button"
                    whileHover={{ scale: 1.03 }}
                    whileTap={{ scale: 0.94 }}
                    transition={IOS_ICON_SPRING}
                    onClick={toggleNewMenu}
                    aria-expanded={newMenuOpen}
                    aria-haspopup="menu"
                    aria-label="Novo"
                    title="Novo"
                    className={`rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-[11px] sm:text-xs font-semibold flex items-center justify-center hover:opacity-95 whitespace-nowrap ${
                      isVerticalTopBar ? 'w-8 h-8 sm:w-9 sm:h-9' : 'px-2.5 sm:px-3 py-1 sm:py-1.5 gap-1'
                    }`}
                  >
                    <motion.span
                      animate={{ rotate: newMenuOpen ? 45 : 0 }}
                      transition={IOS_ICON_SPRING}
                      className="inline-flex"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </motion.span>
                    {!isVerticalTopBar && <span>Novo</span>}
                  </motion.button>

                  {typeof document !== 'undefined' &&
                    createPortal(
                      <AnimatePresence>
                        {newMenuOpen && newMenuPos && (
                          <div
                            key="new-menu-dismiss"
                            className="fixed inset-0 z-[89]"
                            onClick={() => setNewMenuOpen(false)}
                          />
                        )}
                        {newMenuOpen && newMenuPos && (
                          <motion.div
                            key="new-menu-popover"
                            role="menu"
                            aria-label="Ações rápidas de criação"
                            data-liquid-popover="new-menu"
                            initial={{ opacity: 0, scale: 0.93, y: -6 }}
                            animate={{ opacity: 1, scale: 1, y: 0 }}
                            exit={{ opacity: 0, scale: 0.95, y: -4 }}
                            transition={IOS_SHEET_SPRING}
                            style={{
                              position: 'fixed',
                              ...(newMenuPos.top !== undefined ? { top: newMenuPos.top } : {}),
                              ...(newMenuPos.bottom !== undefined ? { bottom: newMenuPos.bottom } : {}),
                              left: newMenuPos.left,
                              width: newMenuPos.minWidth,
                              maxHeight: newMenuPos.maxHeight,
                              transformOrigin: 'top right',
                              zIndex: 90,
                            }}
                            className="rounded-2xl liquid-popover p-1.5 space-y-0.5 overflow-y-auto"
                          >
                            {[
                              { label: 'Novo livro', action: () => { navigate('/leituras'); setTimeout(() => window.dispatchEvent(new CustomEvent('enemhub:new-book')), 60); } },
                              { label: 'Novo repertório', action: () => { navigate('/repertorios'); setTimeout(() => window.dispatchEvent(new CustomEvent('enemhub:new-repertoire')), 60); } },
                              { label: 'Nova redação', action: () => { navigate('/redacoes'); setTimeout(() => window.dispatchEvent(new CustomEvent('enemhub:new-essay')), 60); } },
                              { label: 'Novo corretor', action: () => { navigate('/redacoes'); setTimeout(() => window.dispatchEvent(new CustomEvent('enemhub:new-grader')), 60); } },
                              { label: 'Novo simulado', action: () => { navigate('/simulados'); setTimeout(() => window.dispatchEvent(new CustomEvent('enemhub:new-exam')), 60); } },
                              { label: 'Registrar questões', action: () => window.dispatchEvent(new CustomEvent('nexo:open-practice-log')) },
                              { label: 'Nova tarefa', action: () => navigate('/todo') },
                              { label: 'Novo evento', action: () => navigate('/calendario') },
                              { label: 'Novo bloco semanal', action: () => { navigate('/cronograma'); setTimeout(() => window.dispatchEvent(new CustomEvent('enemhub:new-schedule-block')), 60); } },
                              { label: 'Nova revisão de conteúdo', action: () => { navigate('/revisao-conteudos'); setTimeout(() => window.dispatchEvent(new CustomEvent('enemhub:new-content-review')), 60); } },
                              { label: 'Nova contagem regressiva', action: () => { navigate('/contagem'); setTimeout(() => window.dispatchEvent(new CustomEvent('enemhub:new-dday')), 60); } },
                              { label: 'Iniciar timer', action: () => navigate('/timer') },
                              { label: 'Fazer backup agora', action: () => navigate('/backup') },
                            ].map((opt) => (
                              <button
                                key={opt.label}
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  setNewMenuOpen(false);
                                  opt.action();
                                }}
                                className="w-full text-left px-3 py-2 text-xs rounded-xl hover:bg-[var(--surface-2)]/80 transition-colors"
                              >
                                {opt.label}
                              </button>
                            ))}
                          </motion.div>
                        )}
                      </AnimatePresence>,
                      document.body
                    )}
                </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </motion.div>
            {isVerticalTopBar && (
              <NexoIsland
                embeddedInTopBar
                hasHorizontalTopBar={false}
                isVerticalDock={isVerticalDock}
                dockVisualState={dockTracker.visualState}
              />
            )}
          </div>
        </motion.header>

        {/* Page Container */}
        <main
          className={`flex-1 w-full max-w-[1320px] mx-auto px-4 lg:px-8 print:max-w-none print:px-0 print:pt-0 print:pb-0 ${
            isVerticalTopBar
              ? 'pt-6 sm:pt-7 pr-[62px] sm:pr-[74px] 2xl:pr-8'
              : 'pt-[66px] sm:pt-[74px]'
          } ${isVerticalDock ? 'pb-12 pl-[78px] sm:pl-[94px] 2xl:pl-8' : 'pb-28'}`}
        >
          {/* Intelligent volume / overdue backup top banner */}
          {backupStatus && backupStatus.level !== 'ok' && currentPath === '/' && (
            <div className="no-print mb-4 rounded-2xl border border-[var(--semantic-warning)]/40 liquid-glass px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2">
                <span className={`w-2 h-2 rounded-full ${backupDotColor}`} />
                <span>
                  {backupStatus.reason === 'volume'
                    ? `Você registrou ${backupStatus.changesSince} alterações novas desde o último backup. Que tal salvar uma cópia preventiva?`
                    : 'Seu backup semanal de prevenção está pendente.'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => navigate('/backup')}
                className="px-3 py-1 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] font-semibold whitespace-nowrap"
              >
                Fazer backup
              </button>
            </div>
          )}

          {/* Retrospectiva Mensal entry banner (hides permanently after user opens it for that month) */}
          {recapAvailability && currentUser && currentPath !== '/retrospectivas' && (
            <RecapBanner
              availability={recapAvailability}
              userId={currentUser.id}
              onOpenRecap={(month) => setOpenRecapMonth(month)}
            />
          )}

          {children}
        </main>
        {openRecapMonth && (
          <React.Suspense fallback={null}>
            <RecapStoriesModal
              month={openRecapMonth}
              onClose={() => {
                setOpenRecapMonth(null);
                void loadRecapAvailability();
              }}
              onErrorToast={(msg) => pushToast({ message: msg, tone: 'error' })}
            />
          </React.Suspense>
        )}
      </div>

      {/* Fallback simple mini control only when Ilha do Nexo is disabled in Settings */}
      {noiseQuickModalOpen && (
        <React.Suspense fallback={null}>
          <NoiseQuickModal />
        </React.Suspense>
      )}

      {/* Focus Mode Overlay (Tela Cheia Minimalista + Bloqueio de Notificações) */}
      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {focusModeOpen && (
              <motion.div
                key="focus-mode-overlay"
                initial={{ opacity: 0, scale: 0.985 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.985 }}
                transition={{ duration: 0.22, ease: IOS_ROUTE_EASE }}
                className="fixed inset-0 z-[100] bg-[#050507] text-white flex flex-col items-center justify-between p-6 lg:p-12 overflow-y-auto"
                data-focus-mode="active"
                data-notifications-blocked="true"
              >
                <div className="w-full max-w-5xl flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    {runningTimer ? (
                      <>
                        <span
                          className="w-3 h-3 rounded-full shrink-0"
                          style={{ backgroundColor: runningTimer.subject_color || '#FF7A1F' }}
                        />
                        <span className="text-base sm:text-lg font-semibold truncate">
                          {runningTimer.book_title
                            ? `${runningTimer.subject_name} · ${runningTimer.book_title}`
                            : runningTimer.subject_name}
                        </span>
                        {pomState && (
                          <span className="text-xs font-medium text-white/60 shrink-0">
                            · Pomodoro {pomState.phaseLabel} ({pomState.cycleIndex}/{pomState.totalCycles})
                          </span>
                        )}
                      </>
                    ) : (
                      <span className="text-base sm:text-lg font-semibold text-white/90">Modo Foco</span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className="inline-flex items-center gap-1.5 text-xs text-white/50 pr-1"
                      title="Notificações visuais bloqueadas durante o Modo Foco"
                    >
                      <BellOff className="w-3.5 h-3.5 text-white/60" />
                      <span>
                        Notificações bloqueadas
                        {suppressedNotificationsCount > 0 ? ` (${suppressedNotificationsCount})` : ''}
                      </span>
                    </span>

                    <NoiseTriggerButton darkSurface label="Ruídos" />

                    {runningTimer && (
                      <button
                        type="button"
                        onClick={() => setFocusPureMode((v) => !v)}
                        aria-label={focusPureMode ? 'Mostrar Studicon' : 'Cronômetro minimalista puro'}
                        className="px-3 py-1.5 rounded-full border border-white/15 text-xs text-white/75 hover:text-white hover:bg-white/10 inline-flex items-center gap-1.5 transition-colors"
                      >
                        {focusPureMode ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                        <span className="hidden sm:inline">{focusPureMode ? 'Mostrar Studicon' : 'Minimalista'}</span>
                      </button>
                    )}

                    {!isNativeFullscreen && typeof document !== 'undefined' && document.fullscreenEnabled && (
                      <button
                        type="button"
                        onClick={() => void requestNativeFullscreen()}
                        className="px-3 py-1.5 rounded-full border border-white/15 text-xs text-white/75 hover:text-white hover:bg-white/10 inline-flex items-center gap-1.5 transition-colors"
                      >
                        <Maximize2 className="w-3.5 h-3.5" />
                        <span className="hidden sm:inline">Tela cheia</span>
                      </button>
                    )}

                    <motion.button
                      type="button"
                      whileHover={{ scale: 1.04 }}
                      whileTap={{ scale: 0.94 }}
                      transition={IOS_ICON_SPRING}
                      onClick={() => setFocusModeOpen(false)}
                      className="px-3.5 py-1.5 rounded-full border border-white/15 text-xs text-white/85 hover:text-white hover:bg-white/10 flex items-center gap-1.5 shrink-0"
                    >
                      <Minimize2 className="w-3.5 h-3.5" /> Sair do modo foco
                    </motion.button>
                  </div>
                </div>

                {runningTimer ? (
                  <div
                    className={`w-full max-w-4xl flex flex-col ${
                      focusPureMode ? 'items-center' : 'md:flex-row items-center'
                    } justify-center gap-8 md:gap-14 my-auto py-4`}
                  >
                    <div className="text-center space-y-5 w-full max-w-xl">
                      <div className="text-xs uppercase tracking-widest text-white/45">
                        {runningTimer.paused_at
                          ? 'Cronômetro pausado'
                          : pomState
                            ? `${pomState.phaseLabel} em andamento`
                            : 'Foco absoluto'}
                      </div>
                      <div className="text-6xl sm:text-8xl lg:text-[7.5rem] leading-none font-mono-tabular font-medium tracking-tight text-white">
                        {pomState ? formatHMS(pomState.phaseRemainingSec) : formatHMS(elapsedSec)}
                      </div>
                      {continuousElapsedSec > elapsedSec && (
                        <div className="text-xs text-white/55 font-mono-tabular">
                          Sessão contínua: <span className="text-white/90 font-semibold">{formatHMS(continuousElapsedSec)}</span>
                        </div>
                      )}
                      {pomState && (
                        <div className="space-y-1.5 max-w-md mx-auto">
                          <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
                            <div
                              className="h-full rounded-full bg-[var(--accent)] transition-all"
                              style={{ width: `${pomState.progressPct}%` }}
                            />
                          </div>
                          <div className="text-xs text-white/50 font-mono-tabular">
                            Tempo na matéria: {formatHMS(elapsedSec)}
                          </div>
                        </div>
                      )}
                      <div className="flex items-center justify-center gap-4 pt-3">
                        <button
                          type="button"
                          onClick={() => (runningTimer.paused_at ? resumeTimer() : pauseTimer())}
                          className="px-6 py-3 rounded-full bg-white/10 border border-white/15 text-white hover:bg-white/15 text-sm font-medium flex items-center gap-2 transition-colors active:scale-95"
                        >
                          {runningTimer.paused_at ? <Play className="w-4 h-4" /> : <Pause className="w-4 h-4" />}
                          <span>{runningTimer.paused_at ? 'Retomar' : 'Pausar'}</span>
                        </button>
                        <motion.button
                          type="button"
                          whileHover={{ scale: 1.04 }}
                          whileTap={{ scale: 0.93 }}
                          transition={IOS_ICON_SPRING}
                          onClick={() => stopTimer()}
                          className="px-6 py-3 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-sm font-semibold flex items-center gap-2 hover:opacity-95 transition-opacity"
                        >
                          <StopActionIcon className="w-4 h-4" />
                          <span>Finalizar e salvar</span>
                        </motion.button>
                      </div>
                    </div>

                    {!focusPureMode && (
                      <StudiconDisplay
                        continuousSec={continuousElapsedSec}
                        variant="focus"
                        isRunning={Boolean(runningTimer)}
                        isPaused={Boolean(runningTimer.paused_at)}
                        streakDays={studyStreak?.currentStreak ?? gamificationSummary?.streakDays ?? 0}
                      />
                    )}
                  </div>
                ) : (
                  <div className="w-full max-w-2xl my-auto text-center space-y-6 py-4">
                    <div className="space-y-2">
                      <div className="text-xs uppercase tracking-widest text-white/45">Cronômetro minimalista</div>
                      <div className="text-6xl sm:text-8xl leading-none font-mono-tabular font-medium tracking-tight text-white/90">
                        00:00:00
                      </div>
                      <p className="text-sm text-white/60 pt-2">
                        Escolha uma matéria para iniciar agora em tela cheia:
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center justify-center gap-2.5">
                      {focusSubjects.map((sub) => (
                        <button
                          key={sub.id}
                          type="button"
                          onClick={() => startTimer(sub.id, null, null, 'stopwatch')}
                          className="px-4 py-2.5 rounded-full bg-white/8 hover:bg-white/15 border border-white/15 text-sm font-medium inline-flex items-center gap-2 transition-colors"
                        >
                          <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: sub.color }} />
                          <span>{sub.name}</span>
                          <Play className="w-3.5 h-3.5 text-white/70" />
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="flex items-center gap-3 text-xs text-white/45 tabular-nums">
                  <span>Agora: {new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</span>
                  <span aria-hidden="true">·</span>
                  <span>Pressione Esc para sair</span>
                </div>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )}

      {/* Responsive Proportional Liquid Glass Dock (Horizontal Bottom or Vertical Left Rail, hidden during Focus Mode) */}
      {!focusModeOpen && (
      <motion.div
        key={dockOrientation}
        data-dock-orientation={dockOrientation}
        data-dock-scroll-mode={dockScrollMode}
        data-dock-visual-state={dockTracker.visualState}
        initial={false}
        animate={
          isHiddenDock
            ? isVerticalDock
              ? { x: -104, y: 0, scale: 0.94 }
              : { x: 0, y: 104, scale: 0.94 }
            : { x: 0, y: 0, scale: 1 }
        }
        transition={isHiddenDock ? IOS_DOCK_HIDE_EXIT : IOS_DOCK_HIDE_SPRING}
        style={{ transformOrigin: isVerticalDock ? 'left center' : 'bottom center' }}
        className={`no-print fixed z-30 flex pointer-events-none ${
          isVerticalDock
            ? 'inset-y-3 left-2.5 sm:left-3.5 flex-col items-center justify-center'
            : 'bottom-3.5 left-2 right-2 sm:left-4 sm:right-4 justify-center'
        } ${isHiddenDock ? 'select-none' : ''}`}
      >
        <div
          className={`flex items-center justify-center ${
            isVerticalDock ? 'h-auto max-h-full flex-col' : 'w-auto max-w-full'
          } ${isHiddenDock ? 'pointer-events-none' : 'pointer-events-auto'}`}
        >
          <motion.nav
            aria-label="Barra de acesso rápido"
            data-dock-count={dockCount}
            data-dock-max={MAX_QUICK_DOCK_ITEMS}
            initial={false}
            animate={{
              ...(bottomDims.expandedW > 0 && bottomDims.compactW > 0
                ? { width: isCompactDock ? bottomDims.compactW : bottomDims.expandedW }
                : {}),
              ...(bottomDims.expandedH > 0 && bottomDims.compactH > 0
                ? { height: isCompactDock ? bottomDims.compactH : bottomDims.expandedH }
                : { height: isCompactDock ? (isSmViewport ? 48 : 44) : isSmViewport ? 64 : 58 }),
            }}
            transition={IOS_DOCK_MORPH_SPRING}
            className={`liquid-dock relative overflow-hidden inline-flex items-center justify-center ${
              isVerticalDock
                ? 'max-h-[calc(100vh-28px)] rounded-[24px] sm:rounded-[28px] flex-col'
                : 'max-w-[calc(100vw-68px)] sm:max-w-[calc(100vw-92px)] rounded-full'
            }`}
          >
            <AnimatePresence mode="sync" initial={false}>
              {isCompactDock ? (
                <motion.button
                  key="dock-compact-inner"
                  type="button"
                  data-dock-compact-pill="true"
                  aria-label={`Expandir barra rápida (${activeDockMeta.label})`}
                  title={activeDockMeta.label}
                  initial={{ opacity: 0, scale: 0.9, y: isVerticalDock ? 0 : 6 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.9, y: isVerticalDock ? 0 : 6 }}
                  whileHover={{ scale: 1.03 }}
                  whileTap={{ scale: 0.94 }}
                  transition={IOS_DOCK_MORPH_SPRING}
                  onClick={handleExpandCompactDock}
                  className={`group absolute inset-0 w-full h-full flex items-center justify-center cursor-pointer whitespace-nowrap ${
                    isVerticalDock ? 'flex-col gap-1.5 py-2.5' : 'px-4 sm:px-5 gap-2.5'
                  }`}
                >
                  {(() => {
                    const ActiveIcon = DOCK_ICON_MAP[activeDockMeta.iconKey] ?? LayoutDashboard;
                    const isCal = activeDockMeta.path === '/calendario';
                    const isTimerActive = Boolean(runningTimer && !runningTimer.paused_at);
                    return (
                      <>
                        <span className="relative inline-flex items-center justify-center w-7 h-7 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] shrink-0">
                          {isCal ? (
                            <span className="w-4 h-4 rounded border border-current text-[9px] font-bold flex items-center justify-center leading-none">
                              {todayDayNum}
                            </span>
                          ) : (
                            <ActiveIcon className="w-4 h-4 shrink-0" />
                          )}
                          {isTimerActive && activeDockMeta.path === '/timer' && (
                            <span
                              aria-hidden="true"
                              className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-[var(--accent)] ios-pulse-ring"
                            />
                          )}
                        </span>
                        {!isVerticalDock && (
                          <span className="text-xs sm:text-[13px] font-semibold text-[var(--text-primary)] whitespace-nowrap">
                            {activeDockMeta.label}
                          </span>
                        )}
                        {isVerticalDock ? (
                          <ChevronRight className="w-3.5 h-3.5 text-[var(--text-tertiary)] group-hover:text-[var(--accent)] group-hover:translate-x-0.5 transition-all shrink-0" />
                        ) : (
                          <ChevronUp className="w-3.5 h-3.5 text-[var(--text-tertiary)] group-hover:text-[var(--accent)] group-hover:-translate-y-0.5 transition-all shrink-0" />
                        )}
                      </>
                    );
                  })()}
                </motion.button>
              ) : (
                <motion.div
                  key="dock-expanded-inner"
                  initial={{ opacity: 0, scale: 0.96, y: isVerticalDock ? 0 : -4 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.96, y: isVerticalDock ? 0 : -4 }}
                  transition={IOS_DOCK_MORPH_SPRING}
                  className={
                    isVerticalDock
                      ? 'w-full h-full p-1.5 sm:p-2 flex flex-col items-center gap-1.5'
                      : 'w-full h-full px-2 py-1.5 sm:px-2.5 sm:py-1.5 inline-flex items-center gap-1.5'
                  }
                >
                  <div
                    ref={bottomScrollRowRef}
                    className={
                      isVerticalDock
                        ? 'flex flex-col items-center min-h-0 flex-1 w-full overflow-y-auto px-0.5 py-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden'
                        : 'flex items-center min-w-0 flex-1 overflow-x-auto py-1 px-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden'
                    }
                  >
                    <div
                      ref={bottomItemsContentRef}
                      className={
                        isVerticalDock
                          ? 'flex flex-col items-center gap-1 h-max w-full shrink-0'
                          : 'inline-flex items-center gap-0.5 sm:gap-1 w-max shrink-0'
                      }
                    >
                    {dockItems.map((item) => {
                      const Icon = resolveDockIcon(item.iconKey);
                      const active = isActive(item.path);
                      const isCalendar = item.path === '/calendario';
                      const isTimerCountingHere = item.path === '/timer' && Boolean(runningTimer && !runningTimer.paused_at);
                      return (
                        <motion.button
                          key={item.id}
                          type="button"
                          whileHover={isVerticalDock ? { scale: 1.03 } : { y: -1.5 }}
                          whileTap={{ scale: 0.93 }}
                          transition={IOS_ICON_SPRING}
                          onMouseEnter={() => preloadRoute(item.path)}
                          onTouchStart={() => preloadRoute(item.path)}
                          onFocus={() => preloadRoute(item.path)}
                          onClick={() => navigate(item.path)}
                          aria-label={item.label}
                          aria-current={active ? 'page' : undefined}
                          className={`relative flex flex-col items-center justify-center shrink-0 transition-colors whitespace-nowrap ${
                            isVerticalDock
                              ? 'w-full px-1 py-2 rounded-[18px] sm:rounded-[20px]'
                              : `lg:flex-row ${totalDockItemsCount > 10 ? 'lg:gap-1.5' : 'lg:gap-2'} ${dockTabPaddingClass} rounded-full`
                          } ${
                            active
                              ? 'text-[var(--accent)] font-semibold'
                              : 'text-[var(--text-secondary)] hover:bg-[var(--surface-2)]/55 hover:text-[var(--text-primary)]'
                          }`}
                        >
                          {active && (
                            <motion.span
                              layoutId="ios-bottom-dock-pill"
                              transition={IOS_PILL_SPRING}
                              aria-hidden="true"
                              className={`absolute inset-0 bg-[var(--accent-soft)] border border-[var(--accent)]/25 ${
                                isVerticalDock ? 'rounded-[18px] sm:rounded-[20px]' : 'rounded-full'
                              }`}
                            />
                          )}
                          <motion.span
                            animate={active ? { scale: [1, 1.12, 1] } : { scale: 1 }}
                            transition={{ duration: 0.28, ease: IOS_ROUTE_EASE }}
                            className="relative z-10 inline-flex items-center justify-center shrink-0"
                          >
                            {isCalendar ? (
                              <span className="w-5 h-5 rounded-md border border-current text-[10px] font-bold flex items-center justify-center leading-none shrink-0">
                                {todayDayNum}
                              </span>
                            ) : (
                              <Icon className="w-[18px] h-[18px] shrink-0" />
                            )}
                            {isTimerCountingHere && (
                              <span
                                aria-hidden="true"
                                className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-[var(--accent)] ios-pulse-ring"
                              />
                            )}
                          </motion.span>
                          <span
                            className={`relative z-10 font-medium mt-0.5 truncate ${
                              isVerticalDock
                                ? 'text-[9px] sm:text-[9.5px] max-w-[52px] sm:max-w-[58px]'
                                : `text-[9.5px] sm:text-[10px] ${totalDockItemsCount > 11 ? 'lg:text-[11px]' : 'lg:text-xs'} lg:mt-0 ${totalDockItemsCount >= 6 ? 'max-w-[54px]' : 'max-w-[68px]'} sm:max-w-none`
                            }`}
                          >
                            {item.label}
                          </span>
                          {active && (
                            <span
                              aria-hidden="true"
                              className={`pointer-events-none z-10 rounded-full bg-[var(--accent)] ${
                                isVerticalDock
                                  ? 'absolute left-1 top-1/2 -translate-y-1/2 w-[3px] h-3 opacity-80'
                                  : 'hidden lg:hidden absolute bottom-0.5 left-1/2 -translate-x-1/2 w-1 h-1'
                              }`}
                            />
                          )}
                        </motion.button>
                      );
                    })}

                    {/* macOS-style Recent Non-Pinned Modules (up to 2, dynamically space-aware) */}
                    {recentDockItems.length > 0 && (
                      <>
                        <span
                          aria-hidden="true"
                          className={
                            isVerticalDock
                              ? 'w-7 h-px bg-[var(--border-hairline)]/80 my-1 shrink-0'
                              : 'h-6 w-px bg-[var(--border-hairline)]/80 mx-1 shrink-0'
                          }
                        />
                        {recentDockItems.map((recent) => {
                          const Icon = resolveDockIcon(recent.iconKey);
                          const active = isActive(recent.path);
                          const isCalendar = recent.path === '/calendario';
                          return (
                            <motion.button
                              key={`recent-${recent.path}`}
                              type="button"
                              data-dock-recent="true"
                              whileHover={isVerticalDock ? { scale: 1.03 } : { y: -1.5 }}
                              whileTap={{ scale: 0.93 }}
                              transition={IOS_ICON_SPRING}
                              onMouseEnter={() => preloadRoute(recent.path)}
                              onTouchStart={() => preloadRoute(recent.path)}
                              onFocus={() => preloadRoute(recent.path)}
                              onClick={() => navigate(recent.path)}
                              aria-label={`Recente: ${recent.label}`}
                              aria-current={active ? 'page' : undefined}
                              className={`relative flex flex-col items-center justify-center shrink-0 transition-colors whitespace-nowrap ${
                                isVerticalDock
                                  ? 'w-full px-1 py-2 rounded-[18px] sm:rounded-[20px]'
                                  : `lg:flex-row ${totalDockItemsCount > 10 ? 'lg:gap-1.5' : 'lg:gap-2'} ${dockTabPaddingClass} rounded-full`
                              } ${
                                active
                                  ? 'text-[var(--accent)] font-semibold'
                                  : 'text-[var(--text-tertiary)] hover:bg-[var(--surface-2)]/55 hover:text-[var(--text-primary)]'
                              }`}
                            >
                              {active && (
                                <motion.span
                                  layoutId="ios-bottom-dock-pill"
                                  transition={IOS_PILL_SPRING}
                                  aria-hidden="true"
                                  className={`absolute inset-0 bg-[var(--accent-soft)] border border-[var(--accent)]/25 ${
                                    isVerticalDock ? 'rounded-[18px] sm:rounded-[20px]' : 'rounded-full'
                                  }`}
                                />
                              )}
                              <span className="relative z-10 inline-flex items-center justify-center shrink-0">
                                {isCalendar ? (
                                  <span className="w-5 h-5 rounded-md border border-current text-[10px] font-bold flex items-center justify-center leading-none shrink-0">
                                    {todayDayNum}
                                  </span>
                                ) : (
                                  <Icon className="w-[18px] h-[18px] shrink-0" />
                                )}
                              </span>
                              <span
                                className={`relative z-10 font-medium mt-0.5 truncate ${
                                  isVerticalDock
                                    ? 'text-[9px] sm:text-[9.5px] max-w-[52px] sm:max-w-[58px]'
                                    : `text-[9.5px] sm:text-[10px] ${totalDockItemsCount > 11 ? 'lg:text-[11px]' : 'lg:text-xs'} lg:mt-0 ${totalDockItemsCount >= 6 ? 'max-w-[54px]' : 'max-w-[68px]'} sm:max-w-none`
                                }`}
                              >
                                {recent.label}
                              </span>
                              {/* Tiny macOS Dock dot marking recent / running item */}
                              <span
                                aria-hidden="true"
                                className={`pointer-events-none z-10 rounded-full ${
                                  active ? 'bg-[var(--accent)]' : 'bg-[var(--text-tertiary)]/55'
                                } ${
                                  isVerticalDock
                                    ? 'absolute left-1 top-1/2 -translate-y-1/2 w-[3px] h-[3px]'
                                    : 'absolute bottom-0.5 left-1/2 -translate-x-1/2 w-1 h-1'
                                }`}
                              />
                            </motion.button>
                          );
                        })}
                      </>
                    )}
                    </div>
                  </div>

                  <div
                    ref={bottomRightControlsRef}
                    className={
                      isVerticalDock
                        ? 'flex flex-col items-center gap-1 shrink-0 pt-1.5 border-t border-[var(--border-hairline)]/40 w-full'
                        : 'flex items-center gap-1 shrink-0 pl-1.5 border-l border-[var(--border-hairline)]/40'
                    }
                  >
                    <motion.button
                      type="button"
                      whileHover={isVerticalDock ? { scale: 1.04 } : { y: -1.5 }}
                      whileTap={{ scale: 0.92 }}
                      transition={IOS_ICON_SPRING}
                      onClick={() => setMoreSheetOpen(true)}
                      aria-label="Mais módulos"
                      className={`flex flex-col items-center justify-center shrink-0 text-[var(--text-secondary)] hover:bg-[var(--surface-2)]/65 hover:text-[var(--text-primary)] whitespace-nowrap ${
                        isVerticalDock
                          ? 'w-full px-1 py-2 rounded-[18px] sm:rounded-[20px]'
                          : 'lg:flex-row lg:gap-1.5 px-2 sm:px-3 py-1.5 lg:py-2 rounded-full'
                      }`}
                    >
                      <IosAppLibraryIcon className="w-[18px] h-[18px] shrink-0" />
                      <span
                        className={`font-medium mt-0.5 ${
                          isVerticalDock ? 'text-[9px] sm:text-[9.5px]' : 'text-[9.5px] sm:text-[10px] lg:text-xs lg:mt-0'
                        }`}
                      >
                        Mais
                      </span>
                    </motion.button>

                    <motion.button
                      type="button"
                      whileHover={{ scale: 1.07 }}
                      whileTap={{ scale: 0.9 }}
                      transition={IOS_ICON_SPRING}
                      onClick={() => setDockCustomizerOpen(true)}
                      aria-label="Editar barra rápida"
                      title="Personalizar barra de acesso rápido"
                      className={`hidden sm:flex items-center justify-center shrink-0 text-[var(--text-secondary)] hover:bg-[var(--surface-2)]/70 hover:text-[var(--accent)] transition-colors ${
                        isVerticalDock ? 'w-9 h-9 rounded-[16px]' : 'w-9 h-9 rounded-full'
                      }`}
                    >
                      <SquarePen className="w-[17px] h-[17px]" />
                    </motion.button>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </motion.nav>

          <motion.div
            initial={false}
            animate={
              isVerticalDock
                ? {
                    height: isCompactDock || !hasContextButton ? 0 : isSmViewport ? 56 : 48,
                    marginTop: isCompactDock || !hasContextButton ? 0 : isSmViewport ? 8 : 6,
                  }
                : {
                    width: isCompactDock || !hasContextButton ? 0 : isSmViewport ? 56 : 48,
                    marginLeft: isCompactDock || !hasContextButton ? 0 : isSmViewport ? 8 : 6,
                  }
            }
            transition={IOS_DOCK_MORPH_SPRING}
            className="shrink-0 flex items-center justify-center"
          >
            <motion.div
              initial={false}
              animate={
                isVerticalDock
                  ? { x: isCompactDock || !hasContextButton ? -96 : 0, y: 0 }
                  : { x: 0, y: isCompactDock || !hasContextButton ? 96 : 0 }
              }
              transition={isCompactDock || !hasContextButton ? IOS_DOCK_HIDE_EXIT : IOS_DOCK_MORPH_SPRING}
              className={isCompactDock || !hasContextButton ? 'pointer-events-none select-none' : 'pointer-events-auto'}
            >
              {contextButton}
            </motion.div>
          </motion.div>
        </div>
      </motion.div>
      )}

      {/* Unified "Mais" Drawer / Modal (PC + Mobile) */}
      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {moreSheetOpen && (
              <motion.div
                key="more-modules-backdrop"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.18 }}
                className="fixed inset-0 z-[80] liquid-backdrop flex items-end lg:items-center justify-center lg:p-4"
                onClick={() => setMoreSheetOpen(false)}
              >
                <motion.div
                  key="more-modules-sheet"
                  role="dialog"
                  aria-modal="true"
                  aria-label="Todos os módulos"
                  initial={{ opacity: 0, y: 40, scale: 0.97 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 36, scale: 0.97 }}
                  transition={IOS_SHEET_SPRING}
                  className="w-full lg:max-w-xl rounded-t-[28px] lg:rounded-[28px] liquid-modal p-5 sm:p-6 space-y-4 max-h-[85vh] overflow-y-auto"
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <span className="text-base font-display font-bold">Todos os módulos</span>
                      <p className="text-xs text-[var(--text-secondary)]">Acesse qualquer ferramenta ou personalize sua barra rápida</p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setMoreSheetOpen(false);
                          setDockCustomizerOpen(true);
                        }}
                        className="px-3 py-1.5 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] text-xs font-semibold inline-flex items-center gap-1.5"
                      >
                        <SquarePen className="w-3.5 h-3.5" /> Editar barra
                      </button>
                      <button
                        type="button"
                        aria-label="Fechar menu"
                        onClick={() => setMoreSheetOpen(false)}
                        className="p-2 rounded-full hover:bg-[var(--surface-2)]"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                    {ALL_APP_ROUTES_META.map((m) => {
                      const Icon = DOCK_ICON_MAP[m.iconKey] ?? LayoutDashboard;
                      const active = isActive(m.path);
                      return (
                        <motion.button
                          key={m.path}
                          type="button"
                          whileHover={{ scale: 1.02 }}
                          whileTap={{ scale: 0.96 }}
                          transition={IOS_ICON_SPRING}
                          onClick={() => {
                            setMoreSheetOpen(false);
                            navigate(m.path);
                          }}
                          className={`flex items-center gap-2.5 p-3 rounded-2xl border text-xs font-medium text-left transition-colors ${
                            active
                              ? 'bg-[var(--accent-soft)] border-[var(--accent)]/50 text-[var(--accent)]'
                              : 'bg-[var(--surface-2)]/75 border-[var(--border-hairline)] hover:bg-[var(--surface-3)]'
                          }`}
                        >
                          <Icon className="w-4 h-4 text-[var(--accent)] shrink-0" />
                          <span className="truncate">{m.label}</span>
                        </motion.button>
                      );
                    })}

                    <motion.button
                      type="button"
                      whileHover={{ scale: 1.02 }}
                      whileTap={{ scale: 0.96 }}
                      transition={IOS_ICON_SPRING}
                      onClick={() => {
                        setMoreSheetOpen(false);
                        navigate('/ranking');
                      }}
                      className="flex items-center gap-2.5 p-3 rounded-2xl bg-[var(--accent-soft)] border border-[var(--accent)]/40 text-[var(--accent)] text-xs font-semibold text-left"
                    >
                      <Trophy className="w-4 h-4 shrink-0" />
                      <span className="truncate">Ranking dos usuários</span>
                    </motion.button>

                    <motion.button
                      type="button"
                      whileHover={{ scale: 1.02 }}
                      whileTap={{ scale: 0.96 }}
                      transition={IOS_ICON_SPRING}
                      onClick={() => {
                        setMoreSheetOpen(false);
                        navigate('/feedbacks');
                      }}
                      className={`flex items-center justify-between gap-2 p-3 rounded-2xl border text-xs font-semibold text-left ${
                        isActive('/feedbacks')
                          ? 'bg-[var(--accent-soft)] border-[var(--accent)]/50 text-[var(--accent)]'
                          : 'bg-[var(--surface-2)]/75 border-[var(--border-hairline)] hover:bg-[var(--surface-3)] text-[var(--text-primary)]'
                      }`}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <MessageSquarePlus className="w-4 h-4 text-[var(--accent)] shrink-0" />
                        <span className="truncate">Feedbacks</span>
                      </span>
                      {feedbackUnreadUserCount > 0 && (
                        <span className="px-1.5 py-0.5 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-[10px] font-mono-tabular font-bold shrink-0">
                          {feedbackUnreadUserCount}
                        </span>
                      )}
                    </motion.button>

                    <motion.button
                      type="button"
                      whileHover={{ scale: 1.02 }}
                      whileTap={{ scale: 0.96 }}
                      transition={IOS_ICON_SPRING}
                      onClick={() => {
                        setMoreSheetOpen(false);
                        setPwaModalOpen(true);
                      }}
                      className="flex items-center gap-2.5 p-3 rounded-2xl bg-[var(--accent-soft)] border border-[var(--accent)]/40 text-[var(--accent)] text-xs font-semibold text-left"
                    >
                      <Smartphone className="w-4 h-4 shrink-0" />
                      <span className="truncate">Instalar no celular</span>
                    </motion.button>

                    {currentUser?.role === 'admin' && (
                      <motion.button
                        type="button"
                        whileHover={{ scale: 1.02 }}
                        whileTap={{ scale: 0.96 }}
                        transition={IOS_ICON_SPRING}
                        onClick={() => {
                          setMoreSheetOpen(false);
                          navigate(feedbackUnreadAdminCount > 0 ? '/admin?tab=feedbacks' : '/admin');
                        }}
                        className="flex items-center justify-between gap-2 p-3 rounded-2xl bg-[var(--accent-soft)] border border-[var(--accent)]/40 text-[var(--accent)] text-xs font-semibold text-left"
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <ShieldCheck className="w-4 h-4 shrink-0" />
                          <span className="truncate">
                            {feedbackUnreadAdminCount > 0 ? 'Feedbacks Admin' : 'Gerenciar usuários'}
                          </span>
                        </span>
                        {feedbackUnreadAdminCount > 0 && (
                          <span className="px-1.5 py-0.5 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-[10px] font-mono-tabular font-bold shrink-0">
                            {feedbackUnreadAdminCount}
                          </span>
                        )}
                      </motion.button>
                    )}

                    <motion.button
                      type="button"
                      whileHover={{ scale: 1.02 }}
                      whileTap={{ scale: 0.96 }}
                      transition={IOS_ICON_SPRING}
                      onClick={() => {
                        setMoreSheetOpen(false);
                        void logout();
                      }}
                      className="flex items-center gap-2.5 p-3 rounded-2xl bg-[var(--surface-2)]/75 border border-[var(--semantic-error)]/35 text-[var(--semantic-error)] text-xs font-semibold text-left"
                    >
                      <LogOut className="w-4 h-4 shrink-0" />
                      <span className="truncate">Trocar perfil / Sair</span>
                    </motion.button>
                  </div>
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )}

      {/* Toasts & Non-Focus Overlays (completely blocked/hidden while Focus Mode is active) */}
      {!focusModeOpen && (
        <>
          <div
            className={`no-print fixed z-[96] space-y-2 max-w-[calc(100vw-88px)] sm:max-w-sm w-full pointer-events-none ${
              isVerticalTopBar ? 'top-3.5 right-[66px] sm:right-[76px]' : 'top-16 sm:top-[72px] right-4'
            }`}
          >
            <AnimatePresence initial={false}>
              {toasts.map((t) => (
                <motion.div
                  key={t.id}
                  layout
                  initial={{ opacity: 0, x: 36, scale: 0.95 }}
                  animate={{ opacity: 1, x: 0, scale: 1 }}
                  exit={{ opacity: 0, x: 36, scale: 0.94 }}
                  transition={IOS_SHEET_SPRING}
                  className="pointer-events-auto rounded-2xl liquid-popover px-4 py-3 flex items-center justify-between gap-3 text-sm"
                >
                  <span>{t.message}</span>
                  <div className="flex items-center gap-2 shrink-0">
                    {t.undoAction && (
                      <button
                        type="button"
                        onClick={async () => {
                          await t.undoAction!();
                          dismissToast(t.id);
                        }}
                        className="text-xs font-semibold text-[var(--accent)] hover:underline"
                      >
                        Desfazer
                      </button>
                    )}
                    {t.actionLabel && t.onAction && (
                      <button
                        type="button"
                        onClick={() => {
                          t.onAction!();
                          dismissToast(t.id);
                        }}
                        className="text-xs font-semibold text-[var(--accent)] hover:underline"
                      >
                        {t.actionLabel}
                      </button>
                    )}
                    <button type="button" aria-label="Dispensar aviso" onClick={() => dismissToast(t.id)} className="text-[var(--text-tertiary)]">
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </motion.div>
              ))}
            </AnimatePresence>
          </div>

          <React.Suspense fallback={null}>
            {dockModalMounted && (
              <DockCustomizerModal open={dockCustomizerOpen} onClose={() => setDockCustomizerOpen(false)} />
            )}
            {dayDrawerMounted && <DayDetailDrawer />}
            {searchModalMounted && <GlobalSearchModal />}
            {practiceModalMounted && <PracticeLogModal />}
            {backupStatus && backupStatus.level !== 'ok' && <BackupReminderModal />}
            {onboardingModalMounted && <OnboardingGuideModal />}
            {updatesModalMounted && <UpdatesModal />}
            {pwaModalMounted && (
              <PWAInstallModal open={pwaModalOpen} onClose={() => setPwaModalOpen(false)} />
            )}
          </React.Suspense>
          <OfflineIndicator />
        </>
      )}
    </div>
  );
}
