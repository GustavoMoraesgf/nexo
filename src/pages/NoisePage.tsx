import React, { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  Play,
  Pause,
  Star,
  Volume2,
  VolumeX,
  Plus,
  X,
  Clock,
  Headphones,
  Bookmark,
  Trash2,
  SlidersHorizontal,
  Sparkles,
  Search,
} from 'lucide-react';
import {
  MAX_MIX_TRACKS,
  NOISE_BY_ID,
  NOISE_CATALOG,
  NOISE_CATEGORY_META,
  PRESET_MIXES,
  findNoiseMatchesByQuery,
  type NoiseCategory,
  type NoiseDefinition,
  type NoiseMix,
} from '../shared/noiseCatalog';
import { useNoiseStore } from '../stores/useNoiseStore';
import { NoiseCover, NoiseEqualizerBars } from '../components/NoiseCover';
import { IOS_ICON_SPRING } from '../components/motionConfig';
import { SegmentedPills } from '../components/MotionPrimitives';

type FilterTab = 'todos' | 'favoritos' | 'recentes' | 'cores' | 'ambientes' | 'experimental' | 'mixes';

const SLEEP_OPTIONS = [
  { label: 'Desl.', value: null },
  { label: '15 min', value: 15 },
  { label: '30 min', value: 30 },
  { label: '45 min', value: 45 },
  { label: '60 min', value: 60 },
  { label: '90 min', value: 90 },
];

