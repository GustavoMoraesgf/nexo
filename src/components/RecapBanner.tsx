import React, { useEffect, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { ArrowRight, History, X } from 'lucide-react';
import type { MonthlyRecapAvailability } from '../shared/types';

interface RecapBannerProps {
  availability: MonthlyRecapAvailability;
  userId: number;
  onOpenRecap: (month: string) => void;
}

function getDismissStorageKey(userId: number, month: string, todayIso: string): string {
  return `nexo_recap_banner_dismissed_${userId}_${month}_${todayIso}`;
}

export function RecapBanner({ availability, userId, onOpenRecap }: RecapBannerProps) {
  const prefersReducedMotion = useReducedMotion();
  const [dismissedToday, setDismissedToday] = useState(false);

  const month = availability.bannerMonth;
  const todayIso = availability.todaySaoPaulo;

  useEffect(() => {
    if (!month) return;
    try {
      const key = getDismissStorageKey(userId, month, todayIso);
      setDismissedToday(window.localStorage.getItem(key) === '1');
    } catch {
      setDismissedToday(false);
    }
  }, [userId, month, todayIso]);

  if (!availability.showBanner || !month || dismissedToday) {
    return null;
  }

  const monthName = availability.bannerMonthNamePt ?? month;
  const monthNameCap = monthName.charAt(0).toUpperCase() + monthName.slice(1);

  const handleDismissToday = () => {
    try {
      window.localStorage.setItem(getDismissStorageKey(userId, month, todayIso), '1');
    } catch {
      // ignore storage errors
    }
    setDismissedToday(true);
  };

  return (
    <motion.div
      initial={prefersReducedMotion ? false : { opacity: 0, y: -8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
      className="no-print relative mb-4 overflow-hidden rounded-[22px] border-0 shadow-[0_12px_30px_rgba(0,0,0,0.22)] isolate"
      role="region"
      aria-label={`Retrospectiva mensal de ${monthName}`}
    >
      {/* Seamless gradient fill inside rounded clip (prevents border-box color wrap on corners) */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 rounded-[22px]"
        style={{
          background: 'linear-gradient(120deg, #D9480F 0%, #9E2A2B 55%, #3730A3 100%)',
          backgroundRepeat: 'no-repeat',
          backgroundSize: '100% 100%',
        }}
      />

      {/* Top Liquid Glass specular sheen */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-14 rounded-t-[22px] bg-gradient-to-b from-white/[0.16] to-transparent"
      />

      {/* Crisp inset glass rim overlay */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-20 rounded-[22px] ring-1 ring-inset ring-white/[0.22] shadow-[inset_0_1px_0_rgba(255,255,255,0.28)]"
      />

      {/* Crisp geometric accent rings (tasteful, non-blobby) */}
      <svg
        aria-hidden="true"
        viewBox="0 0 300 180"
        className="pointer-events-none absolute right-0 top-1/2 -translate-y-1/2 h-[180px] w-[260px] opacity-[0.14]"
      >
        <circle cx="220" cy="90" r="120" fill="none" stroke="white" strokeWidth="1.5" />
        <circle cx="220" cy="90" r="82" fill="none" stroke="white" strokeWidth="1.5" />
        <circle cx="220" cy="90" r="46" fill="white" fillOpacity="0.18" />
      </svg>

      <div className="relative z-10 flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-5 sm:py-4">
        <div className="flex items-center gap-3.5 min-w-0 pr-8 sm:pr-0">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-white/[0.16] backdrop-blur-md border border-white/[0.24] shadow-[inset_0_1px_0_rgba(255,255,255,0.28)] text-[#FFE08A]">
            <History className="h-5 w-5" />
          </div>

          <div className="min-w-0">
            <div className="text-[12px] font-medium text-[#FFE08A]">
              Retrospectiva de {monthNameCap}
            </div>
            <h2 className="text-sm sm:text-[16px] font-display font-bold text-white leading-snug truncate">
              {availability.bannerHeadline ?? `Seu ${monthName} chegou. Veja como foi.`}
            </h2>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => onOpenRecap(month)}
            className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-full bg-white px-4 py-2 text-[12px] sm:text-[13px] font-bold text-zinc-950 shadow-sm hover:bg-zinc-100 transition-transform active:scale-[0.98] whitespace-nowrap"
          >
            <span>Abrir agora</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={handleDismissToday}
            aria-label="Fechar aviso por hoje"
            title="Ocultar por hoje"
            className="absolute right-2.5 top-2.5 sm:static inline-flex h-9 w-9 items-center justify-center rounded-full bg-black/20 backdrop-blur-md border border-white/[0.18] shadow-[inset_0_1px_0_rgba(255,255,255,0.20)] text-white/85 hover:bg-black/35 hover:text-white transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>
    </motion.div>
  );
}
