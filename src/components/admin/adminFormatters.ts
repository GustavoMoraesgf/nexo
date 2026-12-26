import { BookOpen, FileText, GraduationCap, MessageSquare } from 'lucide-react';
import type { AdminRecentActivityItem, AdminStatsPeriod, AdminUserRecord } from '../../shared/types';

export function formatDateTimeBR(ts: number | null | undefined): string {
  if (!ts) return 'Nunca';
  try {
    return new Intl.DateTimeFormat('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(ts));
  } catch {
    return '—';
  }
}

export function formatDateShortBR(ts: number | null | undefined): string {
  if (!ts) return 'Nunca';
  try {
    return new Intl.DateTimeFormat('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      year: '2-digit',
    }).format(new Date(ts));
  } catch {
    return '—';
  }
}

export function formatIsoDayShort(iso: string | null | undefined): string {
  if (!iso) return '—';
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return iso;
  return `${m[3]}/${m[2]}`;
}

export function formatRelativeTimeBR(ts: number | null | undefined): string {
  if (!ts) return 'Nunca';
  const diffSec = Math.floor((Date.now() - ts) / 1000);
  if (diffSec < 45) return 'agora';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `há ${diffMin}min`;
  const diffH = Math.floor(diffMin / 60);
  if (diffH < 24) return `há ${diffH}h`;
  const diffD = Math.floor(diffH / 24);
  if (diffD === 1) return 'ontem';
  if (diffD < 30) return `há ${diffD}d`;
  const diffM = Math.floor(diffD / 30);
  if (diffM < 12) return `há ${diffM}m`;
  return formatDateShortBR(ts);
}

export function formatSiteDuration(sec?: number | null): string {
  const safe = Math.max(0, Math.floor(Number(sec ?? 0)));
  if (safe === 0) return '0min';
  if (safe < 60) return `${safe}s`;
  const totalMin = Math.floor(safe / 60);
  if (totalMin < 60) return `${totalMin}min`;
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return m > 0 ? `${h}h ${String(m).padStart(2, '0')}min` : `${h}h`;
}

export function getPeriodLabel(period: AdminStatsPeriod): string {
  if (period === '7d') return 'Últimos 7 dias';
  if (period === '30d') return 'Últimos 30 dias';
  return 'Todo período';
}

export function getPeriodShortLabel(period: AdminStatsPeriod): string {
  if (period === '7d') return '7d';
  if (period === '30d') return '30d';
  return 'Total';
}

export function getActivityKindMeta(kind: AdminRecentActivityItem['kind']) {
  switch (kind) {
    case 'essay':
      return { label: 'Redação', icon: FileText, colorClass: 'text-amber-400 bg-amber-500/12 border-amber-500/25' };
    case 'exam':
      return { label: 'Simulado', icon: GraduationCap, colorClass: 'text-sky-400 bg-sky-500/12 border-sky-500/25' };
    case 'session':
      return { label: 'Estudo', icon: BookOpen, colorClass: 'text-emerald-400 bg-emerald-500/12 border-emerald-500/25' };
    case 'feedback':
    default:
      return { label: 'Feedback', icon: MessageSquare, colorClass: 'text-violet-400 bg-violet-500/12 border-violet-500/25' };
  }
}

export function getAuditActionLabel(action: string): string {
  const map: Record<string, string> = {
    user_created: 'Usuário criado',
    user_updated: 'Perfil editado',
    password_reset: 'Senha redefinida',
    user_deactivated: 'Conta desativada',
    user_reactivated: 'Conta reativada',
    user_self_reactivated: 'Autoreativação no login',
    user_bulk_deactivated: 'Desativação em lote',
    user_deleted: 'Perfil excluído',
    session_revoked: 'Sessão encerrada',
  };
  return map[action] || action;
}

export function getUserWorkspaceItemCount(u: AdminUserRecord): number {
  const s = u.stats;
  return (
    (s.sessionsCount || 0) +
    (s.examsCount || 0) +
    (s.essaysCount || 0) +
    (s.tasksCount || 0) +
    (s.questionsTotal || 0) +
    (s.flashcardsCount || 0) +
    (s.reviewsCount || 0)
  );
}

export function downloadUserSnapshotJson(u: AdminUserRecord, period: AdminStatsPeriod): void {
  const payload = {
    exported_at: new Date().toISOString(),
    period,
    profile: {
      id: u.id,
      display_name: u.display_name,
      username: u.username,
      role: u.role,
      bio: u.bio,
      db_key: u.db_key,
      created_at: u.created_at,
      last_login_at: u.last_login_at,
      last_seen_at: u.last_seen_at ?? null,
      last_ip: u.last_ip,
      last_device: u.last_device,
      disabled_at: u.disabled_at ?? null,
      disabled_reason: u.disabled_reason ?? null,
      inactive_days: u.inactive_days ?? null,
    },
    presence: {
      is_online: Boolean(u.is_online),
      total_access_count: u.access_count ?? 0,
      total_site_time_sec: u.total_site_time_sec ?? 0,
      period_open_count: u.period_open_count ?? u.access_count ?? 0,
      period_desktop_open_count: u.period_desktop_open_count ?? u.desktop_access_count ?? 0,
      period_mobile_open_count: u.period_mobile_open_count ?? u.mobile_access_count ?? 0,
      period_site_time_sec: u.period_site_time_sec ?? u.total_site_time_sec ?? 0,
      period_active_days: u.period_active_days ?? 0,
      daily_presence_14d: u.daily_presence ?? [],
    },
    stats: u.stats,
    active_sessions_count: u.sessions.length,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `nexo-perfil-${u.username}-${period}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
