import React from 'react';
import { Lock } from 'lucide-react';
import type { MilestoneStatus, MilestoneTier } from '../shared/types';

const TIER_GRADIENTS: Record<MilestoneTier, [string, string, string]> = {
  bronze: ['#E7A96D', '#CD7F32', '#7C4310'],
  ambar: ['#FDE68A', '#F59E0B', '#B45309'],
  cobalto: ['#93C5FD', '#3B82F6', '#1D4ED8'],
  violeta: ['#DDD6FE', '#8B5CF6', '#5B21B6'],
  esmeralda: ['#6EE7B7', '#10B981', '#047857'],
  ouro: ['#FEF08A', '#EAB308', '#A16207'],
  safira: ['#A5F3FC', '#06B6D4', '#0E7490'],
  rubi: ['#FDA4AF', '#F43F5E', '#9F1239'],
  diamante: ['#E0F2FE', '#38BDF8', '#0369A1'],
  solar: ['#FED7AA', '#FB923C', '#C2410C'],
};

export function getMilestoneVisualAuraStyle(equipped: MilestoneStatus | null | undefined): React.CSSProperties | undefined {
  if (!equipped || !equipped.unlocked) return undefined;
  return {
    borderColor: `${equipped.colorHex}55`,
    boxShadow: `0 0 0 1px ${equipped.colorHex}26, 0 12px 32px -18px ${equipped.colorHex}75`,
  };
}

