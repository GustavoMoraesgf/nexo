export type NavDirection = 1 | -1;

/** Apple iOS-calibrated spring for sliding segmented pills and tabs */
export const IOS_PILL_SPRING = {
  type: 'spring' as const,
  stiffness: 430,
  damping: 33,
  mass: 0.76,
};

/** Apple iOS-calibrated spring for sheets, drawers, and modals */
export const IOS_SHEET_SPRING = {
  type: 'spring' as const,
  stiffness: 360,
  damping: 34,
  mass: 0.85,
};

/** Snappy tactile spring for clickable icons & symbols */
export const IOS_ICON_SPRING = {
  type: 'spring' as const,
  stiffness: 500,
  damping: 24,
  mass: 0.62,
};

/** Fluid route push/pop easing matching iOS UINavigationController */
export const IOS_ROUTE_EASE = [0.22, 1, 0.36, 1] as const;

export const IOS_PAGE_TRANSITION = {
  duration: 0.24,
  ease: IOS_ROUTE_EASE,
};

/** Ordered dock/module indices for natural left/right lateral transitions */
export const ROUTE_ORDER: string[] = [
  '/',
  '/timer',
  '/contagem',
  '/marcos',
  '/leituras',
  '/todo',
  '/simulados',
  '/estatisticas',
  '/rendimento',
  '/enem',
  '/redacoes',
  '/repertorios',
  '/calendario',
  '/erros',
  '/revisoes',
  '/ofensiva',
  '/biblioteca',
  '/backup',
  '/lixeira',
  '/ajustes',
];

export function normalizeRoutePath(route: string): string {
  const clean = (route || '/').split('?')[0].trim();
  return clean === '' ? '/' : clean;
}

export function getRouteOrderIndex(route: string): number {
  const path = normalizeRoutePath(route);
  if (path === '/') return 0;
  const idx = ROUTE_ORDER.findIndex((prefix, i) => i > 0 && path.startsWith(prefix));
  return idx === -1 ? 99 : idx;
}

export function computeNavDirection(
  fromRoute: string,
  toRoute: string,
  action: 'push' | 'back'
): NavDirection {
  if (action === 'back') return -1;
  const fromPath = normalizeRoutePath(fromRoute);
  const toPath = normalizeRoutePath(toRoute);
  if (toPath === '/' && fromPath !== '/') return -1;
  const fromIdx = getRouteOrderIndex(fromPath);
  const toIdx = getRouteOrderIndex(toPath);
  if (fromIdx !== toIdx && fromIdx < 99 && toIdx < 99) {
    return toIdx > fromIdx ? 1 : -1;
  }
  return 1;
}

export function getSegmentedPillLayoutId(groupId: string): string {
  return `ios-pill-${groupId.replace(/[^a-zA-Z0-9_-]/g, '-')}`;
}

export type DockScrollMode = 'static' | 'hide' | 'compact';
export type DockVisualState = 'expanded' | 'hidden' | 'compact';

/** Soft gentle buoyant spring when top/bottom bars return on upward scroll */
export const IOS_DOCK_HIDE_SPRING = {
  type: 'spring' as const,
  stiffness: 205,
  damping: 22,
  mass: 1.2,
};

/** Smooth unhurried slide-out transition when bars hide on downward scroll */
export const IOS_DOCK_HIDE_EXIT = {
  duration: 0.42,
  ease: [0.22, 1, 0.36, 1] as const,
};

/** Fluid Liquid Glass morph spring for compact <-> expanded pill resizing */
export const IOS_DOCK_MORPH_SPRING = {
  type: 'spring' as const,
  stiffness: 210,
  damping: 23,
  mass: 1.15,
};

export interface DockScrollTracker {
  visualState: DockVisualState;
  lastScrollY: number;
  directionAccum: number;
  manualExpandAnchorY: number | null;
}

export function createDockScrollTracker(initialScrollY = 0): DockScrollTracker {
  return {
    visualState: 'expanded',
    lastScrollY: Math.max(0, initialScrollY),
    directionAccum: 0,
    manualExpandAnchorY: null,
  };
}

export function expandDockManually(tracker: DockScrollTracker, currentScrollY: number): DockScrollTracker {
  const y = Math.max(0, currentScrollY);
  return {
    visualState: 'expanded',
    lastScrollY: y,
    directionAccum: 0,
    manualExpandAnchorY: y,
  };
}

