import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { Calendar as CalendarIcon, ChevronDown, ChevronLeft, ChevronRight, X } from 'lucide-react';
import { IOS_SHEET_SPRING, computePopoverPosition, type PopoverPositionResult } from './motionConfig';

const MONTH_NAMES_PT = [
  'janeiro',
  'fevereiro',
  'março',
  'abril',
  'maio',
  'junho',
  'julho',
  'agosto',
  'setembro',
  'outubro',
  'novembro',
  'dezembro',
];

const MONTH_SHORT_PT = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
const WEEKDAYS_PT = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'];

function parseIsoDate(iso: string | null | undefined): { year: number; month: number; day: number } | null {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const [y, m, d] = iso.split('-').map(Number);
  if (!y || m < 1 || m > 12 || d < 1 || d > 31) return null;
  return { year: y, month: m - 1, day: d };
}

function toIsoDate(year: number, month0: number, day: number): string {
  const dt = new Date(year, month0, day);
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getTodayIsoLocal(): string {
  const now = new Date();
  return toIsoDate(now.getFullYear(), now.getMonth(), now.getDate());
}

function formatDisplayDateBR(iso: string | null | undefined): string {
  const parsed = parseIsoDate(iso);
  if (!parsed) return '';
  return `${String(parsed.day).padStart(2, '0')}/${String(parsed.month + 1).padStart(2, '0')}/${parsed.year}`;
}

export interface LiquidDatePickerProps {
  value: string;
  onChange: (nextIso: string) => void;
  placeholder?: string;
  ariaLabel?: string;
  disabled?: boolean;
  required?: boolean;
  min?: string;
  max?: string;
  compact?: boolean;
  align?: 'left' | 'right';
  className?: string;
  customTrigger?: React.ReactNode;
  customTriggerClassName?: string;
}

export function LiquidDatePicker({
  value,
  onChange,
  placeholder = 'dd/mm/aaaa',
  ariaLabel,
  disabled = false,
  required = false,
  min,
  max,
  compact = false,
  align = 'left',
  className = '',
  customTrigger,
  customTriggerClassName = '',
}: LiquidDatePickerProps) {
  const [open, setOpen] = useState(false);
  const [pickerMode, setPickerMode] = useState<'days' | 'months'>('days');
  const [pos, setPos] = useState<PopoverPositionResult | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const todayIso = useMemo(() => getTodayIsoLocal(), []);
  const parsedValue = useMemo(() => parseIsoDate(value), [value]);

  const [viewYear, setViewYear] = useState<number>(() => {
    const base = parseIsoDate(value) ?? parseIsoDate(todayIso)!;
    return base.year;
  });
  const [viewMonth, setViewMonth] = useState<number>(() => {
    const base = parseIsoDate(value) ?? parseIsoDate(todayIso)!;
    return base.month;
  });

  useEffect(() => {
    if (!open) return;
    const base = parseIsoDate(value) ?? parseIsoDate(todayIso)!;
    setViewYear(base.year);
    setViewMonth(base.month);
    setPickerMode('days');
  }, [open, value, todayIso]);

  const updatePos = () => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    setPos(
      computePopoverPosition(
        rect,
        { width: window.innerWidth, height: window.innerHeight },
        336,
        286,
        align,
        360
      )
    );
  };

  useEffect(() => {
    if (!open) return;
    updatePos();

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
      window.removeEventListener('resize', onScrollOrResize);
      window.removeEventListener('scroll', onScrollOrResize, true);
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('touchstart', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open, align]);

  const calendarCells = useMemo(() => {
    const firstOfMonth = new Date(viewYear, viewMonth, 1);
    const startWeekday = firstOfMonth.getDay(); // 0 = Sun
    const cells: Array<{ iso: string; day: number; inMonth: boolean }> = [];
    for (let i = 0; i < 42; i++) {
      const d = new Date(viewYear, viewMonth, 1 - startWeekday + i);
      const iso = toIsoDate(d.getFullYear(), d.getMonth(), d.getDate());
      cells.push({
        iso,
        day: d.getDate(),
        inMonth: d.getMonth() === viewMonth && d.getFullYear() === viewYear,
      });
    }
    return cells;
  }, [viewYear, viewMonth]);

  const stepMonth = (delta: number) => {
    const dt = new Date(viewYear, viewMonth + delta, 1);
    setViewYear(dt.getFullYear());
    setViewMonth(dt.getMonth());
  };

  const isDisabledIso = (iso: string) => {
    if (min && iso < min) return true;
    if (max && iso > max) return true;
    return false;
  };

  const handleSelectIso = (iso: string) => {
    if (isDisabledIso(iso)) return;
    onChange(iso);
    setOpen(false);
  };

  const displayText = formatDisplayDateBR(value);

  return (
    <>
      {customTrigger ? (
        <button
          ref={triggerRef}
          type="button"
          aria-label={ariaLabel || 'Selecionar data'}
          aria-expanded={open}
          aria-haspopup="dialog"
          disabled={disabled}
          onClick={() => {
            if (disabled) return;
            if (!open) updatePos();
            setOpen((v) => !v);
          }}
          data-liquid-datepicker-trigger="true"
          className={customTriggerClassName}
        >
          {customTrigger}
        </button>
      ) : (
        <button
          ref={triggerRef}
          type="button"
          aria-label={ariaLabel || 'Selecionar data'}
          aria-expanded={open}
          aria-haspopup="dialog"
          disabled={disabled}
          onClick={() => {
            if (disabled) return;
            if (!open) updatePos();
            setOpen((v) => !v);
          }}
          data-liquid-datepicker-trigger="true"
          className={`group inline-flex items-center justify-between gap-2 text-left cursor-pointer transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${
            compact
              ? 'rounded-xl bg-[var(--surface-2)]/85 border border-[var(--border-hairline)] hover:border-[var(--accent)]/45 focus-visible:outline-none focus-visible:border-[var(--accent)] px-2.5 py-1.5 text-xs'
              : 'rounded-xl bg-[var(--surface-2)]/85 border border-[var(--border-hairline)] hover:border-[var(--accent)]/45 focus-visible:outline-none focus-visible:border-[var(--accent)] px-3 py-2 text-sm'
          } ${open ? 'border-[var(--accent)]/70 ring-2 ring-[var(--accent)]/15' : ''} ${className}`}
        >
          <span className="flex items-center gap-2 min-w-0 flex-1">
            <CalendarIcon
              className={`shrink-0 text-[var(--text-tertiary)] group-hover:text-[var(--accent)] transition-colors ${
                compact ? 'w-3.5 h-3.5' : 'w-4 h-4'
              }`}
            />
            <span
              className={`truncate font-mono-tabular ${
                displayText ? 'text-[var(--text-primary)]' : 'text-[var(--text-tertiary)]'
              }`}
            >
              {displayText || placeholder}
            </span>
          </span>
          {!required && displayText ? (
            <span
              role="button"
              tabIndex={-1}
              aria-label="Limpar data"
              onClick={(e) => {
                e.stopPropagation();
                onChange('');
              }}
              className="p-0.5 rounded-full text-[var(--text-tertiary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-3)] transition-colors shrink-0"
            >
              <X className="w-3 h-3" />
            </span>
          ) : (
            <ChevronDown
              className={`shrink-0 text-[var(--text-tertiary)] group-hover:text-[var(--text-primary)] transition-transform ${
                open ? 'rotate-180' : ''
              } ${compact ? 'w-3.5 h-3.5' : 'w-4 h-4'}`}
            />
          )}
        </button>
      )}

      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {open && pos && (
              <motion.div
                ref={menuRef}
                role="dialog"
                aria-label={ariaLabel || 'Calendário'}
                data-liquid-datepicker-popover="true"
                initial={{ opacity: 0, scale: 0.94, y: pos.placement === 'bottom' ? -6 : 6 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.95, y: pos.placement === 'bottom' ? -4 : 4 }}
                transition={IOS_SHEET_SPRING}
                style={{
                  position: 'fixed',
                  top: pos.top,
                  bottom: pos.bottom,
                  left: pos.left,
                  width: Math.max(286, Math.min(312, pos.minWidth)),
                  maxWidth: 'calc(100vw - 20px)',
                  maxHeight: pos.maxHeight,
                  transformOrigin: pos.placement === 'bottom' ? 'top center' : 'bottom center',
                  zIndex: 98,
                }}
                className="rounded-2xl liquid-popover p-3.5 overflow-y-auto overscroll-contain select-none"
              >
                {/* Header */}
                <div className="flex items-center justify-between gap-2 pb-2.5">
                  <button
                    type="button"
                    onClick={() => setPickerMode((m) => (m === 'days' ? 'months' : 'days'))}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--surface-2)]/80 transition-colors capitalize"
                  >
                    <span>
                      {pickerMode === 'months' ? viewYear : `${MONTH_NAMES_PT[viewMonth]} de ${viewYear}`}
                    </span>
                    <ChevronDown
                      className={`w-3.5 h-3.5 text-[var(--text-tertiary)] transition-transform ${
                        pickerMode === 'months' ? 'rotate-180' : ''
                      }`}
                    />
                  </button>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      aria-label={pickerMode === 'months' ? 'Ano anterior' : 'Mês anterior'}
                      onClick={() => (pickerMode === 'months' ? setViewYear((y) => y - 1) : stepMonth(-1))}
                      className="p-1.5 rounded-xl text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-2)]/80 transition-colors"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      aria-label={pickerMode === 'months' ? 'Próximo ano' : 'Próximo mês'}
                      onClick={() => (pickerMode === 'months' ? setViewYear((y) => y + 1) : stepMonth(1))}
                      className="p-1.5 rounded-xl text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-2)]/80 transition-colors"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {pickerMode === 'months' ? (
                  <div className="grid grid-cols-3 gap-1.5 py-2">
                    {MONTH_SHORT_PT.map((mName, mIdx) => {
                      const active = mIdx === viewMonth && (!parsedValue || parsedValue.year === viewYear);
                      return (
                        <button
                          key={mName}
                          type="button"
                          onClick={() => {
                            setViewMonth(mIdx);
                            setPickerMode('days');
                          }}
                          className={`py-2.5 rounded-xl text-xs font-semibold transition-colors ${
                            active
                              ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                              : 'bg-[var(--surface-2)]/65 text-[var(--text-primary)] hover:bg-[var(--surface-2)]'
                          }`}
                        >
                          {mName}
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <>
                    {/* Weekdays */}
                    <div className="grid grid-cols-7 gap-1 pb-1.5 text-center">
                      {WEEKDAYS_PT.map((w, i) => (
                        <div
                          key={`${w}-${i}`}
                          className="text-[11px] font-semibold text-[var(--text-tertiary)] py-0.5"
                        >
                          {w}
                        </div>
                      ))}
                    </div>

                    {/* Days 6x7 Grid */}
                    <div className="grid grid-cols-7 gap-1">
                      {calendarCells.map((cell) => {
                        const isSelected = cell.iso === value;
                        const isToday = cell.iso === todayIso;
                        const cellDisabled = isDisabledIso(cell.iso);
                        return (
                          <button
                            key={cell.iso}
                            type="button"
                            disabled={cellDisabled}
                            onClick={() => handleSelectIso(cell.iso)}
                            className={`h-8 w-full rounded-xl text-xs font-mono-tabular transition-all flex items-center justify-center disabled:opacity-30 disabled:cursor-not-allowed ${
                              isSelected
                                ? 'bg-[var(--accent)] text-[var(--accent-fg)] font-bold shadow-[0_2px_10px_-2px_rgba(var(--accent-rgb),0.45)]'
                                : isToday
                                  ? 'border border-[var(--accent)]/55 text-[var(--accent)] font-semibold hover:bg-[var(--accent-soft)]'
                                  : cell.inMonth
                                    ? 'text-[var(--text-primary)] hover:bg-[var(--surface-2)]/85'
                                    : 'text-[var(--text-tertiary)]/55 hover:bg-[var(--surface-2)]/60 hover:text-[var(--text-secondary)]'
                            }`}
                          >
                            {cell.day}
                          </button>
                        );
                      })}
                    </div>
                  </>
                )}

                {/* Footer Actions */}
                <div className="flex items-center justify-between pt-2.5 mt-2 border-t border-[var(--border-hairline)] text-xs">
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
                    <span />
                  )}
                  <button
                    type="button"
                    disabled={isDisabledIso(todayIso)}
                    onClick={() => handleSelectIso(todayIso)}
                    className="px-2.5 py-1 rounded-xl text-[var(--accent)] hover:bg-[var(--accent-soft)] font-semibold transition-colors disabled:opacity-40"
                  >
                    Hoje
                  </button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )}
    </>
  );
}
