import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { AlertCircle } from 'lucide-react';
import { IOS_SHEET_SPRING } from './motionConfig';

interface TooltipState {
  text: string;
  x: number;
  y: number;
  arrowLeft: number;
  placement: 'top' | 'bottom';
  targetEl: Element;
}

interface ValidationState {
  message: string;
  x: number;
  y: number;
  arrowLeft: number;
  placement: 'top' | 'bottom';
  targetEl: HTMLElement;
  key: number;
}

const TOOLTIP_MARGIN = 10;
const TOOLTIP_GAP = 8;
const TOOLTIP_MAX_WIDTH = 280;
const VALIDATION_MAX_WIDTH = 300;
const VALIDATION_AUTO_HIDE_MS = 4200;

function computeAnchoredPosition(
  rect: DOMRect,
  estimatedWidth: number,
  estimatedHeight: number,
  preferredPlacement: 'top' | 'bottom',
  gap = TOOLTIP_GAP
): { x: number; y: number; arrowLeft: number; placement: 'top' | 'bottom' } {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const centerX = rect.left + rect.width / 2;

  let placement = preferredPlacement;
  if (preferredPlacement === 'bottom' && rect.bottom + gap + estimatedHeight + TOOLTIP_MARGIN > vh) {
    if (rect.top - gap - estimatedHeight - TOOLTIP_MARGIN > 0) {
      placement = 'top';
    }
  } else if (preferredPlacement === 'top' && rect.top - gap - estimatedHeight - TOOLTIP_MARGIN < 0) {
    if (rect.bottom + gap + estimatedHeight + TOOLTIP_MARGIN < vh) {
      placement = 'bottom';
    }
  }

  const clampedWidth = Math.min(estimatedWidth, vw - TOOLTIP_MARGIN * 2);
  const rawLeft = centerX - clampedWidth / 2;
  const x = Math.max(TOOLTIP_MARGIN, Math.min(rawLeft, vw - clampedWidth - TOOLTIP_MARGIN));
  const y = placement === 'top' ? rect.top - gap : rect.bottom + gap;
  const arrowLeft = Math.max(14, Math.min(centerX - x, clampedWidth - 14));

  return { x, y, arrowLeft, placement };
}

function getFriendlyValidationMessage(
  el: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement
): string {
  const v = el.validity;
  if (v.valueMissing) {
    if (el instanceof HTMLSelectElement) {
      return 'Selecione uma opção para continuar.';
    }
    if (el instanceof HTMLInputElement && (el.type === 'checkbox' || el.type === 'radio')) {
      return 'Marque esta opção para continuar.';
    }
    return 'Preencha este campo obrigatório.';
  }
  if (v.typeMismatch) {
    if (el instanceof HTMLInputElement && el.type === 'email') {
      return 'Informe um endereço de e-mail válido.';
    }
    if (el instanceof HTMLInputElement && el.type === 'url') {
      return 'Informe um link (URL) válido.';
    }
    return 'Formato inválido. Verifique o valor digitado.';
  }
  if (v.tooShort && 'minLength' in el && el.minLength > 0) {
    return `Digite pelo menos ${el.minLength} caractere${el.minLength > 1 ? 's' : ''}.`;
  }
  if (v.tooLong && 'maxLength' in el && el.maxLength > 0) {
    return `Use no máximo ${el.maxLength} caractere${el.maxLength > 1 ? 's' : ''}.`;
  }
  if (v.rangeUnderflow && 'min' in el && el.min !== '') {
    return `O valor mínimo permitido é ${el.min}.`;
  }
  if (v.rangeOverflow && 'max' in el && el.max !== '') {
    return `O valor máximo permitido é ${el.max}.`;
  }
  if (v.stepMismatch) {
    return 'Informe um valor numérico válido.';
  }
  if (v.patternMismatch) {
    return el.getAttribute('title') || el.getAttribute('data-nexo-tooltip') || 'Formato inválido.';
  }
  return el.validationMessage || 'Verifique este campo.';
}

function resolveVisibleAnchor(el: HTMLElement): HTMLElement {
  const rect = el.getBoundingClientRect();
  if (rect.width > 0 && rect.height > 0) return el;
  const fallback = el.closest('label, [data-field], .space-y-1, form') as HTMLElement | null;
  if (fallback) {
    const fbRect = fallback.getBoundingClientRect();
    if (fbRect.width > 0 && fbRect.height > 0) return fallback;
  }
  return el;
}

