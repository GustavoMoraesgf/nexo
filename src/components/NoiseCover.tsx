import React, { useEffect, useState } from 'react';
import { NOISE_BY_ID, type NoiseCoverMotif, type NoiseId } from '../shared/noiseCatalog';

interface NoiseCoverProps {
  ids: NoiseId[];
  playing?: boolean;
  animated?: boolean;
  className?: string;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'fill';
}

function useTabVisible(): boolean {
  const [visible, setVisible] = useState(() =>
    typeof document === 'undefined' ? true : document.visibilityState !== 'hidden'
  );
  useEffect(() => {
    const onChange = () => setVisible(document.visibilityState !== 'hidden');
    document.addEventListener('visibilitychange', onChange);
    return () => document.removeEventListener('visibilitychange', onChange);
  }, []);
  return visible;
}

function CoverMotifSvg({
  motif,
  accent,
  runAnim,
}: {
  motif: NoiseCoverMotif;
  accent: string;
  runAnim: boolean;
}) {
  const playState: React.CSSProperties = {
    animationPlayState: runAnim ? 'running' : 'paused',
  };

  if (motif === 'rain-light' || motif === 'rain-heavy' || motif === 'thunder') {
    const heavy = motif === 'rain-heavy';
    const drops = heavy
      ? [10, 22, 34, 46, 58, 70, 82, 92, 16, 40, 64, 88]
      : [16, 36, 58, 78, 28, 68];
    return (
      <svg viewBox="0 0 100 100" className="w-full h-full" aria-hidden="true">
        {motif === 'thunder' && (
          <ellipse
            cx="52"
            cy="24"
            rx="42"
            ry="22"
            fill={accent}
            opacity="0.18"
            className="nexo-cover-pulse"
            style={playState}
          />
        )}
        <g stroke={accent} strokeLinecap="round" strokeWidth={heavy ? 2.4 : 1.9}>
          {drops.map((x, idx) => (
            <line
              key={x + '-' + idx}
              x1={x}
              y1={(idx * 17) % 60}
              x2={x - 7}
              y2={((idx * 17) % 60) + (heavy ? 18 : 13)}
              opacity={heavy ? 0.65 : 0.55}
              className="nexo-cover-rain"
              style={{
                ...playState,
                animationDelay: `${(idx % 5) * -0.28}s`,
                animationDuration: heavy ? '0.95s' : '1.45s',
              }}
            />
          ))}
        </g>
        {motif === 'thunder' && (
          <path
            d="M54 32 L45 52 L53 52 L48 70 L64 46 L55 46 Z"
            fill={accent}
            className="nexo-cover-flash"
            style={playState}
          />
        )}
      </svg>
    );
  }

  if (motif === 'waves') {
    return (
      <svg viewBox="0 0 100 100" className="w-full h-full" aria-hidden="true">
        <path
          d="M-20 56 Q 5 42, 30 56 T 80 56 T 130 56 V110 H-20 Z"
          fill={accent}
          opacity="0.24"
          className="nexo-cover-drift"
          style={playState}
        />
        <path
          d="M-20 68 Q 5 55, 30 68 T 80 68 T 130 68 V110 H-20 Z"
          fill={accent}
          opacity="0.38"
          className="nexo-cover-drift-rev"
          style={playState}
        />
        <path
          d="M-20 80 Q 10 70, 40 80 T 100 80 T 160 80 V110 H-20 Z"
          fill="#FFFFFF"
          opacity="0.16"
          className="nexo-cover-drift"
          style={{ ...playState, animationDuration: '5.5s' }}
        />
      </svg>
    );
  }

  if (motif === 'wind' || motif === 'ac') {
    const isAc = motif === 'ac';
    return (
      <svg viewBox="0 0 100 100" className="w-full h-full" aria-hidden="true">
        {[28, 48, 68].map((y, idx) => (
          <path
            key={y}
            d={
              isAc
                ? `M-15 ${y} Q 25 ${y - 6}, 50 ${y} T 115 ${y}`
                : `M-15 ${y} Q 20 ${y - 12}, 52 ${y} T 115 ${y - 4}`
            }
            fill="none"
            stroke={accent}
            strokeWidth={isAc ? 2.6 : 2.2}
            strokeLinecap="round"
            opacity={0.4 + idx * 0.14}
            className="nexo-cover-drift"
            style={{
              ...playState,
              animationDuration: `${isAc ? 3.2 : 4.2 + idx * 0.8}s`,
              animationDelay: `${idx * -0.8}s`,
            }}
          />
        ))}
      </svg>
    );
  }

  if (motif === 'stream') {
    return (
      <svg viewBox="0 0 100 100" className="w-full h-full" aria-hidden="true">
        {[22, 42, 62, 82].map((x, idx) => (
          <path
            key={x}
            d={`M${x} -10 Q ${x + 12} 25, ${x} 50 T ${x} 110`}
            fill="none"
            stroke={accent}
            strokeWidth="2.4"
            strokeLinecap="round"
            opacity={0.35 + (idx % 2) * 0.22}
            className="nexo-cover-stream"
            style={{ ...playState, animationDelay: `${idx * -0.45}s` }}
          />
        ))}
      </svg>
    );
  }

  if (motif === 'fire') {
    return (
      <svg viewBox="0 0 100 100" className="w-full h-full" aria-hidden="true">
        <path
          d="M50 18 C64 36, 76 50, 72 68 C68 82, 59 88, 50 88 C41 88, 32 82, 28 68 C24 50, 36 36, 50 18 Z"
          fill="#fb923c"
          opacity="0.72"
          className="nexo-cover-flame"
          style={playState}
        />
        <path
          d="M50 38 C58 50, 64 58, 61 70 C59 78, 55 82, 50 82 C45 82, 41 78, 39 70 C36 58, 42 50, 50 38 Z"
          fill={accent}
          opacity="0.9"
          className="nexo-cover-flame"
          style={{ ...playState, animationDelay: '-0.5s', animationDuration: '1.9s' }}
        />
        <circle cx="34" cy="30" r="2.2" fill={accent} className="nexo-cover-spark" style={playState} />
        <circle
          cx="66"
          cy="26"
          r="1.9"
          fill="#fde047"
          className="nexo-cover-spark"
          style={{ ...playState, animationDelay: '-0.9s' }}
        />
      </svg>
    );
  }

  if (motif === 'fan') {
    return (
      <svg viewBox="0 0 100 100" className="w-full h-full" aria-hidden="true">
        <g transform="translate(50 50)">
          <g className="nexo-cover-spin" style={playState}>
            {[0, 90, 180, 270].map((deg) => (
              <ellipse
                key={deg}
                cx="0"
                cy="-22"
                rx="9"
                ry="19"
                fill={accent}
                opacity="0.58"
                transform={`rotate(${deg})`}
              />
            ))}
          </g>
          <circle cx="0" cy="0" r="7" fill="#FFFFFF" opacity="0.88" />
        </g>
      </svg>
    );
  }

  if (motif === 'plane') {
    return (
      <svg viewBox="0 0 100 100" className="w-full h-full" aria-hidden="true">
        <ellipse
          cx="28"
          cy="34"
          rx="22"
          ry="8"
          fill={accent}
          opacity="0.25"
          className="nexo-cover-drift"
          style={{ ...playState, animationDuration: '6s' }}
        />
        <ellipse
          cx="76"
          cy="68"
          rx="26"
          ry="9"
          fill={accent}
          opacity="0.22"
          className="nexo-cover-drift-rev"
          style={{ ...playState, animationDuration: '7s' }}
        />
        <path
          d="M28 52 L72 44 L66 54 L46 58 L38 66 L34 65 L38 56 L26 57 Z"
          fill="#FFFFFF"
          opacity="0.72"
          className="nexo-cover-float"
          style={playState}
        />
      </svg>
    );
  }

  if (motif === 'train') {
    return (
      <svg viewBox="0 0 100 100" className="w-full h-full" aria-hidden="true">
        <rect x="20" y="24" width="60" height="44" rx="12" fill="none" stroke={accent} strokeWidth="2.4" opacity="0.6" />
        <line x1="20" y1="78" x2="80" y2="78" stroke={accent} strokeWidth="2.4" opacity="0.48" />
        <g className="nexo-cover-drift" style={{ ...playState, animationDuration: '2.1s' }}>
          {[14, 34, 54, 74, 94].map((x) => (
            <line key={x} x1={x} y1="78" x2={x - 6} y2="90" stroke={accent} strokeWidth="2.6" opacity="0.52" />
          ))}
        </g>
        <circle cx="50" cy="46" r="10" fill={accent} opacity="0.3" className="nexo-cover-pulse" style={playState} />
      </svg>
    );
  }

  if (motif === 'cafe') {
    return (
      <svg viewBox="0 0 100 100" className="w-full h-full" aria-hidden="true">
        {/* Soft rising steam wisps */}
        <path
          d="M36 42 Q33 34 37 26"
          fill="none"
          stroke={accent}
          strokeWidth="2.4"
          strokeLinecap="round"
          opacity="0.58"
          className="nexo-cover-float"
          style={{ ...playState, animationDuration: '2.8s' }}
        />
        <path
          d="M48 40 Q45 31 49 22"
          fill="none"
          stroke="#FFFFFF"
          strokeWidth="2.4"
          strokeLinecap="round"
          opacity="0.52"
          className="nexo-cover-float"
          style={{ ...playState, animationDuration: '3.2s', animationDelay: '-0.8s' }}
        />
        <path
          d="M60 42 Q57 34 61 26"
          fill="none"
          stroke={accent}
          strokeWidth="2.4"
          strokeLinecap="round"
          opacity="0.48"
          className="nexo-cover-float"
          style={{ ...playState, animationDuration: '2.6s', animationDelay: '-1.4s' }}
        />
        {/* Cup body & handle */}
        <path
          d="M27 49 H67 V62 C67 73 59 79 47 79 C35 79 27 73 27 62 Z"
          fill="#FFFFFF"
          opacity="0.82"
        />
        <path
          d="M67 53 C76 53 76 66 66 66"
          fill="none"
          stroke="#FFFFFF"
          strokeWidth="4.2"
          strokeLinecap="round"
          opacity="0.72"
        />
        {/* Saucer */}
        <ellipse cx="47" cy="83" rx="25" ry="4" fill={accent} opacity="0.58" />
        {/* Warm glow dot */}
        <circle cx="76" cy="28" r="3" fill={accent} opacity="0.65" className="nexo-cover-pulse" style={playState} />
      </svg>
    );
  }

  if (motif === 'binaural-alpha' || motif === 'binaural-beta') {
    const fast = motif === 'binaural-beta';
    return (
      <svg viewBox="0 0 100 100" className="w-full h-full" aria-hidden="true">
        <circle
          cx="43"
          cy="50"
          r="24"
          fill="none"
          stroke={accent}
          strokeWidth="2.2"
          opacity="0.6"
          className="nexo-cover-pulse"
          style={{ ...playState, animationDuration: fast ? '1.3s' : '2.2s' }}
        />
        <circle
          cx="57"
          cy="50"
          r="24"
          fill="none"
          stroke="#FFFFFF"
          strokeWidth="2"
          opacity="0.46"
          className="nexo-cover-pulse"
          style={{ ...playState, animationDuration: fast ? '1.5s' : '2.6s', animationDelay: '-0.6s' }}
        />
        <circle cx="50" cy="50" r="5" fill={accent} opacity="0.88" />
      </svg>
    );
  }

  // Color noise particles
  const dots = [
    { cx: 22, cy: 30, r: 4.5, d: 0 },
    { cx: 46, cy: 20, r: 3.2, d: -0.7 },
    { cx: 74, cy: 32, r: 5.2, d: -1.2 },
    { cx: 30, cy: 62, r: 3.8, d: -0.4 },
    { cx: 58, cy: 52, r: 6.2, d: -1.5 },
    { cx: 80, cy: 68, r: 3.6, d: -0.9 },
    { cx: 42, cy: 80, r: 4.2, d: -1.8 },
  ];
  return (
    <svg viewBox="0 0 100 100" className="w-full h-full" aria-hidden="true">
      {dots.map((dot, idx) => (
        <circle
          key={idx}
          cx={dot.cx}
          cy={dot.cy}
          r={dot.r}
          fill={accent}
          opacity="0.58"
          className="nexo-cover-float"
          style={{ ...playState, animationDelay: `${dot.d}s`, animationDuration: `${2.8 + (idx % 3) * 0.8}s` }}
        />
      ))}
    </svg>
  );
}