function formatSleepCountdown(sec: number | null): string {
  if (!sec || sec <= 0) return '';
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function NoisePage() {
  const {
    tracks,
    isPlaying,
    masterVolume,
    favorites,
    recents,
    savedMixes,
    sleepMinutes,
    sleepRemainingSec,
    usage,
    settings,
    silencedByExamMode,
    toggleSound,
    toggleInMix,
    removeTrack,
    setTrackVolume,
    setMasterVolume,
    playMix,
    togglePlayPause,
    setSleepTimer,
    toggleFavorite,
    saveCurrentMix,
    deleteSavedMix,
  } = useNoiseStore();

  const [tab, setTab] = useState<FilterTab>('todos');
  const [query, setQuery] = useState('');
  const [mixName, setMixName] = useState('');
  const [savingMix, setSavingMix] = useState(false);

  const activeIds = useMemo(() => new Set(tracks.map((t) => t.id)), [tracks]);

  const filteredSounds = useMemo<NoiseDefinition[]>(() => {
    let base = query.trim() ? findNoiseMatchesByQuery(query) : NOISE_CATALOG;
    if (tab === 'favoritos') base = base.filter((n) => favorites.includes(n.id));
    else if (tab === 'recentes') {
      base = recents.map((id) => NOISE_BY_ID[id]).filter((n) => base.some((b) => b.id === n.id));
    } else if (tab === 'cores' || tab === 'ambientes' || tab === 'experimental') {
      base = base.filter((n) => n.category === tab);
    }
    return base;
  }, [tab, query, favorites, recents]);

  const groupedSounds = useMemo(() => {
    if (tab !== 'todos' || query.trim()) return null;
    const groups: Record<NoiseCategory, NoiseDefinition[]> = {
      ambientes: [],
      cores: [],
      experimental: [],
    };
    for (const s of filteredSounds) groups[s.category].push(s);
    return groups;
  }, [tab, query, filteredSounds]);

  const handleSaveMix = (e: React.FormEvent) => {
    e.preventDefault();
    if (!mixName.trim()) return;
    saveCurrentMix(mixName);
    setMixName('');
    setSavingMix(false);
  };

  const renderSoundCard = (def: NoiseDefinition) => {
    const inMix = activeIds.has(def.id);
    const activeTrack = tracks.find((t) => t.id === def.id);
    const isCardPlaying = inMix && isPlaying;
    const isFav = favorites.includes(def.id);

    return (
      <div
        key={def.id}
        className={`rounded-[22px] liquid-glass p-4 h-full flex flex-col gap-3 border transition-colors ${
          isCardPlaying
            ? 'border-[var(--accent)]/45 shadow-[0_8px_28px_color-mix(in_srgb,var(--accent)_14%,transparent)]'
            : 'border-[var(--border-hairline)]'
        }`}
      >
        <div className="flex items-start gap-3.5">
          <NoiseCover
            ids={[def.id]}
            playing={isCardPlaying}
            animated={settings.animatedCovers}
            size="md"
          />

          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <h3 className="text-sm font-semibold text-[var(--text-primary)] truncate">{def.name}</h3>
                  {isCardPlaying && (
                    <NoiseEqualizerBars playing={true} animated={settings.animatedCovers} className="text-[var(--accent)] shrink-0" />
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-1.5 mt-0.5 text-[11px] text-[var(--text-tertiary)]">
                  <span>{NOISE_CATEGORY_META[def.category].label}</span>
                  {def.requiresHeadphones && (
                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-amber-500/15 text-amber-500 font-medium text-[10px]">
                      <Headphones className="w-3 h-3" /> Requer fones
                    </span>
                  )}
                </div>
              </div>

              <button
                type="button"
                onClick={() => toggleFavorite(def.id)}
                aria-label={isFav ? `Remover ${def.name} dos favoritos` : `Favoritar ${def.name}`}
                className={`p-1.5 rounded-full transition-colors ${
                  isFav ? 'text-amber-400 bg-amber-400/10' : 'text-[var(--text-tertiary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-2)]/70'
                }`}
              >
                <Star className="w-4 h-4" fill={isFav ? 'currentColor' : 'none'} />
              </button>
            </div>

            <p className="text-xs text-[var(--text-secondary)] leading-relaxed line-clamp-2">{def.description}</p>
          </div>
        </div>

        {/* Actions */}
        <div className="flex items-center gap-2">
          <motion.button
            type="button"
            whileTap={{ scale: 0.96 }}
            transition={IOS_ICON_SPRING}
            onClick={() => toggleSound(def.id)}
            className={`flex-1 inline-flex items-center justify-center gap-1.5 h-9 rounded-full text-xs font-semibold transition-colors ${
              isCardPlaying
                ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                : 'bg-[var(--surface-2)]/85 text-[var(--text-primary)] hover:bg-[var(--accent-soft)] hover:text-[var(--accent)]'
            }`}
          >
            {isCardPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            {isCardPlaying ? 'Pausar' : 'Tocar'}
          </motion.button>

          <button
            type="button"
            onClick={() => toggleInMix(def.id)}
            title={inMix ? 'Remover do mixer' : 'Adicionar ao mixer (até 4 sons)'}
            className={`inline-flex items-center justify-center gap-1 h-9 px-3 rounded-full text-xs font-medium border transition-colors ${
              inMix
                ? 'border-[var(--accent)]/40 bg-[var(--accent-soft)] text-[var(--accent)]'
                : 'border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-2)]/60'
            }`}
          >
            {inMix ? <X className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
            <span className="hidden sm:inline">{inMix ? 'No mix' : 'Mix'}</span>
          </button>
        </div>

        {/* Always-visible brief usage info */}
        <div className="rounded-2xl bg-[var(--surface-2)]/50 border border-[var(--border-hairline)]/80 px-3 py-2.5 space-y-1 text-[11px] leading-snug mt-auto">
          <div>
            <span className="font-semibold text-[var(--text-primary)]">Indicado para: </span>
            <span className="text-[var(--text-secondary)]">{def.whenHelps}</span>
          </div>
          <div>
            <span className="font-semibold text-[var(--text-primary)]">Evitar: </span>
            <span className="text-[var(--text-secondary)]">{def.whenAvoid}</span>
          </div>
          {def.syntheticNote && (
            <div className="text-[10.5px] text-amber-500/90 pt-0.5">
              {def.syntheticNote}
            </div>
          )}
        </div>

        {/* Per-track volume when active in mixer */}
        {activeTrack && (
          <div className="flex items-center gap-2.5 pt-0.5">
            <Volume2 className="w-3.5 h-3.5 text-[var(--text-tertiary)] shrink-0" />
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={activeTrack.volume}
              onChange={(e) => setTrackVolume(def.id, Number(e.target.value))}
              aria-label={`Volume de ${def.name}`}
              className="flex-1 accent-[var(--accent)] h-1.5 cursor-pointer"
            />
            <span className="text-[11px] font-mono-tabular text-[var(--text-secondary)] w-8 text-right">
              {Math.round(activeTrack.volume * 100)}%
            </span>
          </div>
        )}
      </div>
    );
  };

  const renderMixCard = (mix: NoiseMix, removable = false) => {
    const isCurrent =
      tracks.length === mix.tracks.length &&
      mix.tracks.every((mt) => tracks.some((t) => t.id === mt.id));
    return (
      <div
        key={mix.id}
        className={`rounded-[22px] liquid-glass p-4 border flex items-center gap-3.5 transition-colors ${
          isCurrent && isPlaying ? 'border-[var(--accent)]/45' : 'border-[var(--border-hairline)]'
        }`}
      >
        <NoiseCover
          ids={mix.tracks.map((t) => t.id)}
          playing={isCurrent && isPlaying}
          animated={settings.animatedCovers}
          size="md"
        />
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-semibold text-[var(--text-primary)] truncate">{mix.name}</h3>
            {isCurrent && isPlaying && (
              <NoiseEqualizerBars playing={true} animated={settings.animatedCovers} className="text-[var(--accent)]" />
            )}
          </div>
          <p className="text-[11px] text-[var(--text-tertiary)] truncate">
            {mix.tracks.map((t) => NOISE_BY_ID[t.id].shortName).join(' + ')}
          </p>
          {mix.description && (
            <p className="text-[11.5px] text-[var(--text-secondary)] line-clamp-2">{mix.description}</p>
          )}
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => (isCurrent && isPlaying ? togglePlayPause() : playMix(mix.tracks))}
            className={`w-9 h-9 rounded-full flex items-center justify-center transition-colors ${
              isCurrent && isPlaying
                ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                : 'bg-[var(--surface-2)] text-[var(--text-primary)] hover:bg-[var(--accent-soft)] hover:text-[var(--accent)]'
            }`}
            aria-label={`Tocar mix ${mix.name}`}
          >
            {isCurrent && isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
          </button>
          {removable && (
            <button
              type="button"
              onClick={() => deleteSavedMix(mix.id)}
              className="w-9 h-9 rounded-full flex items-center justify-center text-[var(--text-tertiary)] hover:text-[var(--semantic-error)] hover:bg-[var(--semantic-error)]/10 transition-colors"
              aria-label={`Excluir mix ${mix.name}`}
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-6 pb-20">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div className="space-y-1.5">
          <h1 className="text-2xl sm:text-3xl font-display font-bold tracking-tight text-[var(--text-primary)]">
            Ruídos & Ambientes
          </h1>
          <p className="text-sm text-[var(--text-secondary)] max-w-2xl">
            Sons contínuos sintetizados no seu dispositivo (funciona offline, sem baixar áudio). Use em{' '}
            <strong className="text-[var(--text-primary)]">volume baixo</strong> — o efeito varia entre pessoas e a
            evidência científica é limitada.
          </p>
        </div>

        {/* Meu som ideal */}
        {usage.topSoundId && (
          <div className="rounded-[20px] liquid-glass px-4 py-3 flex items-center gap-3 border border-[var(--border-hairline)] shrink-0">
            <NoiseCover ids={[usage.topSoundId]} playing={false} animated={false} size="sm" />
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-wider text-[var(--accent)]">
                <Sparkles className="w-3 h-3" /> Meu som ideal
              </div>
              <div className="text-sm font-semibold text-[var(--text-primary)] truncate">{usage.topSoundName}</div>
              <div className="text-[11px] text-[var(--text-tertiary)] font-mono-tabular">
                {usage.topSoundMinutes} min ouvidos · {usage.totalMinutes} min no total
              </div>
            </div>
          </div>
        )}
      </div>

      {silencedByExamMode && (
        <div className="rounded-[18px] liquid-glass border border-amber-500/35 bg-amber-500/10 px-4 py-3 text-xs text-amber-200 flex items-center gap-2">
          <VolumeX className="w-4 h-4 shrink-0 text-amber-400" />
          <span>O Modo prova real está ativo e silenciando os ruídos durante simulados e provas.</span>
        </div>
      )}

      {/* Active Mixer & Sleep Timer */}
      <div className="rounded-[24px] liquid-glass p-5 border border-[var(--border-hairline)] space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0">
            <NoiseCover
              ids={tracks.map((t) => t.id)}
              playing={isPlaying}
              animated={settings.animatedCovers}
              size="md"
            />
            <div className="min-w-0 space-y-0.5">
              <div className="text-[11px] font-medium uppercase tracking-wider text-[var(--text-tertiary)] flex items-center gap-1.5">
                <SlidersHorizontal className="w-3.5 h-3.5" />
                Mixer ativo ({tracks.length}/{MAX_MIX_TRACKS})
              </div>
              <div className="text-base font-semibold text-[var(--text-primary)] truncate">
                {tracks.length > 0
                  ? tracks.map((t) => NOISE_BY_ID[t.id].shortName).join(' + ')
                  : 'Nenhum som selecionado'}
              </div>
              <div className="text-[11px] text-[var(--text-tertiary)]">
                {isPlaying ? 'Tocando agora · troca de página não interrompe' : 'Pausado · nunca inicia sozinho ao abrir o site'}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2.5 flex-wrap">
            <div className="flex items-center gap-2 rounded-full bg-[var(--surface-2)]/70 border border-[var(--border-hairline)] px-3.5 h-10">
              {masterVolume <= 0.01 ? (
                <VolumeX className="w-4 h-4 text-[var(--text-tertiary)]" />
              ) : (
                <Volume2 className="w-4 h-4 text-[var(--text-secondary)]" />
              )}
              <input
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={masterVolume}
                onChange={(e) => setMasterVolume(Number(e.target.value))}
                aria-label="Volume geral dos ruídos"
                className="w-24 accent-[var(--accent)] cursor-pointer"
              />
              <span className="text-[11px] font-mono-tabular text-[var(--text-secondary)] w-8 text-right">
                {Math.round(masterVolume * 100)}%
              </span>
            </div>

            <motion.button
              type="button"
              whileTap={{ scale: 0.95 }}
              transition={IOS_ICON_SPRING}
              onClick={togglePlayPause}
              className="inline-flex items-center gap-2 h-10 px-5 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold shadow-sm"
            >
              {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
              {isPlaying ? 'Pausar' : 'Tocar'}
            </motion.button>

            {tracks.length > 0 && !savingMix && (
              <button
                type="button"
                onClick={() => setSavingMix(true)}
                className="inline-flex items-center gap-1.5 h-10 px-4 rounded-full border border-[var(--border-hairline)] bg-[var(--surface-2)]/60 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--surface-2)] transition-colors"
              >
                <Bookmark className="w-3.5 h-3.5" /> Salvar mix
              </button>
            )}
          </div>
        </div>

        {savingMix && (
          <form onSubmit={handleSaveMix} className="flex flex-wrap items-center gap-2 pt-1">
            <input
              type="text"
              value={mixName}
              onChange={(e) => setMixName(e.target.value)}
              placeholder="Nome do mix (ex.: Revisão de biologia)"
              maxLength={48}
              required
              className="flex-1 min-w-[200px] h-9 px-3.5 rounded-full bg-[var(--surface-2)]/80 border border-[var(--border-hairline)] text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
            />
            <button
              type="submit"
              className="h-9 px-4 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold"
            >
              Salvar
            </button>
            <button
              type="button"
              onClick={() => { setSavingMix(false); setMixName(''); }}
              className="h-9 px-3 rounded-full text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              Cancelar
            </button>
          </form>
        )}

        {/* Active tracks chips with individual sliders */}
        {tracks.length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
            {tracks.map((t) => {
              const def = NOISE_BY_ID[t.id];
              return (
                <div
                  key={t.id}
                  className="rounded-2xl bg-[var(--surface-2)]/55 border border-[var(--border-hairline)] px-3 py-2.5 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-[var(--text-primary)] truncate">{def.shortName}</span>
                    <button
                      type="button"
                      onClick={() => removeTrack(t.id)}
                      aria-label={`Remover ${def.name} do mixer`}
                      className="text-[var(--text-tertiary)] hover:text-[var(--text-primary)]"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.01}
                      value={t.volume}
                      onChange={(e) => setTrackVolume(t.id, Number(e.target.value))}
                      aria-label={`Volume de ${def.name} no mixer`}
                      className="flex-1 accent-[var(--accent)] h-1.5 cursor-pointer"
                    />
                    <span className="text-[10.5px] font-mono-tabular text-[var(--text-tertiary)] w-7 text-right">
                      {Math.round(t.volume * 100)}%
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Sleep timer */}
        <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-[var(--border-hairline)]/60">
          <div className="inline-flex items-center gap-1.5 text-xs text-[var(--text-secondary)] mr-1">
            <Clock className="w-3.5 h-3.5" />
            <span>Desligar após</span>
          </div>
          {SLEEP_OPTIONS.map((opt) => {
            const active = sleepMinutes === opt.value;
            return (
              <button
                key={String(opt.value)}
                type="button"
                onClick={() => setSleepTimer(opt.value)}
                className={`px-3 py-1 rounded-full text-[11px] font-medium transition-colors ${
                  active
                    ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                    : 'bg-[var(--surface-2)]/65 text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
          {sleepRemainingSec !== null && isPlaying && (
            <span className="ml-auto text-xs font-mono-tabular text-[var(--accent)]">
              Desliga em {formatSleepCountdown(sleepRemainingSec)} (fade out suave)
            </span>
          )}
        </div>
      </div>

      {/* Filter bar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="overflow-x-auto pb-1">
          <SegmentedPills<FilterTab>
            groupId="noise-filter-tabs"
            value={tab}
            onChange={setTab}
            options={[
              { value: 'todos', label: 'Todos' },
              { value: 'favoritos', label: `Favoritos (${favorites.length})` },
              { value: 'recentes', label: 'Recentes' },
              { value: 'ambientes', label: 'Ambientes' },
              { value: 'cores', label: 'Cores' },
              { value: 'experimental', label: 'Experimental' },
              { value: 'mixes', label: 'Mixes' },
            ]}
          />
        </div>

        <div className="relative w-full md:w-64">
          <Search className="w-4 h-4 text-[var(--text-tertiary)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar som (ex.: chuva, trem)..."
            className="w-full h-9 pl-9 pr-3.5 rounded-full bg-[var(--surface-2)]/70 border border-[var(--border-hairline)] text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
          />
        </div>
      </div>

      {/* Content */}
      {tab === 'mixes' ? (
        <div className="space-y-6">
          <section className="space-y-3">
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">Mixes prontos</h2>
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
              {PRESET_MIXES.map((m) => renderMixCard(m, false))}
            </div>
          </section>

          <section className="space-y-3">
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">Meus mixes salvos</h2>
            {savedMixes.length === 0 ? (
              <div className="rounded-[20px] liquid-glass p-6 text-center text-xs text-[var(--text-tertiary)] border border-[var(--border-hairline)]">
                Combine até {MAX_MIX_TRACKS} sons no mixer acima e toque em &quot;Salvar mix&quot;.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
                {savedMixes.map((m) => renderMixCard(m, true))}
              </div>
            )}
          </section>
        </div>
      ) : groupedSounds ? (
        <div className="space-y-7">
          {(['ambientes', 'cores', 'experimental'] as NoiseCategory[]).map((cat) => (
            <section key={cat} className="space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-baseline gap-1 sm:gap-3">
                <h2 className="text-base font-semibold text-[var(--text-primary)]">
                  {NOISE_CATEGORY_META[cat].label}
                </h2>
                <p className="text-xs text-[var(--text-tertiary)]">{NOISE_CATEGORY_META[cat].subtitle}</p>
              </div>
              {cat === 'experimental' && (
                <div className="rounded-[18px] border border-amber-500/30 bg-amber-500/8 px-3.5 py-2.5 text-xs text-[var(--text-secondary)] flex items-center gap-2">
                  <Headphones className="w-4 h-4 text-amber-500 shrink-0" />
                  <span>
                    <strong className="text-[var(--text-primary)]">Aviso:</strong> tons binaurais exigem fones estéreo
                    e volume baixo. Evidência científica limitada; o efeito varia entre pessoas.
                  </span>
                </div>
              )}
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
                {groupedSounds[cat].map(renderSoundCard)}
              </div>
            </section>
          ))}

          <section className="space-y-3">
            <h2 className="text-base font-semibold text-[var(--text-primary)]">Mixes prontos</h2>
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
              {PRESET_MIXES.map((m) => renderMixCard(m, false))}
            </div>
          </section>
        </div>
      ) : filteredSounds.length === 0 ? (
        <div className="rounded-[20px] liquid-glass p-8 text-center text-xs text-[var(--text-tertiary)] border border-[var(--border-hairline)]">
          Nenhum som encontrado para esse filtro.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
          {filteredSounds.map(renderSoundCard)}
        </div>
      )}
    </div>
  );
}