export function MilestoneBadgeArt({
  tier,
  unlocked,
  equipped = false,
  size = 64,
  idSuffix = 'badge',
}: {
  tier: MilestoneTier;
  unlocked: boolean;
  equipped?: boolean;
  size?: number;
  idSuffix?: string;
}) {
  const [c1, c2, c3] = TIER_GRADIENTS[tier] || TIER_GRADIENTS.bronze;
  const gradId = `ms-grad-${tier}-${idSuffix}`;

  const renderEmblemShape = () => {
    switch (tier) {
      case 'bronze':
        return (
          <path
            d="M32 14 L36 26 L48 30 L36 34 L32 46 L28 34 L16 30 L28 26 Z"
            fill={unlocked ? `url(#${gradId})` : 'currentColor'}
            opacity={unlocked ? 0.96 : 0.35}
          />
        );
      case 'ambar':
        return (
          <g opacity={unlocked ? 0.96 : 0.35}>
            <polygon points="32,12 45,32 32,52 19,32" fill={unlocked ? `url(#${gradId})` : 'currentColor'} />
            <circle cx="32" cy="32" r="5" fill={unlocked ? '#FFFBEB' : 'currentColor'} opacity={0.85} />
          </g>
        );
      case 'cobalto':
        return (
          <g opacity={unlocked ? 0.96 : 0.35}>
            <polygon points="32,12 49,22 49,42 32,52 15,42 15,22" fill={unlocked ? `url(#${gradId})` : 'currentColor'} />
            <polygon points="32,19 42,25 42,39 32,45 22,39 22,25" fill="none" stroke="#FFFFFF" strokeWidth="1.8" opacity={0.75} />
          </g>
        );
      case 'violeta':
        return (
          <g opacity={unlocked ? 0.96 : 0.35}>
            <polygon points="32,10 47,28 39,50 25,50 17,28" fill={unlocked ? `url(#${gradId})` : 'currentColor'} />
            <path d="M32 10 L32 50 M17 28 L47 28" stroke="#FFFFFF" strokeWidth="1.4" opacity={0.55} />
          </g>
        );
      case 'esmeralda':
        return (
          <g opacity={unlocked ? 0.96 : 0.35}>
            <path d="M16 42 L20 20 L28 29 L32 15 L36 29 L44 20 L48 42 Z" fill={unlocked ? `url(#${gradId})` : 'currentColor'} />
            <rect x="18" y="44" width="28" height="4" rx="2" fill={unlocked ? c1 : 'currentColor'} />
          </g>
        );
      case 'ouro':
        return (
          <g opacity={unlocked ? 0.96 : 0.35}>
            <polygon
              points="32,11 37.5,24 51,25 40.5,34 44,48 32,40.5 20,48 23.5,34 13,25 26.5,24"
              fill={unlocked ? `url(#${gradId})` : 'currentColor'}
            />
            <circle cx="32" cy="31" r="4.5" fill="#FFFFFF" opacity={0.8} />
          </g>
        );
      case 'safira':
        return (
          <g opacity={unlocked ? 0.96 : 0.35}>
            <circle cx="32" cy="32" r="18" fill={unlocked ? `url(#${gradId})` : 'currentColor'} />
            <polygon points="32,16 44,32 32,48 20,32" fill="#FFFFFF" opacity={0.32} />
            <circle cx="32" cy="32" r="6" fill="#FFFFFF" opacity={0.78} />
          </g>
        );
      case 'rubi':
        return (
          <g opacity={unlocked ? 0.96 : 0.35}>
            <polygon points="23,14 41,14 50,26 32,51 14,26" fill={unlocked ? `url(#${gradId})` : 'currentColor'} />
            <path d="M14 26 L50 26 M23 14 L32 51 L41 14" stroke="#FFFFFF" strokeWidth="1.3" fill="none" opacity={0.6} />
          </g>
        );
      case 'diamante':
        return (
          <g opacity={unlocked ? 0.98 : 0.35}>
            <polygon points="32,10 51,27 32,54 13,27" fill={unlocked ? `url(#${gradId})` : 'currentColor'} />
            <polygon points="32,17 44,27 32,46 20,27" fill="#FFFFFF" opacity={0.35} />
            <circle cx="32" cy="27" r="3.5" fill="#FFFFFF" />
          </g>
        );
      case 'solar':
        return (
          <g opacity={unlocked ? 1 : 0.35}>
            <circle cx="32" cy="32" r="13" fill={unlocked ? `url(#${gradId})` : 'currentColor'} />
            {[0, 45, 90, 135, 180, 225, 270, 315].map((deg) => (
              <line
                key={deg}
                x1="32"
                y1="10"
                x2="32"
                y2="16"
                stroke={unlocked ? c1 : 'currentColor'}
                strokeWidth="2.6"
                strokeLinecap="round"
                transform={`rotate(${deg} 32 32)`}
              />
            ))}
            <circle cx="32" cy="32" r="5" fill="#FFF7ED" opacity={0.9} />
          </g>
        );
    }
  };

  return (
    <div
      className="relative inline-flex items-center justify-center shrink-0 select-none"
      style={{ width: size, height: size }}
    >
      {unlocked && equipped && (
        <span
          aria-hidden="true"
          className="absolute inset-0 rounded-full blur-md opacity-45 pointer-events-none"
          style={{ background: `radial-gradient(circle, ${c2} 0%, transparent 72%)` }}
        />
      )}
      <svg
        width={size}
        height={size}
        viewBox="0 0 64 64"
        aria-hidden="true"
        className={`relative z-10 ${unlocked ? '' : 'text-[var(--text-tertiary)] opacity-55'}`}
      >
        <defs>
          <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor={c1} />
            <stop offset="52%" stopColor={c2} />
            <stop offset="100%" stopColor={c3} />
          </linearGradient>
        </defs>
        <circle
          cx="32"
          cy="32"
          r="29"
          fill={unlocked ? `${c2}1A` : 'rgba(128,128,140,0.08)'}
          stroke={unlocked ? `url(#${gradId})` : 'currentColor'}
          strokeWidth={equipped ? 2.6 : 1.6}
          strokeDasharray={unlocked ? undefined : '4 3'}
        />
        {renderEmblemShape()}
      </svg>
      {!unlocked && (
        <span className="absolute bottom-0 right-0 z-20 w-5 h-5 rounded-full bg-[var(--surface-2)] border border-[var(--border-hairline)] flex items-center justify-center text-[var(--text-tertiary)] shadow-sm">
          <Lock className="w-2.5 h-2.5" />
        </span>
      )}
    </div>
  );
}
