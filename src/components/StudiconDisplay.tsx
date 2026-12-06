import React, { useEffect, useState } from 'react';
import { Flame } from 'lucide-react';
import { STUDICON_LEVELS, getStudiconForSeconds } from '../shared/rules';
import { getStreakMultiplierForDays } from '../shared/studyStreak';
import type { StreakMultiplierTier } from '../shared/types';
import {
  getStudiconMotionProfile,
  getStudiconMotionState,
  type StudiconLayerSpec,
} from './studiconMotion';

interface StudiconDisplayProps {
  continuousSec: number;
  variant: 'timer' | 'focus' | 'showcase';
  isRunning?: boolean;
  isPaused?: boolean;
  streakDays?: number;
  multiplierTierOverride?: StreakMultiplierTier | null;
  studiconLevelOverride?: number | null;
}

function renderMaskedLayer(
  image: string,
  layer: StudiconLayerSpec,
  useActiveMotion: boolean
) {
  const animClass = useActiveMotion ? layer.activeClass : layer.calmClass;

  const animatedImg = (
    <img
      src={image}
      alt=""
      aria-hidden="true"
      referrerPolicy="no-referrer"
      draggable={false}
      style={{ transformOrigin: layer.origin }}
      className={`w-full h-full object-contain select-none pointer-events-none ${animClass}`}
    />
  );

  const innerMasked = layer.innerMaskCss ? (
    <div
      className="w-full h-full"
      style={{
        maskImage: layer.innerMaskCss,
        WebkitMaskImage: layer.innerMaskCss,
      }}
    >
      {animatedImg}
    </div>
  ) : (
    animatedImg
  );

  return (
    <div
      key={layer.id}
      data-studicon-layer={layer.id}
      className="absolute inset-0 pointer-events-none"
      style={{
        maskImage: layer.maskCss,
        WebkitMaskImage: layer.maskCss,
        clipPath: layer.clipPolygon,
      }}
    >
      {innerMasked}
    </div>
  );
}

function FireEnergyBackdrop({
  kind,
  isFocus,
  active,
}: {
  kind: 'none' | 'sparks' | 'blaze' | 'legend';
  isFocus: boolean;
  active: boolean;
}) {
  if (kind === 'none') return null;

  if (kind === 'sparks') {
    return (
      <svg
        aria-hidden="true"
        viewBox="0 0 120 120"
        className={`absolute -inset-4 w-[calc(100%+2rem)] h-[calc(100%+2rem)] pointer-events-none transition-opacity duration-300 ${
          active ? (isFocus ? 'opacity-90' : 'opacity-75') : 'opacity-30'
        }`}
      >
        <g className="studicon-energy-orbit">
          <path
            d="M 22 60 A 38 38 0 0 1 60 22"
            fill="none"
            stroke="rgba(251, 191, 36, 0.55)"
            strokeWidth="2.2"
            strokeLinecap="round"
          />
          <path
            d="M 98 60 A 38 38 0 0 1 60 98"
            fill="none"
            stroke="rgba(249, 115, 22, 0.5)"
            strokeWidth="2"
            strokeLinecap="round"
          />
          <circle cx="60" cy="20" r="2.2" fill="#FDE68A" />
          <circle cx="60" cy="100" r="2" fill="#FDBA74" />
        </g>
      </svg>
    );
  }

  const isLegend = kind === 'legend';
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 120 120"
      className={`absolute -inset-5 w-[calc(100%+2.5rem)] h-[calc(100%+2.5rem)] pointer-events-none overflow-visible transition-opacity duration-300 ${
        active ? (isFocus ? 'opacity-95' : 'opacity-80') : 'opacity-35'
      }`}
    >
      {/* Left flame tongue */}
      <path
        d="M 32 98 C 12 74, 14 48, 30 24 C 28 46, 38 56, 44 76 Z"
        fill={isLegend ? 'rgba(251, 191, 36, 0.48)' : 'rgba(249, 115, 22, 0.45)'}
        className="studicon-fire-tongue"
        style={{ animationDelay: '0s' }}
      />
      {/* Center crown flame tongue */}
      <path
        d="M 42 74 C 34 40, 48 14, 62 4 C 74 22, 84 42, 74 74 Z"
        fill={isLegend ? 'rgba(255, 165, 24, 0.46)' : 'rgba(255, 138, 32, 0.42)'}
        className="studicon-fire-tongue"
        style={{ animationDelay: '0.45s' }}
      />
      {/* Right flame tongue */}
      <path
        d="M 88 98 C 108 74, 106 44, 88 20 C 92 44, 82 58, 76 78 Z"
        fill={isLegend ? 'rgba(253, 224, 71, 0.44)' : 'rgba(234, 88, 12, 0.45)'}
        className="studicon-fire-tongue"
        style={{ animationDelay: '0.9s' }}
      />
    </svg>
  );
}

