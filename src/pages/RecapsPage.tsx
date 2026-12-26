import React, { useCallback, useEffect, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { ArrowRight, CalendarDays, History, RefreshCw, RotateCcw } from 'lucide-react';
import { api, ApiError } from '../lib/api';
import { useAppStore } from '../stores/useAppStore';
import type { MonthlyRecapAvailability, MonthlyRecapSummaryCard } from '../shared/types';

const RecapStoriesModal = React.lazy(() =>
  import('../components/RecapStoriesModal').then((m) => ({ default: m.RecapStoriesModal }))
);

interface CardTheme {
  bg: string;
  accent: string;
  motif: 'rings' | 'arcs' | 'bars';
}

const MONTH_CARD_THEMES: CardTheme[] = [
  {
    bg: 'linear-gradient(145deg, #D9480F 0%, #9E2A2B 62%, #471522 100%)',
    accent: '#FFE08A',
    motif: 'rings',
  },
  {
    bg: 'linear-gradient(145deg, #1E4FD6 0%, #3730A3 60%, #1B1648 100%)',
    accent: '#BAE6FD',
    motif: 'arcs',
  },
  {
    bg: 'linear-gradient(145deg, #0A8762 0%, #065744 60%, #042E25 100%)',
    accent: '#A7F3D0',
    motif: 'bars',
  },
  {
    bg: 'linear-gradient(145deg, #B4234E 0%, #6B1F5B 62%, #2B1037 100%)',
    accent: '#FDE68A',
    motif: 'rings',
  },
  {
    bg: 'linear-gradient(145deg, #0E7C99 0%, #0C4A6E 62%, #072235 100%)',
    accent: '#A5F3FC',
    motif: 'arcs',
  },
  {
    bg: 'linear-gradient(145deg, #6D28D9 0%, #4C1D95 62%, #230F48 100%)',
    accent: '#FDE68A',
    motif: 'bars',
  },
];

function CardMotif({ motif }: { motif: CardTheme['motif'] }) {
  if (motif === 'rings') {
    return (
      <svg
        aria-hidden="true"
        viewBox="0 0 260 260"
        className="pointer-events-none absolute -top-16 -right-16 w-56 h-56 opacity-[0.16] transition-transform duration-300 group-hover:scale-105"
      >
        <circle cx="130" cy="130" r="115" fill="none" stroke="white" strokeWidth="1.5" />
        <circle cx="130" cy="130" r="82" fill="none" stroke="white" strokeWidth="1.5" />
        <circle cx="130" cy="130" r="50" fill="white" fillOpacity="0.14" />
      </svg>
    );
  }
  if (motif === 'arcs') {
    return (
      <svg
        aria-hidden="true"
        viewBox="0 0 260 260"
        className="pointer-events-none absolute -bottom-20 -right-12 w-60 h-60 opacity-[0.15] transition-transform duration-300 group-hover:scale-105"
      >
        <path d="M 20 240 A 200 200 0 0 1 220 40" fill="none" stroke="white" strokeWidth="2" />
        <path d="M 70 240 A 150 150 0 0 1 220 90" fill="none" stroke="white" strokeWidth="2" />
        <path d="M 120 240 A 100 100 0 0 1 220 140" fill="none" stroke="white" strokeWidth="2" />
      </svg>
    );
  }
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 260 260"
      className="pointer-events-none absolute -top-8 -right-6 w-48 h-48 opacity-[0.14] transition-transform duration-300 group-hover:scale-105"
    >
      <rect x="24" y="40" width="26" height="160" rx="13" fill="white" transform="rotate(24 37 120)" />
      <rect x="78" y="16" width="26" height="190" rx="13" fill="white" transform="rotate(24 91 111)" />
      <rect x="132" y="56" width="26" height="140" rx="13" fill="white" transform="rotate(24 145 126)" />
    </svg>
  );
}

