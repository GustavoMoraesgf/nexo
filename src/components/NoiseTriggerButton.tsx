import React from 'react';
import { Headphones } from 'lucide-react';
import { useNoiseStore } from '../stores/useNoiseStore';
import { NOISE_BY_ID } from '../shared/noiseCatalog';
import { NoiseEqualizerBars } from './NoiseCover';

interface NoiseTriggerButtonProps {
  /** Compact icon-only style or pill with label. */
  label?: string;
  /** Dark surface styling for Modo Foco / dark overlays. */
  darkSurface?: boolean;
  className?: string;
}

export function NoiseTriggerButton({
  label = 'Ruídos',
  darkSurface = false,
  className = '',
}: NoiseTriggerButtonProps) {
  const { isPlaying, tracks, setQuickModalOpen, silencedByExamMode, settings } = useNoiseStore();
  const activeSound = tracks[0] ? NOISE_BY_ID[tracks[0].id] : null;
  const activeLabel =
    isPlaying && activeSound
      ? tracks.length > 1
        ? `Mix (${tracks.length})`
        : activeSound.name
      : silencedByExamMode
        ? 'Prova real'
        : label;

  return (
    <button
      type="button"
      onClick={() => setQuickModalOpen(true)}
      aria-label="Abrir ruídos e mixer rápido"
      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold transition-colors whitespace-nowrap ${
        darkSurface
          ? isPlaying
            ? 'border border-[var(--accent)]/60 bg-[var(--accent)]/20 text-white hover:bg-[var(--accent)]/30'
            : 'border border-white/15 text-white/75 hover:text-white hover:bg-white/10'
          : isPlaying
            ? 'bg-[var(--accent-soft)] border border-[var(--accent)]/40 text-[var(--accent)]'
            : 'bg-[var(--surface-2)] hover:bg-[var(--surface-3)] border border-[var(--border-hairline)] text-[var(--text-primary)]'
      } ${className}`}
    >
      {isPlaying ? (
        <NoiseEqualizerBars playing animated={settings.animatedCovers} />
      ) : (
        <Headphones className="w-3.5 h-3.5 shrink-0" />
      )}
      <span className="truncate max-w-[110px]">{activeLabel}</span>
    </button>
  );
}
