import React, { useCallback, useEffect, useState } from 'react';
import {
  Bug,
  CheckCircle2,
  Clock,
  Lightbulb,
  MessageSquare,
  MessageSquarePlus,
  Send,
  ShieldCheck,
  Sparkles,
  Star,
  Wrench,
} from 'lucide-react';
import { api, ApiError } from '../lib/api';
import { LiquidSelect } from '../components/LiquidSelect';
import { useAppStore } from '../stores/useAppStore';
import type { FeedbackCategory, FeedbackStatus, UserFeedbackRecord } from '../shared/types';

const CATEGORY_OPTIONS: Array<{
  value: FeedbackCategory;
  label: string;
  hint: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  {
    value: 'melhoria',
    label: 'Melhoria',
    hint: 'Ajustar algo que já existe',
    icon: Wrench,
  },
  {
    value: 'novo_recurso',
    label: 'Novo recurso',
    hint: 'Sugerir função nova no sistema',
    icon: Lightbulb,
  },
  {
    value: 'bug',
    label: 'Relatar erro',
    hint: 'Algo não funcionou como esperado',
    icon: Bug,
  },
  {
    value: 'outro',
    label: 'Outro',
    hint: 'Comentário geral ou dúvida',
    icon: MessageSquare,
  },
];

const AREA_OPTIONS = [
  { value: '', label: 'Geral / Plataforma' },
  { value: 'Timer e Estudo em Tempo Real', label: 'Timer e Estudo em Tempo Real' },
  { value: 'Cronograma Semanal', label: 'Cronograma Semanal' },
  { value: 'Simulados e Gabaritos', label: 'Simulados e Gabaritos' },
  { value: 'Redações e Repertórios', label: 'Redações e Repertórios' },
  { value: 'Estatísticas e Ranking', label: 'Estatísticas e Ranking' },
  { value: 'Livros e Leituras', label: 'Livros e Leituras' },
  { value: 'Conteúdos, Erros e Revisões', label: 'Conteúdos, Erros e Revisões' },
  { value: 'Calendário e To-Do', label: 'Calendário e To-Do' },
];

const STATUS_META: Record<FeedbackStatus, { label: string; toneClass: string }> = {
  novo: {
    label: 'Enviado · Aguardando análise',
    toneClass: 'bg-[var(--accent-soft)] text-[var(--accent)] border-[var(--accent)]/35',
  },
  em_analise: {
    label: 'Em análise',
    toneClass: 'bg-sky-500/12 text-sky-400 border-sky-500/35',
  },
  planejado: {
    label: 'Planejado',
    toneClass: 'bg-violet-500/12 text-violet-400 border-violet-500/35',
  },
  implementado: {
    label: 'Implementado',
    toneClass: 'bg-emerald-500/12 text-emerald-400 border-emerald-500/35',
  },
  arquivado: {
    label: 'Arquivado',
    toneClass: 'bg-[var(--surface-2)] text-[var(--text-tertiary)] border-[var(--border-hairline)]',
  },
};

function formatDateTimeBR(ts: number): string {
  try {
    return new Intl.DateTimeFormat('pt-BR', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(ts));
  } catch {
    return '—';
  }
}

