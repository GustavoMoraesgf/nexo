import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { ChevronDown, Clock, X } from 'lucide-react';
import { IOS_SHEET_SPRING, computePopoverPosition, type PopoverPositionResult } from './motionConfig';

const HOURS = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0'));
const MINUTES = Array.from({ length: 60 }, (_, i) => String(i).padStart(2, '0'));
const QUICK_MINUTES = ['00', '15', '30', '45'] as const;

export function parseTimeHM(val: string | null | undefined): { hour: number; minute: number } | null {
  if (!val) return null;
  const m = /^(\d{1,2}):(\d{2})$/.exec(val.trim());
  if (!m) return null;
  const hour = Number(m[1]);
  const minute = Number(m[2]);
  if (!Number.isInteger(hour) || !Number.isInteger(minute) || hour < 0 || hour > 23 || minute < 0 || minute > 59) {
    return null;
  }
  return { hour, minute };
}

export function formatTimeHM(hour: number, minute: number): string {
  const h = Math.max(0, Math.min(23, Math.floor(hour)));
  const m = Math.max(0, Math.min(59, Math.floor(minute)));
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function getNowTimeHM(): string {
  const now = new Date();
  return formatTimeHM(now.getHours(), now.getMinutes());
}

export interface LiquidTimePickerProps {
  value: string;
  onChange: (nextTime: string) => void;
  placeholder?: string;
  ariaLabel?: string;
  disabled?: boolean;
  required?: boolean;
  compact?: boolean;
  bare?: boolean;
  align?: 'left' | 'right';
  className?: string;
}

export function LiquidTimePicker({
  value,
  onChange,
  placeholder = '--:--',
  ariaLabel,
  disabled = false,
  required = false,
  compact = false,
  bare = false,
  align = 'left',
  className = '',
}: LiquidTimePickerProps) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<PopoverPositionResult | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const hourColRef = useRef<HTMLDivElement | null>(null);
  const minuteColRef = useRef<HTMLDivElement | null>(null);

  const parsed = useMemo(() => parseTimeHM(value), [value]);
  const activeHour = parsed?.hour ?? 8;
  const activeMinute = parsed?.minute ?? 0;

  const [hourDraft, setHourDraft] = useState(() => String(activeHour).padStart(2, '0'));
  const [minuteDraft, setMinuteDraft] = useState(() => String(activeMinute).padStart(2, '0'));

  useEffect(() => {
    setHourDraft(String(activeHour).padStart(2, '0'));
    setMinuteDraft(String(activeMinute).padStart(2, '0'));
  }, [activeHour, activeMinute]);

  const updatePos = () => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    setPos(
      computePopoverPosition(
        rect,
        { width: window.innerWidth, height: window.innerHeight },
        336,
        248,
        align,
        360
      )
    );
  };

  useEffect(() => {
    if (!open) return;
    updatePos();

    const scrollCenter = (container: HTMLDivElement | null, selector: string) => {
      if (!container) return;
      const target = container.querySelector(selector) as HTMLElement | null;
      if (!target) return;
      container.scrollTop = Math.max(0, target.offsetTop - container.clientHeight / 2 + target.clientHeight / 2);
    };

    const rafId = window.requestAnimationFrame(() => {
      scrollCenter(hourColRef.current, `[data-hour="${String(activeHour).padStart(2, '0')}"]`);
      scrollCenter(minuteColRef.current, `[data-minute="${String(activeMinute).padStart(2, '0')}"]`);
    });

    const onScrollOrResize = () => updatePos();
    const onPointerDown = (e: MouseEvent | TouchEvent) => {
      const t = e.target as Node | null;
      if (!t) return;
      if (triggerRef.current?.contains(t) || menuRef.current?.contains(t)) return;
      setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };

    window.addEventListener('resize', onScrollOrResize);
    window.addEventListener('scroll', onScrollOrResize, true);
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('touchstart', onPointerDown);
    document.addEventListener('keydown', onKeyDown);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', onScrollOrResize);
      window.removeEventListener('scroll', onScrollOrResize, true);
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('touchstart', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open, align]);

  const selectHour = (hh: string) => {
    const h = Number(hh);
    const m = parsed ? parsed.minute : activeMinute;
    onChange(formatTimeHM(h, m));
  };

  const selectMinute = (mm: string) => {
    const h = parsed ? parsed.hour : activeHour;
    const m = Number(mm);
    onChange(formatTimeHM(h, m));
  };

  const handleHourInputChange = (raw: string) => {
    const digits = raw.replace(/\D/g, '').slice(0, 2);
    setHourDraft(digits);
    if (digits.length === 2) {
      const n = Math.min(23, Math.max(0, Number(digits)));
      const normalized = String(n).padStart(2, '0');
      setHourDraft(normalized);
      selectHour(normalized);
    }
  };

  const handleMinuteInputChange = (raw: string) => {
    const digits = raw.replace(/\D/g, '').slice(0, 2);
    setMinuteDraft(digits);
    if (digits.length === 2) {
      const n = Math.min(59, Math.max(0, Number(digits)));
      const normalized = String(n).padStart(2, '0');
      setMinuteDraft(normalized);
      selectMinute(normalized);
    }
  };

  const commitDraftsOnBlur = () => {
    const h = Math.min(23, Math.max(0, Number(hourDraft || activeHour)));
    const m = Math.min(59, Math.max(0, Number(minuteDraft || activeMinute)));
    setHourDraft(String(h).padStart(2, '0'));
    setMinuteDraft(String(m).padStart(2, '0'));
    if (parsed || hourDraft !== '' || minuteDraft !== '') {
      onChange(formatTimeHM(h, m));
    }
  };

  const displayText = parsed ? formatTimeHM(parsed.hour, parsed.minute) : '';

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-label={ariaLabel || 'Selecionar horário'}
        aria-expanded={open}
        aria-haspopup="dialog"
        disabled={disabled}
        onClick={() => {
          if (disabled) return;
          if (!open) updatePos();
          setOpen((v) => !v);
        }}
        data-liquid-timepicker-trigger="true"
        className={
          bare
            ? `group inline-flex items-center gap-1.5 text-left cursor-pointer transition-colors disabled:opacity-50 disabled:cursor-not-allowed bg-transparent outline-none text-xs ${
                open ? 'text-[var(--accent)]' : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              } ${className}`
            : `group inline-flex items-center justify-between gap-2 text-left cursor-pointer transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${
                compact
                  ? 'rounded-xl bg-[var(--surface-2)]/85 border border-[var(--border-hairline)] hover:border-[var(--accent)]/45 focus-visible:outline-none focus-visible:border-[var(--accent)] px-2.5 py-1.5 text-xs'
                  : 'rounded-xl bg-[var(--surface-2)]/85 border border-[var(--border-hairline)] hover:border-[var(--accent)]/45 focus-visible:outline-none focus-visible:border-[var(--accent)] px-3 py-2 text-sm'
              } ${open ? 'border-[var(--accent)]/70 ring-2 ring-[var(--accent)]/15' : ''} ${className}`
        }
      >
        <span className="flex items-center gap-1.5 min-w-0 flex-1">
          <Clock
            className={`shrink-0 transition-colors ${
              open
                ? 'text-[var(--accent)]'
                : 'text-[var(--text-tertiary)] group-hover:text-[var(--accent)]'
            } ${compact || bare ? 'w-3.5 h-3.5' : 'w-4 h-4'}`}
          />
          <span
            className={`truncate font-mono-tabular ${
              displayText
                ? 'text-[var(--text-primary)]'
                : bare
                  ? 'text-[var(--text-secondary)]'
                  : 'text-[var(--text-tertiary)]'
            }`}
          >
            {displayText || placeholder}
          </span>
        </span>
        {!required && displayText ? (
          <span
            role="button"
            tabIndex={-1}
            aria-label="Limpar horário"
            onClick={(e) => {
              e.stopPropagation();
              onChange('');
            }}
            className="p-0.5 rounded-full text-[var(--text-tertiary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-3)] transition-colors shrink-0"
          >
            <X className="w-3 h-3" />
          </span>
        ) : !bare ? (
          <ChevronDown
            className={`shrink-0 text-[var(--text-tertiary)] group-hover:text-[var(--text-primary)] transition-transform ${
              open ? 'rotate-180' : ''
            } ${compact ? 'w-3.5 h-3.5' : 'w-4 h-4'}`}
          />
        ) : null}
      </button>

      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {open && pos && (
              <motion.div
                ref={menuRef}
                role="dialog"
                aria-label={ariaLabel || 'Seletor de horário'}
                data-liquid-timepicker-popover="true"
                initial={{ opacity: 0, scale: 0.94, y: pos.placement === 'bottom' ? -6 : 6 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.95, y: pos.placement === 'bottom' ? -4 : 4 }}
                transition={IOS_SHEET_SPRING}
                style={{
                  position: 'fixed',
                  top: pos.top,
                  bottom: pos.bottom,
                  left: pos.left,
                  width: Math.max(248, Math.min(276, pos.minWidth)),
                  maxWidth: 'calc(100vw - 20px)',
                  maxHeight: pos.maxHeight,
                  transformOrigin: pos.placement === 'bottom' ? 'top center' : 'bottom center',
                  zIndex: 98,
                }}
                className="rounded-2xl liquid-popover p-3.5 overflow-y-auto overscroll-contain select-none"
              >
                {/* Header: Manual HH:MM inputs + Title */}
                <div className="flex items-center justify-between gap-2 pb-2.5">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
                    <Clock className="w-3.5 h-3.5 text-[var(--accent)]" />
                    <span>Horário</span>
                  </div>

                  <div className="flex items-center gap-1">
                    <input
                      type="text"
                      inputMode="numeric"
                      aria-label="Hora"
                      value={hourDraft}
                      onChange={(e) => handleHourInputChange(e.target.value)}
                      onBlur={commitDraftsOnBlur}
                      onFocus={(e) => e.target.select()}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          commitDraftsOnBlur();
                          setOpen(false);
                        }
                      }}
                      className="w-10 text-center rounded-xl bg-[var(--surface-2)]/85 border border-[var(--border-hairline)] focus:outline-none focus:border-[var(--accent)] py-1 text-xs font-mono-tabular font-bold text-[var(--text-primary)]"
                    />
                    <span className="font-mono-tabular font-bold text-xs text-[var(--text-tertiary)]">:</span>
                    <input
                      type="text"
                      inputMode="numeric"
                      aria-label="Minuto"
                      value={minuteDraft}
                      onChange={(e) => handleMinuteInputChange(e.target.value)}
                      onBlur={commitDraftsOnBlur}
                      onFocus={(e) => e.target.select()}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          commitDraftsOnBlur();
                          setOpen(false);
                        }
                      }}
                      className="w-10 text-center rounded-xl bg-[var(--surface-2)]/85 border border-[var(--border-hairline)] focus:outline-none focus:border-[var(--accent)] py-1 text-xs font-mono-tabular font-bold text-[var(--text-primary)]"
                    />
                  </div>
                </div>

                {/* Quick minute snaps */}
                <div className="grid grid-cols-4 gap-1 pb-2.5">
                  {QUICK_MINUTES.map((qm) => {
                    const isQuickActive = parsed !== null && String(parsed.minute).padStart(2, '0') === qm;
                    return (
                      <button
                        key={qm}
                        type="button"
                        onClick={() => selectMinute(qm)}
                        className={`py-1 rounded-xl text-[11px] font-mono-tabular font-semibold transition-colors ${
                          isQuickActive
                            ? 'bg-[var(--accent-soft)] text-[var(--accent)] border border-[var(--accent)]/40'
                            : 'bg-[var(--surface-2)]/70 text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-2)] border border-transparent'
                        }`}
                      >
                        :{qm}
                      </button>
                    );
                  })}
                </div>

                {/* Two synchronized glass scroll columns */}
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <div className="text-[10px] font-semibold uppercase tracking-wide text-[var(--text-tertiary)] text-center pb-1">
                      Hora
                    </div>
                    <div
                      ref={hourColRef}
                      className="h-44 overflow-y-auto overscroll-contain rounded-xl bg-[var(--surface-2)]/50 border border-[var(--border-hairline)] p-1 space-y-0.5"
                    >
                      {HOURS.map((hh) => {
                        const isSel = Number(hh) === activeHour && (parsed !== null || !value);
                        const isActualSel = parsed !== null && parsed.hour === Number(hh);
                        return (
                          <button
                            key={hh}
                            type="button"
                            data-hour={hh}
                            onClick={() => selectHour(hh)}
                            className={`w-full py-1.5 rounded-lg text-xs font-mono-tabular transition-all ${
                              isActualSel
                                ? 'bg-[var(--accent)] text-[var(--accent-fg)] font-bold shadow-[0_2px_10px_-2px_rgba(var(--accent-rgb),0.45)]'
                                : isSel
                                  ? 'bg-[var(--surface-3)]/80 text-[var(--text-primary)] font-semibold'
                                  : 'text-[var(--text-primary)] hover:bg-[var(--surface-2)]/90'
                            }`}
                          >
                            {hh}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <div className="text-[10px] font-semibold uppercase tracking-wide text-[var(--text-tertiary)] text-center pb-1">
                      Minuto
                    </div>
                    <div
                      ref={minuteColRef}
                      className="h-44 overflow-y-auto overscroll-contain rounded-xl bg-[var(--surface-2)]/50 border border-[var(--border-hairline)] p-1 space-y-0.5"
                    >
                      {MINUTES.map((mm) => {
                        const isActualSel = parsed !== null && parsed.minute === Number(mm);
                        return (
                          <button
                            key={mm}
                            type="button"
                            data-minute={mm}
                            onClick={() => selectMinute(mm)}
                            className={`w-full py-1.5 rounded-lg text-xs font-mono-tabular transition-all ${
                              isActualSel
                                ? 'bg-[var(--accent)] text-[var(--accent-fg)] font-bold shadow-[0_2px_10px_-2px_rgba(var(--accent-rgb),0.45)]'
                                : 'text-[var(--text-primary)] hover:bg-[var(--surface-2)]/90'
                            }`}
                          >
                            {mm}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* Footer Actions */}
                <div className="flex items-center justify-between pt-2.5 mt-2.5 border-t border-[var(--border-hairline)] text-xs">
                  {!required ? (
                    <button
                      type="button"
                      onClick={() => {
                        onChange('');
                        setOpen(false);
                      }}
                      className="px-2.5 py-1 rounded-xl text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-2)]/80 font-medium transition-colors"
                    >
                      Limpar
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        onChange(getNowTimeHM());
                        setOpen(false);
                      }}
                      className="px-2.5 py-1 rounded-xl text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-2)]/80 font-medium transition-colors"
                    >
                      Agora
                    </button>
                  )}

                  <div className="flex items-center gap-1">
                    {!required && (
                      <button
                        type="button"
                        onClick={() => {
                          onChange(getNowTimeHM());
                          setOpen(false);
                        }}
                        className="px-2.5 py-1 rounded-xl text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-2)]/80 font-medium transition-colors"
                      >
                        Agora
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        if (!parsed) {
                          onChange(formatTimeHM(activeHour, activeMinute));
                        }
                        setOpen(false);
                      }}
                      className="px-2.5 py-1 rounded-xl text-[var(--accent)] hover:bg-[var(--accent-soft)] font-semibold transition-colors"
                    >
                      Confirmar
                    </button>
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )}
    </>
  );
}
