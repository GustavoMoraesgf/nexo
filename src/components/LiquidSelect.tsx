import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { Check, ChevronDown } from 'lucide-react';
import { IOS_ICON_SPRING, IOS_SHEET_SPRING, computePopoverPosition, type PopoverPositionResult } from './motionConfig';

export interface LiquidSelectOption {
  value: string | number;
  label: string;
  dotColor?: string;
  sublabel?: string;
  disabled?: boolean;
}

interface LiquidSelectProps {
  value: string | number;
  onChange: (value: string) => void;
  options: ReadonlyArray<LiquidSelectOption>;
  placeholder?: string;
  ariaLabel?: string;
  disabled?: boolean;
  compact?: boolean;
  align?: 'left' | 'right';
  className?: string;
  menuClassName?: string;
}

export function LiquidSelect({
  value,
  onChange,
  options,
  placeholder = 'Selecionar...',
  ariaLabel,
  disabled = false,
  compact = false,
  align = 'left',
  className = '',
  menuClassName = '',
}: LiquidSelectProps) {
  const [open, setOpen] = useState(false);
  const [highlightIdx, setHighlightIdx] = useState<number>(-1);
  const highlightIdxRef = useRef<number>(-1);
  const [pos, setPos] = useState<PopoverPositionResult | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const valueStr = String(value ?? '');
  const selectedIdx = useMemo(
    () => options.findIndex((o) => String(o.value) === valueStr),
    [options, valueStr]
  );
  const selectedOpt = selectedIdx >= 0 ? options[selectedIdx] : null;

  const updatePos = () => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const estH = Math.min(280, Math.max(88, options.length * 36 + 16));
    setPos(
      computePopoverPosition(
        rect,
        { width: window.innerWidth, height: window.innerHeight },
        estH,
        compact ? 170 : Math.max(180, rect.width),
        align
      )
    );
  };

  useEffect(() => {
    if (!open) return;
    updatePos();
    const initialIdx = selectedIdx >= 0 ? selectedIdx : 0;
    highlightIdxRef.current = initialIdx;
    setHighlightIdx(initialIdx);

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
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setHighlightIdx((i) => {
          const next = Math.min(options.length - 1, i + 1);
          highlightIdxRef.current = next;
          return next;
        });
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setHighlightIdx((i) => {
          const next = Math.max(0, i - 1);
          highlightIdxRef.current = next;
          return next;
        });
      } else if (e.key === 'Enter') {
        const idx = highlightIdxRef.current;
        if (idx >= 0 && options[idx] && !options[idx].disabled) {
          e.preventDefault();
          onChange(String(options[idx].value));
          setOpen(false);
          triggerRef.current?.focus();
        }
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
  }, [open, options.length, selectedIdx, align, compact]);

  const handleToggle = () => {
    if (disabled) return;
    if (!open) updatePos();
    setOpen((v) => !v);
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        role="combobox"
        aria-label={ariaLabel}
        aria-expanded={open}
        aria-haspopup="listbox"
        disabled={disabled}
        onClick={handleToggle}
        data-liquid-select-trigger="true"
        className={`group inline-flex items-center justify-between gap-2 text-left cursor-pointer transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${
          compact
            ? 'bg-transparent outline-none font-medium'
            : 'rounded-xl bg-[var(--surface-2)]/85 border border-[var(--border-hairline)] hover:border-[var(--accent)]/45 focus-visible:outline-none focus-visible:border-[var(--accent)] px-3 py-2 text-sm'
        } ${open && !compact ? 'border-[var(--accent)]/70 ring-2 ring-[var(--accent)]/15' : ''} ${className}`}
      >
        <span className="flex items-center gap-2 min-w-0 flex-1">
          {selectedOpt?.dotColor && (
            <span
              className="w-2.5 h-2.5 rounded-full shrink-0"
              style={{ backgroundColor: selectedOpt.dotColor }}
            />
          )}
          <span className={`truncate ${selectedOpt ? '' : 'text-[var(--text-tertiary)]'}`}>
            {selectedOpt ? selectedOpt.label : placeholder}
          </span>
        </span>
        <motion.span
          animate={{ rotate: open ? 180 : 0 }}
          transition={IOS_ICON_SPRING}
          className="inline-flex items-center justify-center shrink-0 text-[var(--text-tertiary)] group-hover:text-[var(--text-primary)]"
        >
          <ChevronDown className={compact ? 'w-3.5 h-3.5' : 'w-4 h-4'} />
        </motion.span>
      </button>

      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {open && pos && (
              <motion.div
                ref={menuRef}
                role="listbox"
                aria-label={ariaLabel || placeholder}
                data-liquid-select-menu="true"
                initial={{ opacity: 0, scale: 0.94, y: pos.placement === 'bottom' ? -6 : 6 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.95, y: pos.placement === 'bottom' ? -4 : 4 }}
                transition={IOS_SHEET_SPRING}
                style={{
                  position: 'fixed',
                  top: pos.top,
                  bottom: pos.bottom,
                  left: pos.left,
                  minWidth: pos.minWidth,
                  maxWidth: 'min(360px, calc(100vw - 20px))',
                  maxHeight: pos.maxHeight,
                  transformOrigin: pos.placement === 'bottom' ? 'top center' : 'bottom center',
                  zIndex: 95,
                }}
                className={`rounded-2xl liquid-popover p-1.5 overflow-y-auto overscroll-contain space-y-0.5 ${menuClassName}`}
              >
                {options.length === 0 ? (
                  <div className="px-3 py-2.5 text-xs text-[var(--text-tertiary)] text-center">
                    Nenhuma opção disponível
                  </div>
                ) : (
                  options.map((opt, idx) => {
                    const isSelected = String(opt.value) === valueStr;
                    const isHighlighted = idx === highlightIdx;
                    return (
                      <button
                        key={String(opt.value)}
                        type="button"
                        role="option"
                        aria-selected={isSelected}
                        disabled={opt.disabled}
                        onMouseEnter={() => setHighlightIdx(idx)}
                        onClick={() => {
                          if (opt.disabled) return;
                          onChange(String(opt.value));
                          setOpen(false);
                        }}
                        className={`w-full text-left px-3 py-2 rounded-xl text-xs sm:text-[13px] flex items-center justify-between gap-2.5 transition-colors disabled:opacity-45 ${
                          isSelected
                            ? 'bg-[var(--accent-soft)] text-[var(--accent)] font-semibold'
                            : isHighlighted
                              ? 'bg-[var(--surface-2)]/85 text-[var(--text-primary)]'
                              : 'text-[var(--text-primary)] hover:bg-[var(--surface-2)]/75'
                        }`}
                      >
                        <span className="flex items-center gap-2 min-w-0">
                          {opt.dotColor && (
                            <span
                              className="w-2.5 h-2.5 rounded-full shrink-0"
                              style={{ backgroundColor: opt.dotColor }}
                            />
                          )}
                          <span className="truncate">{opt.label}</span>
                          {opt.sublabel && (
                            <span className="text-[11px] text-[var(--text-tertiary)] shrink-0">
                              {opt.sublabel}
                            </span>
                          )}
                        </span>
                        {isSelected && <Check className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />}
                      </button>
                    );
                  })
                )}
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )}
    </>
  );
}
