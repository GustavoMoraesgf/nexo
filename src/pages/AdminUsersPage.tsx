import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BookOpen,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Eye,
  EyeOff,
  FileText,
  Ghost,
  GraduationCap,
  History,
  Hourglass,
  KeyRound,
  Laptop,
  LayoutGrid,
  LayoutList,
  LogOut,
  MessageSquare,
  Monitor,
  Pencil,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  Smartphone,
  Star,
  Trash2,
  Trophy,
  UserPlus,
  Users,
  UserX,
  X,
} from 'lucide-react';
import { api, ApiError } from '../lib/api';
import { CountdownPresetsManager } from '../components/CountdownPresetsManager';
import { RecapAdminPanel } from '../components/RecapAdminPanel';
import { LiquidSelect } from '../components/LiquidSelect';
import { SpringModal } from '../components/MotionPrimitives';
import { UserAvatar } from '../components/UserAvatar';
import { AdminUserDetailModal } from '../components/admin/AdminUserDetailModal';
import { AdminGhostsTab } from '../components/admin/AdminGhostsTab';
import { AdminFeedbacksTab } from '../components/admin/AdminFeedbacksTab';
import {
  formatDateTimeBR,
  formatRelativeTimeBR,
  formatSiteDuration,
  getActivityKindMeta,
  getAuditActionLabel,
  getPeriodLabel,
} from '../components/admin/adminFormatters';
import { AUTH_PROFILE_COLORS, normalizeUsername } from '../shared/backend/auth';
import { useAppStore } from '../stores/useAppStore';
import type {
  AdminAuditLogItem,
  AdminFeedbacksPayload,
  AdminOnlineUserItem,
  AdminRecentActivityItem,
  AdminStatsPeriod,
  AdminTopVisitorItem,
  AdminUserRecord,
  AdminUsersPayload,
  FeedbackCommentRecord,
  FeedbackStatus,
  UserFeedbackRecord,
  UserRole,
} from '../shared/types';

const RecapStoriesModal = React.lazy(() =>
  import('../components/RecapStoriesModal').then((m) => ({ default: m.RecapStoriesModal }))
);

type AdminTabKey = 'overview' | 'users' | 'ghosts' | 'feedbacks' | 'countdowns' | 'recap';
type UsersStatusFilter = 'ativos' | 'online' | 'inativos30' | 'desativados' | 'admins' | 'todos';
type UsersSortKey = 'last_seen' | 'site_time' | 'opens' | 'study_hours' | 'essays' | 'exams' | 'name';
type VisitorSortMode = 'time' | 'opens';

function resolveInitialTab(route: string): AdminTabKey {
  if (route.includes('tab=feedbacks')) return 'feedbacks';
  if (route.includes('tab=countdowns')) return 'countdowns';
  if (route.includes('tab=ghosts')) return 'ghosts';
  if (route.includes('tab=recap')) return 'recap';
  if (route.includes('tab=users')) return 'users';
  return 'overview';
}

