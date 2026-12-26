import React, { useMemo, useState } from 'react';
import {
  Bug,
  CheckCheck,
  ChevronDown,
  ChevronUp,
  Lightbulb,
  MessageSquare,
  Search,
  Send,
  Star,
  Trash2,
  Wrench,
} from 'lucide-react';
import { LiquidSelect } from '../LiquidSelect';
import { UserAvatar } from '../UserAvatar';
import type {
  AdminFeedbacksPayload,
  FeedbackCategory,
  FeedbackCommentRecord,
  FeedbackStatus,
  UserFeedbackRecord,
} from '../../shared/types';
import { formatDateTimeBR } from './adminFormatters';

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

const QUICK_REPLIES = [
  'Recebido! Vou analisar e te aviso.',
  'Anotado para a próxima atualização!',
  'Recurso adicionado! Pode testar e me dizer o que achou.',
  'Corrigido! Obrigado por avisar.',
];

type FeedbackSort = 'recent' | 'unread' | 'rating';

interface AdminFeedbacksTabProps {
  feedbacks: UserFeedbackRecord[];
  summary: AdminFeedbacksPayload['summary'];
  loading: boolean;
  currentAdmin: { id: number; username: string; display_name: string; avatar_color: string } | null;
  focusedFeedbackId: number | null;
  feedbackCardRefs: React.MutableRefObject<Record<number, HTMLDivElement | null>>;
  replyDrafts: Record<number, string>;
  savingFeedbackId: number | null;
  deletingCommentId: number | null;
  onChangeDraft: (feedbackId: number, value: string) => void;
  onUpdateStatus: (feedbackId: number, status: FeedbackStatus) => void;
  onAddComment: (feedbackId: number) => void;
  onDeleteComment: (feedbackId: number, commentId: number) => void;
  onRequestDeleteFeedback: (fb: UserFeedbackRecord) => void;
  onMarkAllRead: () => void;
  onMarkOneRead: (feedbackId: number) => void;
}