function StreakMultiplierAura({
  tier,
  active,
  isShowcaseOrFocus,
}: {
  tier: StreakMultiplierTier;
  active: boolean;
  isShowcaseOrFocus: boolean;
}) {
  if (tier.studiconBoostLevel <= 0) return null;

  const boost = tier.studiconBoostLevel;
  const ringOpacity = active ? (isShowcaseOrFocus ? 0.88 : 0.72) : 0.28;
  const orbitClass = boost >= 3 ? 'studicon-streak-orbit-cw-fast' : 'studicon-streak-orbit-cw';

  return (
    <>
      {/* Colored harmonic radial glow tinted by multiplier tier */}
      <div
        aria-hidden="true"
        className={`absolute -inset-6 rounded-full blur-2xl pointer-events-none transition-opacity duration-500 ${
          active ? 'studicon-streak-halo-pulse' : 'opacity-25'
        }`}
        style={{
          background: `radial-gradient(circle, ${tier.colorHex}${boost >= 4 ? '52' : '38'} 0%, ${tier.colorHex}18 46%, transparent 72%)`,
        }}
      />

      {/* Orbital multiplier ring & spark satellites */}
      <svg
        aria-hidden="true"
        viewBox="0 0 140 140"
        style={{ opacity: ringOpacity }}
        className="absolute -inset-5 w-[calc(100%+2.5rem)] h-[calc(100%+2.5rem)] pointer-events-none overflow-visible transition-opacity duration-300"
      >
        <g className={orbitClass}>
          <circle
            cx="70"
            cy="70"
            r="56"
            fill="none"
            stroke={tier.colorHex}
            strokeWidth={boost >= 4 ? '1.8' : '1.3'}
            strokeOpacity={boost >= 3 ? '0.62' : '0.42'}
            strokeDasharray={boost >= 4 ? '18 10 6 10' : '22 14'}
            strokeLinecap="round"
          />
          <circle cx="70" cy="14" r={boost >= 4 ? 3.2 : 2.5} fill={tier.colorHex} />
          {boost >= 2 && <circle cx="70" cy="126" r={boost >= 4 ? 3 : 2.3} fill={tier.colorHex} fillOpacity="0.85" />}
          {boost >= 4 && (
            <>
              <circle cx="14" cy="70" r="2.6" fill="#FEF08A" />
              <circle cx="126" cy="70" r="2.6" fill="#FEF08A" />
            </>
          )}
        </g>

        {boost >= 2 && (
          <g className="studicon-streak-orbit-ccw">
            <circle
              cx="70"
              cy="70"
              r="47"
              fill="none"
              stroke={tier.colorHex}
              strokeWidth="1.15"
              strokeOpacity="0.46"
              strokeDasharray="10 14"
              strokeLinecap="round"
            />
            {boost >= 3 && <circle cx="117" cy="70" r="2.1" fill="#FDE68A" />}
            {boost >= 5 && <circle cx="23" cy="70" r="2.4" fill="#FFF7ED" />}
          </g>
        )}
      </svg>
    </>
  );
}

function elevateBackdropForStreak(
  base: 'none' | 'sparks' | 'blaze' | 'legend',
  boostLevel: number
): 'none' | 'sparks' | 'blaze' | 'legend' {
  const rank = { none: 0, sparks: 1, blaze: 2, legend: 3 };
  const target: 'none' | 'sparks' | 'blaze' | 'legend' =
    boostLevel >= 5 ? 'legend' : boostLevel >= 4 ? 'blaze' : boostLevel >= 3 ? 'sparks' : 'none';
  return rank[target] > rank[base] ? target : base;
}

