import React, { useMemo } from 'react';
import {
  Bar,
  BarChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  BookOpen,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileText,
  Ghost,
  GraduationCap,
  KeyRound,
  Laptop,
  Monitor,
  Pencil,
  RotateCcw,
  ShieldCheck,
  Smartphone,
  Trash2,
  UserX,
  X,
} from 'lucide-react';
import { SpringModal } from '../MotionPrimitives';
import { UserAvatar } from '../UserAvatar';
import type { AdminStatsPeriod, AdminUserRecord } from '../../shared/types';
import {
  downloadUserSnapshotJson,
  formatDateTimeBR,
  formatIsoDayShort,
  formatRelativeTimeBR,
  formatSiteDuration,
  getPeriodLabel,
} from './adminFormatters';

interface AdminUserDetailModalProps {
  user: AdminUserRecord | null;
  period: AdminStatsPeriod;
  isSelf: boolean;
  revealedSecret?: string;
  revealing: boolean;
  copied: boolean;
  ghostLoading: boolean;
  onClose: () => void;
  onToggleReveal: (u: AdminUserRecord) => void;
  onCopySecret: (userId: number, secret: string) => void;
  onOpenEdit: (u: AdminUserRecord) => void;
  onOpenPassword: (u: AdminUserRecord) => void;
  onOpenSessions: (userId: number) => void;
  onGhostEnter: (u: AdminUserRecord) => void;
  onDeactivate: (u: AdminUserRecord) => void;
  onReactivate: (u: AdminUserRecord) => void;
  onDelete: (u: AdminUserRecord) => void;
}

