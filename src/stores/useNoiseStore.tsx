import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  DEFAULT_ISLAND_NOISE_SETTINGS,
  MAX_MIX_TRACKS,
  NOISE_BY_ID,
  getNextNoiseId,
  normalizeIslandNoiseSettings,
  normalizeMixTracks,
  summarizeNoiseUsage,
  type IslandNoiseSettings,
  type NoiseId,
  type NoiseMix,
  type NoiseMixTrack,
  type NoiseUsageSummary,
} from '../shared/noiseCatalog';
import { noiseEngine, updateNoiseMediaSession } from '../lib/noiseEngine';
import { computePomodoroPhase } from '../shared/rules';
import { useAppStore } from './useAppStore';

interface PersistedNoiseState {
  favorites: NoiseId[];
  recents: NoiseId[];
  savedMixes: NoiseMix[];
  minutesBySound: Record<string, number>;
  masterVolume: number;
  lastTracks: NoiseMixTrack[];
  settings: IslandNoiseSettings;
}

const DEFAULT_PERSISTED: PersistedNoiseState = {
  favorites: [],
  recents: [],
  savedMixes: [],
  minutesBySound: {},
  masterVolume: 0.65,
  lastTracks: [{ id: 'chuva_leve', volume: NOISE_BY_ID.chuva_leve.defaultVolume }],
  settings: DEFAULT_ISLAND_NOISE_SETTINGS,
};

function getStorageKey(userId: number | string | null | undefined): string {
  return `nexo:noise-v1:${userId ?? 'guest'}`;
}

function readPersistedState(userId: number | string | null | undefined): PersistedNoiseState {
  if (typeof window === 'undefined') return DEFAULT_PERSISTED;
  try {
    const raw = window.localStorage.getItem(getStorageKey(userId));
    if (!raw) return DEFAULT_PERSISTED;
    const parsed = JSON.parse(raw) as Partial<PersistedNoiseState>;
    const favorites = Array.isArray(parsed.favorites)
      ? parsed.favorites.filter((id): id is NoiseId => typeof id === 'string' && id in NOISE_BY_ID)
      : [];
    const recents = Array.isArray(parsed.recents)
      ? parsed.recents.filter((id): id is NoiseId => typeof id === 'string' && id in NOISE_BY_ID).slice(0, 8)
      : [];
    const savedMixes: NoiseMix[] = Array.isArray(parsed.savedMixes)
      ? parsed.savedMixes
          .filter((m) => m && typeof m.id === 'string' && typeof m.name === 'string')
          .map((m) => ({
            id: m.id,
            name: m.name,
            description: m.description,
            tracks: normalizeMixTracks(m.tracks),
            createdAt: m.createdAt,
          }))
          .filter((m) => m.tracks.length > 0)
      : [];
    const lastTracks = normalizeMixTracks(parsed.lastTracks);
    const masterVolume = Number.isFinite(Number(parsed.masterVolume))
      ? Math.max(0, Math.min(1, Number(parsed.masterVolume)))
      : 0.65;
    return {
      favorites,
      recents,
      savedMixes,
      minutesBySound:
        parsed.minutesBySound && typeof parsed.minutesBySound === 'object' ? parsed.minutesBySound : {},
      masterVolume,
      lastTracks: lastTracks.length > 0 ? lastTracks : DEFAULT_PERSISTED.lastTracks,
      settings: normalizeIslandNoiseSettings(parsed.settings),
    };
  } catch {
    return DEFAULT_PERSISTED;
  }
}

export interface NoiseContextValue {
  tracks: NoiseMixTrack[];
  isPlaying: boolean;
  masterVolume: number;
  favorites: NoiseId[];
  recents: NoiseId[];
  savedMixes: NoiseMix[];
  sleepMinutes: number | null;
  sleepEndsAt: number | null;
  sleepRemainingSec: number | null;
  usage: NoiseUsageSummary;
  settings: IslandNoiseSettings;
  quickModalOpen: boolean;
  setQuickModalOpen: (open: boolean) => void;
  isExamModeActive: boolean;
  setExamModeActive: (active: boolean) => void;
  silencedByExamMode: boolean;
  // Playback actions
  toggleSound: (id: NoiseId) => void;
  playSingle: (id: NoiseId) => void;
  toggleInMix: (id: NoiseId) => void;
  removeTrack: (id: NoiseId) => void;
  setTrackVolume: (id: NoiseId, volume: number) => void;
  setMasterVolume: (volume: number) => void;
  playMix: (tracks: NoiseMixTrack[]) => void;
  togglePlayPause: () => void;
  pause: () => void;
  playNext: () => void;
  playPrev: () => void;
  // Sleep timer
  setSleepTimer: (minutes: number | null) => void;
  // Library actions
  toggleFavorite: (id: NoiseId) => void;
  saveCurrentMix: (name: string) => void;
  deleteSavedMix: (mixId: string) => void;
  // Settings
  updateSettings: (patch: Partial<IslandNoiseSettings>) => void;
  // Convenience for Recap/stats
  getMonthlyTopSoundLabel: () => string | null;
}

