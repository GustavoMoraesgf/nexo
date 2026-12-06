import React, { useEffect, useRef, useState } from 'react';
import { Sliders } from 'lucide-react';
import { SUBJECT_COLOR_PALETTE } from '../shared/rules';

interface ColorPickerProps {
  value: string;
  onChange: (hex: string) => void;
  presets?: string[];
  label?: string;
  compact?: boolean;
}

function normalizeHex(input: string): string {
  const cleaned = input.trim().replace(/^#/, '');
  if (/^[0-9A-Fa-f]{6}$/.test(cleaned)) return `#${cleaned.toUpperCase()}`;
  if (/^[0-9A-Fa-f]{3}$/.test(cleaned)) {
    const expanded = cleaned
      .split('')
      .map((c) => c + c)
      .join('');
    return `#${expanded.toUpperCase()}`;
  }
  return '#FF7A1F';
}

function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const norm = normalizeHex(hex).slice(1);
  return {
    r: parseInt(norm.slice(0, 2), 16),
    g: parseInt(norm.slice(2, 4), 16),
    b: parseInt(norm.slice(4, 6), 16),
  };
}

function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(Number.isFinite(n) ? n : 0)));
  return (
    '#' +
    [clamp(r), clamp(g), clamp(b)]
      .map((x) => x.toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase()
  );
}

export function ColorPicker({
  value,
  onChange,
  presets = SUBJECT_COLOR_PALETTE.slice(0, 10),
  label,
  compact = false,
}: ColorPickerProps) {
  const safeHex = normalizeHex(value || '#FF7A1F');
  const rgb = hexToRgb(safeHex);
  const [rgbOpen, setRgbOpen] = useState(false);
  const [hexDraft, setHexDraft] = useState(safeHex);
  const wrapperRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setHexDraft(safeHex);
  }, [safeHex]);

  useEffect(() => {
    if (!compact || !rgbOpen) return;
    const onDown = (e: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        setRgbOpen(false);
      }
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [compact, rgbOpen]);

  const isPreset = presets.some((p) => p.toUpperCase() === safeHex);

  const handleRgbChange = (channel: 'r' | 'g' | 'b', nextVal: number) => {
    const next = { ...rgb, [channel]: nextVal };
    onChange(rgbToHex(next.r, next.g, next.b));
  };

  const handleHexInput = (raw: string) => {
    setHexDraft(raw);
    const cleaned = raw.trim();
    if (/^#[0-9A-Fa-f]{6}$/.test(cleaned)) {
      onChange(cleaned.toUpperCase());
    } else if (/^[0-9A-Fa-f]{6}$/.test(cleaned)) {
      onChange(`#${cleaned.toUpperCase()}`);
    }
  };

  const rgbPanel = (
    <div
      className={
        compact
          ? 'absolute left-0 sm:left-auto sm:right-0 top-full mt-2 z-40 w-72 max-w-[calc(100vw-2rem)] rounded-2xl bg-[var(--surface-1)] border border-[var(--border-hairline)] shadow-2xl p-3.5 space-y-3'
          : 'mt-2.5 rounded-2xl bg-[var(--surface-2)] border border-[var(--border-hairline)] p-3.5 space-y-3'
      }
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <input
            type="color"
            aria-label="Seletor visual de cor"
            value={safeHex}
            onChange={(e) => onChange(e.target.value.toUpperCase())}
            className="w-8 h-8 rounded-lg cursor-pointer bg-transparent border border-[var(--border-hairline)] shrink-0"
          />
          <div className="text-[11px] text-[var(--text-secondary)]">
            <div className="font-semibold text-[var(--text-primary)]">Cor RGB personalizada</div>
            <div className="font-mono-tabular text-[10px]">
              rgb({rgb.r}, {rgb.g}, {rgb.b})
            </div>
          </div>
        </div>
        <input
          type="text"
          aria-label="Código Hex"
          value={hexDraft}
          onChange={(e) => handleHexInput(e.target.value)}
          maxLength={7}
          className="w-20 rounded-lg bg-[var(--surface-1)] border border-[var(--border-hairline)] px-2 py-1 text-xs font-mono-tabular text-center uppercase"
        />
      </div>

      <div className="space-y-2">
        {(
          [
            ['r', 'R', rgb.r, '#EF4444'],
            ['g', 'G', rgb.g, '#22C55E'],
            ['b', 'B', rgb.b, '#3B82F6'],
          ] as const
        ).map(([ch, lbl, val, accentCol]) => (
          <div key={ch} className="flex items-center gap-2 text-xs">
            <span className="w-4 font-mono-tabular font-bold" style={{ color: accentCol }}>
              {lbl}
            </span>
            <input
              type="range"
              aria-label={`Canal ${lbl} RGB`}
              min={0}
              max={255}
              value={val}
              onChange={(e) => handleRgbChange(ch, Number(e.target.value))}
              className="flex-1 accent-[var(--accent)] cursor-pointer h-1.5"
            />
            <input
              type="number"
              aria-label={`Valor ${lbl} RGB`}
              min={0}
              max={255}
              value={val}
              onChange={(e) => handleRgbChange(ch, Number(e.target.value))}
              className="w-12 rounded-lg bg-[var(--surface-1)] border border-[var(--border-hairline)] px-1.5 py-0.5 text-[11px] font-mono-tabular text-right"
            />
          </div>
        ))}
      </div>
    </div>
  );

  return (
    <div ref={wrapperRef} className={compact ? 'relative' : 'space-y-1.5'}>
      {label && <label className="block text-xs text-[var(--text-secondary)]">{label}</label>}
      <div className="flex flex-wrap items-center gap-1.5">
        {presets.map((c) => {
          const active = safeHex === c.toUpperCase();
          return (
            <button
              key={c}
              type="button"
              aria-label={`Cor ${c}`}
              onClick={() => onChange(c.toUpperCase())}
              className={`${compact ? 'w-5 h-5' : 'w-6 h-6'} rounded-full transition-transform shrink-0 ${
                active ? 'ring-2 ring-offset-1 ring-offset-[var(--surface-1)] ring-[var(--text-primary)] scale-110' : 'hover:scale-105'
              }`}
              style={{ backgroundColor: c }}
            />
          );
        })}

        <button
          type="button"
          onClick={() => setRgbOpen((v) => !v)}
          aria-expanded={rgbOpen}
          aria-label="Selecionar cor RGB personalizada"
          className={`px-2.5 ${compact ? 'h-6 text-[10px]' : 'h-6 text-[11px]'} rounded-full border font-semibold inline-flex items-center gap-1.5 transition-colors shrink-0 ${
            rgbOpen || !isPreset
              ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
              : 'border-[var(--border-hairline)] bg-[var(--surface-2)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
          }`}
        >
          <span
            className="w-2.5 h-2.5 rounded-full border border-black/15 shrink-0"
            style={{ backgroundColor: safeHex }}
          />
          <Sliders className="w-3 h-3" />
          <span>RGB</span>
        </button>
      </div>

      {rgbOpen && rgbPanel}
    </div>
  );
}
