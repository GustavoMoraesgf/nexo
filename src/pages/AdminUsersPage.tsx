import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bug,
  Check,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Laptop,
  Lightbulb,
  LogOut,
  MessageSquare,
  Monitor,
  Pencil,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  Smartphone,
  Star,
  Trash2,
  Trophy,
  UserPlus,
  Users,
  Wrench,
  X,
} from 'lucide-react';
import { api, ApiError } from '../lib/api';
import { LiquidSelect } from '../components/LiquidSelect';
import { SpringModal } from '../components/MotionPrimitives';
import { UserAvatar } from '../components/UserAvatar';
import { AUTH_PROFILE_COLORS, normalizeUsername } from '../shared/backend/auth';
import { useAppStore } from '../stores/useAppStore';
import type {
  AdminFeedbacksPayload,
  AdminOnlineUserItem,
  AdminTopVisitorItem,
  AdminUserRecord,
  AdminUsersPayload,
  FeedbackCategory,
  FeedbackStatus,
  UserFeedbackRecord,
  UserRole,
} from '../shared/types';

function formatDateTimeBR(ts: number | null): string {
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

const FEEDBACK_CATEGORY_META: Record<
  FeedbackCategory,
  { label: string; icon: React.ComponentType<{ className?: string }> }
> = {
  melhoria: { label: 'Melhoria', icon: Wrench },
  novo_recurso: { label: 'Novo recurso', icon: Lightbulb },
  bug: { label: 'Bug / Erro', icon: Bug },
  outro: { label: 'Outro', icon: MessageSquare },
};

const FEEDBACK_STATUS_OPTIONS: Array<{ value: FeedbackStatus; label: string }> = [
  { value: 'novo', label: 'Novo' },
  { value: 'em_analise', label: 'Em análise' },
  { value: 'planejado', label: 'Planejado' },
  { value: 'implementado', label: 'Implementado' },
  { value: 'arquivado', label: 'Arquivado' },
];

export function AdminUsersPage() {
  const { currentUser, logout, refreshAuth, navigate, pushToast, route } = useAppStore();

  const initialTab = route.includes('tab=feedbacks') ? 'feedbacks' : 'users';
  const [activeTab, setActiveTab] = useState<'users' | 'feedbacks'>(initialTab);

  useEffect(() => {
    if (route.includes('tab=feedbacks')) {
      setActiveTab('feedbacks');
    } else if (route.includes('tab=users')) {
      setActiveTab('users');
    }
  }, [route]);

  const [users, setUsers] = useState<AdminUserRecord[]>([]);
  const [onlineNow, setOnlineNow] = useState<AdminOnlineUserItem[]>([]);
  const [topVisitors, setTopVisitors] = useState<AdminTopVisitorItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');

  // Admin-only feedbacks inbox state
  const [feedbacks, setFeedbacks] = useState<UserFeedbackRecord[]>([]);
  const [feedbackSummary, setFeedbackSummary] = useState<AdminFeedbacksPayload['summary']>({
    total: 0,
    newCount: 0,
    inAnalysisCount: 0,
    plannedCount: 0,
    implementedCount: 0,
    archivedCount: 0,
  });
  const [loadingFeedbacks, setLoadingFeedbacks] = useState(false);
  const [feedbackFilter, setFeedbackFilter] = useState<'todos' | FeedbackStatus>('todos');
  const [feedbackSearch, setFeedbackSearch] = useState('');
  const [replyDrafts, setReplyDrafts] = useState<Record<number, string>>({});
  const [savingFeedbackId, setSavingFeedbackId] = useState<number | null>(null);
  const [deleteFeedbackTarget, setDeleteFeedbackTarget] = useState<UserFeedbackRecord | null>(null);
  const [deletingFeedback, setDeletingFeedback] = useState(false);

  // Revealed passwords cache: userId -> plaintext password
  const [revealedSecrets, setRevealedSecrets] = useState<Record<number, string>>({});
  const [revealingId, setRevealingId] = useState<number | null>(null);
  const [copiedId, setCopiedId] = useState<number | null>(null);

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

  const loadUsers = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        const res = await api.get<AdminUsersPayload>('/admin/users');
        setUsers(res.users || []);
        setOnlineNow(res.onlineNow || []);
        setTopVisitors(res.topVisitors || []);
      } catch (err) {
        if (!silent) {
          pushToast({
            message: err instanceof ApiError ? err.message : 'Erro ao carregar lista de usuários.',
            tone: 'error',
          });
        }
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [pushToast]
  );

  const loadFeedbacks = useCallback(async () => {
    setLoadingFeedbacks(true);
    try {
      const res = await api.get<AdminFeedbacksPayload>('/admin/feedbacks');
      const items = res.feedbacks || [];
      setFeedbacks(items);
      if (res.summary) {
        setFeedbackSummary(res.summary);
      }
      setReplyDrafts((prev) => {
        const next = { ...prev };
        for (const item of items) {
          if (next[item.id] === undefined) {
            next[item.id] = item.admin_reply || '';
          }
        }
        return next;
      });
    } catch (err) {
      pushToast({
        message: err instanceof ApiError ? err.message : 'Erro ao carregar feedbacks dos usuários.',
        tone: 'error',
      });
    } finally {
      setLoadingFeedbacks(false);
    }
  }, [pushToast]);

  useEffect(() => {
    if (currentUser?.role !== 'admin') return;
    void loadUsers();
    void loadFeedbacks();
  }, [currentUser?.role, loadUsers, loadFeedbacks]);

  useEffect(() => {
    if (currentUser?.role !== 'admin' || activeTab !== 'users') return;
    const id = window.setInterval(() => {
      if (typeof document === 'undefined' || !document.hidden) {
        void loadUsers(true);
      }
    }, 20_000);
    return () => window.clearInterval(id);
  }, [currentUser?.role, activeTab, loadUsers]);

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return users;
    return users.filter((u) => {
      const haystack = `${u.display_name} ${u.username} ${u.bio || ''} ${u.last_ip || ''} ${u.last_device || ''}`.toLowerCase();
      return haystack.includes(q);
    });
  }, [users, search]);

  const totals = useMemo(() => {
    let sessionsCount = 0;
    let totalStudyHours = 0;
    for (const u of users) {
      sessionsCount += u.sessions.length;
      totalStudyHours += u.stats.studyHours || 0;
    }
    return {
      usersCount: users.length,
      sessionsCount,
      totalStudyHours: Number(totalStudyHours.toFixed(1)),
    };
  }, [users]);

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

  const filteredFeedbacks = useMemo(() => {
    const q = feedbackSearch.trim().toLowerCase();
    return feedbacks.filter((fb) => {
      if (feedbackFilter !== 'todos' && fb.status !== feedbackFilter) return false;
      if (!q) return true;
      const haystack = `${fb.title} ${fb.message} ${fb.display_name} ${fb.username} ${fb.page_context || ''} ${fb.admin_reply || ''}`.toLowerCase();
      return haystack.includes(q);
    });
  }, [feedbacks, feedbackFilter, feedbackSearch]);

  const handleUpdateFeedback = async (
    feedbackId: number,
    patch: { status?: FeedbackStatus; adminReply?: string | null },
    successMessage: string
  ) => {
    setSavingFeedbackId(feedbackId);
    try {
      await api.patch<{ feedback: UserFeedbackRecord | null }>(`/admin/feedbacks/${feedbackId}`, patch);
      pushToast({ message: successMessage, tone: 'success' });
      await loadFeedbacks();
    } catch (err) {
      pushToast({
        message: err instanceof ApiError ? err.message : 'Erro ao atualizar feedback.',
        tone: 'error',
      });
    } finally {
      setSavingFeedbackId(null);
    }
  };

  const handleConfirmDeleteFeedback = async () => {
    if (!deleteFeedbackTarget) return;
    setDeletingFeedback(true);
    try {
      await api.del(`/admin/feedbacks/${deleteFeedbackTarget.id}`);
      setDeleteFeedbackTarget(null);
      pushToast({ message: 'Feedback removido.', tone: 'info' });
      await loadFeedbacks();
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
          Somente o perfil administrador pode visualizar usuários, senhas e dispositivos conectados.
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

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="rounded-[22px] liquid-glass p-5 sm:p-6 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-[var(--accent)]" />
            <h1 className="text-xl font-display font-bold">Administração de Perfis & Acessos</h1>
          </div>
          <p className="text-xs text-[var(--text-secondary)]">
            Gerencie usuários, acompanhe estatísticas individuais, visualize senhas de perfis comuns e controle dispositivos e IPs conectados.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => navigate('/ranking')}
            className="px-3.5 py-2 rounded-full bg-[var(--surface-2)] border border-[var(--border-hairline)] hover:border-[var(--accent)] text-xs font-semibold inline-flex items-center gap-1.5"
          >
            <Trophy className="w-3.5 h-3.5 text-[var(--accent)]" /> Ver Ranking
          </button>
          <button
            type="button"
            onClick={() => {
              void loadUsers();
              void loadFeedbacks();
            }}
            disabled={loading || loadingFeedbacks}
            className="px-3.5 py-2 rounded-full bg-[var(--surface-2)] border border-[var(--border-hairline)] hover:border-[var(--accent)] text-xs font-semibold inline-flex items-center gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading || loadingFeedbacks ? 'animate-spin' : ''}`} /> Atualizar
          </button>
          <button
            type="button"
            onClick={openCreateModal}
            className="px-4 py-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold inline-flex items-center gap-1.5 shadow"
          >
            <UserPlus className="w-4 h-4" /> Adicionar usuário
          </button>
        </div>
      </div>

      {/* Admin Tabs: Perfis & Acessos | Feedbacks dos Usuários */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setActiveTab('users')}
          className={`px-4 py-2 rounded-full text-xs font-semibold inline-flex items-center gap-2 border transition-colors ${
            activeTab === 'users'
              ? 'bg-[var(--accent)] text-[var(--accent-fg)] border-transparent shadow-sm'
              : 'liquid-glass border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
          }`}
        >
          <Users className="w-3.5 h-3.5" />
          <span>Perfis & Acessos</span>
          <span className="font-mono-tabular opacity-80">({totals.usersCount})</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('feedbacks')}
          className={`px-4 py-2 rounded-full text-xs font-semibold inline-flex items-center gap-2 border transition-colors ${
            activeTab === 'feedbacks'
              ? 'bg-[var(--accent)] text-[var(--accent-fg)] border-transparent shadow-sm'
              : 'liquid-glass border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
          }`}
        >
          <MessageSquare className="w-3.5 h-3.5" />
          <span>Feedbacks dos Usuários</span>
          {feedbackSummary.newCount > 0 ? (
            <span
              className={`px-1.5 py-0.5 rounded-full text-[10px] font-mono-tabular font-bold ${
                activeTab === 'feedbacks'
                  ? 'bg-white/20 text-white'
                  : 'bg-[var(--accent-soft)] text-[var(--accent)]'
              }`}
            >
              {feedbackSummary.newCount} novo{feedbackSummary.newCount > 1 ? 's' : ''}
            </span>
          ) : (
            <span className="font-mono-tabular opacity-80">({feedbackSummary.total})</span>
          )}
        </button>
      </div>

      {activeTab === 'users' ? (
        <>
      {/* Live Presence (Computador / Celular) & Top Visitors Spotlight */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-7 rounded-[22px] liquid-glass p-4 sm:p-5 space-y-3 border border-[var(--border-hairline)]">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span
                className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                  onlineNow.length > 0 ? 'bg-[var(--semantic-success)] animate-pulse' : 'bg-[var(--text-tertiary)]/50'
                }`}
              />
              <h2 className="text-sm font-display font-bold truncate">
                Com o site aberto agora
              </h2>
            </div>
            <span className="text-xs font-mono-tabular font-semibold text-[var(--text-secondary)]">
              {onlineNow.length} {onlineNow.length === 1 ? 'online' : 'online'}
            </span>
          </div>

          {onlineNow.length === 0 ? (
            <p className="text-xs text-[var(--text-tertiary)]">
              Nenhuma sessão ativa detectada nos últimos segundos.
            </p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {onlineNow.map((item) => (
                <div
                  key={item.user_id}
                  className="rounded-xl bg-[var(--surface-2)]/70 border border-[var(--border-hairline)] px-3 py-2.5 flex items-center justify-between gap-2.5"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="relative shrink-0">
                      <UserAvatar
                        displayName={item.display_name}
                        color={item.avatar_color}
                        avatarUrl={item.avatar_url}
                        size="md"
                      />
                      <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-[var(--semantic-success)] border-2 border-[var(--surface-1)]" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-semibold truncate">{item.display_name}</div>
                      <div className="text-[11px] font-mono text-[var(--text-tertiary)] truncate">
                        @{item.username}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-end gap-1 shrink-0">
                    {item.device_types.includes('desktop') && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[var(--surface-1)] border border-[var(--border-hairline)] text-[10.5px] font-medium text-[var(--text-primary)]">
                        <Monitor className="w-3 h-3 text-[var(--accent)]" />
                        <span>Computador</span>
                      </span>
                    )}
                    {item.device_types.includes('mobile') && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[var(--surface-1)] border border-[var(--border-hairline)] text-[10.5px] font-medium text-[var(--text-primary)]">
                        <Smartphone className="w-3 h-3 text-[var(--accent)]" />
                        <span>Celular</span>
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="lg:col-span-5 rounded-[22px] liquid-glass p-4 sm:p-5 space-y-3 border border-[var(--border-hairline)]">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Trophy className="w-4 h-4 text-[var(--accent)] shrink-0" />
              <h2 className="text-sm font-display font-bold truncate">Quem mais acessa o site</h2>
            </div>
            <span className="text-[11px] text-[var(--text-tertiary)] font-mono-tabular">Total de acessos</span>
          </div>

          {topVisitors.length === 0 || topVisitors[0].access_count === 0 ? (
            <p className="text-xs text-[var(--text-tertiary)]">
              Os acessos começam a ser contabilizados assim que os usuários abrem o site.
            </p>
          ) : (
            <div className="space-y-2">
              {topVisitors.slice(0, 4).map((v, idx) => (
                <div
                  key={v.user_id}
                  className={`rounded-xl px-3 py-2 flex items-center justify-between gap-2.5 border ${
                    idx === 0
                      ? 'bg-[var(--accent-soft)]/45 border-[var(--accent)]/35'
                      : 'bg-[var(--surface-2)]/60 border-[var(--border-hairline)]/80'
                  }`}
                >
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
                      <div className="text-xs font-semibold truncate">{v.display_name}</div>
                      <div className="text-[10.5px] text-[var(--text-tertiary)] font-mono-tabular flex items-center gap-2">
                        <span className="inline-flex items-center gap-0.5">
                          <Monitor className="w-3 h-3" /> {v.desktop_access_count}
                        </span>
                        <span className="inline-flex items-center gap-0.5">
                          <Smartphone className="w-3 h-3" /> {v.mobile_access_count}
                        </span>
                      </div>
                    </div>
                  </div>
                  <div className="text-right font-mono-tabular shrink-0">
                    <div className="text-xs font-bold text-[var(--text-primary)]">{v.access_count}</div>
                    <div className="text-[10px] text-[var(--text-tertiary)]">acessos</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* KPI Summary */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="rounded-[20px] liquid-glass p-4 flex items-center justify-between gap-3">
          <div>
            <div className="text-xs text-[var(--text-secondary)]">Perfis cadastrados</div>
            <div className="text-2xl font-mono-tabular font-bold mt-1">{totals.usersCount}</div>
          </div>
          <div className="w-10 h-10 rounded-xl bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center">
            <Users className="w-5 h-5" />
          </div>
        </div>
        <div className="rounded-[20px] liquid-glass p-4 flex items-center justify-between gap-3">
          <div>
            <div className="text-xs text-[var(--text-secondary)]">Sessões / IPs ativos</div>
            <div className="text-2xl font-mono-tabular font-bold mt-1">{totals.sessionsCount}</div>
          </div>
          <div className="w-10 h-10 rounded-xl bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center">
            <Laptop className="w-5 h-5" />
          </div>
        </div>
        <div className="rounded-[20px] liquid-glass p-4 flex items-center justify-between gap-3">
          <div>
            <div className="text-xs text-[var(--text-secondary)]">Horas estudadas (todos)</div>
            <div className="text-2xl font-mono-tabular font-bold mt-1">{totals.totalStudyHours}h</div>
          </div>
          <div className="w-10 h-10 rounded-xl bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center">
            <ShieldCheck className="w-5 h-5" />
          </div>
        </div>
      </div>

      {/* Search */}
      <div className="relative max-w-md">
        <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--text-tertiary)]" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Buscar por nome, @usuário, IP ou navegador..."
          className="w-full pl-10 pr-4 py-2.5 rounded-full liquid-glass text-xs focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
        />
      </div>

      {/* User Cards */}
      {loading && users.length === 0 ? (
        <div className="rounded-[20px] liquid-glass p-10 text-center text-xs text-[var(--text-secondary)]">
          Carregando perfis...
        </div>
      ) : filteredUsers.length === 0 ? (
        <div className="rounded-[20px] liquid-glass p-10 text-center text-xs text-[var(--text-secondary)]">
          Nenhum perfil encontrado para essa busca.
        </div>
      ) : (
        <div className="space-y-4">
          {filteredUsers.map((u) => {
            const isSelf = u.id === currentUser.id;
            const revealed = revealedSecrets[u.id];
            return (
              <div
                key={u.id}
                className="rounded-[22px] liquid-glass p-5 space-y-4 border border-[var(--border-hairline)]"
              >
                <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                  {/* Identity */}
                  <div className="flex items-start gap-3.5 min-w-0">
                    <div className="relative shrink-0">
                      <UserAvatar
                        displayName={u.display_name}
                        color={u.avatar_color}
                        avatarUrl={u.avatar_url}
                        size="lg"
                        rounded="2xl"
                        className="w-12 h-12 text-base"
                      />
                      {u.is_online && (
                        <span
                          title="Site aberto agora"
                          className="absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full bg-[var(--semantic-success)] border-2 border-[var(--surface-1)]"
                        />
                      )}
                    </div>
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-base font-display font-bold truncate">{u.display_name}</h2>
                        <span className="text-xs font-mono text-[var(--text-tertiary)]">@{u.username}</span>
                        {u.role === 'admin' ? (
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--accent)]">
                            <ShieldCheck className="w-3.5 h-3.5" /> Administrador
                          </span>
                        ) : (
                          <span className="text-[11px] text-[var(--text-secondary)]">Usuário</span>
                        )}
                        {u.is_online && (
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--semantic-success)]">
                            · Online ({u.online_device_types?.includes('mobile') && !u.online_device_types?.includes('desktop') ? 'Celular' : u.online_device_types?.includes('desktop') && u.online_device_types?.includes('mobile') ? 'PC + Celular' : 'Computador'})
                          </span>
                        )}
                        {isSelf && (
                          <span className="text-[11px] font-semibold text-[var(--semantic-success)]">· Você</span>
                        )}
                      </div>
                      {u.bio && <p className="text-xs text-[var(--text-secondary)]">{u.bio}</p>}
                      <div className="text-[11px] text-[var(--text-tertiary)] flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span>Base: <strong className="font-mono text-[var(--text-secondary)]">{u.db_key}</strong></span>
                        <span>·</span>
                        <span>Último login: {formatDateTimeBR(u.last_login_at)}</span>
                        {u.last_ip && (
                          <>
                            <span>·</span>
                            <span>Último IP: <strong className="font-mono text-[var(--text-secondary)]">{u.last_ip}</strong></span>
                          </>
                        )}
                        {u.last_device && (
                          <>
                            <span>·</span>
                            <span>{u.last_device}</span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Actions */}
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {u.role !== 'admin' && (
                      <button
                        type="button"
                        disabled={revealingId === u.id}
                        onClick={() => void handleToggleReveal(u)}
                        className="px-3 py-1.5 rounded-full bg-[var(--surface-2)] border border-[var(--border-hairline)] hover:border-[var(--accent)] text-xs font-medium inline-flex items-center gap-1.5"
                      >
                        {revealed !== undefined ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5 text-[var(--accent)]" />}
                        <span>{revealed !== undefined ? 'Ocultar senha' : 'Ver senha'}</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => openPasswordModal(u)}
                      className="px-3 py-1.5 rounded-full bg-[var(--surface-2)] border border-[var(--border-hairline)] hover:border-[var(--accent)] text-xs font-medium inline-flex items-center gap-1.5"
                    >
                      <KeyRound className="w-3.5 h-3.5" /> Redefinir senha
                    </button>

                    <button
                      type="button"
                      onClick={() => openEditModal(u)}
                      className="px-3 py-1.5 rounded-full bg-[var(--surface-2)] border border-[var(--border-hairline)] hover:border-[var(--accent)] text-xs font-medium inline-flex items-center gap-1.5"
                    >
                      <Pencil className="w-3.5 h-3.5" /> Editar
                    </button>

                    <button
                      type="button"
                      disabled={isSelf}
                      title={isSelf ? 'Você não pode remover o próprio perfil administrador.' : 'Remover usuário'}
                      onClick={() => setDeleteTarget(u)}
                      className="px-3 py-1.5 rounded-full bg-[var(--surface-2)] border border-[var(--semantic-error)]/35 text-[var(--semantic-error)] hover:bg-[var(--semantic-error)]/10 text-xs font-medium inline-flex items-center gap-1.5 disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> Remover
                    </button>
                  </div>
                </div>

                {/* Revealed Secret Box (non-admin only) */}
                {revealed !== undefined && u.role !== 'admin' && (
                  <div className="rounded-2xl bg-[var(--surface-2)]/90 border border-[var(--accent)]/35 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2">
                      <KeyRound className="w-4 h-4 text-[var(--accent)] shrink-0" />
                      <span className="text-[var(--text-secondary)]">Senha atual:</span>
                      <code className="px-2 py-0.5 rounded-lg bg-[var(--surface-1)] border border-[var(--border-hairline)] font-mono font-semibold text-[var(--text-primary)]">
                        {revealed}
                      </code>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleCopySecret(u.id, revealed)}
                      className="px-2.5 py-1 rounded-full bg-[var(--surface-1)] border border-[var(--border-hairline)] hover:border-[var(--accent)] text-[11px] font-medium inline-flex items-center gap-1"
                    >
                      {copiedId === u.id ? (
                        <>
                          <Check className="w-3 h-3 text-[var(--semantic-success)]" /> Copiada
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3" /> Copiar
                        </>
                      )}
                    </button>
                  </div>
                )}

                {u.role === 'admin' && (
                  <div className="text-[11px] text-[var(--text-tertiary)] flex items-center gap-1.5">
                    <ShieldCheck className="w-3.5 h-3.5 text-[var(--accent)]" />
                    <span>A senha de administrador usa hash criptográfico irreversível e nunca fica exposta em texto.</span>
                  </div>
                )}

                {/* Per-user isolated workspace stats */}
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                  {[
                    ['Horas', `${u.stats.studyHours}h`],
                    ['Sessões', String(u.stats.sessionsCount)],
                    ['Simulados', String(u.stats.examsCount)],
                    ['Redações', String(u.stats.essaysCount)],
                    ['Tarefas', String(u.stats.tasksCount)],
                  ].map(([lbl, val]) => (
                    <div
                      key={lbl}
                      className="rounded-xl bg-[var(--surface-2)]/70 border border-[var(--border-hairline)]/70 px-3 py-2 flex items-center justify-between"
                    >
                      <span className="text-[11px] text-[var(--text-tertiary)]">{lbl}</span>
                      <span className="text-xs font-mono-tabular font-bold">{val}</span>
                    </div>
                  ))}
                </div>

                {/* Active devices / IP sessions */}
                <div className="pt-2 border-t border-[var(--border-hairline)]/60 space-y-2">
                  <div className="text-xs font-semibold text-[var(--text-secondary)] flex items-center gap-1.5">
                    <Laptop className="w-3.5 h-3.5 text-[var(--accent)]" />
                    <span>Dispositivos e IPs conectados ({u.sessions.length})</span>
                  </div>
                  {u.sessions.length === 0 ? (
                    <div className="text-[11px] text-[var(--text-tertiary)]">Nenhuma sessão ativa no momento.</div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                      {u.sessions.map((s) => (
                        <div
                          key={s.id}
                          className="rounded-xl bg-[var(--surface-2)]/75 border border-[var(--border-hairline)] px-3 py-2 flex items-center justify-between gap-2 text-xs"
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
                            className="px-2.5 py-1 rounded-full bg-[var(--surface-1)] border border-[var(--border-hairline)] hover:border-[var(--semantic-error)] text-[11px] font-medium text-[var(--semantic-error)] inline-flex items-center gap-1 shrink-0"
                          >
                            <LogOut className="w-3 h-3" /> Desconectar
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
        </>
      ) : (
        <div className="space-y-5">
          {/* Feedback Summary Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {[
              { label: 'Total recebidos', val: feedbackSummary.total },
              { label: 'Novos', val: feedbackSummary.newCount },
              { label: 'Em análise / Planejados', val: feedbackSummary.inAnalysisCount + feedbackSummary.plannedCount },
              { label: 'Implementados', val: feedbackSummary.implementedCount },
            ].map((item) => (
              <div key={item.label} className="rounded-[20px] liquid-glass p-4">
                <div className="text-xs text-[var(--text-secondary)]">{item.label}</div>
                <div className="text-2xl font-mono-tabular font-bold mt-1">{item.val}</div>
              </div>
            ))}
          </div>

          {/* Filter & Search */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {[
                { key: 'todos', label: 'Todos' },
                { key: 'novo', label: 'Novos' },
                { key: 'em_analise', label: 'Em análise' },
                { key: 'planejado', label: 'Planejados' },
                { key: 'implementado', label: 'Implementados' },
                { key: 'arquivado', label: 'Arquivados' },
              ].map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => setFeedbackFilter(opt.key as 'todos' | FeedbackStatus)}
                  className={`px-3 py-1.5 rounded-full text-xs font-medium border transition-colors ${
                    feedbackFilter === opt.key
                      ? 'bg-[var(--accent-soft)] border-[var(--accent)]/50 text-[var(--accent)]'
                      : 'bg-[var(--surface-2)]/70 border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <div className="relative w-full md:max-w-xs">
              <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--text-tertiary)]" />
              <input
                type="text"
                value={feedbackSearch}
                onChange={(e) => setFeedbackSearch(e.target.value)}
                placeholder="Buscar por usuário, assunto ou texto..."
                className="w-full pl-10 pr-4 py-2 rounded-full liquid-glass text-xs focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
              />
            </div>
          </div>

          {loadingFeedbacks && feedbacks.length === 0 ? (
            <div className="rounded-[20px] liquid-glass p-10 text-center text-xs text-[var(--text-secondary)]">
              Carregando feedbacks recebidos...
            </div>
          ) : filteredFeedbacks.length === 0 ? (
            <div className="rounded-[20px] liquid-glass p-10 text-center space-y-2">
              <MessageSquare className="w-8 h-8 text-[var(--text-tertiary)] mx-auto" />
              <div className="text-sm font-semibold">Nenhum feedback encontrado</div>
              <p className="text-xs text-[var(--text-tertiary)]">
                Quando os usuários enviarem sugestões ou relatos pela aba Feedbacks, eles aparecerão exclusivamente aqui para você.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {filteredFeedbacks.map((fb) => {
                const catMeta = FEEDBACK_CATEGORY_META[fb.category] || FEEDBACK_CATEGORY_META.melhoria;
                const CatIcon = catMeta.icon;
                const draftReply = replyDrafts[fb.id] ?? fb.admin_reply ?? '';
                const isBusy = savingFeedbackId === fb.id;

                return (
                  <div
                    key={fb.id}
                    className="rounded-[22px] liquid-glass p-5 space-y-4 border border-[var(--border-hairline)]"
                  >
                    <div className="flex flex-col md:flex-row md:items-start justify-between gap-3">
                      <div className="flex items-start gap-3 min-w-0">
                        <UserAvatar
                          displayName={fb.display_name}
                          color={fb.avatar_color}
                          avatarUrl={fb.avatar_url}
                          size="md"
                          rounded="xl"
                          className="w-10 h-10"
                        />
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-bold">{fb.display_name}</span>
                            <span className="text-xs font-mono text-[var(--text-tertiary)]">@{fb.username}</span>
                            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--accent)]">
                              <CatIcon className="w-3.5 h-3.5" />
                              {catMeta.label}
                            </span>
                            {fb.page_context && (
                              <span className="text-[11px] text-[var(--text-tertiary)]">· {fb.page_context}</span>
                            )}
                            {fb.rating !== null && (
                              <span className="inline-flex items-center gap-0.5 text-[11px] text-amber-400 font-semibold">
                                <Star className="w-3 h-3 fill-amber-400" />
                                {fb.rating}/5
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-[var(--text-tertiary)]">
                            Recebido em {formatDateTimeBR(fb.created_at)}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <div className="w-40">
                          <LiquidSelect
                            ariaLabel="Status do feedback"
                            disabled={isBusy}
                            value={fb.status}
                            onChange={(nextStatus) =>
                              void handleUpdateFeedback(
                                fb.id,
                                { status: nextStatus as FeedbackStatus },
                                'Status do feedback atualizado.'
                              )
                            }
                            options={FEEDBACK_STATUS_OPTIONS}
                            className="w-full"
                          />
                        </div>
                        <button
                          type="button"
                          onClick={() => setDeleteFeedbackTarget(fb)}
                          aria-label="Excluir feedback"
                          title="Excluir feedback"
                          className="p-2 rounded-full bg-[var(--surface-2)] border border-[var(--semantic-error)]/35 text-[var(--semantic-error)] hover:bg-[var(--semantic-error)]/10"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    <div className="rounded-2xl bg-[var(--surface-2)]/65 border border-[var(--border-hairline)]/80 p-4 space-y-1.5">
                      <h3 className="text-sm font-semibold text-[var(--text-primary)]">{fb.title}</h3>
                      <p className="text-xs text-[var(--text-secondary)] whitespace-pre-wrap leading-relaxed">
                        {fb.message}
                      </p>
                    </div>

                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        type="text"
                        maxLength={1500}
                        value={draftReply}
                        onChange={(e) =>
                          setReplyDrafts((prev) => ({
                            ...prev,
                            [fb.id]: e.target.value,
                          }))
                        }
                        placeholder="Escreva uma resposta ou observação para este usuário (opcional)..."
                        className="flex-1 px-3.5 py-2 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] focus:border-[var(--accent)] focus:outline-none text-xs"
                      />
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() =>
                          void handleUpdateFeedback(
                            fb.id,
                            { adminReply: draftReply.trim() || null },
                            'Resposta salva no feedback.'
                          )
                        }
                        className="px-4 py-2 rounded-full bg-[var(--surface-2)] border border-[var(--border-hairline)] hover:border-[var(--accent)] text-xs font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-50 shrink-0"
                      >
                        <Send className="w-3.5 h-3.5 text-[var(--accent)]" />
                        <span>{isBusy ? 'Salvando...' : 'Salvar resposta'}</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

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
          <h2 className="text-base font-display font-bold text-[var(--semantic-error)]">Remover perfil</h2>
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
          Tem certeza que deseja remover o perfil <strong>{deleteTarget?.display_name}</strong> (@{deleteTarget?.username})? Todas as sessões ativas desse usuário serão desconectadas imediatamente.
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
            {deletingUser ? 'Removendo...' : 'Confirmar remoção'}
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
    </div>
  );
}
