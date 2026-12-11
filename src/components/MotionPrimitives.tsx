import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowLeft, ChevronLeft, Square } from 'lucide-react';
import {
  IOS_ICON_SPRING,
  IOS_PILL_SPRING,
  IOS_SHEET_SPRING,
  getSegmentedPillLayoutId,
} from './motionConfig';

export interface SegmentedOption<T extends string | number> {
  value: T;
  label: React.ReactNode;
  icon?: React.ReactNode;
  badge?: React.ReactNode;
  ariaLabel?: string;
}

interface SegmentedPillsProps<T extends string | number> {
  groupId: string;
  options: ReadonlyArray<SegmentedOption<T>>;
  value: T;
  onChange: (value: T) => void;
  variant?: 'pill' | 'soft';
  tone?: 'accent' | 'soft';
  className?: string;
  buttonClassName?: string;
}

/**
 * iOS-style Segmented Control whose active pill physically glides between tabs
 * using spring physics (`layoutId`).
 */
export function SegmentedPills<T extends string | number>({
  groupId,
  options,
  value,
  onChange,
  variant = 'pill',
  tone = 'accent',
  className = '',
  buttonClassName = '',
}: SegmentedPillsProps<T>) {
  const layoutId = getSegmentedPillLayoutId(groupId);
  const pillRadiusClass = variant === 'pill' ? 'rounded-full' : 'rounded-lg';
  const activeBgClass =
    tone === 'soft'
      ? 'bg-[var(--accent-soft)] border border-[var(--accent)]/35'
      : 'bg-[var(--accent)] shadow-[0_2px_10px_-2px_rgba(var(--accent-rgb),0.45)]';
  const activeTextClass =
    tone === 'soft' ? 'text-[var(--accent)] font-semibold' : 'text-[var(--accent-fg)]';

  return (
    <div
      data-motion-pill={layoutId}
      data-active-value={String(value)}
      className={`relative inline-flex items-center ${className}`}
    >
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <motion.button
            key={String(opt.value)}
            type="button"
            aria-label={opt.ariaLabel}
            aria-pressed={active}
            whileTap={{ scale: 0.95 }}
            transition={IOS_ICON_SPRING}
            onClick={() => onChange(opt.value)}
            className={`relative px-3 sm:px-3.5 py-1.5 ${pillRadiusClass} text-xs font-semibold transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5 ${buttonClassName} ${
              active
                ? activeTextClass
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            {active && (
              <motion.span
                layoutId={layoutId}
                transition={IOS_PILL_SPRING}
                aria-hidden="true"
                className={`absolute inset-0 ${pillRadiusClass} ${activeBgClass}`}
              />
            )}
            <span className="relative z-10 inline-flex items-center gap-1.5">
              {opt.icon && (
                <motion.span
                  animate={active ? { scale: [1, 1.18, 1], rotate: [0, -6, 0] } : { scale: 1, rotate: 0 }}
                  transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
                  className="inline-flex items-center shrink-0"
                >
                  {opt.icon}
                </motion.span>
              )}
              <span>{opt.label}</span>
              {opt.badge}
            </span>
          </motion.button>
        );
      })}
    </div>
  );
}

interface UnderlineTabsProps<T extends string> {
  groupId: string;
  options: ReadonlyArray<{ value: T; label: string }>;
  value: T;
  onChange: (value: T) => void;
  className?: string;
}

export function UnderlineTabs<T extends string>({
  groupId,
  options,
  value,
  onChange,
  className = '',
}: UnderlineTabsProps<T>) {
  const layoutId = `ios-underline-${groupId}`;
  return (
    <div
      data-motion-underline={layoutId}
      data-active-value={value}
      className={`flex items-center justify-center gap-6 sm:gap-10 border-b border-[var(--border-hairline)] ${className}`}
    >
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <motion.button
            key={opt.value}
            type="button"
            whileTap={{ scale: 0.96 }}
            transition={IOS_ICON_SPRING}
            onClick={() => onChange(opt.value)}
            className={`relative pb-3 text-sm font-semibold transition-colors whitespace-nowrap ${
              active
                ? 'text-[var(--text-primary)]'
                : 'text-[var(--text-tertiary)] hover:text-[var(--text-secondary)]'
            }`}
          >
            <span>{opt.label}</span>
            {active && (
              <motion.span
                layoutId={layoutId}
                transition={IOS_PILL_SPRING}
                aria-hidden="true"
                className="absolute left-0 right-0 -bottom-[1px] h-[2.5px] rounded-full bg-[var(--text-primary)]"
              />
            )}
          </motion.button>
        );
      })}
    </div>
  );
}


export function StopActionIcon({ className = 'w-3.5 h-3.5 fill-current' }: { className?: string }) {
  return (
    <motion.span
      whileHover={{ scale: 1.12 }}
      whileTap={{ scale: 0.8, rotate: 8 }}
      transition={IOS_ICON_SPRING}
      className="inline-flex items-center justify-center"
    >
      <Square className={className} />
    </motion.span>
  );
}

interface TactileBackButtonProps {
  onClick: () => void;
  label?: string;
  ariaLabel?: string;
  variant?: 'arrow' | 'chevron';
  className?: string;
}

/**
 * iOS-style back button whose arrow nudges left on hover & tap.
 */
export function TactileBackButton({
  onClick,
  label,
  ariaLabel = 'Voltar',
  variant = 'chevron',
  className = '',
}: TactileBackButtonProps) {
  const Icon = variant === 'arrow' ? ArrowLeft : ChevronLeft;
  return (
    <motion.button
      type="button"
      aria-label={ariaLabel}
      onClick={onClick}
      whileHover={{ x: -2 }}
      whileTap={{ scale: 0.92, x: -5 }}
      transition={IOS_ICON_SPRING}
      className={`group inline-flex items-center gap-1 rounded-full transition-colors ${className}`}
    >
      <motion.span
        className="inline-flex items-center justify-center transition-transform duration-150 group-hover:-translate-x-0.5"
      >
        <Icon className="w-4 h-4 sm:w-[18px] sm:h-[18px]" />
      </motion.span>
      {label && <span>{label}</span>}
    </motion.button>
  );
}

interface SpringModalProps {
  open: boolean;
  onClose?: () => void;
  ariaLabel: string;
  zIndexClass?: string;
  backdropClassName?: string;
  panelClassName?: string;
  alignTop?: boolean;
  children: React.ReactNode;
}

export function SpringModal({
  open,
  onClose,
  ariaLabel,
  zIndexClass = 'z-[80]',
  backdropClassName = 'liquid-backdrop',
  panelClassName = '',
  alignTop = false,
  children,
}: SpringModalProps) {
  useEffect(() => {
    if (!open || typeof document === 'undefined') return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && onClose) {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKey);
    };
  }, [open, onClose]);

  const modalContent = (
    <AnimatePresence>
      {open && (
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-label={ariaLabel}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18, ease: 'easeOut' }}
          onClick={onClose}
          className={`fixed inset-0 ${zIndexClass} flex ${
            alignTop ? 'items-start pt-[10vh]' : 'items-center'
          } justify-center p-3 sm:p-4 overflow-y-auto no-scrollbar ${backdropClassName}`}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.94, y: alignTop ? -14 : 18 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: alignTop ? -10 : 14 }}
            transition={IOS_SHEET_SPRING}
            onClick={(e) => e.stopPropagation()}
            className={`my-auto no-scrollbar ${panelClassName}`}
          >
            {children}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );

  if (typeof document === 'undefined') return null;
  return createPortal(modalContent, document.body);
}
