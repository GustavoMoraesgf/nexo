import React from 'react';
import { isLightColor } from '../shared/rules';

interface UserAvatarProps {
  displayName: string;
  color?: string | null;
  avatarUrl?: string | null;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  rounded?: 'full' | '2xl' | 'xl';
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<UserAvatarProps['size']>, string> = {
  xs: 'w-6 h-6 text-[10px]',
  sm: 'w-7 h-7 text-[10px]',
  md: 'w-9 h-9 text-xs',
  lg: 'w-11 h-11 text-sm',
  xl: 'w-14 h-14 text-base',
};

const ROUNDED_CLASSES: Record<NonNullable<UserAvatarProps['rounded']>, string> = {
  full: 'rounded-full',
  xl: 'rounded-xl',
  '2xl': 'rounded-2xl',
};

export function getAvatarInitials(name: string): string {
  const parts = (name || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ''}${parts[parts.length - 1][0] ?? ''}`.toUpperCase();
}

export function UserAvatar({
  displayName,
  color,
  avatarUrl,
  size = 'md',
  rounded = 'full',
  className = '',
}: UserAvatarProps) {
  const bgColor = color || '#FF7A1F';
  const light = isLightColor(bgColor);
  const shapeCls = `${SIZE_CLASSES[size]} ${ROUNDED_CLASSES[rounded]} shrink-0 shadow-sm overflow-hidden select-none`;

  if (avatarUrl) {
    return (
      <span
        className={`${shapeCls} inline-flex items-center justify-center bg-[var(--surface-2)] border border-[var(--border-hairline)]/60 ${className}`}
      >
        <img
          src={avatarUrl}
          alt={displayName}
          className="w-full h-full object-cover"
          loading="lazy"
        />
      </span>
    );
  }

  return (
    <span
      className={`${shapeCls} inline-flex items-center justify-center font-display font-bold ${
        light ? 'text-[#1A0E05]' : 'text-white'
      } ${className}`}
      style={{ backgroundColor: bgColor }}
    >
      {getAvatarInitials(displayName)}
    </span>
  );
}
