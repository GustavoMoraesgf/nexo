import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertTriangle,
  Headphones,
  Heart,
  Moon,
  Pause,
  Play,
  Plus,
  Search,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  MAX_MIX_TRACKS,
  NOISE_BY_ID,
  NOISE_CATALOG,
  type NoiseCategory,
  type NoiseId,
  findNoiseMatchesByQuery,
} from '../shared/noiseCatalog';
import { useNoiseStore } from '../stores/useNoiseStore';
import { useAppStore } from '../stores/useAppStore';
import { NoiseCover, NoiseEqualizerBars } from './NoiseCover';
import { IOS_SHEET_SPRING } from './motionConfig';

const SLEEP_OPTIONS = [15, 30, 45, 60] as const;

type QuickTab = 'todos' | 'favoritos' | NoiseCategory;

function formatSleepShort(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function NoiseQuickModal() {
  const {
    tracks,
    isPlaying,
    masterVolume,
    favorites,
    sleepMinutes,
    sleepRemainingSec,
    quickModalOpen,
    setQuickModalOpen,
    silencedByExamMode,
    settings,
    toggleSound,
    toggleInMix,
    removeTrack,
    setTrackVolume,
    setMasterVolume,
    togglePlayPause,
    setSleepTimer,
    toggleFavorite,
  } = useNoiseStore();
  const { navigate } = useAppStore();

  const [tab, setTab] = useState<QuickTab>('todos');
  const [query, setQuery] = useState('');

  useEffect(() => {
    if (!quickModalOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setQuickModalOpen(false);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [quickModalOpen, setQuickModalOpen]);

  const filtered = useMemo(() => {
    const trimmed = query.trim();
    const base = trimmed ? findNoiseMatchesByQuery(trimmed) : NOISE_CATALOG;
    if (tab === 'favoritos') return base.filter((s) => favorites.includes(s.id));
    if (tab === 'ambientes' || tab === 'cores' || tab === 'experimental') {
      return base.filter((s) => s.category === tab);
    }
    return base;
  }, [query, tab, favorites]);

  const trackIds = useMemo(() => tracks.map((t) => t.id), [tracks]);
  const isSelected = (id: NoiseId) => trackIds.includes(id);

  if (typeof document === 'undefined') return null;

  return createPortal(
    <AnimatePresence>
      {quickModalOpen && (
        <motion.div
          key="noise-quick-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          onClick={() => setQuickModalOpen(false)}
          className="no-print fixed inset-0 z-[140] bg-black/55 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5"
          role="dialog"
          aria-modal="true"
          aria-label="Ruídos e Mixer Rápido"
        >
          <motion.div
            key="noise-quick-panel"
            initial={{ opacity: 0, scale: 0.94, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 10 }}
            transition={IOS_SHEET_SPRING}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl max-h-[86vh] rounded-[28px] liquid-popover border border-white/15 shadow-2xl flex flex-col overflow-hidden"
          >
            {/* Header */}
            <div className="px-5 py-4 border-b border-[var(--border-hairline)] flex items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-2xl overflow-hidden shrink-0 ring-1 ring-white/15">
                  <NoiseCover
                    ids={trackIds.length > 0 ? trackIds : ['chuva_leve']}
                    playing={isPlaying}
                    animated={settings.animatedCovers}
                    size="fill"
                  />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h2 className="text-sm font-display font-bold truncate">Ruídos & Mixer</h2>
                    {isPlaying && <NoiseEqualizerBars playing animated={settings.animatedCovers} />}
                  </div>
                  <p className="text-[11px] text-[var(--text-tertiary)] truncate">
                    Controle rápido sem sair desta tela
                    {sleepRemainingSec !== null && isPlaying
                      ? ` · desliga em ${formatSleepShort(sleepRemainingSec)}`
                      : ''}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setQuickModalOpen(false);
                    navigate('/ruidos');
                  }}
                  className="hidden sm:inline-flex px-3 py-1.5 rounded-full bg-[var(--surface-2)] hover:bg-[var(--surface-3)] text-[11px] font-semibold"
                >
                  Página completa
                </button>
                <button
                  type="button"
                  onClick={() => setQuickModalOpen(false)}
                  aria-label="Fechar janela de ruídos"
                  className="w-8 h-8 rounded-full hover:bg-[var(--surface-2)] flex items-center justify-center text-[var(--text-secondary)]"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {silencedByExamMode && (
              <div className="mx-5 mt-3 rounded-2xl bg-[var(--semantic-warning)]/15 border border-[var(--semantic-warning)]/35 px-3.5 py-2 flex items-center gap-2 text-xs text-[var(--semantic-warning)]">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>Modo prova real ativo: ruídos silenciados durante esta prova/simulado.</span>
              </div>
            )}

            {/* Active mixer summary */}
            <div className="px-5 py-3 border-b border-[var(--border-hairline)] space-y-2.5 shrink-0 bg-[var(--surface-1)]/40">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={togglePlayPause}
                  disabled={silencedByExamMode}
                  aria-label={isPlaying ? 'Pausar ruídos' : 'Tocar ruídos'}
                  className="w-9 h-9 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] flex items-center justify-center shrink-0 disabled:opacity-45"
                >
                  {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
                </button>
                <button
                  type="button"
                  onClick={() => setMasterVolume(masterVolume === 0 ? 0.65 : 0)}
                  aria-label={masterVolume === 0 ? 'Ativar áudio' : 'Silenciar volume geral'}
                  className="text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                >
                  {masterVolume === 0 ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                </button>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.01}
                  value={masterVolume}
                  onChange={(e) => setMasterVolume(Number(e.target.value))}
                  aria-label="Volume geral dos ruídos"
                  className="flex-1 accent-[var(--accent)] h-1.5 cursor-pointer"
                />
                <span className="text-[11px] font-mono-tabular text-[var(--text-tertiary)] w-8 text-right">
                  {Math.round(masterVolume * 100)}%
                </span>
              </div>

              {tracks.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {tracks.map((track) => {
                    const meta = NOISE_BY_ID[track.id];
                    if (!meta) return null;
                    return (
                      <div
                        key={track.id}
                        className="rounded-xl bg-[var(--surface-2)]/70 px-2.5 py-1.5 flex items-center gap-2"
                      >
                        <span className="text-[11px] font-semibold truncate w-24">{meta.name}</span>
                        <input
                          type="range"
                          min={0}
                          max={1}
                          step={0.01}
                          value={track.volume}
                          onChange={(e) => setTrackVolume(track.id, Number(e.target.value))}
                          aria-label={`Volume de ${meta.name}`}
                          className="flex-1 accent-[var(--accent)] h-1 cursor-pointer"
                        />
                        {tracks.length > 1 && (
                          <button
                            type="button"
                            onClick={() => removeTrack(track.id)}
                            aria-label={`Remover ${meta.name} do mixer`}
                            className="p-0.5 rounded-full hover:bg-[var(--surface-3)] text-[var(--text-tertiary)]"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <span className="text-[var(--text-tertiary)]">
                  Mixer: {tracks.length}/{MAX_MIX_TRACKS} sons simultâneos
                </span>
                <div className="flex items-center gap-1">
                  <Moon className="w-3.5 h-3.5 text-[var(--text-tertiary)] mr-0.5" />
                  {SLEEP_OPTIONS.map((min) => {
                    const active = sleepMinutes === min;
                    return (
                      <button
                        key={min}
                        type="button"
                        onClick={() => setSleepTimer(active ? null : min)}
                        className={`px-2 py-0.5 rounded-full font-semibold transition-colors ${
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
              </div>
            </div>

            {/* Search & filters */}
            <div className="px-5 py-3 flex flex-col sm:flex-row sm:items-center gap-2.5 shrink-0">
              <div className="relative flex-1">
                <Search className="w-3.5 h-3.5 text-[var(--text-tertiary)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Buscar som (ex.: chuva, marrom, ondas)..."
                  className="w-full h-8 pl-8 pr-3 rounded-full bg-[var(--surface-2)]/80 border border-[var(--border-hairline)] text-xs outline-none focus:border-[var(--accent)]"
                />
              </div>
              <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
                {(
                  [
                    ['todos', 'Todos'],
                    ['favoritos', 'Favoritos'],
                    ['ambientes', 'Ambientes'],
                    ['cores', 'Cores'],
                    ['experimental', 'Exp.'],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setTab(key)}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-semibold whitespace-nowrap transition-colors ${
                      tab === key
                        ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                        : 'bg-[var(--surface-2)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {/* Sounds grid */}
            <div className="px-5 pb-5 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {filtered.map((sound) => {
                const active = isSelected(sound.id);
                const playingThis = active && isPlaying;
                const fav = favorites.includes(sound.id);
                return (
                  <div
                    key={sound.id}
                    className={`rounded-2xl p-2.5 border transition-colors flex items-center gap-2.5 ${
                      active
                        ? 'border-[var(--accent)]/55 bg-[var(--accent-soft)]/35'
                        : 'border-[var(--border-hairline)] bg-[var(--surface-2)]/55'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => toggleSound(sound.id)}
                      className="w-11 h-11 rounded-xl overflow-hidden shrink-0 relative ring-1 ring-white/15"
                      aria-label={playingThis ? `Pausar ${sound.name}` : `Tocar ${sound.name}`}
                    >
                      <NoiseCover
                        ids={[sound.id]}
                        playing={playingThis}
                        animated={settings.animatedCovers}
                        size="fill"
                      />
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleSound(sound.id)}
                      className="flex-1 min-w-0 text-left"
                    >
                      <div className="text-xs font-semibold truncate flex items-center gap-1">
                        <span className="truncate">{sound.name}</span>
                        {sound.requiresHeadphones && (
                          <Headphones
                            className="w-3 h-3 text-[var(--semantic-warning)] shrink-0"
                            aria-label="Requer fones de ouvido"
                          />
                        )}
                      </div>
                      <div className="text-[10.5px] text-[var(--text-tertiary)] truncate">
                        {sound.category === 'ambientes'
                          ? 'Ambiente'
                          : sound.category === 'cores'
                            ? 'Cor de ruído'
                            : 'Experimental'}
                      </div>
                    </button>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => toggleFavorite(sound.id)}
                        aria-label={fav ? `Remover ${sound.name} dos favoritos` : `Favoritar ${sound.name}`}
                        className="p-1.5 rounded-full hover:bg-[var(--surface-3)]"
                      >
                        <Heart
                          className={`w-3.5 h-3.5 ${
                            fav ? 'fill-[var(--accent)] text-[var(--accent)]' : 'text-[var(--text-tertiary)]'
                          }`}
                        />
                      </button>
                      <button
                        type="button"
                        onClick={() => toggleInMix(sound.id)}
                        aria-label={active ? `Tirar ${sound.name} do mixer` : `Somar ${sound.name} no mixer`}
                        className={`p-1.5 rounded-full transition-colors ${
                          active
                            ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                            : 'bg-[var(--surface-3)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        {playingThis ? <Pause className="w-3 h-3" /> : <Plus className="w-3 h-3" />}
                      </button>
                    </div>
                  </div>
                );
              })}
              {filtered.length === 0 && (
                <div className="col-span-full py-8 text-center text-xs text-[var(--text-tertiary)]">
                  Nenhum som encontrado para esse filtro.
                </div>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
}