const NoiseContext = createContext<NoiseContextValue | null>(null);

export function NoiseProvider({ children }: { children: React.ReactNode }) {
  const { currentUser, runningTimer, elapsedSec, pomodoroConfig, route, focusModeOpen, pushToast } = useAppStore();
  const userId = currentUser?.id ?? null;
  const pomodoroState = useMemo(
    () => (runningTimer?.mode === 'pomodoro' ? computePomodoroPhase(elapsedSec, pomodoroConfig) : null),
    [runningTimer?.mode, elapsedSec, pomodoroConfig]
  );

  const [persisted, setPersisted] = useState<PersistedNoiseState>(() => readPersistedState(userId));
  // NEVER autoplay when opening the site.
  const [tracks, setTracks] = useState<NoiseMixTrack[]>(() => readPersistedState(userId).lastTracks);
  const [isPlaying, setIsPlaying] = useState(false);
  const [sleepMinutes, setSleepMinutes] = useState<number | null>(null);
  const [sleepEndsAt, setSleepEndsAt] = useState<number | null>(null);
  const [sleepRemainingSec, setSleepRemainingSec] = useState<number | null>(null);
  const [quickModalOpen, setQuickModalOpen] = useState(false);
  const [examModeActive, setExamModeActive] = useState(false);

  const prevUserIdRef = useRef(userId);
  const lastTimerRunningIdRef = useRef<number | null>(null);
  const lastPomoPhaseRef = useRef<string | null>(null);
  const pausedByExamRef = useRef(false);

  // Reload per-user noise data when user switches profile.
  useEffect(() => {
    if (prevUserIdRef.current === userId) return;
    prevUserIdRef.current = userId;
    noiseEngine.stopAll();
    setIsPlaying(false);
    const next = readPersistedState(userId);
    setPersisted(next);
    setTracks(next.lastTracks);
    setSleepMinutes(null);
    setSleepEndsAt(null);
    setSleepRemainingSec(null);
  }, [userId]);

  // Persist lightweight state to localStorage (works 100% offline & avoids spamming server DB).
  useEffect(() => {
    try {
      window.localStorage.setItem(getStorageKey(userId), JSON.stringify(persisted));
    } catch {
      // Ignore quota errors
    }
  }, [userId, persisted]);

  const silencedByExamMode = Boolean(persisted.settings.realExamMode && examModeActive);

  // Sync audio engine whenever playback/mix/volume changes.
  useEffect(() => {
    noiseEngine.sync(tracks, isPlaying && !silencedByExamMode, persisted.masterVolume);
  }, [tracks, isPlaying, silencedByExamMode, persisted.masterVolume]);

  // Silence cleanly if realExamMode activates while audio is playing.
  useEffect(() => {
    if (silencedByExamMode && isPlaying) {
      pausedByExamRef.current = true;
      setIsPlaying(false);
      pushToast({ message: 'Modo prova real ativado — ruídos silenciados.', tone: 'info' });
    } else if (!examModeActive && pausedByExamRef.current) {
      pausedByExamRef.current = false;
    }
  }, [silencedByExamMode, examModeActive, isPlaying, pushToast]);

  // Track listening minutes per sound ("Meu som ideal") every 30s while playing.
  useEffect(() => {
    if (!isPlaying || silencedByExamMode || tracks.length === 0) return;
    const id = window.setInterval(() => {
      setPersisted((prev) => {
        const nextMinutes = { ...prev.minutesBySound };
        for (const t of tracks) {
          nextMinutes[t.id] = (nextMinutes[t.id] ?? 0) + 0.5;
        }
        return { ...prev, minutesBySound: nextMinutes };
      });
    }, 30_000);
    return () => window.clearInterval(id);
  }, [isPlaying, silencedByExamMode, tracks]);

  // Sleep timer with smooth 12-second fade-out.
  useEffect(() => {
    if (!sleepEndsAt || !isPlaying) {
      noiseEngine.setFadeOutMultiplier(1);
      setSleepRemainingSec(null);
      return;
    }
    const tick = () => {
      const remMs = sleepEndsAt - Date.now();
      if (remMs <= 0) {
        setIsPlaying(false);
        setSleepMinutes(null);
        setSleepEndsAt(null);
        setSleepRemainingSec(null);
        noiseEngine.setFadeOutMultiplier(1);
        pushToast({ message: 'Timer de desligamento concluído — ruídos pausados.', tone: 'info' });
        return;
      }
      setSleepRemainingSec(Math.ceil(remMs / 1000));
      if (remMs <= 12_000) {
        noiseEngine.setFadeOutMultiplier(Math.max(0.01, remMs / 12_000));
      } else {
        noiseEngine.setFadeOutMultiplier(1);
      }
    };
    tick();
    const iid = window.setInterval(tick, 1000);
    return () => window.clearInterval(iid);
  }, [sleepEndsAt, isPlaying, pushToast]);

  const recordRecents = useCallback((ids: NoiseId[]) => {
    setPersisted((prev) => {
      const merged = [...ids, ...prev.recents.filter((r) => !ids.includes(r))].slice(0, 8);
      return { ...prev, recents: merged };
    });
  }, []);

  const setLastTracks = useCallback((nextTracks: NoiseMixTrack[]) => {
    setPersisted((prev) => ({ ...prev, lastTracks: nextTracks }));
  }, []);

  const playSingle = useCallback(
    (id: NoiseId) => {
      if (silencedByExamMode) {
        pushToast({ message: 'Desative o "Modo prova real" para ouvir ruídos durante o simulado.', tone: 'info' });
        return;
      }
      const next: NoiseMixTrack[] = [{ id, volume: NOISE_BY_ID[id].defaultVolume }];
      setTracks(next);
      setLastTracks(next);
      setIsPlaying(true);
      recordRecents([id]);
    },
    [silencedByExamMode, pushToast, recordRecents, setLastTracks]
  );

  const toggleSound = useCallback(
    (id: NoiseId) => {
      if (tracks.length === 1 && tracks[0].id === id && isPlaying) {
        setIsPlaying(false);
        return;
      }
      if (tracks.length === 1 && tracks[0].id === id && !isPlaying) {
        if (silencedByExamMode) {
          pushToast({ message: 'Desative o "Modo prova real" para ouvir ruídos durante o simulado.', tone: 'info' });
          return;
        }
        setIsPlaying(true);
        recordRecents([id]);
        return;
      }
      playSingle(id);
    },
    [tracks, isPlaying, silencedByExamMode, pushToast, playSingle, recordRecents]
  );

  const toggleInMix = useCallback(
    (id: NoiseId) => {
      setTracks((prev) => {
        const exists = prev.some((t) => t.id === id);
        if (exists) {
          const next = prev.filter((t) => t.id !== id);
          if (next.length === 0) setIsPlaying(false);
          else setLastTracks(next);
          return next;
        }
        if (prev.length >= MAX_MIX_TRACKS) {
          pushToast({ message: `O mixer aceita até ${MAX_MIX_TRACKS} sons ao mesmo tempo.`, tone: 'info' });
          return prev;
        }
        const next = [...prev, { id, volume: NOISE_BY_ID[id].defaultVolume }];
        setLastTracks(next);
        recordRecents([id]);
        if (!silencedByExamMode) setIsPlaying(true);
        return next;
      });
    },
    [pushToast, recordRecents, setLastTracks, silencedByExamMode]
  );

  const removeTrack = useCallback(
    (id: NoiseId) => {
      setTracks((prev) => {
        const next = prev.filter((t) => t.id !== id);
        if (next.length === 0) setIsPlaying(false);
        else setLastTracks(next);
        return next;
      });
    },
    [setLastTracks]
  );

  const setTrackVolume = useCallback(
    (id: NoiseId, volume: number) => {
      const clamped = Math.max(0, Math.min(1, volume));
      setTracks((prev) => {
        const next = prev.map((t) => (t.id === id ? { ...t, volume: clamped } : t));
        setLastTracks(next);
        return next;
      });
    },
    [setLastTracks]
  );

  const setMasterVolume = useCallback((volume: number) => {
    const clamped = Math.max(0, Math.min(1, volume));
    setPersisted((prev) => ({ ...prev, masterVolume: clamped }));
  }, []);

  const playMix = useCallback(
    (mixTracks: NoiseMixTrack[]) => {
      if (silencedByExamMode) {
        pushToast({ message: 'Desative o "Modo prova real" para ouvir ruídos durante o simulado.', tone: 'info' });
        return;
      }
      const clean = normalizeMixTracks(mixTracks);
      if (clean.length === 0) return;
      setTracks(clean);
      setLastTracks(clean);
      setIsPlaying(true);
      recordRecents(clean.map((t) => t.id));
    },
    [silencedByExamMode, pushToast, recordRecents, setLastTracks]
  );

  const togglePlayPause = useCallback(() => {
    if (!isPlaying) {
      if (silencedByExamMode) {
        pushToast({ message: 'Desative o "Modo prova real" para ouvir ruídos durante o simulado.', tone: 'info' });
        return;
      }
      if (tracks.length === 0) {
        playSingle('chuva_leve');
        return;
      }
      setIsPlaying(true);
      return;
    }
    setIsPlaying(false);
  }, [isPlaying, silencedByExamMode, tracks.length, playSingle, pushToast]);

  const pause = useCallback(() => setIsPlaying(false), []);

  const playNext = useCallback(() => {
    const nextId = getNextNoiseId(tracks[0]?.id ?? null, 1);
    playSingle(nextId);
  }, [tracks, playSingle]);

  const playPrev = useCallback(() => {
    const prevId = getNextNoiseId(tracks[0]?.id ?? null, -1);
    playSingle(prevId);
  }, [tracks, playSingle]);

  const setSleepTimer = useCallback((minutes: number | null) => {
    if (!minutes || minutes <= 0) {
      setSleepMinutes(null);
      setSleepEndsAt(null);
      setSleepRemainingSec(null);
      noiseEngine.setFadeOutMultiplier(1);
      return;
    }
    setSleepMinutes(minutes);
    setSleepEndsAt(Date.now() + minutes * 60 * 1000);
  }, []);

  const toggleFavorite = useCallback((id: NoiseId) => {
    setPersisted((prev) => {
      const exists = prev.favorites.includes(id);
      const favorites = exists ? prev.favorites.filter((f) => f !== id) : [id, ...prev.favorites];
      return { ...prev, favorites };
    });
  }, []);

  const saveCurrentMix = useCallback(
    (name: string) => {
      const cleanName = name.trim();
      if (!cleanName || tracks.length === 0) return;
      const newMix: NoiseMix = {
        id: `mix-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: cleanName.slice(0, 48),
        tracks: tracks.slice(0, MAX_MIX_TRACKS).map((t) => ({ ...t })),
        createdAt: Date.now(),
      };
      setPersisted((prev) => ({ ...prev, savedMixes: [newMix, ...prev.savedMixes] }));
      pushToast({ message: `Mix "${newMix.name}" salvo.`, tone: 'success' });
    },
    [tracks, pushToast]
  );

  const deleteSavedMix = useCallback((mixId: string) => {
    setPersisted((prev) => ({
      ...prev,
      savedMixes: prev.savedMixes.filter((m) => m.id !== mixId),
    }));
  }, []);

  const updateSettings = useCallback((patch: Partial<IslandNoiseSettings>) => {
    setPersisted((prev) => ({
      ...prev,
      settings: normalizeIslandNoiseSettings({ ...prev.settings, ...patch }),
    }));
  }, []);

  // Integration: "tocar com o timer" + Pomodoro focus/break sound switching.
  useEffect(() => {
    const activeTimerId = runningTimer && !runningTimer.paused_at ? runningTimer.id : null;
    const prevTimerId = lastTimerRunningIdRef.current;
    lastTimerRunningIdRef.current = activeTimerId;

    if (!persisted.settings.playWithTimer) return;
    if (silencedByExamMode) return;

    if (activeTimerId !== null && prevTimerId === null) {
      if (runningTimer?.mode === 'pomodoro' && pomodoroState) {
        const phaseSound =
          pomodoroState.phase === 'focus'
            ? persisted.settings.pomodoroFocusSoundId
            : persisted.settings.pomodoroBreakSoundId;
        if (phaseSound === 'none') {
          setIsPlaying(false);
        } else {
          playSingle(phaseSound);
        }
        lastPomoPhaseRef.current = pomodoroState.phase;
      } else if (!isPlaying) {
        setIsPlaying(true);
      }
      return;
    }

    if (activeTimerId === null && prevTimerId !== null && isPlaying) {
      setIsPlaying(false);
      lastPomoPhaseRef.current = null;
    }
  }, [
    runningTimer,
    pomodoroState,
    persisted.settings.playWithTimer,
    persisted.settings.pomodoroFocusSoundId,
    persisted.settings.pomodoroBreakSoundId,
    silencedByExamMode,
    isPlaying,
    playSingle,
  ]);

  useEffect(() => {
    if (!persisted.settings.playWithTimer || silencedByExamMode) return;
    if (!runningTimer || runningTimer.paused_at || runningTimer.mode !== 'pomodoro' || !pomodoroState) return;
    if (lastPomoPhaseRef.current === pomodoroState.phase) return;
    lastPomoPhaseRef.current = pomodoroState.phase;
    const target =
      pomodoroState.phase === 'focus'
        ? persisted.settings.pomodoroFocusSoundId
        : persisted.settings.pomodoroBreakSoundId;
    if (target === 'none') {
      setIsPlaying(false);
    } else {
      playSingle(target);
    }
  }, [
    runningTimer,
    pomodoroState,
    persisted.settings.playWithTimer,
    persisted.settings.pomodoroFocusSoundId,
    persisted.settings.pomodoroBreakSoundId,
    silencedByExamMode,
    playSingle,
  ]);

  // Media Session API integration (lock screen controls + cover art).
  useEffect(() => {
    updateNoiseMediaSession(tracks, isPlaying, {
      onPlay: togglePlayPause,
      onPause: pause,
      onPrev: playPrev,
      onNext: playNext,
    });
  }, [tracks, isPlaying, togglePlayPause, pause, playPrev, playNext]);

  // Clean up on unmount.
  useEffect(() => {
    return () => {
      noiseEngine.stopAll();
    };
  }, []);

  // Global search / quick action bridge: window event 'nexo:noise-action'
  useEffect(() => {
    const onNoiseAction = (ev: Event) => {
      const detail = (ev as CustomEvent<{ action: 'play' | 'pause' | 'toggle' | 'open-popup'; soundId?: NoiseId }>).detail;
      if (!detail) return;
      if (detail.action === 'open-popup') setQuickModalOpen(true);
      else if (detail.action === 'pause') pause();
      else if (detail.action === 'toggle') togglePlayPause();
      else if (detail.action === 'play' && detail.soundId) playSingle(detail.soundId);
    };
    window.addEventListener('nexo:noise-action', onNoiseAction);
    return () => window.removeEventListener('nexo:noise-action', onNoiseAction);
  }, [pause, togglePlayPause, playSingle]);

  const usage = useMemo(() => summarizeNoiseUsage(persisted.minutesBySound), [persisted.minutesBySound]);

  const getMonthlyTopSoundLabel = useCallback(() => {
    if (!usage.topSoundName || usage.topSoundMinutes <= 0) return null;
    return `${usage.topSoundName} · ${usage.topSoundMinutes} min`;
  }, [usage]);

  // Suppress ambient notification bubbles on exam/focus views.
  const value = useMemo<NoiseContextValue>(
    () => ({
      tracks,
      isPlaying,
      masterVolume: persisted.masterVolume,
      favorites: persisted.favorites,
      recents: persisted.recents,
      savedMixes: persisted.savedMixes,
      sleepMinutes,
      sleepEndsAt,
      sleepRemainingSec,
      usage,
      settings: persisted.settings,
      quickModalOpen,
      setQuickModalOpen,
      isExamModeActive: examModeActive || focusModeOpen || route.startsWith('/simulados') || route.startsWith('/enem'),
      setExamModeActive,
      silencedByExamMode,
      toggleSound,
      playSingle,
      toggleInMix,
      removeTrack,
      setTrackVolume,
      setMasterVolume,
      playMix,
      togglePlayPause,
      pause,
      playNext,
      playPrev,
      setSleepTimer,
      toggleFavorite,
      saveCurrentMix,
      deleteSavedMix,
      updateSettings,
      getMonthlyTopSoundLabel,
    }),
    [
      tracks,
      isPlaying,
      persisted,
      sleepMinutes,
      sleepEndsAt,
      sleepRemainingSec,
      usage,
      quickModalOpen,
      examModeActive,
      focusModeOpen,
      route,
      silencedByExamMode,
      toggleSound,
      playSingle,
      toggleInMix,
      removeTrack,
      setTrackVolume,
      setMasterVolume,
      playMix,
      togglePlayPause,
      pause,
      playNext,
      playPrev,
      setSleepTimer,
      toggleFavorite,
      saveCurrentMix,
      deleteSavedMix,
      updateSettings,
      getMonthlyTopSoundLabel,
    ]
  );

  return <NoiseContext.Provider value={value}>{children}</NoiseContext.Provider>;
}

export function useNoiseStore(): NoiseContextValue {
  const ctx = useContext(NoiseContext);
  if (!ctx) throw new Error('useNoiseStore must be used inside NoiseProvider');
  return ctx;
}