export function AdminUsersPage() {
  const {
    currentUser,
    logout,
    refreshAuth,
    impersonateUser,
    navigate,
    pushToast,
    route,
    feedbacksVersion,
    markFeedbackNotificationsRead,
    refreshFeedbackNotifications,
  } = useAppStore();

  const [activeTab, setActiveTab] = useState<AdminTabKey>(() => resolveInitialTab(route));
  const [previewRecapMonth, setPreviewRecapMonth] = useState<string | null>(null);
  const [statsPeriod, setStatsPeriod] = useState<AdminStatsPeriod>('30d');

  useEffect(() => {
    if (route.includes('tab=feedbacks')) setActiveTab('feedbacks');
    else if (route.includes('tab=countdowns')) setActiveTab('countdowns');
    else if (route.includes('tab=ghosts')) setActiveTab('ghosts');
    else if (route.includes('tab=recap')) setActiveTab('recap');
    else if (route.includes('tab=users')) setActiveTab('users');
    else if (route.includes('tab=overview')) setActiveTab('overview');
  }, [route]);

  const focusedFeedbackId = useMemo(() => {
    const query = route.split('?')[1] || '';
    const raw = Number(new URLSearchParams(query).get('feedback') || 0);
    return Number.isInteger(raw) && raw > 0 ? raw : null;
  }, [route]);

  // Core admin data
  const [users, setUsers] = useState<AdminUserRecord[]>([]);
  const [onlineNow, setOnlineNow] = useState<AdminOnlineUserItem[]>([]);
  const [topVisitors, setTopVisitors] = useState<AdminTopVisitorItem[]>([]);
  const [recentActivity, setRecentActivity] = useState<AdminRecentActivityItem[]>([]);
  const [auditLogs, setAuditLogs] = useState<AdminAuditLogItem[]>([]);
  const [summary, setSummary] = useState<AdminUsersPayload['summary']>();
  const [loading, setLoading] = useState(true);

  // Overview state
  const [visitorSort, setVisitorSort] = useState<VisitorSortMode>('time');
  const [showAllVisitors, setShowAllVisitors] = useState(false);
  const [activityFilter, setActivityFilter] = useState<'all' | AdminRecentActivityItem['kind']>('all');
  const [showAuditLogs, setShowAuditLogs] = useState(false);

  // Users tab state
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<UsersStatusFilter>('ativos');
  const [usersSort, setUsersSort] = useState<UsersSortKey>('last_seen');
  const [usersViewMode, setUsersViewMode] = useState<'table' | 'cards'>('table');

  // Ghosts tab state
  const [ghostSelectedIds, setGhostSelectedIds] = useState<number[]>([]);
  const [deactivateTarget, setDeactivateTarget] = useState<AdminUserRecord | null>(null);
  const [bulkDeactivateIds, setBulkDeactivateIds] = useState<number[] | null>(null);
  const [deactivateReason, setDeactivateReason] = useState('Inatividade');
  const [deactivating, setDeactivating] = useState(false);
  const [reactivatingId, setReactivatingId] = useState<number | null>(null);

  // Admin feedbacks state
  const [feedbacks, setFeedbacks] = useState<UserFeedbackRecord[]>([]);
  const [feedbackSummary, setFeedbackSummary] = useState<AdminFeedbacksPayload['summary']>({
    total: 0,
    newCount: 0,
    inAnalysisCount: 0,
    plannedCount: 0,
    implementedCount: 0,
    archivedCount: 0,
    unreadNotificationsCount: 0,
  });
  const [loadingFeedbacks, setLoadingFeedbacks] = useState(false);
  const [replyDrafts, setReplyDrafts] = useState<Record<number, string>>({});
  const [savingFeedbackId, setSavingFeedbackId] = useState<number | null>(null);
  const [deletingCommentId, setDeletingCommentId] = useState<number | null>(null);
  const [deleteFeedbackTarget, setDeleteFeedbackTarget] = useState<UserFeedbackRecord | null>(null);
  const [deletingFeedback, setDeletingFeedback] = useState(false);
  const feedbackCardRefs = useRef<Record<number, HTMLDivElement | null>>({});

  // Detail modal & revealed secrets
  const [detailUserId, setDetailUserId] = useState<number | null>(null);
  const [revealedSecrets, setRevealedSecrets] = useState<Record<number, string>>({});
  const [revealingId, setRevealingId] = useState<number | null>(null);
  const [copiedId, setCopiedId] = useState<number | null>(null);
  const [ghostLoadingId, setGhostLoadingId] = useState<number | null>(null);

  // Create modal
  const [createOpen, setCreateOpen] = useState(false);
  const [createName, setCreateName] = useState('');
  const [createUsername, setCreateUsername] = useState('');
  const [createUsernameEdited, setCreateUsernameEdited] = useState(false);
  const [createPassword, setCreatePassword] = useState('');
  const [createRole, setCreateRole] = useState<UserRole>('user');
  const [createBio, setCreateBio] = useState('');
  const [createColor, setCreateColor] = useState<string>(AUTH_PROFILE_COLORS[2]);
  const [savingCreate, setSavingCreate] = useState(false);

  // Edit modal
  const [editTarget, setEditTarget] = useState<AdminUserRecord | null>(null);
  const [editName, setEditName] = useState('');
  const [editUsername, setEditUsername] = useState('');
  const [editRole, setEditRole] = useState<UserRole>('user');
  const [editBio, setEditBio] = useState('');
  const [editColor, setEditColor] = useState<string>(AUTH_PROFILE_COLORS[0]);
  const [savingEdit, setSavingEdit] = useState(false);

  // Reset password modal
  const [passwordTarget, setPasswordTarget] = useState<AdminUserRecord | null>(null);
  const [resetPasswordValue, setResetPasswordValue] = useState('');
  const [showResetPassword, setShowResetPassword] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);

  // Delete modal
  const [deleteTarget, setDeleteTarget] = useState<AdminUserRecord | null>(null);
  const [deletingUser, setDeletingUser] = useState(false);

  // Sessions detail modal
  const [sessionsTargetUserId, setSessionsTargetUserId] = useState<number | null>(null);

  const loadUsers = useCallback(
    async (silent = false, periodOverride?: AdminStatsPeriod) => {
      const targetPeriod = periodOverride ?? statsPeriod;
      if (!silent) setLoading(true);
      try {
        const res = await api.get<AdminUsersPayload>(`/admin/users?period=${targetPeriod}`);
        setUsers(res.users || []);
        setOnlineNow(res.onlineNow || []);
        setTopVisitors(res.topVisitors || []);
        setRecentActivity(res.recentActivity || []);
        setAuditLogs(res.auditLogs || []);
        setSummary(res.summary);
      } catch (err) {
        if (!silent) {
          pushToast({
            message: err instanceof ApiError ? err.message : 'Erro ao carregar dados administrativos.',
            tone: 'error',
          });
        }
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [pushToast, statsPeriod]
  );

  const loadFeedbacks = useCallback(
    async (silent = false) => {
      if (!silent) setLoadingFeedbacks(true);
      try {
        const res = await api.get<AdminFeedbacksPayload>('/admin/feedbacks');
        setFeedbacks(res.feedbacks || []);
        if (res.summary) setFeedbackSummary(res.summary);
      } catch (err) {
        if (!silent) {
          pushToast({
            message: err instanceof ApiError ? err.message : 'Erro ao carregar feedbacks dos usuários.',
            tone: 'error',
          });
        }
      } finally {
        if (!silent) setLoadingFeedbacks(false);
      }
    },
    [pushToast]
  );

  useEffect(() => {
    if (currentUser?.role !== 'admin') return;
    void loadUsers(false, statsPeriod);
  }, [currentUser?.role, statsPeriod, loadUsers]);

  useEffect(() => {
    if (currentUser?.role !== 'admin') return;
    void loadFeedbacks();
  }, [currentUser?.role, loadFeedbacks]);

  useEffect(() => {
    if (currentUser?.role !== 'admin' || feedbacksVersion === 0) return;
    void loadFeedbacks(true);
  }, [currentUser?.role, feedbacksVersion, loadFeedbacks]);

  useEffect(() => {
    if (activeTab !== 'feedbacks' || !focusedFeedbackId || loadingFeedbacks) return;
    const el = feedbackCardRefs.current[focusedFeedbackId];
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [activeTab, focusedFeedbackId, loadingFeedbacks, feedbacks.length]);

  useEffect(() => {
    if (currentUser?.role !== 'admin' || (activeTab !== 'overview' && activeTab !== 'users')) return;
    const id = window.setInterval(() => {
      if (typeof document === 'undefined' || !document.hidden) {
        void loadUsers(true);
      }
    }, 20_000);
    return () => window.clearInterval(id);
  }, [currentUser?.role, activeTab, loadUsers]);

  const computedSummary = useMemo(() => {
    if (summary) return summary;
    const active = users.filter((u) => !u.disabled_at);
    const disabled = users.filter((u) => Boolean(u.disabled_at));
    const inactive30 = active.filter((u) => u.role !== 'admin' && (u.inactive_days ?? 9999) >= 30);
    return {
      activeUsersCount: active.length,
      disabledUsersCount: disabled.length,
      inactive30dCount: inactive30.length,
      onlineCount: onlineNow.length,
      periodSiteTimeSec: active.reduce((acc, u) => acc + (u.period_site_time_sec ?? u.total_site_time_sec ?? 0), 0),
      periodOpenCount: active.reduce((acc, u) => acc + (u.period_open_count ?? u.access_count ?? 0), 0),
      totalStudyHours: Number(active.reduce((acc, u) => acc + (u.stats.studyHours || 0), 0).toFixed(1)),
      recentStudyHours: Number(active.reduce((acc, u) => acc + (u.stats.recentStudyHours || 0), 0).toFixed(1)),
      recentEssaysCount: active.reduce((acc, u) => acc + (u.stats.recentEssaysCount || 0), 0),
      recentExamsCount: active.reduce((acc, u) => acc + (u.stats.recentExamsCount || 0), 0),
      recentQuestionsCount: active.reduce((acc, u) => acc + (u.stats.recentQuestionsCount || 0), 0),
    };
  }, [summary, users, onlineNow.length]);

  const sortedTopVisitors = useMemo(() => {
    const list = [...topVisitors];
    list.sort((a, b) => {
      if (visitorSort === 'opens') {
        const oa = a.open_count ?? a.access_count ?? 0;
        const ob = b.open_count ?? b.access_count ?? 0;
        if (ob !== oa) return ob - oa;
        return (b.total_site_time_sec ?? 0) - (a.total_site_time_sec ?? 0);
      }
      const ta = a.total_site_time_sec ?? 0;
      const tb = b.total_site_time_sec ?? 0;
      if (tb !== ta) return tb - ta;
      return (b.open_count ?? b.access_count ?? 0) - (a.open_count ?? a.access_count ?? 0);
    });
    return list;
  }, [topVisitors, visitorSort]);

  const maxVisitorMetric = useMemo(() => {
    let max = 1;
    for (const v of sortedTopVisitors) {
      const val =
        visitorSort === 'opens'
          ? v.open_count ?? v.access_count ?? 0
          : v.total_site_time_sec ?? 0;
      if (val > max) max = val;
    }
    return max;
  }, [sortedTopVisitors, visitorSort]);

  const filteredActivity = useMemo(() => {
    if (activityFilter === 'all') return recentActivity;
    return recentActivity.filter((item) => item.kind === activityFilter);
  }, [recentActivity, activityFilter]);

  const statusCounts = useMemo(() => {
    const ativos = users.filter((u) => !u.disabled_at).length;
    const online = users.filter((u) => !u.disabled_at && u.is_online).length;
    const inativos30 = users.filter(
      (u) => !u.disabled_at && u.role !== 'admin' && (u.inactive_days ?? (!u.last_seen_at && !u.last_login_at ? 9999 : 0)) >= 30
    ).length;
    const desativados = users.filter((u) => Boolean(u.disabled_at)).length;
    const admins = users.filter((u) => u.role === 'admin' && !u.disabled_at).length;
    return { ativos, online, inativos30, desativados, admins, todos: users.length };
  }, [users]);

  const filteredAndSortedUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    const filtered = users.filter((u) => {
      if (statusFilter === 'ativos' && u.disabled_at) return false;
      if (statusFilter === 'online' && (!u.is_online || u.disabled_at)) return false;
      if (statusFilter === 'inativos30') {
        const never = !u.last_seen_at && !u.last_login_at;
        if (u.disabled_at || u.role === 'admin' || (u.inactive_days ?? (never ? 9999 : 0)) < 30) return false;
      }
      if (statusFilter === 'desativados' && !u.disabled_at) return false;
      if (statusFilter === 'admins' && (u.role !== 'admin' || u.disabled_at)) return false;

      if (!q) return true;
      const haystack = `${u.display_name} ${u.username} ${u.bio || ''} ${u.last_ip || ''} ${u.last_device || ''}`.toLowerCase();
      return haystack.includes(q);
    });

    return [...filtered].sort((a, b) => {
      switch (usersSort) {
        case 'site_time':
          return (b.period_site_time_sec ?? b.total_site_time_sec ?? 0) - (a.period_site_time_sec ?? a.total_site_time_sec ?? 0);
        case 'opens':
          return (b.period_open_count ?? b.access_count ?? 0) - (a.period_open_count ?? a.access_count ?? 0);
        case 'study_hours':
          return (b.stats.studyHours || 0) - (a.stats.studyHours || 0);
        case 'essays':
          return (b.stats.essaysCount || 0) - (a.stats.essaysCount || 0);
        case 'exams':
          return (b.stats.examsCount || 0) - (a.stats.examsCount || 0);
        case 'name':
          return a.display_name.localeCompare(b.display_name, 'pt-BR');
        case 'last_seen':
        default:
          return (b.last_seen_at || b.last_login_at || 0) - (a.last_seen_at || a.last_login_at || 0);
      }
    });
  }, [users, search, statusFilter, usersSort]);

  const detailUser = useMemo(
    () => (detailUserId ? users.find((u) => u.id === detailUserId) ?? null : null),
    [detailUserId, users]
  );

  const sessionsModalUser = useMemo(
    () => (sessionsTargetUserId ? users.find((u) => u.id === sessionsTargetUserId) ?? null : null),
    [sessionsTargetUserId, users]
  );

  // Action handlers
  const handleToggleReveal = async (user: AdminUserRecord) => {
    if (revealedSecrets[user.id] !== undefined) {
      setRevealedSecrets((prev) => {
        const next = { ...prev };
        delete next[user.id];
        return next;
      });
      return;
    }
    setRevealingId(user.id);
    try {
      const res = await api.get<{ id: number; username: string; password: string }>(`/admin/users/${user.id}/secret`);
      setRevealedSecrets((prev) => ({ ...prev, [user.id]: res.password }));
    } catch (err) {
      pushToast({
        message: err instanceof ApiError ? err.message : 'Não foi possível revelar a senha deste usuário.',
        tone: 'warning',
      });
    } finally {
      setRevealingId(null);
    }
  };

  const handleCopySecret = async (userId: number, secret: string) => {
    try {
      await navigator.clipboard.writeText(secret);
      setCopiedId(userId);
      setTimeout(() => setCopiedId((prev) => (prev === userId ? null : prev)), 2000);
    } catch {
      pushToast({ message: 'Não foi possível copiar para a área de transferência.', tone: 'warning' });
    }
  };

  const handleGhostEnter = async (user: AdminUserRecord) => {
    setGhostLoadingId(user.id);
    try {
      await impersonateUser(user.id);
      navigate('/');
      pushToast({ message: `Visualizando ${user.display_name} em modo fantasma.`, tone: 'info' });
    } catch (err) {
      pushToast({
        message: err instanceof ApiError ? err.message : 'Não foi possível entrar neste perfil.',
        tone: 'error',
      });
    } finally {
      setGhostLoadingId(null);
    }
  };

  const handleConfirmDeactivate = async () => {
    setDeactivating(true);
    try {
      if (deactivateTarget) {
        await api.post(`/admin/users/${deactivateTarget.id}/deactivate`, {
          reason: deactivateReason.trim() || 'Inatividade',
        });
        pushToast({
          message: `Conta @${deactivateTarget.username} desativada. Dados preservados para reativação.`,
          tone: 'info',
        });
        setDeactivateTarget(null);
        setDetailUserId((prev) => (prev === deactivateTarget.id ? null : prev));
      } else if (bulkDeactivateIds && bulkDeactivateIds.length > 0) {
        const res = await api.post<{ ok: boolean; deactivatedCount?: number }>(
          '/admin/users/bulk-deactivate',
          {
            userIds: bulkDeactivateIds,
            reason: deactivateReason.trim() || 'Inatividade (lote)',
          }
        );
        pushToast({
          message: `${res.deactivatedCount ?? bulkDeactivateIds.length} conta(s) desativada(s) com segurança.`,
          tone: 'info',
        });
        setBulkDeactivateIds(null);
        setGhostSelectedIds([]);
      }
      await loadUsers(true);
      await refreshAuth();
    } catch (err) {
      pushToast({
        message: err instanceof ApiError ? err.message : 'Erro ao desativar conta(s).',
        tone: 'error',
      });
    } finally {
      setDeactivating(false);
    }
  };

  const handleReactivateUser = async (user: AdminUserRecord) => {
    setReactivatingId(user.id);
    try {
      await api.post(`/admin/users/${user.id}/reactivate`);
      pushToast({ message: `Conta @${user.username} reativada!`, tone: 'success' });
      await loadUsers(true);
      await refreshAuth();
    } catch (err) {
      pushToast({
        message: err instanceof ApiError ? err.message : 'Erro ao reativar conta.',
        tone: 'error',
      });
    } finally {
      setReactivatingId(null);
    }
  };

  const openCreateModal = () => {
    setCreateName('');
    setCreateUsername('');
    setCreateUsernameEdited(false);
    setCreatePassword('');
    setCreateRole('user');
    setCreateBio('');
    setCreateColor(AUTH_PROFILE_COLORS[2]);
    setCreateOpen(true);
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (createName.trim().length < 2 || createPassword.length < 4) {
      pushToast({ message: 'Preencha nome (mín. 2) e senha (mín. 4 caracteres).', tone: 'warning' });
      return;
    }
    setSavingCreate(true);
    try {
      await api.post('/admin/users', {
        displayName: createName.trim(),
        username: normalizeUsername(createUsername || createName) || undefined,
        password: createPassword,
        role: createRole,
        avatarColor: createColor,
        bio: createBio.trim() || null,
      });
      setCreateOpen(false);
      pushToast({ message: 'Usuário adicionado com ambiente isolado!', tone: 'success' });
      await loadUsers();
      await refreshAuth();
    } catch (err) {
      pushToast({
        message: err instanceof ApiError ? err.message : 'Erro ao criar usuário.',
        tone: 'error',
      });
    } finally {
      setSavingCreate(false);
    }
  };

  const openEditModal = (u: AdminUserRecord) => {
    setEditTarget(u);
    setEditName(u.display_name);
    setEditUsername(u.username);
    setEditRole(u.role);
    setEditBio(u.bio || '');
    setEditColor(u.avatar_color || AUTH_PROFILE_COLORS[0]);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTarget) return;
    setSavingEdit(true);
    try {
      await api.patch(`/admin/users/${editTarget.id}`, {
        displayName: editName.trim(),
        username: normalizeUsername(editUsername),
        role: editRole,
        avatarColor: editColor,
        bio: editBio.trim() || null,
      });
      setEditTarget(null);
      pushToast({ message: 'Perfil atualizado.', tone: 'success' });
      await loadUsers();
      await refreshAuth();
    } catch (err) {
      pushToast({
        message: err instanceof ApiError ? err.message : 'Erro ao atualizar perfil.',
        tone: 'error',
      });
    } finally {
      setSavingEdit(false);
    }
  };

  const openPasswordModal = (u: AdminUserRecord) => {
    setPasswordTarget(u);
    setResetPasswordValue('');
    setShowResetPassword(false);
  };

  const handleSaveResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!passwordTarget) return;
    if (resetPasswordValue.length < 4) {
      pushToast({ message: 'A senha deve ter pelo menos 4 caracteres.', tone: 'warning' });
      return;
    }
    setSavingPassword(true);
    try {
      await api.patch(`/admin/users/${passwordTarget.id}/password`, { password: resetPasswordValue });
      const targetId = passwordTarget.id;
      const isNonAdmin = passwordTarget.role !== 'admin';
      setPasswordTarget(null);
      if (isNonAdmin) {
        setRevealedSecrets((prev) => ({ ...prev, [targetId]: resetPasswordValue }));
      } else {
        setRevealedSecrets((prev) => {
          const next = { ...prev };
          delete next[targetId];
          return next;
        });
      }
      pushToast({ message: 'Senha redefinida com sucesso.', tone: 'success' });
      await loadUsers();
    } catch (err) {
      pushToast({
        message: err instanceof ApiError ? err.message : 'Erro ao redefinir senha.',
        tone: 'error',
      });
    } finally {
      setSavingPassword(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeletingUser(true);
    try {
      await api.del(`/admin/users/${deleteTarget.id}`);
      if (detailUserId === deleteTarget.id) setDetailUserId(null);
      setDeleteTarget(null);
      pushToast({ message: 'Usuário removido e sessões encerradas.', tone: 'info' });
      await loadUsers();
      await refreshAuth();
    } catch (err) {
      pushToast({
        message: err instanceof ApiError ? err.message : 'Erro ao remover usuário.',
        tone: 'error',
      });
    } finally {
      setDeletingUser(false);
    }
  };

  const handleUpdateFeedbackStatus = async (feedbackId: number, status: FeedbackStatus) => {
    setSavingFeedbackId(feedbackId);
    try {
      await api.patch<{ feedback: UserFeedbackRecord | null }>(`/admin/feedbacks/${feedbackId}`, { status });
      void markFeedbackNotificationsRead({ feedbackId, scope: 'admin' });
      void refreshFeedbackNotifications();
      pushToast({ message: 'Status atualizado e usuário notificado.', tone: 'success' });
      await loadFeedbacks(true);
    } catch (err) {
      pushToast({
        message: err instanceof ApiError ? err.message : 'Erro ao atualizar feedback.',
        tone: 'error',
      });
    } finally {
      setSavingFeedbackId(null);
    }
  };

  const handleAddFeedbackComment = async (feedbackId: number) => {
    const draft = (replyDrafts[feedbackId] || '').trim();
    if (!draft) return;
    setSavingFeedbackId(feedbackId);
    try {
      const res = await api.post<{ comment: FeedbackCommentRecord | null; feedback: UserFeedbackRecord | null }>(
        `/admin/feedbacks/${feedbackId}/comments`,
        { body: draft }
      );
      setReplyDrafts((prev) => ({ ...prev, [feedbackId]: '' }));
      if (res.feedback) {
        setFeedbacks((prev) => prev.map((item) => (item.id === feedbackId ? res.feedback! : item)));
      }
      void markFeedbackNotificationsRead({ feedbackId, scope: 'admin' });
      void refreshFeedbackNotifications();
      pushToast({ message: 'Comentário enviado e usuário notificado.', tone: 'success' });
      await loadFeedbacks(true);
    } catch (err) {
      pushToast({
        message: err instanceof ApiError ? err.message : 'Erro ao enviar comentário.',
        tone: 'error',
      });
    } finally {
      setSavingFeedbackId(null);
    }
  };

  const handleDeleteFeedbackComment = async (feedbackId: number, commentId: number) => {
    setDeletingCommentId(commentId);
    try {
      await api.del<{ ok: boolean; feedback: UserFeedbackRecord | null }>(
        `/admin/feedbacks/${feedbackId}/comments/${commentId}`
      );
      pushToast({ message: 'Comentário removido.', tone: 'info' });
      await loadFeedbacks(true);
    } catch (err) {
      pushToast({
        message: err instanceof ApiError ? err.message : 'Erro ao remover comentário.',
        tone: 'error',
      });
    } finally {
      setDeletingCommentId(null);
    }
  };

  const handleConfirmDeleteFeedback = async () => {
    if (!deleteFeedbackTarget) return;
    setDeletingFeedback(true);
    try {
      await api.del(`/admin/feedbacks/${deleteFeedbackTarget.id}`);
      setDeleteFeedbackTarget(null);
      void refreshFeedbackNotifications();
      pushToast({ message: 'Feedback removido.', tone: 'info' });
      await loadFeedbacks(true);
    } catch (err) {
      pushToast({
        message: err instanceof ApiError ? err.message : 'Erro ao remover feedback.',
        tone: 'error',
      });
    } finally {
      setDeletingFeedback(false);
    }
  };

  const handleRevokeSession = async (sessionId: number) => {
    try {
      const res = await api.del<{ ok: boolean; revokedCurrent?: boolean }>(`/admin/sessions/${sessionId}`);
      if (res.revokedCurrent) {
        await logout();
        return;
      }
      pushToast({ message: 'Dispositivo desconectado com sucesso.', tone: 'success' });
      await loadUsers();
    } catch (err) {
      pushToast({
        message: err instanceof ApiError ? err.message : 'Erro ao desconectar dispositivo.',
        tone: 'error',
      });
    }
  };

  if (currentUser?.role !== 'admin') {
    return (
      <div className="rounded-[22px] liquid-glass p-8 text-center space-y-4">
        <ShieldCheck className="w-10 h-10 text-[var(--semantic-error)] mx-auto" />
        <h1 className="text-lg font-display font-bold">Acesso restrito ao administrador</h1>
        <p className="text-xs text-[var(--text-secondary)]">
          Somente o perfil administrador pode visualizar usuários, estatísticas e dispositivos conectados.
        </p>
        <button
          type="button"
          onClick={() => navigate('/')}
          className="px-4 py-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold"
        >
          Voltar ao Início
        </button>
      </div>
    );
  }

  const periodOptions: Array<{ key: AdminStatsPeriod; label: string }> = [
    { key: '7d', label: '7 dias' },
    { key: '30d', label: '30 dias' },
    { key: 'all', label: 'Todo período' },
  ];

  const isDeactivateModalOpen = Boolean(deactivateTarget) || Boolean(bulkDeactivateIds && bulkDeactivateIds.length > 0);

  return (
    <div className="space-y-5">
      {/* Compact Header + Global Period Switcher */}
      <div className="rounded-[22px] liquid-glass p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 border border-[var(--border-hairline)]">
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-[var(--accent)] shrink-0" />
            <h1 className="text-xl font-display font-bold truncate">Central de Administração</h1>
          </div>
          <p className="text-xs text-[var(--text-secondary)]">
            Presença real, produção de estudos, limpeza de contas inativas e feedbacks em um só lugar.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Global period segmented control */}
          <div className="inline-flex items-center p-1 rounded-full bg-[var(--surface-2)]/80 border border-[var(--border-hairline)]">
            {periodOptions.map((opt) => (
              <button
                key={opt.key}
                type="button"
                onClick={() => setStatsPeriod(opt.key)}
                className={`px-3 py-1 rounded-full text-[11.5px] font-semibold transition-colors whitespace-nowrap ${
                  statsPeriod === opt.key
                    ? 'bg-[var(--accent)] text-[var(--accent-fg)] shadow-sm'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => navigate('/ranking')}
            className="px-3 py-2 rounded-full bg-[var(--surface-2)] border border-[var(--border-hairline)] hover:border-[var(--accent)] text-xs font-semibold inline-flex items-center gap-1.5"
          >
            <Trophy className="w-3.5 h-3.5 text-[var(--accent)]" />
            <span className="hidden sm:inline">Ranking</span>
          </button>

          <button
            type="button"
            onClick={() => {
              void loadUsers();
              void loadFeedbacks();
            }}
            disabled={loading || loadingFeedbacks}
            title="Atualizar dados"
            className="p-2 rounded-full bg-[var(--surface-2)] border border-[var(--border-hairline)] hover:border-[var(--accent)] disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading || loadingFeedbacks ? 'animate-spin' : ''}`} />
          </button>

          <button
            type="button"
            onClick={openCreateModal}
            className="px-3.5 py-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold inline-flex items-center gap-1.5 shadow whitespace-nowrap"
          >
            <UserPlus className="w-3.5 h-3.5" /> Novo usuário
          </button>
        </div>
      </div>

      {/* Navigation Tabs */}
      <div className="flex flex-wrap items-center gap-1.5">
        {[
          {
            key: 'overview' as AdminTabKey,
            label: 'Visão Geral',
            icon: Activity,
          },
          {
            key: 'users' as AdminTabKey,
            label: 'Perfis',
            icon: Users,
            badge: String(statusCounts.ativos),
          },
          {
            key: 'ghosts' as AdminTabKey,
            label: 'Fantasmas & Inativos',
            icon: UserX,
            badge: computedSummary.inactive30dCount > 0 ? String(computedSummary.inactive30dCount) : undefined,
            badgeTone: 'warn' as const,
          },
          {
            key: 'feedbacks' as AdminTabKey,
            label: 'Feedbacks',
            icon: MessageSquare,
            badge:
              (feedbackSummary.unreadNotificationsCount ?? 0) > 0
                ? `${feedbackSummary.unreadNotificationsCount} nova${(feedbackSummary.unreadNotificationsCount ?? 0) > 1 ? 's' : ''}`
                : feedbackSummary.newCount > 0
                  ? `${feedbackSummary.newCount} novo${feedbackSummary.newCount > 1 ? 's' : ''}`
                  : String(feedbackSummary.total),
            badgeTone:
              (feedbackSummary.unreadNotificationsCount ?? 0) > 0 || feedbackSummary.newCount > 0
                ? ('accent' as const)
                : undefined,
          },
          {
            key: 'countdowns' as AdminTabKey,
            label: 'Contagens / Prefixos',
            icon: Hourglass,
          },
          {
            key: 'recap' as AdminTabKey,
            label: 'Retrospectiva (Teste)',
            icon: Star,
          },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => setActiveTab(tab.key)}
              className={`px-3.5 py-2 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 border transition-colors whitespace-nowrap ${
                active
                  ? 'bg-[var(--accent)] text-[var(--accent-fg)] border-transparent shadow-sm'
                  : 'liquid-glass border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{tab.label}</span>
              {tab.badge && (
                <span
                  className={`px-1.5 py-0.5 rounded-full text-[10px] font-mono-tabular font-bold ${
                    active
                      ? 'bg-white/20 text-white'
                      : tab.badgeTone === 'warn'
                        ? 'bg-amber-500/18 text-amber-400'
                        : tab.badgeTone === 'accent'
                          ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                          : 'opacity-70'
                  }`}
                >
                  {tab.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* ================= TAB: VISÃO GERAL ================= */}
      {activeTab === 'overview' && (
        <div className="space-y-5">
          {/* 6 KPI Tiles */}
          <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
            <div className="rounded-[20px] liquid-glass p-4 border border-[var(--border-hairline)]">
              <div className="flex items-center justify-between text-[11px] text-[var(--text-secondary)]">
                <span>Online agora</span>
                <span
                  className={`w-2 h-2 rounded-full ${
                    onlineNow.length > 0 ? 'bg-[var(--semantic-success)] animate-pulse' : 'bg-[var(--text-tertiary)]/50'
                  }`}
                />
              </div>
              <div className="text-2xl font-mono-tabular font-bold mt-1">{onlineNow.length}</div>
              <div className="text-[10.5px] text-[var(--text-tertiary)] mt-0.5">
                de {computedSummary.activeUsersCount} ativos
              </div>
            </div>

            <div className="rounded-[20px] liquid-glass p-4 border border-[var(--border-hairline)]">
              <div className="flex items-center justify-between text-[11px] text-[var(--text-secondary)]">
                <span>Tempo aberto</span>
                <Clock className="w-3.5 h-3.5 text-[var(--accent)]" />
              </div>
              <div className="text-2xl font-mono-tabular font-bold mt-1">
                {formatSiteDuration(computedSummary.periodSiteTimeSec)}
              </div>
              <div className="text-[10.5px] text-[var(--text-tertiary)] mt-0.5">
                {getPeriodLabel(statsPeriod)}
              </div>
            </div>

            <div className="rounded-[20px] liquid-glass p-4 border border-[var(--border-hairline)]">
              <div className="flex items-center justify-between text-[11px] text-[var(--text-secondary)]">
                <span>Aberturas reais</span>
                <Monitor className="w-3.5 h-3.5 text-sky-400" />
              </div>
              <div className="text-2xl font-mono-tabular font-bold mt-1">
                {computedSummary.periodOpenCount}
              </div>
              <div className="text-[10.5px] text-[var(--text-tertiary)] mt-0.5">
                sem contar logins
              </div>
            </div>

            <div className="rounded-[20px] liquid-glass p-4 border border-[var(--border-hairline)]">
              <div className="flex items-center justify-between text-[11px] text-[var(--text-secondary)]">
                <span>Horas estudadas</span>
                <BookOpen className="w-3.5 h-3.5 text-emerald-400" />
              </div>
              <div className="text-2xl font-mono-tabular font-bold mt-1">
                {computedSummary.recentStudyHours}h
              </div>
              <div className="text-[10.5px] text-[var(--text-tertiary)] mt-0.5 font-mono-tabular">
                Total geral: {computedSummary.totalStudyHours}h
              </div>
            </div>

            <div className="rounded-[20px] liquid-glass p-4 border border-[var(--border-hairline)]">
              <div className="flex items-center justify-between text-[11px] text-[var(--text-secondary)]">
                <span>Produção</span>
                <FileText className="w-3.5 h-3.5 text-violet-400" />
              </div>
              <div className="text-2xl font-mono-tabular font-bold mt-1">
                {computedSummary.recentEssaysCount + computedSummary.recentExamsCount}
              </div>
              <div className="text-[10.5px] text-[var(--text-tertiary)] mt-0.5 font-mono-tabular">
                {computedSummary.recentEssaysCount} red. · {computedSummary.recentExamsCount} sim. · {computedSummary.recentQuestionsCount} q.
              </div>
            </div>

            <button
              type="button"
              onClick={() => setActiveTab('ghosts')}
              className={`rounded-[20px] liquid-glass p-4 border text-left transition-colors ${
                computedSummary.inactive30dCount > 0
                  ? 'border-amber-500/35 hover:border-amber-400'
                  : 'border-[var(--border-hairline)] hover:border-[var(--accent)]'
              }`}
            >
              <div className="flex items-center justify-between text-[11px] text-[var(--text-secondary)]">
                <span>Inativos +30d</span>
                <AlertTriangle
                  className={`w-3.5 h-3.5 ${
                    computedSummary.inactive30dCount > 0 ? 'text-amber-400' : 'text-[var(--text-tertiary)]'
                  }`}
                />
              </div>
              <div
                className={`text-2xl font-mono-tabular font-bold mt-1 ${
                  computedSummary.inactive30dCount > 0 ? 'text-amber-400' : ''
                }`}
              >
                {computedSummary.inactive30dCount}
              </div>
              <div className="text-[10.5px] text-[var(--text-tertiary)] mt-0.5">
                {computedSummary.disabledUsersCount} desativada{computedSummary.disabledUsersCount === 1 ? '' : 's'} →
              </div>
            </button>
          </div>

          {/* Main 2-col Analytics Grid */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            {/* Quem mais acessa o site (Tempo real / Aberturas distintas) */}
            <div className="lg:col-span-7 rounded-[22px] liquid-glass p-4 sm:p-5 space-y-3.5 border border-[var(--border-hairline)]">
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <div className="space-y-0.5 min-w-0">
                  <div className="flex items-center gap-2">
                    <Trophy className="w-4 h-4 text-[var(--accent)] shrink-0" />
                    <h2 className="text-sm font-display font-bold truncate">Quem mais acessa o site</h2>
                  </div>
                  <p className="text-[11px] text-[var(--text-tertiary)]">
                    Medido pelo tempo real com a aba aberta e aberturas distintas (pausa &gt; 15 min), não por logins.
                  </p>
                </div>

                <div className="inline-flex items-center p-0.5 rounded-full bg-[var(--surface-2)] border border-[var(--border-hairline)] shrink-0">
                  <button
                    type="button"
                    onClick={() => setVisitorSort('time')}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-semibold transition-colors ${
                      visitorSort === 'time'
                        ? 'bg-[var(--surface-1)] text-[var(--text-primary)] shadow-sm'
                        : 'text-[var(--text-tertiary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    Tempo aberto
                  </button>
                  <button
                    type="button"
                    onClick={() => setVisitorSort('opens')}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-semibold transition-colors ${
                      visitorSort === 'opens'
                        ? 'bg-[var(--surface-1)] text-[var(--text-primary)] shadow-sm'
                        : 'text-[var(--text-tertiary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    Vezes que abriu
                  </button>
                </div>
              </div>

              {sortedTopVisitors.length === 0 ? (
                <div className="py-8 text-center text-xs text-[var(--text-tertiary)]">
                  Sem registros de presença em {getPeriodLabel(statsPeriod).toLowerCase()}.
                </div>
              ) : (
                <div className="space-y-2.5">
                  <div
                    className={`space-y-2 ${
                      showAllVisitors && sortedTopVisitors.length > 6 ? 'max-h-[420px] overflow-y-auto pr-1' : ''
                    }`}
                  >
                    {(showAllVisitors ? sortedTopVisitors : sortedTopVisitors.slice(0, 6)).map((v, idx) => {
                      const openCount = v.open_count ?? v.access_count ?? 0;
                      const pcOpens = v.desktop_open_count ?? v.desktop_access_count ?? 0;
                      const celOpens = v.mobile_open_count ?? v.mobile_access_count ?? 0;
                      const timeSec = v.total_site_time_sec ?? 0;
                      const rawMetric = visitorSort === 'opens' ? openCount : timeSec;
                      const pct = Math.max(4, Math.round((rawMetric / maxVisitorMetric) * 100));

                      return (
                        <button
                          key={v.user_id}
                          type="button"
                          onClick={() => setDetailUserId(v.user_id)}
                          className={`w-full text-left rounded-xl p-2.5 border transition-colors hover:border-[var(--accent)]/60 space-y-1.5 ${
                            idx === 0
                              ? 'bg-[var(--accent-soft)]/35 border-[var(--accent)]/30'
                              : 'bg-[var(--surface-2)]/50 border-[var(--border-hairline)]/80'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2.5">
                            <div className="flex items-center gap-2.5 min-w-0">
                              <span className="text-xs font-mono-tabular font-bold text-[var(--text-tertiary)] w-5 shrink-0">
                                {idx + 1}º
                              </span>
                              <UserAvatar
                                displayName={v.display_name}
                                color={v.avatar_color}
                                avatarUrl={v.avatar_url}
                                size="sm"
                              />
                              <div className="min-w-0">
                                <div className="text-xs font-semibold truncate flex items-center gap-1.5">
                                  <span>{v.display_name}</span>
                                  {v.is_online && (
                                    <span className="w-1.5 h-1.5 rounded-full bg-[var(--semantic-success)] shrink-0" />
                                  )}
                                </div>
                                <div className="text-[10.5px] text-[var(--text-tertiary)] font-mono-tabular flex flex-wrap items-center gap-2">
                                  <span className="inline-flex items-center gap-0.5">
                                    <Monitor className="w-3 h-3" /> {pcOpens}
                                  </span>
                                  <span className="inline-flex items-center gap-0.5">
                                    <Smartphone className="w-3 h-3" /> {celOpens}
                                  </span>
                                  {(v.active_days ?? 0) > 0 && (
                                    <span>· {v.active_days}d ativos</span>
                                  )}
                                </div>
                              </div>
                            </div>
                            <div className="text-right font-mono-tabular shrink-0">
                              <div className="text-xs font-bold text-[var(--text-primary)]">
                                {visitorSort === 'opens'
                                  ? `${openCount} ${openCount === 1 ? 'abertura' : 'aberturas'}`
                                  : formatSiteDuration(timeSec)}
                              </div>
                              <div className="text-[10.5px] text-[var(--accent)] font-semibold">
                                {visitorSort === 'opens'
                                  ? formatSiteDuration(timeSec)
                                  : `${openCount}x abriu`}
                              </div>
                            </div>
                          </div>
                          <div className="h-1.5 rounded-full bg-[var(--surface-1)]/80 overflow-hidden">
                            <div
                              className="h-full rounded-full bg-[var(--accent)] transition-all duration-300"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  {sortedTopVisitors.length > 6 && (
                    <div className="pt-1 flex items-center justify-between gap-2 text-[11px] text-[var(--text-tertiary)]">
                      <span>
                        {showAllVisitors
                          ? `Todos os ${sortedTopVisitors.length} perfis`
                          : `Top 6 de ${sortedTopVisitors.length} perfis`}
                      </span>
                      <button
                        type="button"
                        onClick={() => setShowAllVisitors((prev) => !prev)}
                        className="px-3 py-1 rounded-full bg-[var(--surface-2)] border border-[var(--border-hairline)] hover:border-[var(--accent)] text-xs font-semibold text-[var(--text-primary)] inline-flex items-center gap-1"
                      >
                        {showAllVisitors ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                        <span>{showAllVisitors ? 'Recolher' : `Ver todos (${sortedTopVisitors.length})`}</span>
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Right column: Online Now + Resumo de Produção */}
            <div className="lg:col-span-5 space-y-4">
              <div className="rounded-[22px] liquid-glass p-4 sm:p-5 space-y-3 border border-[var(--border-hairline)]">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                        onlineNow.length > 0 ? 'bg-[var(--semantic-success)] animate-pulse' : 'bg-[var(--text-tertiary)]/50'
                      }`}
                    />
                    <h2 className="text-sm font-display font-bold truncate">Com o site aberto agora</h2>
                  </div>
                  <span className="text-xs font-mono-tabular font-semibold text-[var(--text-secondary)]">
                    {onlineNow.length} online
                  </span>
                </div>

                {onlineNow.length === 0 ? (
                  <p className="text-xs text-[var(--text-tertiary)] py-2">
                    Nenhuma aba ativa detectada nos últimos segundos.
                  </p>
                ) : (
                  <div className="space-y-2 max-h-[260px] overflow-y-auto pr-1">
                    {onlineNow.map((item) => (
                      <button
                        key={item.user_id}
                        type="button"
                        onClick={() => setDetailUserId(item.user_id)}
                        className="w-full text-left rounded-xl bg-[var(--surface-2)]/65 border border-[var(--border-hairline)] hover:border-[var(--accent)]/60 px-3 py-2 flex items-center justify-between gap-2.5 transition-colors"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="relative shrink-0">
                            <UserAvatar
                              displayName={item.display_name}
                              color={item.avatar_color}
                              avatarUrl={item.avatar_url}
                              size="sm"
                            />
                            <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-[var(--semantic-success)] border-2 border-[var(--surface-1)]" />
                          </div>
                          <div className="min-w-0">
                            <div className="text-xs font-semibold truncate">{item.display_name}</div>
                            <div className="text-[10.5px] font-mono text-[var(--text-tertiary)] truncate">
                              @{item.username} · {formatSiteDuration(item.total_site_time_sec)} no site
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          {item.device_types.includes('desktop') && (
                            <span
                              title="Computador"
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[var(--surface-1)] border border-[var(--border-hairline)] text-[10px] font-medium"
                            >
                              <Monitor className="w-3 h-3 text-[var(--accent)]" /> PC
                            </span>
                          )}
                          {item.device_types.includes('mobile') && (
                            <span
                              title="Celular"
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[var(--surface-1)] border border-[var(--border-hairline)] text-[10px] font-medium"
                            >
                              <Smartphone className="w-3 h-3 text-sky-400" /> Cel
                            </span>
                          )}
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Platform production quick summary */}
              <div className="rounded-[22px] liquid-glass p-4 sm:p-5 space-y-3 border border-[var(--border-hairline)]">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-display font-bold">Resumo da turma</h2>
                  <span className="text-[11px] text-[var(--text-tertiary)]">{getPeriodLabel(statsPeriod)}</span>
                </div>
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div className="rounded-xl bg-[var(--surface-2)]/60 border border-[var(--border-hairline)]/80 p-3">
                    <div className="text-[11px] text-[var(--text-tertiary)] flex items-center gap-1">
                      <FileText className="w-3 h-3 text-amber-400" /> Redações
                    </div>
                    <div className="text-lg font-mono-tabular font-bold mt-0.5">
                      {computedSummary.recentEssaysCount}
                    </div>
                  </div>
                  <div className="rounded-xl bg-[var(--surface-2)]/60 border border-[var(--border-hairline)]/80 p-3">
                    <div className="text-[11px] text-[var(--text-tertiary)] flex items-center gap-1">
                      <GraduationCap className="w-3 h-3 text-sky-400" /> Simulados
                    </div>
                    <div className="text-lg font-mono-tabular font-bold mt-0.5">
                      {computedSummary.recentExamsCount}
                    </div>
                  </div>
                  <div className="rounded-xl bg-[var(--surface-2)]/60 border border-[var(--border-hairline)]/80 p-3">
                    <div className="text-[11px] text-[var(--text-tertiary)] flex items-center gap-1">
                      <BookOpen className="w-3 h-3 text-emerald-400" /> Estudo no período
                    </div>
                    <div className="text-lg font-mono-tabular font-bold mt-0.5">
                      {computedSummary.recentStudyHours}h
                    </div>
                  </div>
                  <div className="rounded-xl bg-[var(--surface-2)]/60 border border-[var(--border-hairline)]/80 p-3">
                    <div className="text-[11px] text-[var(--text-tertiary)] flex items-center gap-1">
                      <Activity className="w-3 h-3 text-violet-400" /> Questões feitas
                    </div>
                    <div className="text-lg font-mono-tabular font-bold mt-0.5">
                      {computedSummary.recentQuestionsCount}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Atividade Recente Feed */}
          <div className="rounded-[22px] liquid-glass p-4 sm:p-5 space-y-3.5 border border-[var(--border-hairline)]">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Activity className="w-4 h-4 text-[var(--accent)]" />
                <h2 className="text-sm font-display font-bold">O que os usuários estão fazendo</h2>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {[
                  { key: 'all', label: 'Tudo' },
                  { key: 'essay', label: 'Redações' },
                  { key: 'exam', label: 'Simulados' },
                  { key: 'session', label: 'Estudos' },
                  { key: 'feedback', label: 'Feedbacks' },
                ].map((opt) => (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => setActivityFilter(opt.key as 'all' | AdminRecentActivityItem['kind'])}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-medium border transition-colors ${
                      activityFilter === opt.key
                        ? 'bg-[var(--accent-soft)] border-[var(--accent)]/50 text-[var(--accent)]'
                        : 'bg-[var(--surface-2)]/60 border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {filteredActivity.length === 0 ? (
              <p className="text-xs text-[var(--text-tertiary)] py-6 text-center">
                Nenhuma atividade recente encontrada para este filtro.
              </p>
            ) : (
              <div className="divide-y divide-[var(--border-hairline)]/50 max-h-[380px] overflow-y-auto pr-1">
                {filteredActivity.map((item) => {
                  const meta = getActivityKindMeta(item.kind);
                  const KindIcon = meta.icon;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setDetailUserId(item.user_id)}
                      className="w-full text-left py-2.5 flex items-center justify-between gap-3 hover:bg-[var(--surface-2)]/35 rounded-xl px-2 transition-colors"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <UserAvatar
                          displayName={item.display_name}
                          color={item.avatar_color}
                          avatarUrl={item.avatar_url}
                          size="sm"
                        />
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5 text-xs">
                            <span className="font-semibold">{item.display_name}</span>
                            <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border text-[10px] font-semibold ${meta.colorClass}`}>
                              <KindIcon className="w-2.5 h-2.5" /> {meta.label}
                            </span>
                            <span className="text-[var(--text-secondary)] truncate">{item.title}</span>
                          </div>
                          <div className="text-[11px] text-[var(--text-tertiary)] truncate">{item.detail}</div>
                        </div>
                      </div>
                      <span className="text-[10.5px] font-mono-tabular text-[var(--text-tertiary)] shrink-0 whitespace-nowrap">
                        {formatRelativeTimeBR(item.timestamp)}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Collapsible Audit Log */}
          <div className="rounded-[22px] liquid-glass border border-[var(--border-hairline)] overflow-hidden">
            <button
              type="button"
              onClick={() => setShowAuditLogs((v) => !v)}
              className="w-full px-4 sm:px-5 py-3.5 flex items-center justify-between gap-2 hover:bg-[var(--surface-2)]/35 transition-colors"
            >
              <div className="flex items-center gap-2 text-sm font-display font-bold">
                <History className="w-4 h-4 text-[var(--accent)]" />
                <span>Histórico administrativo</span>
                <span className="text-xs font-mono-tabular font-normal text-[var(--text-tertiary)]">
                  ({auditLogs.length})
                </span>
              </div>
              {showAuditLogs ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            </button>

            {showAuditLogs && (
              <div className="border-t border-[var(--border-hairline)] px-4 sm:px-5 py-3 max-h-[320px] overflow-y-auto">
                {auditLogs.length === 0 ? (
                  <p className="text-xs text-[var(--text-tertiary)] py-3">
                    Nenhuma ação administrativa registrada ainda.
                  </p>
                ) : (
                  <div className="divide-y divide-[var(--border-hairline)]/45 text-xs">
                    {auditLogs.map((log) => (
                      <div key={log.id} className="py-2 flex flex-wrap items-center justify-between gap-2">
                        <div className="min-w-0 space-y-0.5">
                          <div className="font-semibold text-[var(--text-primary)]">
                            {getAuditActionLabel(log.action)}
                            {log.admin_display_name && (
                              <span className="font-normal text-[var(--text-tertiary)]">
                                {' '}· por {log.admin_display_name}
                              </span>
                            )}
                          </div>
                          {log.details && (
                            <div className="text-[11px] text-[var(--text-secondary)] truncate">{log.details}</div>
                          )}
                        </div>
                        <span className="text-[10.5px] font-mono-tabular text-[var(--text-tertiary)] whitespace-nowrap">
                          {formatDateTimeBR(log.created_at)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================= TAB: PERFIS ================= */}
      {activeTab === 'users' && (
        <div className="space-y-4">
          {/* Search + Status Pills + Sort + View Mode */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {[
                { key: 'ativos' as UsersStatusFilter, label: 'Ativos', count: statusCounts.ativos },
                { key: 'online' as UsersStatusFilter, label: 'Online', count: statusCounts.online },
                { key: 'inativos30' as UsersStatusFilter, label: 'Inativos +30d', count: statusCounts.inativos30 },
                { key: 'desativados' as UsersStatusFilter, label: 'Desativados', count: statusCounts.desativados },
                { key: 'admins' as UsersStatusFilter, label: 'Admins', count: statusCounts.admins },
                { key: 'todos' as UsersStatusFilter, label: 'Todos', count: statusCounts.todos },
              ].map((pill) => (
                <button
                  key={pill.key}
                  type="button"
                  onClick={() => setStatusFilter(pill.key)}
                  className={`px-3 py-1.5 rounded-full text-xs font-medium border transition-colors inline-flex items-center gap-1.5 ${
                    statusFilter === pill.key
                      ? 'bg-[var(--accent-soft)] border-[var(--accent)]/50 text-[var(--accent)]'
                      : 'bg-[var(--surface-2)]/70 border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <span>{pill.label}</span>
                  <span className="font-mono-tabular opacity-75">{pill.count}</span>
                </button>
              ))}
            </div>

            <div className="flex flex-col md:flex-row md:items-center justify-between gap-2.5">
              <div className="relative w-full md:max-w-sm">
                <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--text-tertiary)]" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Buscar por nome, @usuário, IP..."
                  className="w-full pl-10 pr-4 py-2 rounded-full liquid-glass text-xs focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] font-mono-tabular text-[var(--text-tertiary)]">
                  {filteredAndSortedUsers.length} de {users.length}
                </span>

                <div className="w-44">
                  <LiquidSelect
                    ariaLabel="Ordenar perfis"
                    value={usersSort}
                    onChange={(v) => setUsersSort(v as UsersSortKey)}
                    options={[
                      { value: 'last_seen', label: 'Último acesso' },
                      { value: 'site_time', label: 'Tempo aberto' },
                      { value: 'opens', label: 'Vezes que abriu' },
                      { value: 'study_hours', label: 'Horas estudadas' },
                      { value: 'essays', label: 'Mais redações' },
                      { value: 'exams', label: 'Mais simulados' },
                      { value: 'name', label: 'Nome (A–Z)' },
                    ]}
                    className="w-full"
                  />
                </div>

                <div className="inline-flex items-center p-0.5 rounded-full bg-[var(--surface-2)] border border-[var(--border-hairline)]">
                  <button
                    type="button"
                    aria-label="Visualização em tabela"
                    title="Tabela compacta"
                    onClick={() => setUsersViewMode('table')}
                    className={`p-1.5 rounded-full transition-colors ${
                      usersViewMode === 'table'
                        ? 'bg-[var(--surface-1)] text-[var(--accent)] shadow-sm'
                        : 'text-[var(--text-tertiary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <LayoutList className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    aria-label="Visualização em cards"
                    title="Grade de cards"
                    onClick={() => setUsersViewMode('cards')}
                    className={`p-1.5 rounded-full transition-colors ${
                      usersViewMode === 'cards'
                        ? 'bg-[var(--surface-1)] text-[var(--accent)] shadow-sm'
                        : 'text-[var(--text-tertiary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <LayoutGrid className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>
          </div>

          {loading && users.length === 0 ? (
            <div className="rounded-[20px] liquid-glass p-10 text-center text-xs text-[var(--text-secondary)]">
              Carregando perfis...
            </div>
          ) : filteredAndSortedUsers.length === 0 ? (
            <div className="rounded-[20px] liquid-glass p-10 text-center text-xs text-[var(--text-secondary)]">
              Nenhum perfil encontrado para esses filtros.
            </div>
          ) : usersViewMode === 'table' ? (
            /* PRACTICAL COMPACT TABLE VIEW */
            <div className="rounded-[22px] liquid-glass border border-[var(--border-hairline)] overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-[var(--border-hairline)] text-[11px] text-[var(--text-tertiary)] text-left bg-[var(--surface-2)]/40">
                      <th className="py-3 pl-4 pr-3 font-medium">Perfil</th>
                      <th className="py-3 px-3 font-medium">Status</th>
                      <th className="py-3 px-3 font-medium">Tempo aberto ({statsPeriod === 'all' ? 'total' : statsPeriod})</th>
                      <th className="py-3 px-3 font-medium">Estudos</th>
                      <th className="py-3 px-3 font-medium text-center">Sessões</th>
                      <th className="py-3 pr-4 pl-2 text-right font-medium">Ações</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-hairline)]/50">
                    {filteredAndSortedUsers.map((u) => {
                      const isSelf = u.id === currentUser.id;
                      const isDisabled = Boolean(u.disabled_at);
                      const periodOpens = u.period_open_count ?? u.access_count ?? 0;
                      const periodTime = u.period_site_time_sec ?? u.total_site_time_sec ?? 0;
                      const pcOpens = u.period_desktop_open_count ?? u.desktop_access_count ?? 0;
                      const celOpens = u.period_mobile_open_count ?? u.mobile_access_count ?? 0;

                      return (
                        <tr
                          key={u.id}
                          className={`hover:bg-[var(--surface-2)]/40 transition-colors ${
                            isDisabled ? 'opacity-70' : ''
                          }`}
                        >
                          <td className="py-3 pl-4 pr-3">
                            <button
                              type="button"
                              onClick={() => setDetailUserId(u.id)}
                              className="flex items-center gap-2.5 text-left group min-w-[180px]"
                            >
                              <div className="relative shrink-0">
                                <UserAvatar
                                  displayName={u.display_name}
                                  color={u.avatar_color}
                                  avatarUrl={u.avatar_url}
                                  size="sm"
                                />
                                {u.is_online && !isDisabled && (
                                  <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-[var(--semantic-success)] border-2 border-[var(--surface-1)]" />
                                )}
                              </div>
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5">
                                  <span className="font-semibold group-hover:text-[var(--accent)] transition-colors truncate max-w-[170px]">
                                    {u.display_name}
                                  </span>
                                  {u.role === 'admin' && (
                                    <span className="text-[9.5px] px-1.5 py-0.5 rounded bg-[var(--accent-soft)] text-[var(--accent)] font-bold">
                                      ADMIN
                                    </span>
                                  )}
                                  {isSelf && (
                                    <span className="text-[10px] text-[var(--semantic-success)] font-semibold">Você</span>
                                  )}
                                </div>
                                <div className="text-[10.5px] font-mono text-[var(--text-tertiary)] truncate">
                                  @{u.username}
                                </div>
                              </div>
                            </button>
                          </td>

                          <td className="py-3 px-3 whitespace-nowrap">
                            {isDisabled ? (
                              <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-[var(--semantic-error)]/12 text-[var(--semantic-error)] text-[10.5px] font-semibold">
                                Desativada
                              </span>
                            ) : u.is_online ? (
                              <div className="space-y-0.5">
                                <span className="inline-flex items-center gap-1 text-[var(--semantic-success)] font-semibold text-[11px]">
                                  <span className="w-1.5 h-1.5 rounded-full bg-[var(--semantic-success)]" />
                                  Online
                                </span>
                                <div className="text-[10px] text-[var(--text-tertiary)]">
                                  {u.online_device_types?.includes('desktop') && u.online_device_types?.includes('mobile')
                                    ? 'PC + Celular'
                                    : u.online_device_types?.includes('mobile')
                                      ? 'Celular'
                                      : 'Computador'}
                                </div>
                              </div>
                            ) : (
                              <div className="space-y-0.5">
                                <div className="text-[var(--text-secondary)] font-mono-tabular text-[11px]">
                                  {formatRelativeTimeBR(u.last_seen_at || u.last_login_at)}
                                </div>
                                {(u.inactive_days ?? 0) >= 30 && (
                                  <div className="text-[10px] text-amber-400 font-semibold">
                                    {u.inactive_days}d inativo
                                  </div>
                                )}
                              </div>
                            )}
                          </td>

                          <td className="py-3 px-3 whitespace-nowrap font-mono-tabular">
                            <div className="font-semibold text-[var(--text-primary)]">
                              {formatSiteDuration(periodTime)}
                            </div>
                            <div className="text-[10.5px] text-[var(--text-tertiary)] flex items-center gap-2">
                              <span>{periodOpens}x</span>
                              <span className="inline-flex items-center gap-0.5">
                                <Monitor className="w-2.5 h-2.5" /> {pcOpens}
                              </span>
                              <span className="inline-flex items-center gap-0.5">
                                <Smartphone className="w-2.5 h-2.5" /> {celOpens}
                              </span>
                            </div>
                          </td>

                          <td className="py-3 px-3 whitespace-nowrap font-mono-tabular">
                            <div className="text-[var(--text-primary)]">
                              <span className="font-semibold">{u.stats.studyHours}h</span>
                              <span className="text-[var(--text-tertiary)]"> · {u.stats.essaysCount} red. · {u.stats.examsCount} sim.</span>
                            </div>
                            <div className="text-[10.5px] text-[var(--text-tertiary)]">
                              {u.stats.questionsTotal ?? 0} questões · {u.stats.completedTasksCount ?? 0}/{u.stats.tasksCount} tarefas
                            </div>
                          </td>

                          <td className="py-3 px-3 text-center whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => setSessionsTargetUserId(u.id)}
                              title="Ver sessões e IPs"
                              className="px-2.5 py-1 rounded-full bg-[var(--surface-2)] border border-[var(--border-hairline)] hover:border-[var(--accent)] font-mono-tabular text-[11px] inline-flex items-center gap-1"
                            >
                              <Laptop className="w-3 h-3 text-[var(--accent)]" />
                              {u.sessions.length}
                            </button>
                          </td>

                          <td className="py-3 pr-4 pl-2 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => setDetailUserId(u.id)}
                                title="Ver detalhes completos"
                                className="p-1.5 rounded-full bg-[var(--surface-2)] border border-[var(--border-hairline)] hover:border-[var(--accent)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                              >
                                <Eye className="w-3.5 h-3.5" />
                              </button>
                              {!isSelf && !isDisabled && (
                                <button
                                  type="button"
                                  disabled={ghostLoadingId === u.id}
                                  onClick={() => void handleGhostEnter(u)}
                                  title="Entrar em modo fantasma"
                                  className="p-1.5 rounded-full bg-[var(--accent-soft)] border border-[var(--accent)]/30 text-[var(--accent)] hover:opacity-90 disabled:opacity-50"
                                >
                                  <Ghost className="w-3.5 h-3.5" />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => openEditModal(u)}
                                title="Editar perfil"
                                className="p-1.5 rounded-full bg-[var(--surface-2)] border border-[var(--border-hairline)] hover:border-[var(--accent)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              {!isSelf && (
                                isDisabled ? (
                                  <button
                                    type="button"
                                    disabled={reactivatingId === u.id}
                                    onClick={() => void handleReactivateUser(u)}
                                    title="Reativar conta"
                                    className="p-1.5 rounded-full bg-[var(--semantic-success)]/12 border border-[var(--semantic-success)]/30 text-[var(--semantic-success)]"
                                  >
                                    <RotateCcw className="w-3.5 h-3.5" />
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setDeactivateTarget(u);
                                      setDeactivateReason('Inatividade');
                                    }}
                                    title="Desativar conta"
                                    className="p-1.5 rounded-full bg-amber-500/10 border border-amber-500/30 text-amber-400"
                                  >
                                    <UserX className="w-3.5 h-3.5" />
                                  </button>
                                )
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            /* OPTIONAL CARD GRID VIEW */
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
              {filteredAndSortedUsers.map((u) => {
                const isSelf = u.id === currentUser.id;
                const isDisabled = Boolean(u.disabled_at);
                const periodOpens = u.period_open_count ?? u.access_count ?? 0;
                const periodTime = u.period_site_time_sec ?? u.total_site_time_sec ?? 0;

                return (
                  <div
                    key={u.id}
                    className={`rounded-[22px] liquid-glass p-4 border border-[var(--border-hairline)] flex flex-col justify-between gap-3 ${
                      isDisabled ? 'opacity-75' : ''
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setDetailUserId(u.id)}
                      className="flex items-start justify-between gap-2.5 text-left group"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="relative shrink-0">
                          <UserAvatar
                            displayName={u.display_name}
                            color={u.avatar_color}
                            avatarUrl={u.avatar_url}
                            size="md"
                            rounded="2xl"
                            className="w-11 h-11 text-sm"
                          />
                          {u.is_online && !isDisabled && (
                            <span className="absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full bg-[var(--semantic-success)] border-2 border-[var(--surface-1)]" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <div className="text-sm font-display font-bold truncate group-hover:text-[var(--accent)] transition-colors">
                            {u.display_name}
                          </div>
                          <div className="text-[11px] font-mono text-[var(--text-tertiary)] truncate">
                            @{u.username} · {u.role === 'admin' ? 'Admin' : 'Usuário'}
                          </div>
                        </div>
                      </div>
                      {isDisabled ? (
                        <span className="px-2 py-0.5 rounded-full bg-[var(--semantic-error)]/12 text-[var(--semantic-error)] text-[10px] font-semibold shrink-0">
                          Desativada
                        </span>
                      ) : u.is_online ? (
                        <span className="px-2 py-0.5 rounded-full bg-[var(--semantic-success)]/12 text-[var(--semantic-success)] text-[10px] font-semibold shrink-0">
                          Online
                        </span>
                      ) : (
                        <span className="text-[10.5px] font-mono-tabular text-[var(--text-tertiary)] shrink-0">
                          {formatRelativeTimeBR(u.last_seen_at || u.last_login_at)}
                        </span>
                      )}
                    </button>

                    <div className="grid grid-cols-3 gap-2 text-center font-mono-tabular">
                      <div className="rounded-xl bg-[var(--surface-2)]/55 p-2">
                        <div className="text-[10px] text-[var(--text-tertiary)]">Aberto</div>
                        <div className="text-xs font-bold mt-0.5">{formatSiteDuration(periodTime)}</div>
                      </div>
                      <div className="rounded-xl bg-[var(--surface-2)]/55 p-2">
                        <div className="text-[10px] text-[var(--text-tertiary)]">Abriu</div>
                        <div className="text-xs font-bold mt-0.5">{periodOpens}x</div>
                      </div>
                      <div className="rounded-xl bg-[var(--surface-2)]/55 p-2">
                        <div className="text-[10px] text-[var(--text-tertiary)]">Estudo</div>
                        <div className="text-xs font-bold mt-0.5">{u.stats.studyHours}h</div>
                      </div>
                    </div>

                    <div className="pt-2 border-t border-[var(--border-hairline)]/60 flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setDetailUserId(u.id)}
                        className="px-2.5 py-1 rounded-full bg-[var(--surface-2)] border border-[var(--border-hairline)] hover:border-[var(--accent)] text-[11px] font-medium inline-flex items-center gap-1"
                      >
                        <Eye className="w-3 h-3" /> Detalhes
                      </button>
                      {!isSelf && !isDisabled && (
                        <button
                          type="button"
                          disabled={ghostLoadingId === u.id}
                          onClick={() => void handleGhostEnter(u)}
                          className="px-2.5 py-1 rounded-full bg-[var(--accent-soft)] border border-[var(--accent)]/30 text-[var(--accent)] text-[11px] font-semibold inline-flex items-center gap-1"
                        >
                          <Ghost className="w-3 h-3" /> Entrar
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => openEditModal(u)}
                        className="p-1.5 rounded-full bg-[var(--surface-2)] border border-[var(--border-hairline)] hover:border-[var(--accent)] ml-auto"
                        title="Editar"
                      >
                        <Pencil className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ================= TAB: FANTASMAS & INATIVOS ================= */}
      {activeTab === 'ghosts' && (
        <AdminGhostsTab
          users={users}
          currentUserId={currentUser.id}
          selectedIds={ghostSelectedIds}
          onToggleSelect={(id) =>
            setGhostSelectedIds((prev) =>
              prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
            )
          }
          onSelectAll={(ids) => setGhostSelectedIds(ids)}
          onOpenDetail={(id) => setDetailUserId(id)}
          onRequestDeactivate={(u) => {
            setDeactivateTarget(u);
            setBulkDeactivateIds(null);
            setDeactivateReason('Inatividade');
          }}
          onRequestBulkDeactivate={(ids) => {
            setBulkDeactivateIds(ids);
            setDeactivateTarget(null);
            setDeactivateReason('Inatividade (lote)');
          }}
          onReactivate={(u) => void handleReactivateUser(u)}
          onRequestDelete={(u) => setDeleteTarget(u)}
          reactivatingId={reactivatingId}
        />
      )}

      {/* ================= TAB: FEEDBACKS ================= */}
      {activeTab === 'feedbacks' && (
        <AdminFeedbacksTab
          feedbacks={feedbacks}
          summary={feedbackSummary}
          loading={loadingFeedbacks}
          currentAdmin={currentUser}
          focusedFeedbackId={focusedFeedbackId}
          feedbackCardRefs={feedbackCardRefs}
          replyDrafts={replyDrafts}
          savingFeedbackId={savingFeedbackId}
          deletingCommentId={deletingCommentId}
          onChangeDraft={(id, value) => setReplyDrafts((prev) => ({ ...prev, [id]: value }))}
          onUpdateStatus={(id, status) => void handleUpdateFeedbackStatus(id, status)}
          onAddComment={(id) => void handleAddFeedbackComment(id)}
          onDeleteComment={(fbId, cId) => void handleDeleteFeedbackComment(fbId, cId)}
          onRequestDeleteFeedback={(fb) => setDeleteFeedbackTarget(fb)}
          onMarkAllRead={() => void markFeedbackNotificationsRead({ scope: 'admin' })}
          onMarkOneRead={(fbId) => void markFeedbackNotificationsRead({ feedbackId: fbId, scope: 'admin' })}
        />
      )}

      {/* ================= TAB: CONTAGENS / PREFIXOS ================= */}
      {activeTab === 'countdowns' && (
        <div className="rounded-[24px] liquid-glass p-5 sm:p-6 border border-[var(--border-hairline)]">
          <CountdownPresetsManager />
        </div>
      )}

      {/* ================= TAB: RETROSPECTIVA (TESTE) ================= */}
      {activeTab === 'recap' && (
        <div className="rounded-[24px] liquid-glass p-5 sm:p-6 border border-[var(--border-hairline)]">
          <RecapAdminPanel onOpenPreview={(m) => setPreviewRecapMonth(m)} />
          {previewRecapMonth && (
            <React.Suspense fallback={null}>
              <RecapStoriesModal
                month={previewRecapMonth}
                onClose={() => setPreviewRecapMonth(null)}
                onErrorToast={(msg) => pushToast({ message: msg, tone: 'error' })}
              />
            </React.Suspense>
          )}
        </div>
      )}

      {/* ================= MODALS ================= */}
      <AdminUserDetailModal
        user={detailUser}
        period={statsPeriod}
        isSelf={detailUser?.id === currentUser.id}
        revealedSecret={detailUser ? revealedSecrets[detailUser.id] : undefined}
        revealing={Boolean(detailUser && revealingId === detailUser.id)}
        copied={Boolean(detailUser && copiedId === detailUser.id)}
        ghostLoading={Boolean(detailUser && ghostLoadingId === detailUser.id)}
        onClose={() => setDetailUserId(null)}
        onToggleReveal={(u) => void handleToggleReveal(u)}
        onCopySecret={(id, secret) => void handleCopySecret(id, secret)}
        onOpenEdit={(u) => openEditModal(u)}
        onOpenPassword={(u) => openPasswordModal(u)}
        onOpenSessions={(id) => setSessionsTargetUserId(id)}
        onGhostEnter={(u) => void handleGhostEnter(u)}
        onDeactivate={(u) => {
          setDeactivateTarget(u);
          setBulkDeactivateIds(null);
          setDeactivateReason('Inatividade');
        }}
        onReactivate={(u) => void handleReactivateUser(u)}
        onDelete={(u) => setDeleteTarget(u)}
      />

      {/* Deactivate / Bulk Deactivate Modal */}
      <SpringModal
        open={isDeactivateModalOpen}
        onClose={() => {
          if (!deactivating) {
            setDeactivateTarget(null);
            setBulkDeactivateIds(null);
          }
        }}
        ariaLabel="Confirmar desativação de conta"
        panelClassName="w-full max-w-md rounded-[24px] liquid-modal p-6 space-y-4"
      >
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-base font-display font-bold text-amber-400 flex items-center gap-2">
            <UserX className="w-4 h-4" />
            {deactivateTarget ? 'Desativar conta' : `Desativar ${bulkDeactivateIds?.length ?? 0} contas`}
          </h2>
          <button
            type="button"
            aria-label="Fechar"
            onClick={() => {
              if (!deactivating) {
                setDeactivateTarget(null);
                setBulkDeactivateIds(null);
              }
            }}
            className="p-1.5 rounded-full hover:bg-[var(--surface-2)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
          {deactivateTarget ? (
            <>
              O perfil <strong>{deactivateTarget.display_name}</strong> (@{deactivateTarget.username}) será ocultado do ranking, de “Online agora” e da lista de ativos. Todos os dados serão preservados e a pessoa poderá clicar em <strong>“Reativar minha conta”</strong> se voltar a entrar.
            </>
          ) : (
            <>
              As <strong>{bulkDeactivateIds?.length ?? 0}</strong> contas selecionadas serão desativadas e ocultadas do sistema imediatamente, mantendo todos os dados salvos caso os usuários desejem reativá-las no login.
            </>
          )}
        </p>

        <div>
          <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">Motivo (opcional)</label>
          <input
            type="text"
            maxLength={160}
            value={deactivateReason}
            onChange={(e) => setDeactivateReason(e.target.value)}
            placeholder="Ex.: Inatividade há mais de 30 dias"
            className="w-full px-3 py-2 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] text-xs focus:outline-none focus:border-amber-400"
          />
        </div>

        <div className="flex justify-end gap-2">
          <button
            type="button"
            disabled={deactivating}
            onClick={() => {
              setDeactivateTarget(null);
              setBulkDeactivateIds(null);
            }}
            className="px-4 py-2 rounded-full border border-[var(--border-hairline)] text-xs font-medium"
          >
            Cancelar
          </button>
          <button
            type="button"
            disabled={deactivating}
            onClick={() => void handleConfirmDeactivate()}
            className="px-4 py-2 rounded-full bg-amber-500 text-zinc-950 text-xs font-bold disabled:opacity-50"
          >
            {deactivating ? 'Desativando...' : 'Confirmar desativação'}
          </button>
        </div>
      </SpringModal>

      {/* Create User Modal */}
      <SpringModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        ariaLabel="Adicionar novo usuário"
        panelClassName="w-full max-w-lg rounded-[24px] liquid-modal p-6 space-y-4 max-h-[90vh] overflow-y-auto"
      >
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-base font-display font-bold flex items-center gap-2">
            <UserPlus className="w-4 h-4 text-[var(--accent)]" /> Novo usuário
          </h2>
          <button
            type="button"
            aria-label="Fechar"
            onClick={() => setCreateOpen(false)}
            className="p-1.5 rounded-full hover:bg-[var(--surface-2)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleCreateUser} className="space-y-3.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">Nome</label>
              <input
                type="text"
                required
                value={createName}
                onChange={(e) => {
                  setCreateName(e.target.value);
                  if (!createUsernameEdited) setCreateUsername(normalizeUsername(e.target.value));
                }}
                placeholder="Ex.: Ana Luísa"
                className="w-full px-3 py-2 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">Usuário</label>
              <input
                type="text"
                required
                value={createUsername}
                onChange={(e) => {
                  setCreateUsernameEdited(true);
                  setCreateUsername(e.target.value);
                }}
                placeholder="ana.luisa"
                className="w-full px-3 py-2 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] text-sm font-mono"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">Senha inicial</label>
              <input
                type="text"
                required
                minLength={4}
                value={createPassword}
                onChange={(e) => setCreatePassword(e.target.value)}
                placeholder="Mínimo 4 caracteres"
                className="w-full px-3 py-2 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">Permissão</label>
              <LiquidSelect
                ariaLabel="Permissão do usuário"
                value={createRole}
                onChange={(v) => setCreateRole(v as UserRole)}
                options={[
                  { value: 'user', label: 'Usuário padrão' },
                  { value: 'admin', label: 'Administrador' },
                ]}
                className="w-full"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">Descrição / objetivo</label>
            <input
              type="text"
              maxLength={120}
              value={createBio}
              onChange={(e) => setCreateBio(e.target.value)}
              placeholder="Opcional"
              className="w-full px-3 py-2 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] text-sm"
            />
          </div>

          <div>
            <span className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">Cor</span>
            <div className="flex flex-wrap gap-2">
              {AUTH_PROFILE_COLORS.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  aria-label={`Cor ${hex}`}
                  onClick={() => setCreateColor(hex)}
                  className={`w-8 h-8 rounded-xl flex items-center justify-center ${
                    createColor === hex ? 'ring-2 ring-[var(--text-primary)] ring-offset-2 ring-offset-[var(--surface-1)]' : ''
                  }`}
                  style={{ backgroundColor: hex }}
                >
                  {createColor === hex && <Check className="w-3.5 h-3.5 text-white" />}
                </button>
              ))}
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="px-4 py-2 rounded-full border border-[var(--border-hairline)] text-xs font-medium"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={savingCreate}
              className="px-4 py-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold disabled:opacity-50"
            >
              {savingCreate ? 'Criando...' : 'Criar usuário'}
            </button>
          </div>
        </form>
      </SpringModal>

      {/* Edit User Modal */}
      <SpringModal
        open={Boolean(editTarget)}
        onClose={() => setEditTarget(null)}
        ariaLabel="Editar usuário"
        panelClassName="w-full max-w-lg rounded-[24px] liquid-modal p-6 space-y-4 max-h-[90vh] overflow-y-auto"
      >
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-base font-display font-bold">Editar perfil</h2>
          <button
            type="button"
            aria-label="Fechar"
            onClick={() => setEditTarget(null)}
            className="p-1.5 rounded-full hover:bg-[var(--surface-2)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSaveEdit} className="space-y-3.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">Nome</label>
              <input
                type="text"
                required
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">Usuário</label>
              <input
                type="text"
                required
                value={editUsername}
                onChange={(e) => setEditUsername(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] text-sm font-mono"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">Permissão</label>
            <LiquidSelect
              ariaLabel="Permissão"
              disabled={editTarget?.id === currentUser.id}
              value={editRole}
              onChange={(v) => setEditRole(v as UserRole)}
              options={[
                { value: 'user', label: 'Usuário padrão' },
                { value: 'admin', label: 'Administrador' },
              ]}
              className="w-full"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">Descrição / objetivo</label>
            <input
              type="text"
              maxLength={120}
              value={editBio}
              onChange={(e) => setEditBio(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] text-sm"
            />
          </div>

          <div>
            <span className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">Cor</span>
            <div className="flex flex-wrap gap-2">
              {AUTH_PROFILE_COLORS.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  aria-label={`Cor ${hex}`}
                  onClick={() => setEditColor(hex)}
                  className={`w-8 h-8 rounded-xl flex items-center justify-center ${
                    editColor === hex ? 'ring-2 ring-[var(--text-primary)] ring-offset-2 ring-offset-[var(--surface-1)]' : ''
                  }`}
                  style={{ backgroundColor: hex }}
                >
                  {editColor === hex && <Check className="w-3.5 h-3.5 text-white" />}
                </button>
              ))}
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setEditTarget(null)}
              className="px-4 py-2 rounded-full border border-[var(--border-hairline)] text-xs font-medium"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={savingEdit}
              className="px-4 py-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold disabled:opacity-50"
            >
              {savingEdit ? 'Salvando...' : 'Salvar alterações'}
            </button>
          </div>
        </form>
      </SpringModal>

      {/* Reset Password Modal */}
      <SpringModal
        open={Boolean(passwordTarget)}
        onClose={() => setPasswordTarget(null)}
        ariaLabel="Redefinir senha do usuário"
        panelClassName="w-full max-w-md rounded-[24px] liquid-modal p-6 space-y-4"
      >
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-base font-display font-bold">
            Redefinir senha · {passwordTarget?.display_name}
          </h2>
          <button
            type="button"
            aria-label="Fechar"
            onClick={() => setPasswordTarget(null)}
            className="p-1.5 rounded-full hover:bg-[var(--surface-2)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSaveResetPassword} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">Nova senha</label>
            <div className="relative">
              <input
                type={showResetPassword ? 'text' : 'password'}
                required
                autoFocus
                minLength={4}
                value={resetPasswordValue}
                onChange={(e) => setResetPasswordValue(e.target.value)}
                placeholder="Mínimo 4 caracteres"
                className="w-full pl-3.5 pr-10 py-2 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] text-sm"
              />
              <button
                type="button"
                aria-label={showResetPassword ? 'Ocultar' : 'Mostrar'}
                onClick={() => setShowResetPassword((v) => !v)}
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-[var(--text-tertiary)]"
              >
                {showResetPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setPasswordTarget(null)}
              className="px-4 py-2 rounded-full border border-[var(--border-hairline)] text-xs font-medium"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={savingPassword}
              className="px-4 py-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold disabled:opacity-50"
            >
              {savingPassword ? 'Salvando...' : 'Atualizar senha'}
            </button>
          </div>
        </form>
      </SpringModal>

      {/* Delete User Modal */}
      <SpringModal
        open={Boolean(deleteTarget)}
        onClose={() => {
          if (!deletingUser) setDeleteTarget(null);
        }}
        ariaLabel="Confirmar remoção de usuário"
        panelClassName="w-full max-w-md rounded-[24px] liquid-modal p-6 space-y-4"
      >
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-base font-display font-bold text-[var(--semantic-error)]">Excluir perfil</h2>
          <button
            type="button"
            aria-label="Fechar"
            onClick={() => {
              if (!deletingUser) setDeleteTarget(null);
            }}
            className="p-1.5 rounded-full hover:bg-[var(--surface-2)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-xs text-[var(--text-secondary)]">
          Tem certeza que deseja excluir permanentemente o perfil <strong>{deleteTarget?.display_name}</strong> (@{deleteTarget?.username})? Todas as sessões ativas serão encerradas imediatamente.
        </p>

        <div className="flex justify-end gap-2">
          <button
            type="button"
            disabled={deletingUser}
            onClick={() => setDeleteTarget(null)}
            className="px-4 py-2 rounded-full border border-[var(--border-hairline)] text-xs font-medium"
          >
            Cancelar
          </button>
          <button
            type="button"
            disabled={deletingUser}
            onClick={() => void handleConfirmDelete()}
            className="px-4 py-2 rounded-full bg-[var(--semantic-error)] text-white text-xs font-semibold disabled:opacity-50"
          >
            {deletingUser ? 'Excluindo...' : 'Confirmar exclusão'}
          </button>
        </div>
      </SpringModal>

      {/* Delete Feedback Modal */}
      <SpringModal
        open={Boolean(deleteFeedbackTarget)}
        onClose={() => {
          if (!deletingFeedback) setDeleteFeedbackTarget(null);
        }}
        ariaLabel="Confirmar exclusão de feedback"
        panelClassName="w-full max-w-md rounded-[24px] liquid-modal p-6 space-y-4"
      >
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-base font-display font-bold text-[var(--semantic-error)]">Excluir feedback</h2>
          <button
            type="button"
            aria-label="Fechar"
            onClick={() => {
              if (!deletingFeedback) setDeleteFeedbackTarget(null);
            }}
            className="p-1.5 rounded-full hover:bg-[var(--surface-2)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-xs text-[var(--text-secondary)]">
          Deseja excluir permanentemente o feedback <strong>{deleteFeedbackTarget?.title}</strong> enviado por{' '}
          <strong>@{deleteFeedbackTarget?.username}</strong>?
        </p>

        <div className="flex justify-end gap-2">
          <button
            type="button"
            disabled={deletingFeedback}
            onClick={() => setDeleteFeedbackTarget(null)}
            className="px-4 py-2 rounded-full border border-[var(--border-hairline)] text-xs font-medium"
          >
            Cancelar
          </button>
          <button
            type="button"
            disabled={deletingFeedback}
            onClick={() => void handleConfirmDeleteFeedback()}
            className="px-4 py-2 rounded-full bg-[var(--semantic-error)] text-white text-xs font-semibold disabled:opacity-50"
          >
            {deletingFeedback ? 'Excluindo...' : 'Confirmar exclusão'}
          </button>
        </div>
      </SpringModal>

      {/* Sessions & Devices Modal */}
      <SpringModal
        open={Boolean(sessionsModalUser)}
        onClose={() => setSessionsTargetUserId(null)}
        ariaLabel="Sessões e dispositivos conectados"
        panelClassName="w-full max-w-xl rounded-[24px] liquid-modal p-5 sm:p-6 space-y-4 max-h-[85vh] overflow-y-auto"
      >
        {sessionsModalUser && (
          <>
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 className="text-base font-display font-bold truncate">
                  Sessões & Dispositivos · {sessionsModalUser.display_name}
                </h2>
                <p className="text-xs text-[var(--text-tertiary)] font-mono-tabular">
                  @{sessionsModalUser.username} · {sessionsModalUser.period_open_count ?? sessionsModalUser.access_count ?? 0} aberturas ·{' '}
                  {formatSiteDuration(sessionsModalUser.total_site_time_sec)} no site
                </p>
              </div>
              <button
                type="button"
                aria-label="Fechar sessões"
                onClick={() => setSessionsTargetUserId(null)}
                className="p-1.5 rounded-full hover:bg-[var(--surface-2)] shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {sessionsModalUser.sessions.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[var(--border-hairline)] p-6 text-center text-xs text-[var(--text-tertiary)]">
                Nenhuma sessão ativa no momento.
              </div>
            ) : (
              <div className="space-y-2">
                {sessionsModalUser.sessions.map((s) => (
                  <div
                    key={s.id}
                    className="rounded-xl bg-[var(--surface-2)]/75 border border-[var(--border-hairline)] px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="font-medium truncate flex items-center gap-1.5">
                        <span>{s.device_label}</span>
                        {s.is_current && (
                          <span className="text-[10px] font-semibold text-[var(--semantic-success)]">· Atual</span>
                        )}
                      </div>
                      <div className="text-[11px] text-[var(--text-tertiary)] truncate">
                        IP <span className="font-mono text-[var(--text-secondary)]">{s.ip_address}</span> ·{' '}
                        {s.remember_device ? 'Conectado continuamente' : 'Sessão temporária'} · Visto em{' '}
                        {formatDateTimeBR(s.last_seen_at)}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleRevokeSession(s.id)}
                      className="px-2.5 py-1 rounded-full bg-[var(--surface-1)] border border-[var(--border-hairline)] hover:border-[var(--semantic-error)] text-[11px] font-medium text-[var(--semantic-error)] inline-flex items-center gap-1 shrink-0 whitespace-nowrap"
                    >
                      <LogOut className="w-3 h-3" /> Desconectar
                    </button>
                  </div>
                ))}
              </div>
            )}

            <div className="flex justify-end pt-1">
              <button
                type="button"
                onClick={() => setSessionsTargetUserId(null)}
                className="px-4 py-2 rounded-full bg-[var(--surface-2)] hover:bg-[var(--surface-3)] text-xs font-semibold"
              >
                Fechar
              </button>
            </div>
          </>
        )}
      </SpringModal>
    </div>
  );
}