export function FeedbacksPage() {
  const { currentUser, navigate, pushToast } = useAppStore();

  const [category, setCategory] = useState<FeedbackCategory>('melhoria');
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [pageContext, setPageContext] = useState('');
  const [rating, setRating] = useState<number | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [myFeedbacks, setMyFeedbacks] = useState<UserFeedbackRecord[]>([]);
  const [loadingList, setLoadingList] = useState(true);

  const loadMine = useCallback(async () => {
    setLoadingList(true);
    try {
      const res = await api.get<{ feedbacks: UserFeedbackRecord[] }>('/auth/feedbacks/mine');
      setMyFeedbacks(res.feedbacks || []);
    } catch (err) {
      pushToast({
        message: err instanceof ApiError ? err.message : 'Não foi possível carregar seus feedbacks.',
        tone: 'error',
      });
    } finally {
      setLoadingList(false);
    }
  }, [pushToast]);

  useEffect(() => {
    void loadMine();
  }, [loadMine]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedTitle = title.trim();
    const trimmedMsg = message.trim();

    if (trimmedTitle.length < 3) {
      pushToast({ message: 'Informe um título com pelo menos 3 caracteres.', tone: 'warning' });
      return;
    }
    if (trimmedMsg.length < 5) {
      pushToast({ message: 'Descreva seu feedback com pelo menos 5 caracteres.', tone: 'warning' });
      return;
    }

    setSubmitting(true);
    try {
      const res = await api.post<{ feedback: UserFeedbackRecord | null }>('/auth/feedbacks', {
        category,
        title: trimmedTitle,
        message: trimmedMsg,
        pageContext: pageContext || null,
        rating,
      });

      if (res.feedback) {
        setMyFeedbacks((prev) => [res.feedback!, ...prev]);
      } else {
        await loadMine();
      }

      setTitle('');
      setMessage('');
      setPageContext('');
      setRating(null);
      pushToast({
        message: 'Feedback enviado com sucesso para o administrador!',
        tone: 'success',
      });
    } catch (err) {
      pushToast({
        message: err instanceof ApiError ? err.message : 'Não foi possível enviar o feedback.',
        tone: 'error',
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="rounded-[24px] liquid-glass p-5 sm:p-6 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <MessageSquarePlus className="w-5 h-5 text-[var(--accent)]" />
            <h1 className="text-xl sm:text-2xl font-display font-bold tracking-tight">
              Feedbacks e Sugestões
            </h1>
          </div>
          <p className="text-xs sm:text-sm text-[var(--text-secondary)]">
            Envie ideias de novos recursos, melhorias ou problemas encontrados diretamente para o administrador da plataforma.
          </p>
        </div>

        {currentUser?.role === 'admin' && (
          <button
            type="button"
            onClick={() => navigate('/admin?tab=feedbacks')}
            className="px-4 py-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold inline-flex items-center gap-1.5 shadow hover:opacity-95"
          >
            <ShieldCheck className="w-4 h-4" />
            <span>Ver feedbacks recebidos (Admin)</span>
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Form Card */}
        <form
          onSubmit={handleSubmit}
          className="lg:col-span-6 rounded-[24px] liquid-glass p-5 sm:p-6 space-y-5 border border-[var(--border-hairline)]"
        >
          <div className="space-y-1">
            <h2 className="text-base font-display font-bold flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[var(--accent)]" />
              <span>Enviar novo feedback</span>
            </h2>
            <p className="text-xs text-[var(--text-tertiary)]">
              Suas mensagens vão diretamente para a caixa de entrada privada do administrador.
            </p>
          </div>

          {/* Category */}
          <div className="space-y-2">
            <span className="block text-xs font-medium text-[var(--text-secondary)]">Tipo de feedback</span>
            <div className="grid grid-cols-2 gap-2">
              {CATEGORY_OPTIONS.map((opt) => {
                const Icon = opt.icon;
                const active = category === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setCategory(opt.value)}
                    className={`p-3 rounded-2xl border text-left transition-all flex items-start gap-2.5 ${
                      active
                        ? 'bg-[var(--accent-soft)] border-[var(--accent)]/60 text-[var(--text-primary)]'
                        : 'bg-[var(--surface-2)]/70 border-[var(--border-hairline)] hover:border-[var(--accent)]/40 text-[var(--text-secondary)]'
                    }`}
                  >
                    <Icon className={`w-4 h-4 mt-0.5 shrink-0 ${active ? 'text-[var(--accent)]' : 'text-[var(--text-tertiary)]'}`} />
                    <div className="min-w-0">
                      <div className={`text-xs font-semibold ${active ? 'text-[var(--accent)]' : 'text-[var(--text-primary)]'}`}>
                        {opt.label}
                      </div>
                      <div className="text-[11px] text-[var(--text-tertiary)] leading-tight mt-0.5">
                        {opt.hint}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Title */}
          <div>
            <label htmlFor="feedback-title" className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
              Assunto / Título
            </label>
            <input
              id="feedback-title"
              type="text"
              required
              minLength={3}
              maxLength={120}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Ex.: Adicionar filtro por matéria no histórico"
              className="w-full px-3.5 py-2.5 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] focus:border-[var(--accent)] focus:outline-none text-sm"
            />
          </div>

          {/* Area & Rating */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                Área do sistema (opcional)
              </label>
              <LiquidSelect
                ariaLabel="Área do sistema relacionada ao feedback"
                value={pageContext}
                onChange={setPageContext}
                options={AREA_OPTIONS}
                className="w-full"
              />
            </div>

            <div>
              <span className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                Avaliação geral (opcional)
              </span>
              <div className="flex items-center gap-1.5 h-[40px] px-3 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)]">
                {[1, 2, 3, 4, 5].map((starVal) => {
                  const selected = rating !== null && starVal <= rating;
                  return (
                    <button
                      key={starVal}
                      type="button"
                      aria-label={`${starVal} estrela${starVal > 1 ? 's' : ''}`}
                      onClick={() => setRating((prev) => (prev === starVal ? null : starVal))}
                      className="p-1 rounded-md hover:scale-110 transition-transform"
                    >
                      <Star
                        className={`w-4 h-4 ${
                          selected ? 'text-amber-400 fill-amber-400' : 'text-[var(--text-tertiary)]'
                        }`}
                      />
                    </button>
                  );
                })}
                {rating !== null && (
                  <span className="ml-auto text-[11px] font-mono text-[var(--text-tertiary)]">{rating}/5</span>
                )}
              </div>
            </div>
          </div>

          {/* Message */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label htmlFor="feedback-message" className="text-xs font-medium text-[var(--text-secondary)]">
                Descrição detalhada
              </label>
              <span className="text-[11px] font-mono text-[var(--text-tertiary)]">{message.length}/2000</span>
            </div>
            <textarea
              id="feedback-message"
              required
              minLength={5}
              maxLength={2000}
              rows={5}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Conte o que poderia melhorar, qual recurso gostaria de ver ou o que aconteceu..."
              className="w-full px-3.5 py-2.5 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] focus:border-[var(--accent)] focus:outline-none text-sm resize-y min-h-[120px]"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full py-2.5 px-4 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-sm font-semibold flex items-center justify-center gap-2 hover:opacity-95 disabled:opacity-60 transition-opacity min-h-[44px]"
          >
            <Send className="w-4 h-4" />
            <span>{submitting ? 'Enviando...' : 'Enviar feedback'}</span>
          </button>
        </form>

        {/* User's Own History */}
        <div className="lg:col-span-6 rounded-[24px] liquid-glass p-5 sm:p-6 space-y-4 border border-[var(--border-hairline)]">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-display font-bold">Meus feedbacks enviados</h2>
              <p className="text-xs text-[var(--text-tertiary)]">
                Somente você e o administrador visualizam seus envios.
              </p>
            </div>
            <span className="px-2.5 py-1 rounded-full bg-[var(--surface-2)] border border-[var(--border-hairline)] text-xs font-mono-tabular font-semibold">
              {myFeedbacks.length}
            </span>
          </div>

          {loadingList ? (
            <div className="py-10 text-center text-xs text-[var(--text-secondary)]">
              Carregando seus envios...
            </div>
          ) : myFeedbacks.length === 0 ? (
            <div className="rounded-2xl bg-[var(--surface-2)]/55 border border-dashed border-[var(--border-hairline)] p-8 text-center space-y-2">
              <MessageSquare className="w-8 h-8 text-[var(--text-tertiary)] mx-auto" />
              <div className="text-sm font-semibold">Nenhum feedback enviado ainda</div>
              <p className="text-xs text-[var(--text-tertiary)] max-w-xs mx-auto">
                Use o formulário ao lado para enviar sugestões de recursos ou melhorias para a plataforma.
              </p>
            </div>
          ) : (
            <div className="space-y-3 max-h-[620px] overflow-y-auto pr-1">
              {myFeedbacks.map((fb) => {
                const catMeta = CATEGORY_OPTIONS.find((c) => c.value === fb.category) || CATEGORY_OPTIONS[0];
                const CatIcon = catMeta.icon;
                const statusInfo = STATUS_META[fb.status] || STATUS_META.novo;

                return (
                  <div
                    key={fb.id}
                    className="rounded-2xl bg-[var(--surface-2)]/70 border border-[var(--border-hairline)] p-4 space-y-2.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[var(--text-secondary)]">
                        <CatIcon className="w-3.5 h-3.5 text-[var(--accent)]" />
                        <span>{catMeta.label}</span>
                        {fb.page_context && (
                          <span className="text-[var(--text-tertiary)] font-normal">· {fb.page_context}</span>
                        )}
                      </span>
                      <span
                        className={`px-2.5 py-0.5 rounded-full border text-[11px] font-semibold inline-flex items-center gap-1 ${statusInfo.toneClass}`}
                      >
                        {fb.status === 'implementado' ? (
                          <CheckCircle2 className="w-3 h-3" />
                        ) : (
                          <Clock className="w-3 h-3" />
                        )}
                        {statusInfo.label}
                      </span>
                    </div>

                    <div className="space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-sm font-semibold text-[var(--text-primary)]">{fb.title}</h3>
                        {fb.rating !== null && (
                          <span className="inline-flex items-center gap-0.5 text-[11px] text-amber-400 font-semibold shrink-0">
                            <Star className="w-3 h-3 fill-amber-400" />
                            {fb.rating}/5
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-[var(--text-secondary)] whitespace-pre-wrap leading-relaxed">
                        {fb.message}
                      </p>
                    </div>

                    {fb.admin_reply && (
                      <div className="rounded-xl bg-[var(--accent-soft)]/70 border border-[var(--accent)]/30 p-3 space-y-1">
                        <div className="text-[11px] font-semibold text-[var(--accent)] flex items-center gap-1">
                          <ShieldCheck className="w-3.5 h-3.5" /> Resposta do administrador
                        </div>
                        <p className="text-xs text-[var(--text-primary)] whitespace-pre-wrap">{fb.admin_reply}</p>
                      </div>
                    )}

                    <div className="text-[11px] text-[var(--text-tertiary)] flex items-center justify-between pt-1">
                      <span>Enviado em {formatDateTimeBR(fb.created_at)}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
