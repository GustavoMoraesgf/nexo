import React, { useCallback, useEffect, useState } from 'react';
import { Eye, Play, RefreshCw, RotateCcw, Rocket, ShieldCheck, Wrench } from 'lucide-react';
import { api, ApiError } from '../lib/api';
import { useAppStore } from '../stores/useAppStore';
import type { RecapAdminStatusPayload } from '../shared/types';

interface RecapAdminPanelProps {
  onOpenPreview: (month: string) => void;
}

export function RecapAdminPanel({ onOpenPreview }: RecapAdminPanelProps) {
  const { pushToast } = useAppStore();
  const [status, setStatus] = useState<RecapAdminStatusPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [selectedMonth, setSelectedMonth] = useState('');

  const loadStatus = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api.get<RecapAdminStatusPayload>('/admin/recap/status');
      setStatus(data);
      setSelectedMonth((prev) => prev || data.latestReleasedMonth || data.currentMonth);
    } catch (err) {
      pushToast({ message: err instanceof ApiError ? err.message : 'Erro ao carregar status da retrospectiva.', tone: 'error' });
    } finally {
      setLoading(false);
    }
  }, [pushToast]);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  const notifyBannerRefresh = () => {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('nexo:recap-updated'));
    }
  };

  const handleForceLaunch = async (month: string | null) => {
    setBusyAction('force-launch');
    try {
      await api.post('/admin/recap/force-launch', { month });
      pushToast({
        message: month ? `Retrospectiva de ${month} lançada manualmente para teste.` : 'Lançamento manual desativado.',
        tone: 'success',
      });
      notifyBannerRefresh();
      await loadStatus();
    } catch (err) {
      pushToast({ message: err instanceof ApiError ? err.message : 'Falha ao atualizar lançamento.', tone: 'error' });
    } finally {
      setBusyAction(null);
    }
  };

  const handleResetSeen = async (month: string | null) => {
    setBusyAction('reset-seen');
    try {
      await api.post('/admin/recap/reset-seen', { month });
      pushToast({ message: 'Visualização resetada. O banner voltará a aparecer.', tone: 'success' });
      notifyBannerRefresh();
      await loadStatus();
    } catch (err) {
      pushToast({ message: err instanceof ApiError ? err.message : 'Falha ao resetar visualização.', tone: 'error' });
    } finally {
      setBusyAction(null);
    }
  };

  const handleRegenerate = async (month: string) => {
    setBusyAction('regenerate');
    try {
      await api.post('/admin/recap/regenerate', { month });
      pushToast({ message: `Dados de ${month} recalculados e atualizados no cache.`, tone: 'success' });
      notifyBannerRefresh();
      await loadStatus();
    } catch (err) {
      pushToast({ message: err instanceof ApiError ? err.message : 'Falha ao regenerar mês.', tone: 'error' });
    } finally {
      setBusyAction(null);
    }
  };

  const handleReseedDemo = async () => {
    setBusyAction('reseed-demo');
    try {
      await api.post('/admin/recap/reseed-demo', {});
      pushToast({ message: 'Dados de demonstração da conta teste.retro recriados (últimos 3 meses).', tone: 'success' });
      await loadStatus();
    } catch (err) {
      pushToast({ message: err instanceof ApiError ? err.message : 'Falha ao recriar dados demo.', tone: 'error' });
    } finally {
      setBusyAction(null);
    }
  };

  if (loading && !status) {
    return (
      <div className="py-10 text-center text-sm text-[var(--text-secondary)]">
        Carregando controles de teste da retrospectiva...
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--accent)]">
            <ShieldCheck className="w-4 h-4" />
            <span>Modo de teste · Exclusivo administrador</span>
          </div>
          <h2 className="text-lg font-display font-bold mt-1">Retrospectiva Mensal</h2>
          <p className="text-xs text-[var(--text-secondary)] mt-0.5 max-w-2xl">
            Force o lançamento de qualquer mês para testar o banner, visualize prévias sem esperar o dia 1º,
            resete o status de visualização ou regenere o cache do mês selecionado.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadStatus()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-hairline)] bg-[var(--surface-2)] px-3.5 py-2 text-xs font-semibold hover:bg-[var(--surface-3)]"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Atualizar</span>
        </button>
      </div>

      {/* Month selector & direct actions */}
      <div className="rounded-[20px] border border-[var(--border-hairline)] bg-[var(--surface-2)]/60 p-4 space-y-4">
        <div className="flex flex-wrap items-end gap-3">
          <div className="min-w-[210px] flex-1">
            <label htmlFor="recap-admin-month" className="block text-[11px] font-semibold uppercase tracking-wide text-[var(--text-tertiary)] mb-1.5">
              Mês para testar / visualizar
            </label>
            <input
              id="recap-admin-month"
              type="month"
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(e.target.value)}
              className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-1)] px-3 py-2 text-sm text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
            />
          </div>

          <button
            type="button"
            disabled={!selectedMonth || busyAction !== null}
            onClick={() => onOpenPreview(selectedMonth)}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-full bg-[var(--accent)] px-4 py-2 text-xs font-bold text-[var(--accent-fg)] hover:opacity-90 disabled:opacity-50"
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            <span>Visualizar prévia</span>
          </button>

          <button
            type="button"
            disabled={!selectedMonth || busyAction !== null}
            onClick={() => void handleRegenerate(selectedMonth)}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-full border border-[var(--border-hairline)] bg-[var(--surface-1)] px-4 py-2 text-xs font-semibold hover:bg-[var(--surface-3)] disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${busyAction === 'regenerate' ? 'animate-spin' : ''}`} />
            <span>Regenerar mês</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-[var(--border-hairline)]">
          <button
            type="button"
            disabled={!selectedMonth || busyAction !== null}
            onClick={() => void handleForceLaunch(selectedMonth)}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full border border-[var(--accent)]/40 bg-[var(--accent-soft)] px-3.5 py-1.5 text-xs font-semibold text-[var(--accent)] hover:bg-[var(--accent)]/20 disabled:opacity-50"
          >
            <Rocket className="w-3.5 h-3.5" />
            <span>Forçar lançamento deste mês</span>
          </button>

          {status?.forceLaunchMonth && (
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void handleForceLaunch(null)}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full border border-[var(--border-hairline)] bg-[var(--surface-1)] px-3.5 py-1.5 text-xs font-semibold hover:bg-[var(--surface-3)]"
            >
              <span>Desativar lançamento forçado ({status.forceLaunchMonth})</span>
            </button>
          )}

          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => void handleResetSeen(selectedMonth || null)}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full border border-[var(--border-hairline)] bg-[var(--surface-1)] px-3.5 py-1.5 text-xs font-semibold hover:bg-[var(--surface-3)] disabled:opacity-50"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Resetar status de vista (mostrar banner de novo)</span>
          </button>
        </div>
      </div>

      {/* Quick month list */}
      {status && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {status.testMonths.map((item) => {
            const isForced = status.forceLaunchMonth === item.month;
            return (
              <div
                key={item.month}
                className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-2)]/50 p-3.5 flex items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <div className="text-sm font-semibold truncate">{item.label}</div>
                  <div className="text-[11px] text-[var(--text-tertiary)] mt-0.5 tabular-nums">
                    {item.month} · {item.seenAt ? 'Vista' : 'Não vista'}
                    {isForced ? ' · Forçada' : ''}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onOpenPreview(item.month)}
                  className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--surface-1)] border border-[var(--border-hairline)] hover:bg-[var(--accent-soft)] hover:text-[var(--accent)]"
                  title={`Abrir prévia de ${item.label}`}
                >
                  <Eye className="w-4 h-4" />
                </button>
              </div>
            );
          })}
        </div>
      )}

      {/* Demo user status */}
      <div className="rounded-[20px] border border-[var(--border-hairline)] bg-[var(--surface-2)]/40 p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-0.5">
          <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
            <Wrench className="w-3.5 h-3.5 text-[var(--accent)]" />
            <span>Conta de teste: teste.retro</span>
          </div>
          <p className="text-xs text-[var(--text-secondary)] tabular-nums">
            {status?.demoUser
              ? `Ativa · Excluída do ranking público · ${status.demoUser.sessionsCount} sessões simuladas nos últimos meses`
              : 'Conta ainda não inicializada.'}
          </p>
        </div>

        {status?.demoUser && (
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => void handleReseedDemo()}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full border border-[var(--border-hairline)] bg-[var(--surface-1)] px-3.5 py-1.5 text-xs font-semibold hover:bg-[var(--surface-3)] disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${busyAction === 'reseed-demo' ? 'animate-spin' : ''}`} />
            <span>Recriar dados demo</span>
          </button>
        )}
      </div>
    </div>
  );
}