export function AdminUserDetailModal({
  user,
  period,
  isSelf,
  revealedSecret,
  revealing,
  copied,
  ghostLoading,
  onClose,
  onToggleReveal,
  onCopySecret,
  onOpenEdit,
  onOpenPassword,
  onOpenSessions,
  onGhostEnter,
  onDeactivate,
  onReactivate,
  onDelete,
}: AdminUserDetailModalProps) {
  const chartData = useMemo(() => {
    const raw = user?.daily_presence ?? [];
    return raw.map((pt) => ({
      date: formatIsoDayShort(pt.date_iso),
      fullDate: pt.date_iso,
      pcMin: Math.round((pt.desktop_time_sec || 0) / 60),
      celMin: Math.round((pt.mobile_time_sec || 0) / 60),
      totalMin: Math.round((pt.site_time_sec || 0) / 60),
      opens: pt.open_count || 0,
    }));
  }, [user?.daily_presence]);

  const hasChartActivity = chartData.some((d) => d.totalMin > 0 || d.opens > 0);
  const isDisabled = Boolean(user?.disabled_at);
  const periodOpens = user?.period_open_count ?? user?.access_count ?? 0;
  const periodDesktopOpens = user?.period_desktop_open_count ?? user?.desktop_access_count ?? 0;
  const periodMobileOpens = user?.period_mobile_open_count ?? user?.mobile_access_count ?? 0;
  const periodTimeSec = user?.period_site_time_sec ?? user?.total_site_time_sec ?? 0;
  const periodActiveDays = user?.period_active_days ?? 0;

  return (
    <SpringModal
      open={Boolean(user)}
      onClose={onClose}
      ariaLabel="Detalhes completos do usuário"
      panelClassName="w-full max-w-3xl rounded-[26px] liquid-modal p-5 sm:p-6 space-y-5 max-h-[92vh] overflow-y-auto"
    >
      {user && (
        <>
          {/* Header */}
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-start gap-3.5 min-w-0">
              <div className="relative shrink-0">
                <UserAvatar
                  displayName={user.display_name}
                  color={user.avatar_color}
                  avatarUrl={user.avatar_url}
                  size="lg"
                  rounded="2xl"
                  className="w-14 h-14 text-lg"
                />
                {user.is_online && !isDisabled && (
                  <span
                    title="Site aberto agora"
                    className="absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-full bg-[var(--semantic-success)] border-2 border-[var(--surface-1)]"
                  />
                )}
              </div>
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-lg font-display font-bold truncate">{user.display_name}</h2>
                  {user.role === 'admin' && (
                    <span className="px-2 py-0.5 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] text-[10.5px] font-semibold">
                      Admin
                    </span>
                  )}
                  {isSelf && (
                    <span className="px-2 py-0.5 rounded-full bg-[var(--surface-2)] text-[var(--semantic-success)] text-[10.5px] font-semibold">
                      Você
                    </span>
                  )}
                  {isDisabled ? (
                    <span className="px-2 py-0.5 rounded-full bg-[var(--semantic-error)]/15 text-[var(--semantic-error)] text-[10.5px] font-semibold">
                      Desativada
                    </span>
                  ) : user.is_online ? (
                    <span className="px-2 py-0.5 rounded-full bg-[var(--semantic-success)]/15 text-[var(--semantic-success)] text-[10.5px] font-semibold">
                      Online agora
                    </span>
                  ) : (user.inactive_days ?? 0) >= 30 ? (
                    <span className="px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-400 text-[10.5px] font-semibold">
                      Inativo há {user.inactive_days}d
                    </span>
                  ) : null}
                </div>
                <div className="text-xs font-mono text-[var(--text-tertiary)] truncate">
                  @{user.username} · Base {user.db_key} · Criado em {formatDateTimeBR(user.created_at)}
                </div>
                {user.bio && <p className="text-xs text-[var(--text-secondary)] pt-0.5">{user.bio}</p>}
              </div>
            </div>

            <button
              type="button"
              aria-label="Fechar detalhes"
              onClick={onClose}
              className="p-2 rounded-full hover:bg-[var(--surface-2)] shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {isDisabled && (
            <div className="rounded-2xl bg-[var(--semantic-error)]/10 border border-[var(--semantic-error)]/30 p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="space-y-0.5">
                <div className="font-semibold text-[var(--semantic-error)]">
                  Conta desativada em {formatDateTimeBR(user.disabled_at)}
                </div>
                <div className="text-[var(--text-secondary)]">
                  Motivo: {user.disabled_reason || 'Inatividade'}. Todos os dados de estudo continuam preservados e prontos para reativação.
                </div>
              </div>
              <button
                type="button"
                onClick={() => onReactivate(user)}
                className="px-3.5 py-1.5 rounded-full bg-[var(--semantic-success)] text-white text-xs font-semibold inline-flex items-center gap-1.5 shrink-0"
              >
                <RotateCcw className="w-3.5 h-3.5" /> Reativar agora
              </button>
            </div>
          )}

          {/* Presence Summary Strip */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-semibold text-[var(--text-secondary)]">
                Presença real · {getPeriodLabel(period)}
              </h3>
              <span className="text-[11px] font-mono-tabular text-[var(--text-tertiary)]">
                Visto {formatRelativeTimeBR(user.last_seen_at || user.last_login_at)}
              </span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <div className="rounded-2xl bg-[var(--surface-2)]/70 border border-[var(--border-hairline)] p-3">
                <div className="text-[11px] text-[var(--text-tertiary)]">Tempo aberto</div>
                <div className="text-lg font-mono-tabular font-bold mt-0.5">{formatSiteDuration(periodTimeSec)}</div>
                <div className="text-[10.5px] font-mono-tabular text-[var(--text-tertiary)] mt-0.5">
                  Total: {formatSiteDuration(user.total_site_time_sec)}
                </div>
              </div>
              <div className="rounded-2xl bg-[var(--surface-2)]/70 border border-[var(--border-hairline)] p-3">
                <div className="text-[11px] text-[var(--text-tertiary)]">Vezes que abriu</div>
                <div className="text-lg font-mono-tabular font-bold mt-0.5">{periodOpens}x</div>
                <div className="text-[10.5px] font-mono-tabular text-[var(--text-tertiary)] flex items-center gap-2 mt-0.5">
                  <span className="inline-flex items-center gap-0.5">
                    <Monitor className="w-3 h-3" /> {periodDesktopOpens}
                  </span>
                  <span className="inline-flex items-center gap-0.5">
                    <Smartphone className="w-3 h-3" /> {periodMobileOpens}
                  </span>
                </div>
              </div>
              <div className="rounded-2xl bg-[var(--surface-2)]/70 border border-[var(--border-hairline)] p-3">
                <div className="text-[11px] text-[var(--text-tertiary)]">Dias ativos</div>
                <div className="text-lg font-mono-tabular font-bold mt-0.5">{periodActiveDays}</div>
                <div className="text-[10.5px] text-[var(--text-tertiary)] mt-0.5">
                  {user.inactive_days !== null && user.inactive_days !== undefined
                    ? `${user.inactive_days}d sem abrir`
                    : 'Sem registro'}
                </div>
              </div>
              <div className="rounded-2xl bg-[var(--surface-2)]/70 border border-[var(--border-hairline)] p-3">
                <div className="text-[11px] text-[var(--text-tertiary)]">Sessões / IP</div>
                <div className="text-lg font-mono-tabular font-bold mt-0.5">{user.sessions.length}</div>
                <div className="text-[10.5px] font-mono text-[var(--text-tertiary)] truncate mt-0.5">
                  {user.last_ip || '—'}
                </div>
              </div>
            </div>
          </div>

          {/* 14-day Daily Presence Chart */}
          <div className="rounded-2xl bg-[var(--surface-2)]/45 border border-[var(--border-hairline)] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-semibold flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-[var(--accent)]" />
                Tempo aberto por dia (últimos 14 dias)
              </div>
              <div className="flex items-center gap-3 text-[11px] text-[var(--text-tertiary)]">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm bg-[var(--accent)]" /> Computador
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm bg-sky-400" /> Celular
                </span>
              </div>
            </div>

            {!hasChartActivity ? (
              <div className="h-[140px] flex items-center justify-center text-xs text-[var(--text-tertiary)]">
                Nenhuma atividade diária registrada nos últimos 14 dias.
              </div>
            ) : (
              <div className="h-[168px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartData} margin={{ top: 6, right: 6, left: -18, bottom: 0 }}>
                    <XAxis
                      dataKey="date"
                      tick={{ fontSize: 10, fill: 'var(--text-tertiary)' }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      tick={{ fontSize: 10, fill: 'var(--text-tertiary)' }}
                      axisLine={false}
                      tickLine={false}
                      unit="m"
                    />
                    <Tooltip
                      cursor={{ fill: 'rgba(255,255,255,0.04)' }}
                      contentStyle={{
                        background: 'var(--surface-1)',
                        border: '1px solid var(--border-hairline)',
                        borderRadius: '12px',
                        fontSize: '11px',
                      }}
                      formatter={(val, name) => [
                        `${Number(val ?? 0)} min`,
                        name === 'pcMin' ? 'Computador' : 'Celular',
                      ]}
                      labelFormatter={(label, payload) => {
                        const row = payload?.[0]?.payload as { opens?: number; totalMin?: number } | undefined;
                        return row
                          ? `${label} · ${row.totalMin}min total · ${row.opens}x abriu`
                          : String(label);
                      }}
                    />
                    <Bar dataKey="pcMin" stackId="time" fill="var(--accent)" radius={[0, 0, 0, 0]} maxBarSize={24} />
                    <Bar dataKey="celMin" stackId="time" fill="#38bdf8" radius={[6, 6, 0, 0]} maxBarSize={24} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>

          {/* Complete Workspace Stats */}
          <div className="space-y-2">
            <h3 className="text-xs font-semibold text-[var(--text-secondary)]">Resumo de estudos na plataforma</h3>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <div className="rounded-xl bg-[var(--surface-2)]/55 border border-[var(--border-hairline)]/80 p-3">
                <div className="flex items-center gap-1.5 text-[11px] text-[var(--text-tertiary)]">
                  <BookOpen className="w-3 h-3 text-emerald-400" /> Horas estudadas
                </div>
                <div className="text-base font-mono-tabular font-bold mt-1">{user.stats.studyHours}h</div>
                <div className="text-[10.5px] text-[var(--text-tertiary)] font-mono-tabular">
                  {user.stats.sessionsCount} sessões · {user.stats.recentStudyHours ?? 0}h no período
                </div>
              </div>
              <div className="rounded-xl bg-[var(--surface-2)]/55 border border-[var(--border-hairline)]/80 p-3">
                <div className="flex items-center gap-1.5 text-[11px] text-[var(--text-tertiary)]">
                  <FileText className="w-3 h-3 text-amber-400" /> Redações
                </div>
                <div className="text-base font-mono-tabular font-bold mt-1">{user.stats.essaysCount}</div>
                <div className="text-[10.5px] text-[var(--text-tertiary)] font-mono-tabular">
                  {user.stats.avgEssayScore !== null && user.stats.avgEssayScore !== undefined
                    ? `Média ${user.stats.avgEssayScore}`
                    : 'Sem nota'}
                  {user.stats.lastEssayDate ? ` · Últ. ${formatIsoDayShort(user.stats.lastEssayDate)}` : ''}
                </div>
              </div>
              <div className="rounded-xl bg-[var(--surface-2)]/55 border border-[var(--border-hairline)]/80 p-3">
                <div className="flex items-center gap-1.5 text-[11px] text-[var(--text-tertiary)]">
                  <GraduationCap className="w-3 h-3 text-sky-400" /> Simulados
                </div>
                <div className="text-base font-mono-tabular font-bold mt-1">{user.stats.examsCount}</div>
                <div className="text-[10.5px] text-[var(--text-tertiary)] font-mono-tabular">
                  {user.stats.recentExamsCount ?? 0} no período
                </div>
              </div>
              <div className="rounded-xl bg-[var(--surface-2)]/55 border border-[var(--border-hairline)]/80 p-3">
                <div className="flex items-center gap-1.5 text-[11px] text-[var(--text-tertiary)]">
                  <CheckCircle2 className="w-3 h-3 text-violet-400" /> Questões / Erros
                </div>
                <div className="text-base font-mono-tabular font-bold mt-1">
                  {user.stats.questionsTotal ?? 0}
                </div>
                <div className="text-[10.5px] text-[var(--text-tertiary)] font-mono-tabular">
                  {user.stats.errorsCount ?? 0} erros · {user.stats.flashcardsCount ?? 0} flashcards
                </div>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px] text-[var(--text-tertiary)] px-1">
              <div>
                Tarefas: <span className="font-mono-tabular text-[var(--text-primary)] font-semibold">{user.stats.completedTasksCount ?? 0}/{user.stats.tasksCount}</span>
              </div>
              <div>
                Revisões: <span className="font-mono-tabular text-[var(--text-primary)] font-semibold">{user.stats.reviewsCount ?? 0}</span>
              </div>
              <div className="truncate">
                Dispositivo: <span className="text-[var(--text-secondary)]">{user.last_device || '—'}</span>
              </div>
            </div>
          </div>

          {/* Non-admin revealed secret */}
          {revealedSecret !== undefined && user.role !== 'admin' && (
            <div className="rounded-2xl bg-[var(--surface-2)] border border-[var(--accent)]/40 px-4 py-2.5 flex items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <KeyRound className="w-4 h-4 text-[var(--accent)] shrink-0" />
                <span className="text-[var(--text-tertiary)]">Senha atual:</span>
                <code className="px-2 py-0.5 rounded bg-[var(--surface-1)] border border-[var(--border-hairline)] font-mono font-semibold text-[var(--text-primary)] truncate">
                  {revealedSecret}
                </code>
              </div>
              <button
                type="button"
                onClick={() => onCopySecret(user.id, revealedSecret)}
                className="px-3 py-1 rounded-full bg-[var(--surface-1)] border border-[var(--border-hairline)] hover:border-[var(--accent)] text-[11px] font-medium inline-flex items-center gap-1 shrink-0"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-[var(--semantic-success)]" /> : <Copy className="w-3.5 h-3.5" />}
                {copied ? 'Copiada' : 'Copiar'}
              </button>
            </div>
          )}

          {user.role === 'admin' && (
            <div className="text-[11px] text-[var(--text-tertiary)] flex items-center gap-1.5 rounded-xl bg-[var(--surface-2)]/50 px-3 py-2">
              <ShieldCheck className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
              <span>A senha de administrador usa hash criptográfico irreversível e nunca fica exposta em texto.</span>
            </div>
          )}

          {/* Action Bar */}
          <div className="pt-3 border-t border-[var(--border-hairline)] flex flex-wrap items-center gap-2">
            {!isSelf && !isDisabled && (
              <button
                type="button"
                disabled={ghostLoading}
                onClick={() => onGhostEnter(user)}
                className="px-3.5 py-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                <Ghost className="w-3.5 h-3.5" />
                {ghostLoading ? 'Entrando...' : 'Entrar (modo fantasma)'}
              </button>
            )}

            <button
              type="button"
              onClick={() => onOpenEdit(user)}
              className="px-3 py-2 rounded-full bg-[var(--surface-2)] border border-[var(--border-hairline)] hover:border-[var(--accent)] text-xs font-medium inline-flex items-center gap-1.5"
            >
              <Pencil className="w-3.5 h-3.5" /> Editar
            </button>

            <button
              type="button"
              onClick={() => onOpenPassword(user)}
              className="px-3 py-2 rounded-full bg-[var(--surface-2)] border border-[var(--border-hairline)] hover:border-[var(--accent)] text-xs font-medium inline-flex items-center gap-1.5"
            >
              <KeyRound className="w-3.5 h-3.5" /> Redefinir senha
            </button>

            {user.role !== 'admin' && (
              <button
                type="button"
                disabled={revealing}
                onClick={() => onToggleReveal(user)}
                className="px-3 py-2 rounded-full bg-[var(--surface-2)] border border-[var(--border-hairline)] hover:border-[var(--accent)] text-xs font-medium inline-flex items-center gap-1.5"
              >
                {revealedSecret !== undefined ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5 text-[var(--accent)]" />}
                {revealedSecret !== undefined ? 'Ocultar senha' : 'Ver senha'}
              </button>
            )}

            <button
              type="button"
              onClick={() => onOpenSessions(user.id)}
              className="px-3 py-2 rounded-full bg-[var(--surface-2)] border border-[var(--border-hairline)] hover:border-[var(--accent)] text-xs font-medium inline-flex items-center gap-1.5"
            >
              <Laptop className="w-3.5 h-3.5" /> Sessões ({user.sessions.length})
            </button>

            <button
              type="button"
              onClick={() => downloadUserSnapshotJson(user, period)}
              className="px-3 py-2 rounded-full bg-[var(--surface-2)] border border-[var(--border-hairline)] hover:border-[var(--accent)] text-xs font-medium inline-flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" /> JSON
            </button>

            <div className="ml-auto flex items-center gap-1.5">
              {!isSelf && (
                isDisabled ? (
                  <button
                    type="button"
                    onClick={() => onReactivate(user)}
                    className="px-3 py-2 rounded-full bg-[var(--semantic-success)]/15 border border-[var(--semantic-success)]/35 text-[var(--semantic-success)] text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    <RotateCcw className="w-3.5 h-3.5" /> Reativar
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => onDeactivate(user)}
                    className="px-3 py-2 rounded-full bg-amber-500/12 border border-amber-500/35 text-amber-400 text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    <UserX className="w-3.5 h-3.5" /> Desativar
                  </button>
                )
              )}
              <button
                type="button"
                disabled={isSelf}
                onClick={() => onDelete(user)}
                title={isSelf ? 'Você não pode excluir o próprio perfil.' : 'Excluir permanentemente'}
                className="p-2 rounded-full bg-[var(--surface-2)] border border-[var(--semantic-error)]/35 text-[var(--semantic-error)] hover:bg-[var(--semantic-error)]/10 disabled:opacity-40"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </>
      )}
    </SpringModal>
  );
}
