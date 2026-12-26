import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckSquare,
  RotateCcw,
  ShieldAlert,
  Square,
  Trash2,
  UserCheck,
  UserX,
} from 'lucide-react';
import { UserAvatar } from '../UserAvatar';
import type { AdminUserRecord } from '../../shared/types';
import {
  formatDateShortBR,
  formatDateTimeBR,
  formatSiteDuration,
  getUserWorkspaceItemCount,
} from './adminFormatters';

type GhostThreshold = '14' | '30' | '60' | '90' | 'never';

interface AdminGhostsTabProps {
  users: AdminUserRecord[];
  currentUserId: number;
  selectedIds: number[];
  onToggleSelect: (userId: number) => void;
  onSelectAll: (ids: number[]) => void;
  onOpenDetail: (userId: number) => void;
  onRequestDeactivate: (user: AdminUserRecord) => void;
  onRequestBulkDeactivate: (userIds: number[]) => void;
  onReactivate: (user: AdminUserRecord) => void;
  onRequestDelete: (user: AdminUserRecord) => void;
  reactivatingId: number | null;
}

export function AdminGhostsTab({
  users,
  currentUserId,
  selectedIds,
  onToggleSelect,
  onSelectAll,
  onOpenDetail,
  onRequestDeactivate,
  onRequestBulkDeactivate,
  onReactivate,
  onRequestDelete,
  reactivatingId,
}: AdminGhostsTabProps) {
  const [threshold, setThreshold] = useState<GhostThreshold>('30');

  const activeUsers = useMemo(() => users.filter((u) => !u.disabled_at), [users]);
  const disabledUsers = useMemo(
    () =>
      users
        .filter((u) => Boolean(u.disabled_at))
        .sort((a, b) => (b.disabled_at ?? 0) - (a.disabled_at ?? 0)),
    [users]
  );

  const ghostCandidates = useMemo(() => {
    const candidates = activeUsers.filter((u) => {
      if (u.id === currentUserId || u.role === 'admin') return false;
      const hasNeverAccessed = !u.last_seen_at && !u.last_login_at;
      if (threshold === 'never') return hasNeverAccessed;
      const days = u.inactive_days ?? (hasNeverAccessed ? 9999 : 0);
      return days >= Number(threshold);
    });
    return candidates.sort((a, b) => (b.inactive_days ?? 9999) - (a.inactive_days ?? 9999));
  }, [activeUsers, currentUserId, threshold]);

  const candidateIds = useMemo(() => ghostCandidates.map((u) => u.id), [ghostCandidates]);
  const selectedInView = useMemo(
    () => selectedIds.filter((id) => candidateIds.includes(id)),
    [selectedIds, candidateIds]
  );
  const allSelected = candidateIds.length > 0 && selectedInView.length === candidateIds.length;

  const toggleSelectAll = () => {
    if (allSelected) {
      onSelectAll([]);
    } else {
      onSelectAll(candidateIds);
    }
  };

  const thresholdCounts = useMemo(() => {
    const nonAdminActive = activeUsers.filter((u) => u.id !== currentUserId && u.role !== 'admin');
    const never = nonAdminActive.filter((u) => !u.last_seen_at && !u.last_login_at).length;
    const countFor = (minDays: number) =>
      nonAdminActive.filter((u) => {
        const hasNever = !u.last_seen_at && !u.last_login_at;
        return (u.inactive_days ?? (hasNever ? 9999 : 0)) >= minDays;
      }).length;
    return {
      '14': countFor(14),
      '30': countFor(30),
      '60': countFor(60),
      '90': countFor(90),
      never,
    };
  }, [activeUsers, currentUserId]);

  const thresholdOptions: Array<{ key: GhostThreshold; label: string }> = [
    { key: '14', label: '14+ dias' },
    { key: '30', label: '30+ dias' },
    { key: '60', label: '60+ dias' },
    { key: '90', label: '90+ dias' },
    { key: 'never', label: 'Nunca acessaram' },
  ];

  return (
    <div className="space-y-6">
      {/* Info banner */}
      <div className="rounded-[22px] liquid-glass p-4 sm:p-5 border border-amber-500/25 bg-amber-500/[0.04] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-xl bg-amber-500/15 text-amber-400 flex items-center justify-center shrink-0">
            <ShieldAlert className="w-5 h-5" />
          </div>
          <div className="space-y-0.5">
            <h2 className="text-sm font-display font-bold">Limpeza segura de usuários fantasmas</h2>
            <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
              Contas desativadas somem imediatamente do ranking, da lista de ativos e de “Online agora”, deixando o sistema mais leve.
              Nenhum dado de estudo é perdido — se a pessoa entrar novamente com a senha dela, verá a opção <strong>“Reativar minha conta”</strong>.
            </p>
          </div>
        </div>
      </div>

      {/* Threshold Filter + Bulk Action */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {thresholdOptions.map((opt) => (
            <button
              key={opt.key}
              type="button"
              onClick={() => {
                setThreshold(opt.key);
                onSelectAll([]);
              }}
              className={`px-3 py-1.5 rounded-full text-xs font-medium border transition-colors inline-flex items-center gap-1.5 ${
                threshold === opt.key
                  ? 'bg-[var(--accent-soft)] border-[var(--accent)]/50 text-[var(--accent)]'
                  : 'bg-[var(--surface-2)]/70 border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <span>{opt.label}</span>
              <span className="font-mono-tabular opacity-80">{thresholdCounts[opt.key]}</span>
            </button>
          ))}
        </div>

        {selectedInView.length > 0 && (
          <button
            type="button"
            onClick={() => onRequestBulkDeactivate(selectedInView)}
            className="px-4 py-2 rounded-full bg-amber-500 text-zinc-950 text-xs font-bold inline-flex items-center gap-1.5 shadow hover:opacity-95"
          >
            <UserX className="w-3.5 h-3.5" />
            Desativar selecionados ({selectedInView.length})
          </button>
        )}
      </div>

      {/* Inactive Candidates Table */}
      <div className="rounded-[22px] liquid-glass border border-[var(--border-hairline)] overflow-hidden">
        <div className="px-4 sm:px-5 py-3.5 border-b border-[var(--border-hairline)] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-400" />
            <h3 className="text-sm font-display font-bold">
              Contas inativas ({ghostCandidates.length})
            </h3>
          </div>
          {ghostCandidates.length > 0 && (
            <button
              type="button"
              onClick={toggleSelectAll}
              className="text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] inline-flex items-center gap-1.5"
            >
              {allSelected ? (
                <CheckSquare className="w-3.5 h-3.5 text-[var(--accent)]" />
              ) : (
                <Square className="w-3.5 h-3.5" />
              )}
              <span>{allSelected ? 'Limpar seleção' : 'Selecionar todos'}</span>
            </button>
          )}
        </div>

        {ghostCandidates.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <UserCheck className="w-8 h-8 text-[var(--semantic-success)] mx-auto" />
            <div className="text-sm font-semibold">Tudo limpo por aqui</div>
            <p className="text-xs text-[var(--text-tertiary)]">
              Nenhuma conta ativa atingiu este critério de inatividade.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-[var(--border-hairline)]/70 text-[11px] text-[var(--text-tertiary)] text-left bg-[var(--surface-2)]/35">
                  <th className="py-2.5 pl-4 pr-2 w-10">
                    <button
                      type="button"
                      onClick={toggleSelectAll}
                      aria-label="Selecionar todas as contas inativas"
                      className="flex items-center justify-center"
                    >
                      {allSelected ? (
                        <CheckSquare className="w-4 h-4 text-[var(--accent)]" />
                      ) : (
                        <Square className="w-4 h-4" />
                      )}
                    </button>
                  </th>
                  <th className="py-2.5 px-3 font-medium">Usuário</th>
                  <th className="py-2.5 px-3 font-medium">Inatividade</th>
                  <th className="py-2.5 px-3 font-medium">Último acesso</th>
                  <th className="py-2.5 px-3 font-medium">Dados no perfil</th>
                  <th className="py-2.5 px-3 font-medium">Tempo aberto</th>
                  <th className="py-2.5 pr-4 pl-2 text-right font-medium">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-hairline)]/50">
                {ghostCandidates.map((u) => {
                  const checked = selectedInView.includes(u.id);
                  const neverAccessed = !u.last_seen_at && !u.last_login_at;
                  const totalItems = getUserWorkspaceItemCount(u);
                  return (
                    <tr
                      key={u.id}
                      className={`hover:bg-[var(--surface-2)]/40 transition-colors ${
                        checked ? 'bg-[var(--accent-soft)]/25' : ''
                      }`}
                    >
                      <td className="py-3 pl-4 pr-2">
                        <button
                          type="button"
                          onClick={() => onToggleSelect(u.id)}
                          aria-label={`Selecionar ${u.display_name}`}
                          className="flex items-center justify-center"
                        >
                          {checked ? (
                            <CheckSquare className="w-4 h-4 text-[var(--accent)]" />
                          ) : (
                            <Square className="w-4 h-4 text-[var(--text-tertiary)]" />
                          )}
                        </button>
                      </td>
                      <td className="py-3 px-3">
                        <button
                          type="button"
                          onClick={() => onOpenDetail(u.id)}
                          className="flex items-center gap-2.5 text-left group min-w-[160px]"
                        >
                          <UserAvatar
                            displayName={u.display_name}
                            color={u.avatar_color}
                            avatarUrl={u.avatar_url}
                            size="sm"
                          />
                          <div className="min-w-0">
                            <div className="font-semibold group-hover:text-[var(--accent)] transition-colors truncate">
                              {u.display_name}
                            </div>
                            <div className="text-[10.5px] font-mono text-[var(--text-tertiary)] truncate">
                              @{u.username} · criado {formatDateShortBR(u.created_at)}
                            </div>
                          </div>
                        </button>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-amber-500/12 text-amber-400 font-mono-tabular font-semibold text-[11px]">
                          {neverAccessed ? 'Nunca acessou' : `${u.inactive_days ?? 0} dias`}
                        </span>
                      </td>
                      <td className="py-3 px-3 font-mono-tabular text-[var(--text-secondary)] whitespace-nowrap">
                        {formatDateShortBR(u.last_seen_at || u.last_login_at)}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        {totalItems === 0 ? (
                          <span className="text-[var(--text-tertiary)]">Perfil vazio</span>
                        ) : (
                          <span className="font-mono-tabular text-[var(--text-primary)]">
                            {u.stats.studyHours}h · {u.stats.essaysCount} red. · {u.stats.examsCount} sim.
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-3 font-mono-tabular text-[var(--text-secondary)] whitespace-nowrap">
                        {formatSiteDuration(u.total_site_time_sec)}
                      </td>
                      <td className="py-3 pr-4 pl-2 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => onRequestDeactivate(u)}
                          className="px-3 py-1.5 rounded-full bg-amber-500/12 border border-amber-500/30 text-amber-400 hover:bg-amber-500/20 text-[11px] font-semibold inline-flex items-center gap-1"
                        >
                          <UserX className="w-3 h-3" /> Desativar
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Disabled Accounts Archive */}
      <div className="rounded-[22px] liquid-glass border border-[var(--border-hairline)] overflow-hidden">
        <div className="px-4 sm:px-5 py-3.5 border-b border-[var(--border-hairline)] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <UserX className="w-4 h-4 text-[var(--text-tertiary)]" />
            <h3 className="text-sm font-display font-bold">
              Contas desativadas ({disabledUsers.length})
            </h3>
          </div>
          <span className="text-[11px] text-[var(--text-tertiary)]">
            Dados preservados para reativação
          </span>
        </div>

        {disabledUsers.length === 0 ? (
          <div className="p-8 text-center text-xs text-[var(--text-tertiary)]">
            Nenhuma conta desativada no momento.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-[var(--border-hairline)]/70 text-[11px] text-[var(--text-tertiary)] text-left bg-[var(--surface-2)]/35">
                  <th className="py-2.5 pl-4 pr-3 font-medium">Usuário</th>
                  <th className="py-2.5 px-3 font-medium">Desativada em</th>
                  <th className="py-2.5 px-3 font-medium">Motivo</th>
                  <th className="py-2.5 px-3 font-medium">Dados preservados</th>
                  <th className="py-2.5 pr-4 pl-2 text-right font-medium">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-hairline)]/50">
                {disabledUsers.map((u) => (
                  <tr key={u.id} className="hover:bg-[var(--surface-2)]/40 transition-colors">
                    <td className="py-3 pl-4 pr-3">
                      <button
                        type="button"
                        onClick={() => onOpenDetail(u.id)}
                        className="flex items-center gap-2.5 text-left group min-w-[160px]"
                      >
                        <UserAvatar
                          displayName={u.display_name}
                          color={u.avatar_color}
                          avatarUrl={u.avatar_url}
                          size="sm"
                        />
                        <div className="min-w-0 opacity-80 group-hover:opacity-100">
                          <div className="font-semibold truncate">{u.display_name}</div>
                          <div className="text-[10.5px] font-mono text-[var(--text-tertiary)] truncate">
                            @{u.username}
                          </div>
                        </div>
                      </button>
                    </td>
                    <td className="py-3 px-3 font-mono-tabular text-[var(--text-secondary)] whitespace-nowrap">
                      {formatDateTimeBR(u.disabled_at)}
                    </td>
                    <td className="py-3 px-3 text-[var(--text-secondary)] max-w-[200px] truncate">
                      {u.disabled_reason || 'Inatividade'}
                    </td>
                    <td className="py-3 px-3 font-mono-tabular text-[var(--text-tertiary)] whitespace-nowrap">
                      {u.stats.studyHours}h · {u.stats.essaysCount} red. · {u.stats.examsCount} sim.
                    </td>
                    <td className="py-3 pr-4 pl-2 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={reactivatingId === u.id}
                          onClick={() => onReactivate(u)}
                          className="px-3 py-1.5 rounded-full bg-[var(--semantic-success)]/15 border border-[var(--semantic-success)]/35 text-[var(--semantic-success)] hover:bg-[var(--semantic-success)]/25 text-[11px] font-semibold inline-flex items-center gap-1 disabled:opacity-50"
                        >
                          <RotateCcw className="w-3 h-3" />
                          {reactivatingId === u.id ? 'Reativando...' : 'Reativar'}
                        </button>
                        <button
                          type="button"
                          onClick={() => onRequestDelete(u)}
                          title="Excluir permanentemente"
                          className="p-1.5 rounded-full bg-[var(--surface-2)] border border-[var(--semantic-error)]/30 text-[var(--semantic-error)] hover:bg-[var(--semantic-error)]/10"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