export function AdminFeedbacksTab({
  feedbacks,
  summary,
  loading,
  currentAdmin,
  focusedFeedbackId,
  feedbackCardRefs,
  replyDrafts,
  savingFeedbackId,
  deletingCommentId,
  onChangeDraft,
  onUpdateStatus,
  onAddComment,
  onDeleteComment,
  onRequestDeleteFeedback,
  onMarkAllRead,
  onMarkOneRead,
}: AdminFeedbacksTabProps) {
  const [statusFilter, setStatusFilter] = useState<'todos' | FeedbackStatus>('todos');
  const [categoryFilter, setCategoryFilter] = useState<'todas' | FeedbackCategory>('todas');
  const [sortBy, setSortBy] = useState<FeedbackSort>('recent');
  const [search, setSearch] = useState('');
  const [expandedThreads, setExpandedThreads] = useState<Record<number, boolean>>({});

  const avgRating = useMemo(() => {
    const rated = feedbacks.filter((f) => typeof f.rating === 'number' && f.rating > 0);
    if (rated.length === 0) return null;
    const sum = rated.reduce((acc, f) => acc + Number(f.rating || 0), 0);
    return { avg: (sum / rated.length).toFixed(1), count: rated.length };
  }, [feedbacks]);

  const filteredFeedbacks = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = feedbacks.filter((fb) => {
      if (statusFilter !== 'todos' && fb.status !== statusFilter) return false;
      if (categoryFilter !== 'todas' && fb.category !== categoryFilter) return false;
      if (!q) return true;
      const commentsText = (fb.comments || []).map((c) => c.body).join(' ');
      const haystack = `${fb.title} ${fb.message} ${fb.display_name} ${fb.username} ${fb.page_context || ''} ${fb.admin_reply || ''} ${commentsText}`.toLowerCase();
      return haystack.includes(q);
    });
    return [...list].sort((a, b) => {
      if (sortBy === 'unread') {
        const ua = a.unread_notifications_count ?? 0;
        const ub = b.unread_notifications_count ?? 0;
        if (ua !== ub) return ub - ua;
      } else if (sortBy === 'rating') {
        const ra = a.rating ?? -1;
        const rb = b.rating ?? -1;
        if (ra !== rb) return rb - ra;
      }
      return b.created_at - a.created_at;
    });
  }, [feedbacks, statusFilter, categoryFilter, sortBy, search]);

  const statusTabs: Array<{ key: 'todos' | FeedbackStatus; label: string; count: number }> = [
    { key: 'todos', label: 'Todos', count: summary.total },
    { key: 'novo', label: 'Novos', count: summary.newCount },
    { key: 'em_analise', label: 'Em análise', count: summary.inAnalysisCount },
    { key: 'planejado', label: 'Planejados', count: summary.plannedCount },
    { key: 'implementado', label: 'Implementados', count: summary.implementedCount },
    { key: 'arquivado', label: 'Arquivados', count: summary.archivedCount },
  ];

  return (
    <div className="space-y-5">
      {/* KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        <div className="rounded-[20px] liquid-glass p-4 border border-[var(--border-hairline)]">
          <div className="text-[11px] text-[var(--text-secondary)]">Total recebidos</div>
          <div className="text-2xl font-mono-tabular font-bold mt-1">{summary.total}</div>
        </div>
        <div className="rounded-[20px] liquid-glass p-4 border border-[var(--border-hairline)]">
          <div className="text-[11px] text-[var(--text-secondary)]">Novos</div>
          <div className="text-2xl font-mono-tabular font-bold mt-1 text-[var(--accent)]">
            {summary.newCount}
          </div>
        </div>
        <div className="rounded-[20px] liquid-glass p-4 border border-[var(--border-hairline)]">
          <div className="text-[11px] text-[var(--text-secondary)]">Em análise / Planej.</div>
          <div className="text-2xl font-mono-tabular font-bold mt-1">
            {summary.inAnalysisCount + summary.plannedCount}
          </div>
        </div>
        <div className="rounded-[20px] liquid-glass p-4 border border-[var(--border-hairline)]">
          <div className="text-[11px] text-[var(--text-secondary)]">Implementados</div>
          <div className="text-2xl font-mono-tabular font-bold mt-1 text-[var(--semantic-success)]">
            {summary.implementedCount}
          </div>
        </div>
        <div className="rounded-[20px] liquid-glass p-4 border border-[var(--border-hairline)] col-span-2 sm:col-span-1">
          <div className="text-[11px] text-[var(--text-secondary)]">Avaliação média</div>
          <div className="text-2xl font-mono-tabular font-bold mt-1 inline-flex items-center gap-1.5">
            <Star className="w-5 h-5 text-amber-400 fill-amber-400" />
            <span>{avgRating ? avgRating.avg : '—'}</span>
            {avgRating && (
              <span className="text-[11px] font-normal text-[var(--text-tertiary)]">
                ({avgRating.count})
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Filters */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {statusTabs.map((opt) => (
              <button
                key={opt.key}
                type="button"
                onClick={() => setStatusFilter(opt.key)}
                className={`px-3 py-1.5 rounded-full text-xs font-medium border transition-colors inline-flex items-center gap-1.5 ${
                  statusFilter === opt.key
                    ? 'bg-[var(--accent-soft)] border-[var(--accent)]/50 text-[var(--accent)]'
                    : 'bg-[var(--surface-2)]/70 border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <span>{opt.label}</span>
                <span className="font-mono-tabular opacity-75">{opt.count}</span>
              </button>
            ))}
          </div>

          {(summary.unreadNotificationsCount ?? 0) > 0 && (
            <button
              type="button"
              onClick={onMarkAllRead}
              className="px-3 py-1.5 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] text-xs font-semibold inline-flex items-center gap-1.5 hover:opacity-90 whitespace-nowrap"
            >
              <CheckCheck className="w-3.5 h-3.5" />
              <span>Marcar todas como lidas ({summary.unreadNotificationsCount})</span>
            </button>
          )}
        </div>

        <div className="flex flex-col md:flex-row md:items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <div className="w-40">
              <LiquidSelect
                ariaLabel="Filtrar por categoria"
                value={categoryFilter}
                onChange={(v) => setCategoryFilter(v as 'todas' | FeedbackCategory)}
                options={[
                  { value: 'todas', label: 'Todas categorias' },
                  { value: 'bug', label: 'Bug / Erro' },
                  { value: 'melhoria', label: 'Melhoria' },
                  { value: 'novo_recurso', label: 'Novo recurso' },
                  { value: 'outro', label: 'Outro' },
                ]}
                className="w-full"
              />
            </div>
            <div className="w-40">
              <LiquidSelect
                ariaLabel="Ordenar feedbacks"
                value={sortBy}
                onChange={(v) => setSortBy(v as FeedbackSort)}
                options={[
                  { value: 'recent', label: 'Mais recentes' },
                  { value: 'unread', label: 'Não lidos primeiro' },
                  { value: 'rating', label: 'Maior nota' },
                ]}
                className="w-full"
              />
            </div>
          </div>

          <div className="relative w-full md:w-72">
            <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--text-tertiary)]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar por usuário, assunto ou texto..."
              className="w-full pl-10 pr-4 py-2 rounded-full liquid-glass text-xs focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
            />
          </div>
        </div>
      </div>

      {loading && feedbacks.length === 0 ? (
        <div className="rounded-[20px] liquid-glass p-10 text-center text-xs text-[var(--text-secondary)]">
          Carregando feedbacks recebidos...
        </div>
      ) : filteredFeedbacks.length === 0 ? (
        <div className="rounded-[20px] liquid-glass p-10 text-center space-y-2">
          <MessageSquare className="w-8 h-8 text-[var(--text-tertiary)] mx-auto" />
          <div className="text-sm font-semibold">Nenhum feedback encontrado</div>
          <p className="text-xs text-[var(--text-tertiary)]">
            Ajuste os filtros ou aguarde novas sugestões e relatos dos usuários.
          </p>
        </div>
      ) : (
        <div className="space-y-3.5">
          {filteredFeedbacks.map((fb) => {
            const catMeta = FEEDBACK_CATEGORY_META[fb.category] || FEEDBACK_CATEGORY_META.melhoria;
            const CatIcon = catMeta.icon;
            const draftComment = replyDrafts[fb.id] ?? '';
            const isBusy = savingFeedbackId === fb.id;
            const isFocused = focusedFeedbackId === fb.id;
            const hasUnread = (fb.unread_notifications_count ?? 0) > 0;
            const threadComments: FeedbackCommentRecord[] =
              fb.comments && fb.comments.length > 0
                ? fb.comments
                : fb.admin_reply
                  ? [
                      {
                        id: -fb.id,
                        feedback_id: fb.id,
                        author_user_id: currentAdmin?.id ?? 0,
                        author_username: currentAdmin?.username ?? 'admin',
                        author_display_name: currentAdmin?.display_name ?? 'Administrador',
                        author_avatar_color: currentAdmin?.avatar_color ?? '#FF7A1F',
                        author_role: 'admin',
                        body: fb.admin_reply,
                        created_at: fb.updated_at,
                      },
                    ]
                  : [];

            const defaultExpanded = isFocused || hasUnread || threadComments.length <= 2;
            const isThreadExpanded = expandedThreads[fb.id] ?? defaultExpanded;

            return (
              <div
                key={fb.id}
                ref={(el) => {
                  feedbackCardRefs.current[fb.id] = el;
                }}
                className={`rounded-[22px] liquid-glass p-4 sm:p-5 space-y-3.5 border transition-colors ${
                  isFocused || hasUnread
                    ? 'border-[var(--accent)]/60 ring-1 ring-[var(--accent)]/20'
                    : 'border-[var(--border-hairline)]'
                }`}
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
                    <div className="min-w-0 space-y-0.5">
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
                        {hasUnread && (
                          <span className="text-[11px] font-semibold text-[var(--accent)]">· Nova atividade</span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--text-tertiary)]">
                        <span>Recebido em {formatDateTimeBR(fb.created_at)}</span>
                        {hasUnread && (
                          <button
                            type="button"
                            onClick={() => onMarkOneRead(fb.id)}
                            className="font-semibold text-[var(--accent)] hover:underline"
                          >
                            · Marcar como lida
                          </button>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <div className="w-40">
                      <LiquidSelect
                        ariaLabel="Status do feedback"
                        disabled={isBusy}
                        value={fb.status}
                        onChange={(nextStatus) => onUpdateStatus(fb.id, nextStatus as FeedbackStatus)}
                        options={FEEDBACK_STATUS_OPTIONS}
                        className="w-full"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => onRequestDeleteFeedback(fb)}
                      aria-label="Excluir feedback"
                      title="Excluir feedback"
                      className="p-2 rounded-full bg-[var(--surface-2)] border border-[var(--semantic-error)]/35 text-[var(--semantic-error)] hover:bg-[var(--semantic-error)]/10"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <div className="rounded-2xl bg-[var(--surface-2)]/60 border border-[var(--border-hairline)]/80 p-3.5 space-y-1">
                  <h3 className="text-sm font-semibold text-[var(--text-primary)]">{fb.title}</h3>
                  <p className="text-xs text-[var(--text-secondary)] whitespace-pre-wrap leading-relaxed">
                    {fb.message}
                  </p>
                </div>

                {threadComments.length > 0 && (
                  <div className="space-y-2">
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedThreads((prev) => ({ ...prev, [fb.id]: !isThreadExpanded }))
                      }
                      className="text-[11px] font-semibold text-[var(--text-tertiary)] hover:text-[var(--text-primary)] inline-flex items-center gap-1"
                    >
                      {isThreadExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                      <span>
                        {isThreadExpanded ? 'Ocultar comentários' : 'Ver comentários'} ({threadComments.length})
                      </span>
                    </button>

                    {isThreadExpanded && (
                      <div className="space-y-2 pt-0.5">
                        {threadComments.map((comment) => {
                          const isAdminAuthor = comment.author_role === 'admin';
                          const isDeletingComment = deletingCommentId === comment.id;
                          return (
                            <div
                              key={comment.id}
                              className={`pl-3 pr-2 py-1.5 border-l-2 flex items-start justify-between gap-3 ${
                                isAdminAuthor ? 'border-[var(--accent)]/75' : 'border-[var(--border-hairline)]'
                              }`}
                            >
                              <div className="min-w-0 flex-1 space-y-0.5">
                                <div className="flex flex-wrap items-center gap-2 text-[11px]">
                                  <span
                                    className={`font-semibold ${
                                      isAdminAuthor ? 'text-[var(--accent)]' : 'text-[var(--text-primary)]'
                                    }`}
                                  >
                                    {isAdminAuthor
                                      ? `Administrador (${comment.author_display_name})`
                                      : `${comment.author_display_name} (@${comment.author_username})`}
                                  </span>
                                  <span className="text-[10.5px] font-mono-tabular text-[var(--text-tertiary)]">
                                    {formatDateTimeBR(comment.created_at)}
                                  </span>
                                </div>
                                <p className="text-xs text-[var(--text-primary)] whitespace-pre-wrap leading-relaxed">
                                  {comment.body}
                                </p>
                              </div>
                              {comment.id > 0 && (
                                <button
                                  type="button"
                                  disabled={isDeletingComment}
                                  onClick={() => onDeleteComment(fb.id, comment.id)}
                                  aria-label="Excluir comentário"
                                  title="Excluir comentário"
                                  className="p-1 rounded-lg text-[var(--text-tertiary)] hover:text-[var(--semantic-error)] hover:bg-[var(--semantic-error)]/10 transition-colors shrink-0 disabled:opacity-40"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                {/* Quick Reply Chips */}
                <div className="flex flex-wrap items-center gap-1.5">
                  {QUICK_REPLIES.map((tpl) => (
                    <button
                      key={tpl}
                      type="button"
                      onClick={() => onChangeDraft(fb.id, tpl)}
                      className="px-2.5 py-1 rounded-full bg-[var(--surface-2)]/70 border border-[var(--border-hairline)] hover:border-[var(--accent)]/50 text-[10.5px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors"
                    >
                      {tpl}
                    </button>
                  ))}
                </div>

                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    maxLength={1500}
                    value={draftComment}
                    onChange={(e) => onChangeDraft(fb.id, e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        onAddComment(fb.id);
                      }
                    }}
                    placeholder="Escreva uma resposta para notificar o usuário..."
                    className="flex-1 px-3.5 py-2 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] focus:border-[var(--accent)] focus:outline-none text-xs"
                  />
                  <button
                    type="button"
                    disabled={isBusy || draftComment.trim().length === 0}
                    onClick={() => onAddComment(fb.id)}
                    className="px-4 py-2 rounded-full bg-[var(--surface-2)] border border-[var(--border-hairline)] hover:border-[var(--accent)] text-xs font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-50 shrink-0"
                  >
                    <Send className="w-3.5 h-3.5 text-[var(--accent)]" />
                    <span>{isBusy ? 'Enviando...' : 'Enviar'}</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