export function RecapsPage() {
  const prefersReducedMotion = useReducedMotion();
  const { pushToast, currentUser } = useAppStore();
  const [availability, setAvailability] = useState<MonthlyRecapAvailability | null>(null);
  const [loading, setLoading] = useState(true);
  const [resetting, setResetting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [openMonth, setOpenMonth] = useState<string | null>(null);

  const loadAvailability = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.get<MonthlyRecapAvailability>('/recap/available');
      setAvailability(data);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível carregar suas retrospectivas.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAvailability();
  }, [loadAvailability]);

  const handleOpen = (card: MonthlyRecapSummaryCard) => {
    setOpenMonth(card.month);
  };

  const handleStoriesClose = useCallback(() => {
    setOpenMonth(null);
    void loadAvailability();
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('nexo:recap-updated'));
    }
  }, [loadAvailability]);

  const handleErrorToast = useCallback(
    (msg: string) => {
      pushToast({ message: msg, tone: 'error' });
    },
    [pushToast]
  );

  const handleResetFirstAccess = async () => {
    setResetting(true);
    try {
      await api.post('/recap/reset-mine', {});
      if (typeof window !== 'undefined' && currentUser) {
        const prefix = `nexo_recap_banner_dismissed_${currentUser.id}_`;
        for (let i = window.localStorage.length - 1; i >= 0; i--) {
          const key = window.localStorage.key(i);
          if (key && key.startsWith(prefix)) {
            window.localStorage.removeItem(key);
          }
        }
        window.dispatchEvent(new CustomEvent('nexo:recap-updated'));
        window.location.assign('/');
        return;
      }
      await loadAvailability();
    } catch (err) {
      pushToast({
        message: err instanceof ApiError ? err.message : 'Não foi possível resetar as retrospectivas.',
        tone: 'error',
      });
    } finally {
      setResetting(false);
    }
  };

  return (
    <div className="space-y-6 pb-10">
      <div className="flex flex-wrap items-end justify-between gap-4 pb-5 border-b border-[var(--border-hairline)]">
        <div className="space-y-1.5">
          <div className="text-[12px] text-[var(--text-tertiary)]">
            Arquivo mensal · Liberado todo dia 1º
          </div>
          <h1 className="text-2xl sm:text-3xl font-display font-bold tracking-[-0.025em] text-[var(--text-primary)]">
            Minhas Retrospectivas
          </h1>
          <p className="text-sm text-[var(--text-secondary)] max-w-2xl leading-relaxed">
            Cada mês fechado chega como uma edição especial. O resumo aparece aqui depois que você abre e assiste sua retrospectiva.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={resetting}
            onClick={() => void handleResetFirstAccess()}
            title="Resetar visualização para testar como se fosse o primeiro acesso"
            className="inline-flex min-h-[38px] items-center gap-2 rounded-full border border-[var(--border-hairline)] bg-[var(--surface-1)] px-3.5 py-2 text-[12px] font-semibold text-[var(--text-primary)] hover:bg-[var(--surface-2)] transition-colors whitespace-nowrap disabled:opacity-50"
          >
            <RotateCcw className={`w-3.5 h-3.5 text-[var(--accent)] ${resetting ? 'animate-spin' : ''}`} />
            <span>{resetting ? 'Resetando...' : 'Resetar (1º acesso)'}</span>
          </button>

          <button
            type="button"
            onClick={() => void loadAvailability()}
            className="inline-flex min-h-[38px] items-center gap-2 rounded-full border border-[var(--border-hairline)] bg-[var(--surface-1)] px-3.5 py-2 text-[12px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-2)] transition-colors whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Atualizar</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-2xl bg-[var(--surface-1)] border border-[var(--semantic-error)]/30 p-6 text-center space-y-3">
          <p className="text-sm text-[var(--text-primary)]">{error}</p>
          <button
            type="button"
            onClick={() => void loadAvailability()}
            className="inline-flex min-h-[38px] items-center gap-2 rounded-full bg-[var(--text-primary)] px-4 py-2 text-xs font-semibold text-[var(--bg-base)]"
          >
            Tentar novamente
          </button>
        </div>
      )}

      {loading && !availability ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-[270px] rounded-[26px] liquid-glass animate-pulse" />
          ))}
        </div>
      ) : availability && availability.months.length === 0 ? (
        <div className="rounded-[24px] bg-[var(--surface-1)] border border-[var(--border-hairline)] p-12 text-center space-y-2">
          <CalendarDays className="w-7 h-7 mx-auto text-[var(--text-tertiary)]" />
          <h2 className="text-base font-display font-bold text-[var(--text-primary)]">
            Sua primeira retrospectiva vem aí
          </h2>
          <p className="text-sm text-[var(--text-secondary)] max-w-md mx-auto">
            No dia 1º do próximo mês você poderá abrir sua primeira edição com horas, questões e evoluções.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {availability?.months.map((card, idx) => {
            const theme = MONTH_CARD_THEMES[idx % MONTH_CARD_THEMES.length];
            const isSeen = Boolean(card.seenAt);
            const monthCap = card.monthNamePt.charAt(0).toUpperCase() + card.monthNamePt.slice(1);

            // UNSEEN STATE: Mystery colorful cover — NO spoilers before opening!
            if (!isSeen) {
              return (
                <motion.button
                  key={card.month}
                  type="button"
                  onClick={() => handleOpen(card)}
                  initial={prefersReducedMotion ? false : { opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.24, delay: Math.min(idx * 0.05, 0.2) }}
                  whileHover={prefersReducedMotion ? undefined : { y: -3 }}
                  whileTap={prefersReducedMotion ? undefined : { scale: 0.985 }}
                  className="group relative overflow-hidden rounded-[26px] p-6 text-left min-h-[270px] flex flex-col justify-between shadow-[0_16px_38px_rgba(0,0,0,0.28)] border-0 isolate"
                  style={{
                    background: theme.bg,
                    backgroundRepeat: 'no-repeat',
                    backgroundOrigin: 'border-box',
                    backgroundSize: '100% 100%',
                  }}
                  aria-label={`Abrir retrospectiva de ${card.monthLabelPt}`}
                >
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 z-20 rounded-[26px] ring-1 ring-inset ring-white/[0.22] shadow-[inset_0_1px_0_rgba(255,255,255,0.28)]"
                  />
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-x-0 top-0 h-20 bg-gradient-to-b from-white/[0.15] to-transparent"
                  />
                  <CardMotif motif={theme.motif} />

                  <div className="relative z-10 flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-[12px] font-medium text-white/85">
                      <History className="w-3.5 h-3.5" style={{ color: theme.accent }} />
                      <span>Nova edição</span>
                    </span>
                    <span className="text-[12px] font-mono-tabular text-white/75">{card.year}</span>
                  </div>

                  <div className="relative z-10 my-6 space-y-1.5">
                    <div className="text-[13px] font-medium" style={{ color: theme.accent }}>
                      Retrospectiva
                    </div>
                    <h2 className="text-[32px] font-display font-bold text-white tracking-[-0.03em] leading-[1.05]">
                      {monthCap}
                    </h2>
                    <p className="text-[13px] text-white/80">
                      Toque para descobrir como foi o seu mês.
                    </p>
                  </div>

                  <div className="relative z-10 flex items-center justify-between pt-3.5 border-t border-white/15">
                    <span className="inline-flex items-center gap-2 rounded-full bg-white px-4 py-1.5 text-[12px] font-bold text-zinc-950 transition-transform group-hover:scale-[1.02]">
                      <span>Abrir agora</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </span>
                    <span className="text-[11px] text-white/70">
                      {card.isOfficialClosed ? 'Fechada' : 'Prévia'}
                    </span>
                  </div>
                </motion.button>
              );
            }

            // SEEN STATE: Reveals the summary with curated color poster styling
            return (
              <motion.button
                key={card.month}
                type="button"
                onClick={() => handleOpen(card)}
                initial={prefersReducedMotion ? false : { opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.24, delay: Math.min(idx * 0.05, 0.2) }}
                whileHover={prefersReducedMotion ? undefined : { y: -3 }}
                whileTap={prefersReducedMotion ? undefined : { scale: 0.985 }}
                className="group relative overflow-hidden rounded-[26px] p-5 text-left min-h-[270px] flex flex-col justify-between shadow-[0_14px_34px_rgba(0,0,0,0.24)] border-0 isolate"
                style={{
                  background: theme.bg,
                  backgroundRepeat: 'no-repeat',
                  backgroundOrigin: 'border-box',
                  backgroundSize: '100% 100%',
                }}
                aria-label={`Rever retrospectiva de ${card.monthLabelPt}`}
              >
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 z-20 rounded-[26px] ring-1 ring-inset ring-white/[0.22] shadow-[inset_0_1px_0_rgba(255,255,255,0.28)]"
                />
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 top-0 h-20 bg-gradient-to-b from-white/[0.15] to-transparent"
                />
                <CardMotif motif={theme.motif} />

                <div className="relative z-10 flex items-center justify-between gap-2 text-[12px]">
                  <span className="font-medium text-white/85">{card.monthLabelPt}</span>
                  <span className="text-white/75">{card.completedAt ? 'Completa' : 'Vista'}</span>
                </div>

                <div className="relative z-10 my-4 space-y-1">
                  <div className="text-[12px] font-medium" style={{ color: theme.accent }}>
                    {card.hasActivity ? 'Perfil do mês' : 'Edição curta'}
                  </div>
                  <h2 className="text-[24px] font-display font-bold text-white tracking-[-0.025em] leading-tight">
                    {card.hasActivity ? card.personalityTitle : 'Mês de pausa'}
                  </h2>
                </div>

                <div className="relative z-10 space-y-3.5">
                  {card.hasActivity ? (
                    <div className="grid grid-cols-3 gap-2 rounded-2xl bg-white/[0.11] backdrop-blur-md border border-white/[0.18] shadow-[inset_0_1px_0_rgba(255,255,255,0.24)] p-3">
                      <div>
                        <div className="text-[10px] text-white/70">Horas</div>
                        <div className="text-[15px] font-mono-tabular font-bold text-white">
                          {card.totalHours.toFixed(1).replace('.', ',')}h
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] text-white/70">Dias</div>
                        <div className="text-[15px] font-mono-tabular font-bold text-white">
                          {card.daysStudied}
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] text-white/70">Questões</div>
                        <div className="text-[15px] font-mono-tabular font-bold text-white">
                          {card.questionsTotal}
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="text-[12px] text-white/80">
                      Resumo leve com meta para recomeçar no seu ritmo.
                    </div>
                  )}

                  <div className="flex items-center justify-between text-[13px] font-semibold text-white">
                    <span>Rever retrospectiva</span>
                    <ArrowRight className="w-4 h-4 text-white/80 group-hover:translate-x-0.5 transition-transform" />
                  </div>
                </div>
              </motion.button>
            );
          })}
        </div>
      )}

      {openMonth && (
        <React.Suspense
          fallback={
            <div className="fixed inset-0 z-[130] flex items-center justify-center bg-black/90 text-white text-sm">
              Carregando retrospectiva...
            </div>
          }
        >
          <RecapStoriesModal
            month={openMonth}
            onClose={handleStoriesClose}
            onErrorToast={handleErrorToast}
          />
        </React.Suspense>
      )}
    </div>
  );
}
