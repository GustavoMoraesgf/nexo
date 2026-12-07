import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Radio, Users } from 'lucide-react';
import { api, getBackendEngine } from '../lib/api';
import { formatHMS, isLightColor } from '../shared/rules';
import type { LiveStudyingEntry, LiveStudyingPayload, RunningTimer } from '../shared/types';

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ''}${parts[parts.length - 1][0] ?? ''}`.toUpperCase();
}

function computeLiveElapsedSec(entry: LiveStudyingEntry, nowMs: number): number {
  const refEnd = entry.is_paused && entry.paused_at ? entry.paused_at : nowMs;
  return Math.max(0, Math.floor((refEnd - entry.started_at) / 1000) - entry.paused_total_sec);
}

interface LiveStudyingSectionProps {
  runningTimer: RunningTimer | null;
}

export function LiveStudyingSection({ runningTimer }: LiveStudyingSectionProps) {
  const [payload, setPayload] = useState<LiveStudyingPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const fetchSnapshot = useCallback(async () => {
    try {
      const data = await api.get<LiveStudyingPayload>('/auth/live-studying');
      setPayload(data);
      setNowMs(Date.now());
    } catch {
      // ignore transient network errors
    } finally {
      setLoading(false);
    }
  }, []);

  // Re-sync cleanly when the current user starts, pauses, resumes, or stops their own timer
  useEffect(() => {
    void fetchSnapshot();
  }, [fetchSnapshot, runningTimer?.id, runningTimer?.subject_id, runningTimer?.paused_at, runningTimer?.updated_at]);

  // Real-time stream subscription: SSE for Node/Render backend, window + BroadcastChannel for browser mode
  useEffect(() => {
    let active = true;
    let eventSource: EventSource | null = null;
    let channel: BroadcastChannel | null = null;
    let fallbackPoll: number | null = null;

    const handleLocalUpdate = () => {
      if (active) void fetchSnapshot();
    };

    const handleVisibility = () => {
      if (active && typeof document !== 'undefined' && !document.hidden) {
        void fetchSnapshot();
      }
    };

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibility);
    }

    void getBackendEngine().then((engine) => {
      if (!active) return;
      if (engine === 'node' && typeof EventSource !== 'undefined') {
        eventSource = new EventSource('/api/auth/live-studying/stream', { withCredentials: true });
        eventSource.addEventListener('live-studying', (evt) => {
          if (!active) return;
          try {
            const next = JSON.parse((evt as MessageEvent).data) as LiveStudyingPayload;
            setPayload(next);
            setNowMs(Date.now());
            setLoading(false);
          } catch {
            // ignore malformed event frames
          }
        });
        eventSource.onerror = () => {
          // EventSource auto-reconnects; keep fallback sync if tab is visible
          if (active && typeof document !== 'undefined' && !document.hidden) {
            void fetchSnapshot();
          }
        };
      } else {
        if (typeof window !== 'undefined') {
          window.addEventListener('nexo:live-studying-changed', handleLocalUpdate);
        }
        if (typeof BroadcastChannel !== 'undefined') {
          channel = new BroadcastChannel('nexo_live_studying');
          channel.onmessage = handleLocalUpdate;
        }
        fallbackPoll = window.setInterval(() => {
          if (active && typeof document !== 'undefined' && !document.hidden) {
            void fetchSnapshot();
          }
        }, 15_000);
      }
    });

    return () => {
      active = false;
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibility);
      }
      if (typeof window !== 'undefined') {
        window.removeEventListener('nexo:live-studying-changed', handleLocalUpdate);
      }
      if (fallbackPoll !== null) {
        window.clearInterval(fallbackPoll);
      }
      if (channel) {
        try {
          channel.close();
        } catch {
          // ignore close errors
        }
      }
      if (eventSource) {
        eventSource.close();
      }
    };
  }, [fetchSnapshot]);

  const hasActiveTimers = useMemo(
    () => Boolean(payload?.items.some((item) => !item.is_paused)),
    [payload]
  );

  // 1-second local clock tick strictly to advance server-authoritative start timestamps
  useEffect(() => {
    if (!hasActiveTimers) return;
    const id = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(id);
  }, [hasActiveTimers]);

  const activeCount = payload?.active_count ?? 0;
  const pausedCount = payload?.paused_count ?? 0;
  const totalCount = payload?.total_count ?? 0;
  const items = payload?.items ?? [];

  const countHeadline =
    activeCount > 0
      ? `${activeCount} ${activeCount === 1 ? 'pessoa estudando' : 'pessoas estudando'}`
      : pausedCount > 0
        ? `0 ativas · ${pausedCount} ${pausedCount === 1 ? 'pausada' : 'pausadas'}`
        : '0 estudando agora';

  return (
    <section
      aria-label="Pessoas estudando agora no site"
      className="rounded-[20px] liquid-glass px-4 py-3.5 space-y-2.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span
            className={`w-2.5 h-2.5 rounded-full shrink-0 ${
              activeCount > 0
                ? 'bg-[var(--semantic-success)] animate-pulse'
                : pausedCount > 0
                  ? 'bg-[var(--semantic-warning)]'
                  : 'bg-[var(--text-tertiary)]/50'
            }`}
            aria-hidden="true"
          />
          <Users className="w-4 h-4 text-[var(--accent)] shrink-0" />
          <h2 className="text-xs sm:text-sm font-semibold tracking-tight truncate">
            Estudando agora no site
          </h2>
        </div>

        <div className="inline-flex items-center gap-2 text-xs">
          {activeCount > 0 && pausedCount > 0 && (
            <span className="text-[11px] text-[var(--text-tertiary)]">
              +{pausedCount} em pausa
            </span>
          )}
          <span
            className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border text-[11px] font-semibold font-mono-tabular ${
              activeCount > 0
                ? 'bg-[var(--semantic-success)]/12 border-[var(--semantic-success)]/35 text-[var(--semantic-success)]'
                : pausedCount > 0
                  ? 'bg-[var(--semantic-warning)]/12 border-[var(--semantic-warning)]/35 text-[var(--semantic-warning)]'
                  : 'bg-[var(--surface-2)]/70 border-[var(--border-hairline)] text-[var(--text-secondary)]'
            }`}
          >
            <Radio className="w-3 h-3 shrink-0" />
            <span>{loading ? '...' : countHeadline}</span>
          </span>
        </div>
      </div>

      {!loading && totalCount === 0 && (
        <p className="text-xs text-[var(--text-tertiary)]">
          Ninguém com o timer ativo neste momento. Inicie uma matéria abaixo para aparecer aqui em tempo real.
        </p>
      )}

      {items.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-0.5">
          {items.map((item) => {
            const liveSec = computeLiveElapsedSec(item, nowMs);
            const lightAvatar = isLightColor(item.avatar_color || '#FF7A1F');
            return (
              <div
                key={item.user_id}
                className="flex items-center justify-between gap-3 rounded-xl bg-[var(--surface-2)]/60 border border-[var(--border-hairline)]/80 px-3 py-2"
              >
                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                  <div className="relative shrink-0">
                    <div
                      className={`w-8 h-8 rounded-full flex items-center justify-center text-[11px] font-bold ${
                        lightAvatar ? 'text-[#1A0E05]' : 'text-white'
                      }`}
                      style={{ backgroundColor: item.avatar_color || '#FF7A1F' }}
                    >
                      {getInitials(item.display_name)}
                    </div>
                    <span
                      className={`absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border-2 border-[var(--surface-1)] ${
                        item.is_paused ? 'bg-[var(--semantic-warning)]' : 'bg-[var(--semantic-success)]'
                      }`}
                      title={item.is_paused ? 'Timer pausado' : 'Estudando agora'}
                    />
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="text-xs font-semibold truncate">{item.display_name}</span>
                      {item.is_current_user && (
                        <span className="text-[10px] font-semibold text-[var(--accent)] shrink-0">
                          · Você
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 text-[11px] text-[var(--text-secondary)] truncate">
                      <span
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{ backgroundColor: item.subject_color }}
                      />
                      <span className="truncate">{item.subject_name}</span>
                      {item.book_title && (
                        <span className="text-[var(--text-tertiary)] truncate">· {item.book_title}</span>
                      )}
                      {item.is_paused && (
                        <span className="text-[var(--semantic-warning)] font-medium shrink-0">· Pausado</span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="text-right shrink-0">
                  <div
                    className={`text-xs font-mono-tabular font-semibold ${
                      item.is_paused ? 'text-[var(--text-secondary)]' : 'text-[var(--text-primary)]'
                    }`}
                  >
                    {formatHMS(liveSec)}
                  </div>
                  <div className="text-[10px] text-[var(--text-tertiary)]">
                    {item.is_paused ? 'em pausa' : 'estudando'}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
