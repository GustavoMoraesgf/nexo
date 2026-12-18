import React, { useEffect, useMemo, useState } from 'react';
import { ArrowRight, BookOpen, CheckCircle2, Circle, ClipboardCheck, Layers, Repeat, AlertCircle } from 'lucide-react';

interface DailyBaseline {
  errors: number;
  mentor: number;
  contentReviews: number;
  reviews: number;
}

export interface DailyReviewChecklistProps {
  todayIso: string;
  errorsDue: number;
  mentorRetestsDue: number;
  contentReviewsDue?: number;
  reviewsDue: number;
  onNavigate: (path: string) => void;
}

const STORAGE_PREFIX = 'nexo_daily_review_v1_';

function readBaselineForDay(todayIso: string): Partial<DailyBaseline> | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(`${STORAGE_PREFIX}${todayIso}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<DailyBaseline>;
    if (
      typeof parsed.errors === 'number' &&
      typeof parsed.mentor === 'number' &&
      typeof parsed.reviews === 'number'
    ) {
      return {
        errors: Math.max(0, Math.floor(parsed.errors)),
        mentor: Math.max(0, Math.floor(parsed.mentor)),
        contentReviews:
          typeof parsed.contentReviews === 'number'
            ? Math.max(0, Math.floor(parsed.contentReviews))
            : undefined,
        reviews: Math.max(0, Math.floor(parsed.reviews)),
      };
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

function writeBaselineForDay(todayIso: string, baseline: DailyBaseline): void {
  if (typeof window === 'undefined') return;
  try {
    const currentKey = `${STORAGE_PREFIX}${todayIso}`;
    const keysToDelete: string[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (k && k.startsWith(STORAGE_PREFIX) && k !== currentKey) {
        keysToDelete.push(k);
      }
    }
    for (const k of keysToDelete) {
      window.localStorage.removeItem(k);
    }
    window.localStorage.setItem(currentKey, JSON.stringify(baseline));
  } catch {
    // ignore storage errors
  }
}

export function DailyReviewChecklist({
  todayIso,
  errorsDue,
  mentorRetestsDue,
  contentReviewsDue = 0,
  reviewsDue,
  onNavigate,
}: DailyReviewChecklistProps) {
  const safeErrors = Math.max(0, Math.floor(errorsDue));
  const safeMentor = Math.max(0, Math.floor(mentorRetestsDue));
  const safeContentReviews = Math.max(0, Math.floor(contentReviewsDue));
  const safeReviews = Math.max(0, Math.floor(reviewsDue));

  const [baseline, setBaseline] = useState<DailyBaseline>(() => {
    const stored = readBaselineForDay(todayIso);
    if (stored) {
      return {
        errors: Math.max(stored.errors ?? 0, safeErrors),
        mentor: Math.max(stored.mentor ?? 0, safeMentor),
        contentReviews: Math.max(stored.contentReviews ?? safeContentReviews, safeContentReviews),
        reviews: Math.max(stored.reviews ?? 0, safeReviews),
      };
    }
    return {
      errors: safeErrors,
      mentor: safeMentor,
      contentReviews: safeContentReviews,
      reviews: safeReviews,
    };
  });

  useEffect(() => {
    const stored = readBaselineForDay(todayIso);
    const next: DailyBaseline = stored
      ? {
          errors: Math.max(stored.errors ?? 0, safeErrors),
          mentor: Math.max(stored.mentor ?? 0, safeMentor),
          contentReviews: Math.max(stored.contentReviews ?? safeContentReviews, safeContentReviews),
          reviews: Math.max(stored.reviews ?? 0, safeReviews),
        }
      : {
          errors: safeErrors,
          mentor: safeMentor,
          contentReviews: safeContentReviews,
          reviews: safeReviews,
        };

    const changed =
      !stored ||
      stored.errors !== next.errors ||
      stored.mentor !== next.mentor ||
      stored.contentReviews !== next.contentReviews ||
      stored.reviews !== next.reviews;

    if (changed) {
      writeBaselineForDay(todayIso, next);
    }
    setBaseline((prev) =>
      prev.errors === next.errors &&
      prev.mentor === next.mentor &&
      prev.contentReviews === next.contentReviews &&
      prev.reviews === next.reviews
        ? prev
        : next
    );
  }, [todayIso, safeErrors, safeMentor, safeContentReviews, safeReviews]);

  const { items, allDone, doneItemsCount, totalItemsSum, doneItemsSum, progressPct } = useMemo(() => {
    const list = [
      {
        id: 'errors',
        label: 'Questões erradas para revisar hoje',
        sublabel: 'Caderno de Erros',
        route: '/erros',
        pending: safeErrors,
        total: Math.max(baseline.errors, safeErrors),
        icon: AlertCircle,
      },
      {
        id: 'mentor',
        label: 'Retestes do Mentor de hoje/atrasados',
        sublabel: 'Fila de retestes',
        route: '/erros?tab=mentor',
        pending: safeMentor,
        total: Math.max(baseline.mentor, safeMentor),
        icon: Repeat,
      },
      {
        id: 'contentReviews',
        label: 'Revisão de conteúdo de hoje/atrasada',
        sublabel: 'Revisão de conteúdo',
        route: '/revisao-conteudos',
        pending: safeContentReviews,
        total: Math.max(baseline.contentReviews, safeContentReviews),
        icon: BookOpen,
      },
      {
        id: 'reviews',
        label: 'Flashcards e repertórios vencidos',
        sublabel: 'Revisão espaçada',
        route: '/revisoes',
        pending: safeReviews,
        total: Math.max(baseline.reviews, safeReviews),
        icon: Layers,
      },
    ].map((item) => {
      const done = Math.max(0, item.total - item.pending);
      const completed = item.pending === 0;
      return {
        ...item,
        done,
        completed,
      };
    });

    const completedCount = list.filter((i) => i.completed).length;
    const isAllDone = completedCount === list.length;
    const sumTotal = list.reduce((acc, i) => acc + i.total, 0);
    const sumDone = list.reduce((acc, i) => acc + i.done, 0);
    const pct = isAllDone
      ? 100
      : sumTotal > 0
        ? Math.min(99, Math.round((sumDone / sumTotal) * 100))
        : Math.round((completedCount / list.length) * 100);

    return {
      items: list,
      allDone: isAllDone,
      doneItemsCount: completedCount,
      totalItemsSum: sumTotal,
      doneItemsSum: sumDone,
      progressPct: pct,
    };
  }, [baseline, safeErrors, safeMentor, safeContentReviews, safeReviews]);

  return (
    <section
      aria-label="Checklist diário Revisão de hoje"
      className="rounded-[22px] liquid-glass p-4 sm:p-5 space-y-3.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <div
            className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
              allDone
                ? 'bg-[#16A34A]/15 text-[var(--semantic-success)]'
                : 'bg-[var(--accent-soft)] text-[var(--accent)]'
            }`}
          >
            {allDone ? <CheckCircle2 className="w-4 h-4" /> : <ClipboardCheck className="w-4 h-4" />}
          </div>
          <div className="min-w-0">
            <h3 className="text-sm sm:text-base font-display font-semibold text-[var(--text-primary)] truncate">
              Revisão de hoje
            </h3>
            <p className="text-xs text-[var(--text-secondary)]">
              {allDone ? (
                <span className="font-semibold text-[var(--semantic-success)]">
                  Revisão de hoje concluída
                </span>
              ) : (
                'Missão diária antes de avançar para matéria nova'
              )}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 text-xs text-[var(--text-secondary)] font-mono-tabular shrink-0">
          <span>{doneItemsCount}/{items.length} frentes</span>
          <span aria-hidden="true">·</span>
          <span className={allDone ? 'text-[var(--semantic-success)] font-semibold' : 'text-[var(--accent)] font-semibold'}>
            {totalItemsSum > 0 ? `${doneItemsSum}/${totalItemsSum} itens (${progressPct}%)` : `${progressPct}%`}
          </span>
        </div>
      </div>

      <div
        role="progressbar"
        aria-valuenow={progressPct}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label="Progresso da revisão de hoje"
        className="w-full h-1.5 rounded-full bg-[var(--surface-2)] overflow-hidden"
      >
        <div
          className={`h-full rounded-full transition-all duration-300 ${
            allDone ? 'bg-[var(--semantic-success)]' : 'bg-[var(--accent)]'
          }`}
          style={{ width: `${progressPct}%` }}
        />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
        {items.map((item) => {
          const ItemIcon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onNavigate(item.route)}
              className={`group w-full min-h-[44px] text-left rounded-2xl border px-3.5 py-2.5 flex items-center justify-between gap-3 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                item.completed
                  ? 'bg-[#16A34A]/[0.07] border-[#16A34A]/25 hover:bg-[#16A34A]/[0.11]'
                  : 'bg-[var(--surface-2)]/60 border-[var(--border-hairline)] hover:bg-[var(--surface-2)] hover:border-[var(--accent)]/40'
              }`}
            >
              <div className="flex items-start gap-2.5 min-w-0">
                {item.completed ? (
                  <CheckCircle2
                    aria-label="Concluído"
                    className="w-4 h-4 text-[var(--semantic-success)] shrink-0 mt-0.5"
                  />
                ) : (
                  <Circle
                    aria-label="Pendente"
                    className="w-4 h-4 text-[var(--accent)] shrink-0 mt-0.5"
                  />
                )}
                <div className="min-w-0">
                  <div
                    className={`text-xs font-semibold leading-snug ${
                      item.completed
                        ? 'text-[var(--text-secondary)] line-through decoration-[#16A34A]/50'
                        : 'text-[var(--text-primary)]'
                    }`}
                  >
                    {item.label}
                  </div>
                  <div className="flex items-center gap-1.5 text-[11px] text-[var(--text-tertiary)] mt-0.5">
                    <ItemIcon className="w-3 h-3 shrink-0" />
                    <span className="truncate">{item.sublabel}</span>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <span
                  className={`text-xs font-mono-tabular font-bold ${
                    item.completed ? 'text-[var(--semantic-success)]' : 'text-[var(--accent)]'
                  }`}
                >
                  {item.done}/{item.total}
                </span>
                <ArrowRight className="w-3.5 h-3.5 text-[var(--text-tertiary)] group-hover:text-[var(--text-primary)] group-hover:translate-x-0.5 transition-transform" />
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
}