export function StudiconDisplay({
  continuousSec,
  variant,
  isRunning = false,
  isPaused = false,
  streakDays = 0,
  multiplierTierOverride = null,
  studiconLevelOverride = null,
}: StudiconDisplayProps) {
  const baseStudicon = getStudiconForSeconds(continuousSec);
  const studicon =
    studiconLevelOverride && studiconLevelOverride >= 1 && studiconLevelOverride <= STUDICON_LEVELS.length
      ? STUDICON_LEVELS[studiconLevelOverride - 1]
      : baseStudicon;
  const profile = getStudiconMotionProfile(studicon.level);
  const effectiveTier = multiplierTierOverride ?? getStreakMultiplierForDays(streakDays);
  const motionState = getStudiconMotionState({ isRunning, isPaused });
  const isActivelyRunning = motionState === 'running';
  // Keep expressive animation visible even in idle view (Timer tab), calming down cleanly only when paused
  const useExpressiveMotion = motionState !== 'paused';
  const [failedImage, setFailedImage] = useState<string | null>(null);
  const showFallback = failedImage === studicon.image;

  useEffect(() => {
    setFailedImage((prev) => (prev === studicon.image ? null : prev));
  }, [studicon.image]);

  useEffect(() => {
    const handleOnline = () => setFailedImage(null);
    window.addEventListener('online', handleOnline);
    return () => window.removeEventListener('online', handleOnline);
  }, []);

  const isFocus = variant === 'focus';
  const isShowcase = variant === 'showcase';
  const stageSizeClass = profile.aspectRatio >= 1 ? 'w-full h-auto' : 'h-full w-auto';
  const breatheClass = isActivelyRunning
    ? profile.breatheActiveClass
    : motionState === 'idle'
      ? profile.breatheCalmClass
      : profile.breatheCalmClass;
  const effectiveFireBackdrop = elevateBackdropForStreak(
    profile.fireBackdrop,
    effectiveTier.studiconBoostLevel
  );

  const animatedArtwork = (
    <div
      className={`relative ${stageSizeClass} max-w-full max-h-full flex items-center justify-center`}
      style={{ aspectRatio: String(profile.aspectRatio) }}
    >
      {/* Subtle aura behind character */}
      <div
        aria-hidden="true"
        className={`absolute -inset-8 rounded-full blur-2xl pointer-events-none transition-opacity duration-500 ${profile.auraClass} ${
          isActivelyRunning
            ? isFocus || isShowcase
              ? 'opacity-95'
              : 'opacity-75'
            : motionState === 'idle'
              ? isFocus || isShowcase
                ? 'opacity-75'
                : 'opacity-55'
              : 'opacity-30'
        }`}
      />

      {/* Study Streak multiplier orbital aura & sparks */}
      <StreakMultiplierAura
        tier={effectiveTier}
        active={useExpressiveMotion}
        isShowcaseOrFocus={isFocus || isShowcase}
      />

      {/* Animated fire/energy SVG tongues behind high-energy or high-streak levels */}
      <FireEnergyBackdrop
        kind={effectiveFireBackdrop}
        isFocus={isFocus || isShowcase}
        active={useExpressiveMotion}
      />

      {/* Unified silhouette stage (single drop-shadow prevents internal seam shadows) */}
      <div
        className={`relative w-full h-full ${breatheClass} ${
          isFocus
            ? 'drop-shadow-[0_14px_30px_rgba(0,0,0,0.65)]'
            : 'drop-shadow-md'
        }`}
      >
        {/* Invisible sizing/load-error anchor */}
        <img
          key={studicon.image}
          src={studicon.image}
          alt={`Studicon nível ${studicon.level}: ${studicon.title}`}
          referrerPolicy="no-referrer"
          draggable={false}
          onLoad={() => setFailedImage((prev) => (prev === studicon.image ? null : prev))}
          onError={() => setFailedImage(studicon.image)}
          className="block w-full h-full object-contain opacity-0 pointer-events-none"
        />

        {/* Complementary non-ghosting moving regions (head, cat, book/hand, flame/drops) */}
        {profile.layers.map((layer) =>
          renderMaskedLayer(studicon.image, layer, useExpressiveMotion)
        )}

        {/* Fiery eye shimmer accents on levels 9 & 10 */}
        {useExpressiveMotion &&
          profile.eyeGlows.map((eye, idx) => (
            <span
              key={`eye-${idx}`}
              aria-hidden="true"
              style={{
                left: `${eye.x}%`,
                top: `${eye.y}%`,
                width: `${eye.r * 2}%`,
                height: `${eye.r * 2}%`,
                animationDelay: `${idx * 0.35}s`,
                background:
                  'radial-gradient(circle, rgba(255,228,132,0.9) 0%, rgba(255,115,24,0.48) 55%, transparent 78%)',
              }}
              className="absolute -translate-x-1/2 -translate-y-1/2 rounded-full pointer-events-none studicon-eye-glow mix-blend-screen"
            />
          ))}
      </div>

      {/* Sweeping page-turn shimmer arcs across open books (levels 1, 2, 3, 6, 8, 9) */}
      {profile.pageArcs.length > 0 && (
        <div
          aria-hidden="true"
          className={`absolute inset-0 pointer-events-none transition-opacity duration-300 ${
            useExpressiveMotion ? 'opacity-100' : 'opacity-20'
          }`}
        >
          {profile.pageArcs.map((arc, idx) => (
            <svg
              key={`page-${idx}`}
              viewBox="0 0 40 16"
              style={{
                left: `${arc.x}%`,
                top: `${arc.y}%`,
                width: `${arc.width}%`,
                height: '12%',
                transform: 'translate(-50%, -50%)',
              }}
              className="absolute overflow-visible pointer-events-none"
            >
              <path
                d="M 4 12 Q 20 1 36 11"
                fill="none"
                stroke={isFocus ? 'rgba(255, 248, 232, 0.72)' : 'rgba(255, 238, 205, 0.8)'}
                strokeWidth="2.1"
                strokeLinecap="round"
                className="studicon-page-sweep"
                style={{ animationDelay: `${arc.delaySec}s` }}
              />
            </svg>
          ))}
        </div>
      )}

      {/* Expressive 4-point pencil writing sparks synced to writing cadence (levels 4-10) */}
      {profile.pencilSparks.length > 0 && (
        <div
          aria-hidden="true"
          className={`absolute inset-0 pointer-events-none transition-opacity duration-300 ${
            useExpressiveMotion ? 'opacity-100' : 'opacity-15'
          }`}
        >
          {profile.pencilSparks.map((sp, idx) => (
            <svg
              key={`pencil-${idx}`}
              viewBox="0 0 20 20"
              style={{
                left: `${sp.x}%`,
                top: `${sp.y}%`,
                width: isFocus ? '10%' : '14%',
                height: isFocus ? '10%' : '14%',
                transform: `translate(-50%, -50%) scale(${sp.scale ?? 1})`,
              }}
              className="absolute overflow-visible pointer-events-none"
            >
              <path
                d="M10 1 L12 8 L19 10 L12 12 L10 19 L8 12 L1 10 L8 8 Z"
                fill="#FDE68A"
                className="studicon-pencil-flash"
                style={{ animationDelay: `${sp.delaySec}s` }}
              />
            </svg>
          ))}
        </div>
      )}

      {/* Dreamy Zzz puffs rising from sleeping cats (levels 1 & 4) */}
      {profile.zzz.length > 0 && (
        <div
          aria-hidden="true"
          className={`absolute inset-0 pointer-events-none transition-opacity duration-300 ${
            useExpressiveMotion ? 'opacity-100' : 'opacity-35'
          }`}
        >
          {profile.zzz.map((z, idx) => (
            <React.Fragment key={`zzz-${idx}`}>
              <span
                style={{
                  left: `${z.x}%`,
                  top: `${z.y}%`,
                  animationDelay: `${z.delaySec}s`,
                  fontSize: isFocus ? '13px' : '8px',
                }}
                className="absolute font-bold text-slate-200/90 drop-shadow-sm studicon-zzz-puff pointer-events-none"
              >
                z
              </span>
              <span
                style={{
                  left: `${z.x + 5}%`,
                  top: `${z.y - 4}%`,
                  animationDelay: `${z.delaySec + 1.35}s`,
                  fontSize: isFocus ? '16px' : '10px',
                }}
                className="absolute font-bold text-amber-100/85 drop-shadow-sm studicon-zzz-puff pointer-events-none"
              >
                Z
              </span>
            </React.Fragment>
          ))}
        </div>
      )}

      {/* Bold curling coffee steam wisps (levels 5, 6, 9, 10) */}
      {profile.steam.length > 0 && (
        <div
          aria-hidden="true"
          className={`absolute inset-0 pointer-events-none transition-opacity duration-500 ${
            useExpressiveMotion ? 'opacity-100' : 'opacity-25'
          }`}
        >
          {profile.steam.map((s, idx) => (
            <svg
              key={`steam-${idx}`}
              viewBox="0 0 26 36"
              style={{
                left: `${s.x}%`,
                top: `${s.y}%`,
                width: isFocus ? '16%' : '20%',
                height: isFocus ? '20%' : '24%',
                transform: `translate(-50%, -100%) scale(${s.scale ?? 1})`,
              }}
              className="absolute overflow-visible pointer-events-none"
            >
              <path
                d="M9 32 C4 24, 15 18, 10 10 C7 5, 11 2, 12 0"
                fill="none"
                stroke={isFocus ? 'rgba(255,248,238,0.72)' : 'rgba(235,195,160,0.76)'}
                strokeWidth="2.4"
                strokeLinecap="round"
                className="studicon-steam-wisp"
                style={{ animationDelay: `${s.delaySec}s` }}
              />
              <path
                d="M17 33 C21 25, 12 19, 16 11 C18 6, 15 3, 14 1"
                fill="none"
                stroke={isFocus ? 'rgba(255,248,238,0.58)' : 'rgba(235,195,160,0.62)'}
                strokeWidth="2.0"
                strokeLinecap="round"
                className="studicon-steam-wisp"
                style={{ animationDelay: `${s.delaySec + 1.15}s` }}
              />
            </svg>
          ))}
        </div>
      )}

      {/* Vibrant embers, golden sparks, droplets, and floating motes */}
      {profile.particles.length > 0 && (
        <div
          aria-hidden="true"
          className={`absolute inset-0 pointer-events-none transition-opacity duration-500 ${
            useExpressiveMotion ? 'opacity-100' : 'opacity-30'
          }`}
        >
          {profile.particles.map((pt, idx) => {
            const isMoteOrDroplet = pt.kind === 'mote' || pt.kind === 'droplet';
            const pxSize = isFocus ? pt.size * 2.5 : Math.max(3.5, pt.size * 1.45);
            const color =
              pt.kind === 'ember'
                ? 'radial-gradient(circle, rgba(255,235,148,1) 0%, rgba(255,126,28,0.88) 52%, transparent 100%)'
                : pt.kind === 'spark'
                  ? 'radial-gradient(circle, rgba(255,244,192,0.98) 0%, rgba(255,180,68,0.72) 58%, transparent 100%)'
                  : pt.kind === 'droplet'
                    ? 'radial-gradient(circle, rgba(226,244,255,0.95) 0%, rgba(147,197,253,0.55) 65%, transparent 100%)'
                    : 'radial-gradient(circle, rgba(255,246,225,0.88) 0%, rgba(235,210,175,0.38) 65%, transparent 100%)';

            return (
              <span
                key={`pt-${idx}`}
                style={{
                  left: `${pt.x}%`,
                  top: `${pt.y}%`,
                  width: `${pxSize}px`,
                  height: `${pxSize}px`,
                  background: color,
                  animationDelay: `${pt.delaySec}s`,
                }}
                className={`absolute -translate-x-1/2 -translate-y-1/2 rounded-full pointer-events-none ${
                  isMoteOrDroplet ? 'studicon-particle-mote' : 'studicon-particle-rise'
                }`}
              />
            );
          })}
        </div>
      )}
    </div>
  );

  if (variant === 'showcase') {
    return (
      <div
        className="flex flex-col items-center justify-center shrink-0 select-none"
        data-studicon-level={studicon.level}
        data-studicon-motion={motionState}
        data-streak-tier={effectiveTier.id}
        data-streak-multiplier={effectiveTier.multiplier}
      >
        <div className="relative w-36 h-36 sm:w-44 sm:h-44 flex items-center justify-center">
          {showFallback ? (
            <div className="w-full h-full rounded-3xl bg-[var(--surface-2)] border border-[var(--border-hairline)] flex flex-col items-center justify-center gap-2 text-[var(--accent)]">
              <Flame className="w-10 h-10" />
              <span className="text-xs font-semibold">Nível {studicon.level}</span>
            </div>
          ) : (
            animatedArtwork
          )}
        </div>
      </div>
    );
  }

  if (variant === 'focus') {
    return (
      <div
        className="flex flex-col items-center justify-center shrink-0 select-none"
        data-studicon-level={studicon.level}
        data-studicon-motion={motionState}
        data-streak-tier={effectiveTier.id}
        data-streak-multiplier={effectiveTier.multiplier}
      >
        <div
          className={`relative w-40 h-40 sm:w-52 sm:h-52 lg:w-60 lg:h-60 flex items-center justify-center transition-transform duration-300 ${
            isActivelyRunning ? 'scale-100' : 'scale-95 opacity-95'
          }`}
        >
          {showFallback ? (
            <div className="w-full h-full rounded-3xl bg-white/5 border border-white/10 flex flex-col items-center justify-center gap-2 text-white/70">
              <Flame className="w-12 h-12 text-[var(--accent)]" />
              <span className="text-sm font-semibold">Nível {studicon.level}</span>
            </div>
          ) : (
            animatedArtwork
          )}
        </div>
        <div className="mt-2 flex flex-wrap items-center justify-center gap-2 text-xs text-white/60">
          <span className="font-semibold text-white/85">Nível {studicon.level}/10</span>
          <span aria-hidden="true">·</span>
          <span>{studicon.title}</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono-tabular">{studicon.rangeLabel}</span>
          {effectiveTier.studiconBoostLevel > 0 && (
            <>
              <span aria-hidden="true">·</span>
              <span className="font-mono-tabular font-semibold" style={{ color: effectiveTier.colorHex }}>
                {effectiveTier.multiplierLabel} {effectiveTier.label}
              </span>
            </>
          )}
        </div>
      </div>
    );
  }

  return (
    <div
      className="inline-flex items-center gap-3 shrink-0 select-none"
      data-studicon-level={studicon.level}
      data-studicon-motion={motionState}
      data-streak-tier={effectiveTier.id}
      data-streak-multiplier={effectiveTier.multiplier}
      title={`Studicon Nível ${studicon.level}/10 (${studicon.rangeLabel}) · ${studicon.title}${
        effectiveTier.studiconBoostLevel > 0
          ? ` · Sequência ${effectiveTier.multiplierLabel} (${effectiveTier.label})`
          : ''
      } — ${profile.summary}`}
    >
      <div
        className={`relative w-16 h-16 sm:w-20 sm:h-20 flex items-center justify-center transition-transform duration-300 ${
          isActivelyRunning ? 'scale-105' : 'scale-100'
        }`}
      >
        {showFallback ? (
          <div className="w-full h-full rounded-2xl bg-[var(--surface-2)] border border-[var(--border-hairline)] flex flex-col items-center justify-center text-[var(--accent)]">
            <Flame className="w-6 h-6" />
            <span className="text-[10px] font-bold">Nv.{studicon.level}</span>
          </div>
        ) : (
          animatedArtwork
        )}
      </div>
      <div className="text-left leading-tight hidden xs:block sm:block">
        <div className="text-xs font-semibold text-[var(--text-primary)] flex items-center gap-1.5">
          <span>Nível {studicon.level}/10</span>
          {effectiveTier.studiconBoostLevel > 0 && (
            <span className="text-[10px] font-mono-tabular font-semibold" style={{ color: effectiveTier.colorHex }}>
              · {effectiveTier.multiplierLabel}
            </span>
          )}
        </div>
        <div className="text-[11px] text-[var(--text-secondary)]">
          {studicon.title}
        </div>
        <div className="text-[10px] font-mono-tabular text-[var(--text-tertiary)]">
          {studicon.rangeLabel}
        </div>
      </div>
    </div>
  );
}