const SIZE_CLASSES = {
  xs: 'w-7 h-7 rounded-full',
  sm: 'w-11 h-11 rounded-[14px]',
  md: 'w-16 h-16 rounded-[18px]',
  lg: 'w-28 h-28 sm:w-32 sm:h-32 rounded-[26px]',
  fill: 'w-full h-full',
};

export const NoiseCover = React.memo(function NoiseCover({
  ids,
  playing = false,
  animated = true,
  className = '',
  size = 'md',
}: NoiseCoverProps) {
  const tabVisible = useTabVisible();
  const safeIds = ids.slice(0, 4).filter((id) => id in NOISE_BY_ID);
  const runAnim = playing && animated && tabVisible;

  if (safeIds.length === 0) {
    return (
      <div
        className={`relative overflow-hidden shrink-0 ${SIZE_CLASSES[size]} bg-[var(--surface-2)] ${className}`}
        aria-hidden="true"
      />
    );
  }

  if (safeIds.length === 1) {
    const def = NOISE_BY_ID[safeIds[0]];
    return (
      <div
        className={`relative overflow-hidden shrink-0 select-none ${SIZE_CLASSES[size]} ${className}`}
        style={{
          background: `linear-gradient(135deg, ${def.gradientFrom}, ${def.gradientVia}, ${def.gradientTo})`,
        }}
        aria-hidden="true"
      >
        <div
          className={`absolute inset-0 ${runAnim ? 'opacity-100' : 'opacity-85'} transition-opacity duration-300`}
        >
          <CoverMotifSvg motif={def.motif} accent={def.accent} runAnim={runAnim} />
        </div>
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            background: 'radial-gradient(circle at 25% 15%, rgba(255,255,255,0.22), transparent 52%)',
          }}
        />
      </div>
    );
  }

  // Combined collage cover for mixes (2, 3, or 4 tracks).
  const gridClass = safeIds.length === 2 ? 'grid-cols-2 grid-rows-1' : 'grid-cols-2 grid-rows-2';
  return (
    <div
      className={`relative overflow-hidden shrink-0 select-none grid ${gridClass} ${SIZE_CLASSES[size]} ${className}`}
      aria-hidden="true"
    >
      {safeIds.map((id, idx) => {
        const def = NOISE_BY_ID[id];
        const spanClass = safeIds.length === 3 && idx === 0 ? 'col-span-2' : '';
        return (
          <div
            key={id}
            className={`relative overflow-hidden w-full h-full ${spanClass}`}
            style={{
              background: `linear-gradient(135deg, ${def.gradientFrom}, ${def.gradientVia}, ${def.gradientTo})`,
            }}
          >
            <CoverMotifSvg motif={def.motif} accent={def.accent} runAnim={runAnim} />
          </div>
        );
      })}
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background: 'radial-gradient(circle at 25% 15%, rgba(255,255,255,0.18), transparent 56%)',
        }}
      />
    </div>
  );
});

export function NoiseEqualizerBars({
  playing,
  animated = true,
  className = '',
}: {
  playing: boolean;
  animated?: boolean;
  className?: string;
}) {
  const tabVisible = useTabVisible();
  const run = playing && animated && tabVisible;
  return (
    <span className={`inline-flex items-end gap-[2px] h-3 ${className}`} aria-hidden="true">
      {[0, 1, 2].map((i) => (
        <span
          key={i}
          className="w-[2.5px] rounded-full bg-current origin-bottom nexo-eq-bar"
          style={{
            height: i === 1 ? '100%' : '72%',
            animationPlayState: run ? 'running' : 'paused',
            animationDelay: `${i * -0.22}s`,
          }}
        />
      ))}
    </span>
  );
}
