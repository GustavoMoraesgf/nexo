import test from 'node:test';
import assert from 'node:assert/strict';
import {
  STUDICON_MOTION_PROFILES,
  getStudiconMotionProfile,
  getStudiconMotionState,
} from './studiconMotion';
import { STUDICON_LEVELS } from '../shared/rules';

test('every studicon level 1..10 has a distinct tailored motion profile', () => {
  assert.equal(STUDICON_LEVELS.length, 10);
  for (const levelItem of STUDICON_LEVELS) {
    const profile = getStudiconMotionProfile(levelItem.level);
    assert.equal(profile.level, levelItem.level);
    assert.ok(
      profile.aspectRatio > 0.4 && profile.aspectRatio < 2.0,
      `Level ${levelItem.level} aspectRatio (${profile.aspectRatio}) should match artwork bounds`
    );
    assert.ok(profile.layers.length >= 3, `Level ${levelItem.level} should animate at least 3 character regions`);
    assert.ok(profile.breatheActiveClass.startsWith('studicon-'));
    assert.ok(profile.breatheCalmClass.startsWith('studicon-'));
    assert.ok(profile.auraClass.startsWith('studicon-aura-'));

    for (const layer of profile.layers) {
      assert.ok(layer.maskCss.includes('linear-gradient'), `Layer ${layer.id} on level ${levelItem.level} needs gradient mask`);
      assert.ok(layer.origin.includes('%'), `Layer ${layer.id} on level ${levelItem.level} needs percentage hinge origin`);
      assert.ok(layer.activeClass.startsWith('studicon-'));
    }
  }
});

test('getStudiconMotionProfile clamps out-of-range levels safely', () => {
  assert.equal(getStudiconMotionProfile(0).level, 1);
  assert.equal(getStudiconMotionProfile(-4).level, 1);
  assert.equal(getStudiconMotionProfile(99).level, 10);
  assert.equal(Object.keys(STUDICON_MOTION_PROFILES).length, 10);
});

test('high-fire levels 9 and 10 include flame flicker layer, fireBackdrop, embers, steam, and fiery eye glows', () => {
  for (const lvl of [9, 10]) {
    const p = getStudiconMotionProfile(lvl);
    assert.ok(p.layers.some((l) => l.id === 'flame'), `Level ${lvl} should have flame layer`);
    assert.ok(p.fireBackdrop === 'blaze' || p.fireBackdrop === 'legend');
    assert.ok(p.particles.some((pt) => pt.kind === 'ember'), `Level ${lvl} should have rising embers`);
    assert.ok(p.steam.length >= 1, `Level ${lvl} should have mug steam`);
    assert.equal(p.eyeGlows.length, 2, `Level ${lvl} should highlight both glowing eyes`);
  }
});

test('sleeping cat levels 1 and 4 include Zzz dreamy puffs and writing levels 4-10 include pencil sparks', () => {
  assert.ok(getStudiconMotionProfile(1).zzz.length >= 1);
  assert.ok(getStudiconMotionProfile(4).zzz.length >= 1);
  for (const lvl of [4, 5, 6, 7, 8, 9, 10]) {
    assert.ok(getStudiconMotionProfile(lvl).pencilSparks.length >= 1, `Level ${lvl} should have pencil writing spark`);
  }
  assert.ok(getStudiconMotionProfile(3).pageArcs.length >= 1);
});

test('coffee levels 5 and 6 include subtle rising mug steam', () => {
  assert.ok(getStudiconMotionProfile(5).steam.length >= 1);
  assert.ok(getStudiconMotionProfile(6).steam.length >= 1);
});

test('getStudiconMotionState maps timer running/paused flags cleanly', () => {
  assert.equal(getStudiconMotionState({ isRunning: false, isPaused: false }), 'idle');
  assert.equal(getStudiconMotionState({ isRunning: true, isPaused: false }), 'running');
  assert.equal(getStudiconMotionState({ isRunning: true, isPaused: true }), 'paused');
});