export function updateDockScrollTracker(
  prev: DockScrollTracker,
  nextScrollY: number,
  mode: DockScrollMode,
  forceExpanded = false
): DockScrollTracker {
  const y = Math.max(0, nextScrollY);

  if (mode === 'static' || forceExpanded) {
    return {
      visualState: 'expanded',
      lastScrollY: y,
      directionAccum: 0,
      manualExpandAnchorY: null,
    };
  }

  // Always expand gently near the top of the page
  if (y <= 24) {
    return {
      visualState: 'expanded',
      lastScrollY: y,
      directionAccum: 0,
      manualExpandAnchorY: null,
    };
  }

  const dy = y - prev.lastScrollY;
  if (Math.abs(dy) < 0.5) {
    return prev;
  }

  const targetCollapsedState: DockVisualState = mode === 'hide' ? 'hidden' : 'compact';

  if (dy > 0) {
    // Scrolling down
    const accum = prev.directionAccum > 0 ? prev.directionAccum + dy : dy;

    if (prev.manualExpandAnchorY !== null) {
      // Wait until the user scrolls down meaningfully after tapping compact pill to expand
      if (y - prev.manualExpandAnchorY >= 36) {
        return {
          visualState: targetCollapsedState,
          lastScrollY: y,
          directionAccum: accum,
          manualExpandAnchorY: null,
        };
      }
      return {
        ...prev,
        visualState: 'expanded',
        lastScrollY: y,
        directionAccum: accum,
      };
    }

    if (y > 56 && accum >= 18) {
      return {
        visualState: targetCollapsedState,
        lastScrollY: y,
        directionAccum: accum,
        manualExpandAnchorY: null,
      };
    }

    return {
      ...prev,
      lastScrollY: y,
      directionAccum: accum,
    };
  }

  // Scrolling up (dy < 0)
  const accum = prev.directionAccum < 0 ? prev.directionAccum + dy : dy;
  if (Math.abs(accum) >= 18) {
    return {
      visualState: 'expanded',
      lastScrollY: y,
      directionAccum: accum,
      manualExpandAnchorY: null,
    };
  }

  return {
    ...prev,
    lastScrollY: y,
    directionAccum: accum,
  };
}

export interface PopoverRectInput {
  top: number;
  bottom: number;
  left: number;
  right: number;
  width: number;
}

export interface PopoverPositionResult {
  top?: number;
  bottom?: number;
  left: number;
  minWidth: number;
  maxHeight: number;
  placement: 'bottom' | 'top' | 'left' | 'right';
}

export function computePopoverPosition(
  trigger: PopoverRectInput,
  viewport: { width: number; height: number },
  estimatedHeight = 260,
  minMenuWidth = 180,
  align: 'left' | 'right' = 'left',
  maxMenuHeight = 300,
  preferredSide: 'vertical' | 'left' = 'vertical'
): PopoverPositionResult {
  const pad = 10;
  const gap = 8;

  if (preferredSide === 'left') {
    const spaceLeft = Math.max(0, trigger.left - gap - pad);
    if (spaceLeft >= Math.min(minMenuWidth, 160)) {
      const minWidth = Math.min(spaceLeft, Math.max(trigger.width, minMenuWidth), viewport.width - pad * 2);
      const left = Math.max(pad, trigger.left - gap - minWidth);
      const maxHeight = Math.max(140, Math.min(maxMenuHeight, viewport.height - pad * 2));
      const effectiveH = Math.min(estimatedHeight, maxHeight);
      let top = trigger.top;
      if (top + effectiveH > viewport.height - pad) {
        top = viewport.height - pad - effectiveH;
      }
      if (top < pad) top = pad;
      return {
        top: Math.round(top),
        left: Math.round(left),
        minWidth: Math.round(minWidth),
        maxHeight: Math.round(maxHeight),
        placement: 'left',
      };
    }
  }

  const verticalGap = 6;
  const spaceBelow = Math.max(0, viewport.height - trigger.bottom - verticalGap - pad);
  const spaceAbove = Math.max(0, trigger.top - verticalGap - pad);
  const placement: 'bottom' | 'top' =
    spaceBelow >= Math.min(estimatedHeight, 180) || spaceBelow >= spaceAbove ? 'bottom' : 'top';

  const maxHeight = Math.max(120, Math.min(maxMenuHeight, placement === 'bottom' ? spaceBelow : spaceAbove));
  const minWidth = Math.min(viewport.width - pad * 2, Math.max(trigger.width, minMenuWidth));

  let left = align === 'right' ? trigger.right - minWidth : trigger.left;
  if (left + minWidth > viewport.width - pad) {
    left = viewport.width - pad - minWidth;
  }
  if (left < pad) left = pad;

  if (placement === 'bottom') {
    return {
      top: Math.round(trigger.bottom + verticalGap),
      left: Math.round(left),
      minWidth: Math.round(minWidth),
      maxHeight: Math.round(maxHeight),
      placement,
    };
  }

  return {
    bottom: Math.round(viewport.height - trigger.top + verticalGap),
    left: Math.round(left),
    minWidth: Math.round(minWidth),
    maxHeight: Math.round(maxHeight),
    placement,
  };
}


