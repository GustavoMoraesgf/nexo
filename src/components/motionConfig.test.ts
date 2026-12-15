import test from 'node:test';
import assert from 'node:assert/strict';
import {
  IOS_DOCK_HIDE_SPRING,
  IOS_DOCK_MORPH_SPRING,
  IOS_ICON_SPRING,
  IOS_PILL_SPRING,
  IOS_SHEET_SPRING,
  computeNavDirection,
  computePopoverPosition,
  createDockScrollTracker,
  expandDockManually,
  getRouteOrderIndex,
  getSegmentedPillLayoutId,
  normalizeRoutePath,
  updateDockScrollTracker,
} from './motionConfig';

test('iOS spring presets remain within smooth non-oscillatory damping bounds', () => {
  assert.equal(IOS_PILL_SPRING.type, 'spring');
  assert.ok(IOS_PILL_SPRING.stiffness >= 380 && IOS_PILL_SPRING.damping >= 28);
  assert.equal(IOS_SHEET_SPRING.type, 'spring');
  assert.ok(IOS_SHEET_SPRING.damping >= 30);
  assert.equal(IOS_ICON_SPRING.type, 'spring');
  assert.ok(IOS_ICON_SPRING.stiffness >= 450);
  assert.equal(IOS_DOCK_HIDE_SPRING.type, 'spring');
  assert.ok(IOS_DOCK_HIDE_SPRING.stiffness >= 180 && IOS_DOCK_HIDE_SPRING.damping >= 20);
  assert.equal(IOS_DOCK_MORPH_SPRING.type, 'spring');
  assert.ok(IOS_DOCK_MORPH_SPRING.damping >= 20);
});

test('computeNavDirection returns -1 for back actions and returning to Dashboard', () => {
  assert.equal(computeNavDirection('/timer', '/todo', 'back'), -1);
  assert.equal(computeNavDirection('/estatisticas', '/', 'push'), -1);
  assert.equal(computeNavDirection('/', '/timer', 'push'), 1);
  assert.equal(computeNavDirection('/timer', '/calendario', 'push'), 1);
  assert.equal(computeNavDirection('/calendario', '/timer', 'push'), -1);
});

test('normalizeRoutePath and getSegmentedPillLayoutId sanitize cleanly', () => {
  assert.equal(normalizeRoutePath('/todo?view=dia'), '/todo');
  assert.equal(normalizeRoutePath(''), '/');
  assert.equal(getRouteOrderIndex('/timer?tab=stats'), 1);
  assert.equal(getSegmentedPillLayoutId('dashboard range'), 'ios-pill-dashboard-range');
});

test('dock scroll tracker: static mode always stays expanded', () => {
  let state = createDockScrollTracker(0);
  state = updateDockScrollTracker(state, 200, 'static');
  assert.equal(state.visualState, 'expanded');
  state = updateDockScrollTracker(state, 600, 'static');
  assert.equal(state.visualState, 'expanded');
});

test('dock scroll tracker: hide mode hides on scroll down and returns smoothly on scroll up', () => {
  let state = createDockScrollTracker(0);
  state = updateDockScrollTracker(state, 80, 'hide');
  assert.equal(state.visualState, 'hidden');

  // Minor 5px jitter upward should not flicker
  state = updateDockScrollTracker(state, 75, 'hide');
  assert.equal(state.visualState, 'hidden');

  // Real upward scroll restores expanded dock
  state = updateDockScrollTracker(state, 50, 'hide');
  assert.equal(state.visualState, 'expanded');
});

test('dock scroll tracker: compact mode shrinks on scroll down, expands on tap, and re-compacts on further scroll down', () => {
  let state = createDockScrollTracker(0);
  state = updateDockScrollTracker(state, 120, 'compact');
  assert.equal(state.visualState, 'compact');

  // User taps the compact pill to expand at scrollY = 120
  state = expandDockManually(state, 120);
  assert.equal(state.visualState, 'expanded');

  // Small scroll drift (+15px) keeps it expanded so user can interact comfortably
  state = updateDockScrollTracker(state, 135, 'compact');
  assert.equal(state.visualState, 'expanded');

  // Scrolling down meaningfully past anchor (>36px) smoothly re-compacts it
  state = updateDockScrollTracker(state, 165, 'compact');
  assert.equal(state.visualState, 'compact');

  // Returning near top always restores expanded
  state = updateDockScrollTracker(state, 10, 'compact');
  assert.equal(state.visualState, 'expanded');
});

test('dock scroll tracker: forceExpanded overrides scroll state when sheets/modals are open', () => {
  let state = createDockScrollTracker(0);
  state = updateDockScrollTracker(state, 200, 'compact');
  assert.equal(state.visualState, 'compact');
  state = updateDockScrollTracker(state, 220, 'compact', true);
  assert.equal(state.visualState, 'expanded');
});

test('computePopoverPosition opens downward with room and flips upward near bottom viewport edge', () => {
  const down = computePopoverPosition(
    { top: 120, bottom: 160, left: 40, right: 240, width: 200 },
    { width: 1280, height: 800 },
    260,
    200
  );
  assert.equal(down.placement, 'bottom');
  assert.equal(down.top, 166);
  assert.equal(down.left, 40);

  const up = computePopoverPosition(
    { top: 680, bottom: 720, left: 1180, right: 1265, width: 85 },
    { width: 1280, height: 800 },
    260,
    210,
    'right'
  );
  assert.equal(up.placement, 'top');
  assert.ok(up.bottom !== undefined && up.bottom >= 80);
  assert.ok(up.left + up.minWidth <= 1270);
});

test('computePopoverPosition opens safely to the left when preferredSide is left (vertical right bar)', () => {
  const leftPop = computePopoverPosition(
    { top: 100, bottom: 136, left: 1218, right: 1254, width: 36 },
    { width: 1280, height: 800 },
    260,
    240,
    'right',
    360,
    'left'
  );
  assert.equal(leftPop.placement, 'left');
  assert.ok(leftPop.left + leftPop.minWidth < 1218);
  assert.ok(leftPop.top !== undefined && leftPop.top >= 10 && leftPop.top <= 800 - 10);
  assert.ok(leftPop.maxHeight >= 140 && leftPop.maxHeight <= 360);
});