function extractAndStripTitle(el: Element): string | null {
  const liveTitle = el.getAttribute('title');
  if (liveTitle && liveTitle.trim().length > 0) {
    const clean = liveTitle.trim();
    el.setAttribute('data-nexo-tooltip', clean);
    el.removeAttribute('title');
    return clean;
  }
  const stored = el.getAttribute('data-nexo-tooltip');
  return stored && stored.trim().length > 0 ? stored.trim() : null;
}

function isFormControl(target: EventTarget | null): target is HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement {
  return (
    target instanceof HTMLInputElement ||
    target instanceof HTMLSelectElement ||
    target instanceof HTMLTextAreaElement
  );
}

/**
 * Replaces raw browser HTML5 `title` tooltips and native constraint validation bubbles
 * ("Preencha este campo.") with Nexo Liquid Glass frosted overlays globally.
 */
export function LiquidSystemOverlays() {
  const [tooltip, setTooltip] = useState<TooltipState | null>(null);
  const [validation, setValidation] = useState<ValidationState | null>(null);

  const tooltipTimerRef = useRef<number | null>(null);
  const activeTooltipElRef = useRef<Element | null>(null);
  const lastTooltipHiddenAtRef = useRef<number>(0);

  const validationHideTimerRef = useRef<number | null>(null);
  const invalidHandledTickRef = useRef<boolean>(false);
  const activeInvalidElRef = useRef<HTMLElement | null>(null);
  const validationSeqRef = useRef<number>(0);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;

    const clearTooltipTimer = () => {
      if (tooltipTimerRef.current !== null) {
        window.clearTimeout(tooltipTimerRef.current);
        tooltipTimerRef.current = null;
      }
    };

    const hideTooltip = (recordTimestamp = true) => {
      clearTooltipTimer();
      const prevEl = activeTooltipElRef.current;
      if (prevEl && prevEl.getAttribute('aria-describedby') === 'nexo-liquid-tooltip') {
        prevEl.removeAttribute('aria-describedby');
      }
      activeTooltipElRef.current = null;
      setTooltip((cur) => {
        if (cur && recordTimestamp) {
          lastTooltipHiddenAtRef.current = Date.now();
        }
        return null;
      });
    };

    const scheduleTooltip = (el: Element, delayMs: number) => {
      const text = extractAndStripTitle(el);
      if (!text) return;

      clearTooltipTimer();
      activeTooltipElRef.current = el;

      const showNow = () => {
        if (activeTooltipElRef.current !== el || !document.contains(el)) {
          return;
        }
        const rect = el.getBoundingClientRect();
        if (rect.width === 0 && rect.height === 0) return;

        const estWidth = Math.min(TOOLTIP_MAX_WIDTH, Math.max(96, text.length * 6.8 + 26));
        const estHeight = text.length > 42 ? 52 : 34;
        const pos = computeAnchoredPosition(rect, estWidth, estHeight, 'bottom', 8);

        if (!el.getAttribute('aria-describedby')) {
          el.setAttribute('aria-describedby', 'nexo-liquid-tooltip');
        }

        setTooltip({
          text,
          x: pos.x,
          y: pos.y,
          arrowLeft: pos.arrowLeft,
          placement: pos.placement,
          targetEl: el,
        });
      };

      // Instant switch when gliding smoothly across neighboring buttons
      const warm = Date.now() - lastTooltipHiddenAtRef.current < 320;
      tooltipTimerRef.current = window.setTimeout(showNow, warm ? 40 : delayMs);
    };

    const clearInvalidHighlight = () => {
      if (validationHideTimerRef.current !== null) {
        window.clearTimeout(validationHideTimerRef.current);
        validationHideTimerRef.current = null;
      }
      if (activeInvalidElRef.current) {
        activeInvalidElRef.current.removeAttribute('data-nexo-invalid');
        activeInvalidElRef.current = null;
      }
      setValidation(null);
    };

    const onPointerOver = (ev: PointerEvent) => {
      if (ev.pointerType === 'touch') return;
      const target = ev.target;
      if (!(target instanceof Element)) return;
      const host = target.closest('[title], [data-nexo-tooltip]');
      if (!host) return;
      if (host === activeTooltipElRef.current && tooltipTimerRef.current !== null) return;
      scheduleTooltip(host, 280);
    };

    const onPointerOut = (ev: PointerEvent) => {
      const activeEl = activeTooltipElRef.current;
      if (!activeEl) return;
      const related = ev.relatedTarget;
      if (related instanceof Node && activeEl.contains(related)) return;
      hideTooltip(true);
    };

    const onFocusIn = (ev: FocusEvent) => {
      const target = ev.target;
      if (!(target instanceof Element)) return;
      if (!target.matches(':focus-visible')) return;
      const host = target.closest('[title], [data-nexo-tooltip]');
      if (!host) return;
      scheduleTooltip(host, 220);
    };

    const onFocusOut = (ev: FocusEvent) => {
      const activeEl = activeTooltipElRef.current;
      if (activeEl && ev.target instanceof Node && activeEl.contains(ev.target)) {
        hideTooltip(false);
      }
    };

    const onPointerDown = () => {
      hideTooltip(false);
    };

    const onScrollOrResize = () => {
      hideTooltip(false);
      if (activeInvalidElRef.current) {
        const anchor = resolveVisibleAnchor(activeInvalidElRef.current);
        const rect = anchor.getBoundingClientRect();
        if (rect.width === 0 && rect.height === 0) {
          clearInvalidHighlight();
          return;
        }
        setValidation((cur) => {
          if (!cur) return null;
          const estWidth = Math.min(VALIDATION_MAX_WIDTH, Math.max(190, cur.message.length * 6.8 + 56));
          const pos = computeAnchoredPosition(rect, estWidth, 48, 'top', 10);
          return { ...cur, x: pos.x, y: pos.y, arrowLeft: pos.arrowLeft, placement: pos.placement };
        });
      }
    };

    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        hideTooltip(false);
        clearInvalidHighlight();
      }
    };

    const onInvalid = (ev: Event) => {
      if (!isFormControl(ev.target)) return;
      // Suppress browser-native HTML5 raw popup ("Preencha este campo.")
      ev.preventDefault();

      // When multiple fields fail on one submit, focus & show the Liquid Glass popover on the first invalid one
      if (invalidHandledTickRef.current) return;
      invalidHandledTickRef.current = true;
      window.setTimeout(() => {
        invalidHandledTickRef.current = false;
      }, 40);

      const control = ev.target;
      const message = getFriendlyValidationMessage(control);

      clearInvalidHighlight();
      hideTooltip(false);

      const anchor = resolveVisibleAnchor(control);
      try {
        anchor.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      } catch {
        // ignore scroll errors
      }
      try {
        control.focus({ preventScroll: true });
      } catch {
        // ignore focus errors on hidden inputs
      }

      anchor.setAttribute('data-nexo-invalid', 'true');
      activeInvalidElRef.current = anchor;

      const updatePos = () => {
        const rect = anchor.getBoundingClientRect();
        const estWidth = Math.min(VALIDATION_MAX_WIDTH, Math.max(190, message.length * 6.8 + 56));
        const pos = computeAnchoredPosition(rect, estWidth, 48, 'top', 10);
        validationSeqRef.current += 1;
        setValidation({
          message,
          x: pos.x,
          y: pos.y,
          arrowLeft: pos.arrowLeft,
          placement: pos.placement,
          targetEl: anchor,
          key: validationSeqRef.current,
        });
      };

      updatePos();
      // Re-measure shortly after smooth scroll settles
      window.setTimeout(() => {
        if (activeInvalidElRef.current === anchor) {
          const rect = anchor.getBoundingClientRect();
          if (rect.width > 0 && rect.height > 0) {
            const estWidth = Math.min(VALIDATION_MAX_WIDTH, Math.max(190, message.length * 6.8 + 56));
            const pos = computeAnchoredPosition(rect, estWidth, 48, 'top', 10);
            setValidation((cur) =>
              cur && cur.targetEl === anchor
                ? { ...cur, x: pos.x, y: pos.y, arrowLeft: pos.arrowLeft, placement: pos.placement }
                : cur
            );
          }
        }
      }, 180);

      validationHideTimerRef.current = window.setTimeout(clearInvalidHighlight, VALIDATION_AUTO_HIDE_MS);
    };

    const onControlMutate = (ev: Event) => {
      const target = ev.target;
      if (!activeInvalidElRef.current || !(target instanceof Node)) return;
      if (activeInvalidElRef.current === target || activeInvalidElRef.current.contains(target)) {
        clearInvalidHighlight();
      }
    };

    document.addEventListener('pointerover', onPointerOver, true);
    document.addEventListener('pointerout', onPointerOut, true);
    document.addEventListener('focusin', onFocusIn, true);
    document.addEventListener('focusout', onFocusOut, true);
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown, true);
    document.addEventListener('invalid', onInvalid, true);
    document.addEventListener('input', onControlMutate, true);
    document.addEventListener('change', onControlMutate, true);
    window.addEventListener('scroll', onScrollOrResize, true);
    window.addEventListener('resize', onScrollOrResize);

    return () => {
      clearTooltipTimer();
      clearInvalidHighlight();
      document.removeEventListener('pointerover', onPointerOver, true);
      document.removeEventListener('pointerout', onPointerOut, true);
      document.removeEventListener('focusin', onFocusIn, true);
      document.removeEventListener('focusout', onFocusOut, true);
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown, true);
      document.removeEventListener('invalid', onInvalid, true);
      document.removeEventListener('input', onControlMutate, true);
      document.removeEventListener('change', onControlMutate, true);
      window.removeEventListener('scroll', onScrollOrResize, true);
      window.removeEventListener('resize', onScrollOrResize);
    };
  }, []);

  if (typeof document === 'undefined') return null;

  return createPortal(
    <>
      <AnimatePresence>
        {validation && (
          <motion.div
            key={`nexo-validation-${validation.key}`}
            data-nexo-overlay="true"
            role="alert"
            aria-live="assertive"
            initial={{
              opacity: 0,
              scale: 0.94,
              y: validation.placement === 'top' ? 6 : -6,
            }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{
              opacity: 0,
              scale: 0.95,
              y: validation.placement === 'top' ? 4 : -4,
            }}
            transition={IOS_SHEET_SPRING}
            style={{
              position: 'fixed',
              left: validation.x,
              top: validation.y,
              maxWidth: VALIDATION_MAX_WIDTH,
              transform: validation.placement === 'top' ? 'translateY(-100%)' : 'none',
              transformOrigin: `${validation.arrowLeft}px ${validation.placement === 'top' ? '100%' : '0%'}`,
              zIndex: 240,
            }}
            className="pointer-events-none"
          >
            <div className="relative rounded-2xl liquid-popover px-3.5 py-2.5 flex items-center gap-2.5 border-[var(--accent)]/40 shadow-xl">
              <span className="w-6 h-6 rounded-xl bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center shrink-0">
                <AlertCircle className="w-3.5 h-3.5" />
              </span>
              <span className="text-[12px] font-semibold leading-snug text-[var(--text-primary)]">
                {validation.message}
              </span>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {tooltip && (
          <motion.div
            key="nexo-liquid-tooltip"
            id="nexo-liquid-tooltip"
            data-nexo-overlay="true"
            role="tooltip"
            initial={{
              opacity: 0,
              scale: 0.94,
              y: tooltip.placement === 'top' ? 4 : -4,
            }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{
              opacity: 0,
              scale: 0.96,
              y: tooltip.placement === 'top' ? 3 : -3,
            }}
            transition={{ duration: 0.14, ease: [0.22, 1, 0.36, 1] }}
            style={{
              position: 'fixed',
              left: tooltip.x,
              top: tooltip.y,
              maxWidth: TOOLTIP_MAX_WIDTH,
              transform: tooltip.placement === 'top' ? 'translateY(-100%)' : 'none',
              transformOrigin: `${tooltip.arrowLeft}px ${tooltip.placement === 'top' ? '100%' : '0%'}`,
              zIndex: 250,
            }}
            className="pointer-events-none"
          >
            <div className="relative rounded-xl liquid-popover px-2.5 py-1.5 text-[11.5px] font-medium leading-snug text-[var(--text-primary)] whitespace-pre-line">
              {tooltip.text}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </>,
    document.body
  );
}
