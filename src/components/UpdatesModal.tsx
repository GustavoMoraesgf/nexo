import React, { useEffect, useState } from 'react';
import {
  BarChart3,
  Check,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  Info,
  Lock,
  Megaphone,
  MessageSquareText,
  Plus,
  Send,
  Sparkles,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';
import { api } from '../lib/api';
import { useAppStore } from '../stores/useAppStore';
import type {
  AppSurveyRecord,
  AppUpdateCategory,
  AppUpdatesPayload,
  SurveyQuestionType,
} from '../shared/types';
import { SpringModal } from './MotionPrimitives';
import { LiquidSelect } from './LiquidSelect';
import { UserAvatar } from './UserAvatar';

const CATEGORY_LABEL: Record<AppUpdateCategory, { label: string; colorClass: string }> = {
  recurso: { label: 'Novo recurso', colorClass: 'text-[var(--accent)]' },
  melhoria: { label: 'Melhoria', colorClass: 'text-[#22C55E]' },
  correcao: { label: 'Correção', colorClass: 'text-[#F59E0B]' },
  aviso: { label: 'Aviso', colorClass: 'text-[#38BDF8]' },
};

const QUESTION_TYPE_LABEL: Record<SurveyQuestionType, string> = {
  single_choice: 'Escolha única',
  multi_choice: 'Múltipla escolha',
  text: 'Texto aberto',
};

type AdminComposerMode = 'text' | 'full' | 'survey';

function formatPublishedDate(ts: number): string {
  try {
    return new Date(ts).toLocaleDateString('pt-BR', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return '';
  }
}

interface SurveyCardProps {
  survey: AppSurveyRecord;
  isAdmin: boolean;
  onRespond: (surveyId: number, body: { selectedOptions: string[]; textAnswer?: string | null }) => Promise<void>;
  onToggleActive: (survey: AppSurveyRecord) => Promise<void>;
  onDelete: (surveyId: number) => Promise<void>;
}

function SurveyCard({ survey, isAdmin, onRespond, onToggleActive, onDelete }: SurveyCardProps) {
  const myResponse = survey.myResponse;
  const alreadyAnswered = Boolean(myResponse?.answered);

  const [editing, setEditing] = useState(!alreadyAnswered);
  const [selectedOptions, setSelectedOptions] = useState<string[]>(myResponse?.selected_options ?? []);
  const [textAnswer, setTextAnswer] = useState<string>(myResponse?.text_answer ?? '');
  const [saving, setSaving] = useState(false);
  const [resultsOpen, setResultsOpen] = useState(false);

  useEffect(() => {
    setSelectedOptions(survey.myResponse?.selected_options ?? []);
    setTextAnswer(survey.myResponse?.text_answer ?? '');
    setEditing(!survey.myResponse?.answered);
  }, [survey.id, survey.myResponse?.answered, survey.myResponse?.updated_at]);

  const toggleOption = (opt: string) => {
    if (!survey.active) return;
    if (survey.question_type === 'single_choice') {
      setSelectedOptions([opt]);
    } else {
      setSelectedOptions((prev) =>
        prev.includes(opt) ? prev.filter((item) => item !== opt) : [...prev, opt]
      );
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onRespond(survey.id, {
        selectedOptions: survey.question_type === 'text' ? [] : selectedOptions,
        textAnswer: textAnswer.trim() || null,
      });
      setEditing(false);
    } finally {
      setSaving(false);
    }
  };

  const isPendingForUser = survey.active && !alreadyAnswered;

  return (
    <article
      className={`rounded-2xl border p-4 space-y-3 transition-colors ${
        isPendingForUser
          ? 'border-[var(--accent)]/45 bg-[var(--accent-soft)]/25'
          : 'border-[var(--border-hairline)] bg-[var(--surface-2)]/45'
      }`}
    >
      {/* Header metadata + Admin actions */}
      <div className="flex items-start justify-between gap-2">
        <div className="space-y-1 min-w-0">
          <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--text-secondary)]">
            {isPendingForUser ? (
              <span className="inline-flex items-center gap-1 font-bold text-[var(--accent)]">
                <span className="w-1.5 h-1.5 rounded-full bg-[var(--accent)]" />
                Responda quando puder
              </span>
            ) : (
              <span className="font-semibold text-[var(--text-primary)]">
                {survey.active ? 'Pesquisa ativa' : 'Pesquisa encerrada'}
              </span>
            )}
            <span>·</span>
            <span>{QUESTION_TYPE_LABEL[survey.question_type]}</span>
            <span>·</span>
            <span className="font-mono-tabular text-[var(--text-tertiary)]">
              {formatPublishedDate(survey.published_at)}
            </span>
          </div>
          <h3 className="text-sm font-display font-bold text-[var(--text-primary)]">{survey.title}</h3>
          {survey.description && (
            <p className="text-xs text-[var(--text-secondary)] leading-relaxed">{survey.description}</p>
          )}
        </div>

        {isAdmin && (
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => setResultsOpen((v) => !v)}
              className="px-2.5 py-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-1)] text-[11px] font-semibold text-[var(--text-primary)] hover:border-[var(--accent)]/45 inline-flex items-center gap-1.5"
              title="Ver respostas dos usuários"
            >
              <BarChart3 className="w-3.5 h-3.5 text-[var(--accent)]" />
              <span className="font-mono-tabular">Respostas ({survey.totalResponses ?? 0})</span>
              {resultsOpen ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
            </button>
            <button
              type="button"
              onClick={() => void onToggleActive(survey)}
              title={survey.active ? 'Encerrar pesquisa' : 'Reabrir pesquisa'}
              aria-label={survey.active ? 'Encerrar pesquisa' : 'Reabrir pesquisa'}
              className="p-1.5 rounded-lg text-[var(--text-tertiary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-1)]"
            >
              {survey.active ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
            </button>
            <button
              type="button"
              onClick={() => void onDelete(survey.id)}
              title="Remover pesquisa"
              aria-label={`Remover pesquisa ${survey.title}`}
              className="p-1.5 rounded-lg text-[var(--text-tertiary)] hover:text-[var(--semantic-error)]"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* Response interaction or summary */}
      {alreadyAnswered && !editing ? (
        <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-1)]/80 px-3 py-2.5 flex items-start justify-between gap-3">
          <div className="space-y-1 min-w-0 text-xs">
            <div className="flex items-center gap-1.5 font-semibold text-[#22C55E]">
              <Check className="w-3.5 h-3.5 shrink-0" />
              <span>Sua resposta foi registrada</span>
            </div>
            {myResponse && myResponse.selected_options.length > 0 && (
              <div className="text-[var(--text-primary)] font-medium">
                {myResponse.selected_options.join(' · ')}
              </div>
            )}
            {myResponse?.text_answer && (
              <div className="text-[var(--text-secondary)] whitespace-pre-wrap leading-relaxed">
                {myResponse.text_answer}
              </div>
            )}
          </div>
          {survey.active && (
            <button
              type="button"
              onClick={() => setEditing(true)}
              className="text-[11px] font-semibold text-[var(--accent)] hover:underline shrink-0"
            >
              Alterar
            </button>
          )}
        </div>
      ) : survey.active ? (
        <form onSubmit={handleSubmit} className="space-y-2.5">
          {survey.question_type !== 'text' && survey.options.length > 0 && (
            <div className="space-y-1.5">
              {survey.options.map((opt) => {
                const selected = selectedOptions.includes(opt);
                return (
                  <button
                    key={opt}
                    type="button"
                    onClick={() => toggleOption(opt)}
                    className={`w-full text-left px-3 py-2 rounded-xl border text-xs flex items-center gap-2.5 transition-colors ${
                      selected
                        ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--text-primary)] font-semibold'
                        : 'border-[var(--border-hairline)] bg-[var(--surface-1)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--text-tertiary)]/40'
                    }`}
                  >
                    <span
                      className={`w-4 h-4 shrink-0 flex items-center justify-center border ${
                        survey.question_type === 'single_choice' ? 'rounded-full' : 'rounded-md'
                      } ${
                        selected
                          ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-fg)]'
                          : 'border-[var(--text-tertiary)]/50'
                      }`}
                    >
                      {selected && <Check className="w-2.5 h-2.5" />}
                    </span>
                    <span className="flex-1 min-w-0 break-words">{opt}</span>
                  </button>
                );
              })}
            </div>
          )}

          {(survey.question_type === 'text' || survey.allow_custom_text) && (
            <div>
              {survey.question_type !== 'text' && (
                <label className="text-[11px] text-[var(--text-secondary)] block mb-1">
                  Comentário adicional (opcional)
                </label>
              )}
              <textarea
                rows={survey.question_type === 'text' ? 3 : 2}
                value={textAnswer}
                onChange={(e) => setTextAnswer(e.target.value)}
                placeholder={
                  survey.question_type === 'text'
                    ? 'Digite sua resposta aqui...'
                    : 'Se quiser, complemente sua escolha...'
                }
                className="w-full px-3 py-2 rounded-xl bg-[var(--surface-1)] border border-[var(--border-hairline)] text-xs focus:outline-none focus:border-[var(--accent)]"
              />
            </div>
          )}

          <div className="flex items-center justify-end gap-2">
            {alreadyAnswered && (
              <button
                type="button"
                onClick={() => {
                  setSelectedOptions(myResponse?.selected_options ?? []);
                  setTextAnswer(myResponse?.text_answer ?? '');
                  setEditing(false);
                }}
                className="px-3 py-1.5 rounded-full text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                Cancelar
              </button>
            )}
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-1.5 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-60"
            >
              <Send className="w-3 h-3" />
              {saving ? 'Enviando...' : alreadyAnswered ? 'Atualizar resposta' : 'Enviar resposta'}
            </button>
          </div>
        </form>
      ) : (
        <div className="text-xs text-[var(--text-tertiary)]">Esta pesquisa foi encerrada e não aceita novas respostas.</div>
      )}

      {/* Admin-only aggregated stats & individual user responses */}
      {isAdmin && resultsOpen && (
        <div className="pt-3 border-t border-[var(--border-hairline)] space-y-3">
          {survey.question_type !== 'text' && (survey.optionStats?.length ?? 0) > 0 && (
            <div className="space-y-2">
              <div className="text-[11px] font-semibold text-[var(--text-secondary)]">
                Distribuição das escolhas
              </div>
              <div className="space-y-1.5">
                {survey.optionStats!.map((stat) => (
                  <div key={stat.option} className="space-y-1">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="text-[var(--text-primary)] truncate">{stat.option}</span>
                      <span className="font-mono-tabular text-[11px] text-[var(--text-secondary)] shrink-0">
                        {stat.count} · {stat.pct}%
                      </span>
                    </div>
                    <div className="h-1.5 rounded-full bg-[var(--surface-1)] overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[var(--accent)] transition-all duration-300"
                        style={{ width: `${stat.pct}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="space-y-1.5">
            <div className="text-[11px] font-semibold text-[var(--text-secondary)]">
              Respostas recebidas ({survey.responses?.length ?? 0})
            </div>
            {(survey.responses?.length ?? 0) === 0 ? (
              <div className="text-xs text-[var(--text-tertiary)] py-1">Nenhuma resposta registrada ainda.</div>
            ) : (
              <div className="divide-y divide-[var(--border-hairline)] rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-1)]/80">
                {survey.responses!.map((resp) => (
                  <div key={resp.id} className="px-3 py-2 text-xs space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <UserAvatar
                          displayName={resp.display_name}
                          color={resp.avatar_color || '#8B5CF6'}
                          avatarUrl={resp.avatar_url}
                          size="xs"
                          className="w-5 h-5 text-[9px]"
                        />
                        <span className="font-semibold text-[var(--text-primary)] truncate">
                          {resp.display_name}
                        </span>
                        <span className="text-[11px] text-[var(--text-tertiary)] truncate">@{resp.username}</span>
                      </div>
                      <span className="text-[10px] font-mono-tabular text-[var(--text-tertiary)] shrink-0">
                        {formatPublishedDate(resp.updated_at)}
                      </span>
                    </div>
                    {resp.selected_options.length > 0 && (
                      <div className="text-[var(--accent)] font-medium pl-4">
                        {resp.selected_options.join(' · ')}
                      </div>
                    )}
                    {resp.text_answer && (
                      <div className="text-[var(--text-secondary)] pl-4 whitespace-pre-wrap leading-relaxed">
                        {resp.text_answer}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </article>
  );
}

export function UpdatesModal() {
  const {
    currentUser,
    updatesPayload,
    updatesModalOpen,
    setUpdatesModalOpen,
    markUpdatesSeen,
    respondToSurvey,
    refreshUpdates,
    pushToast,
  } = useAppStore();

  const [composerOpen, setComposerOpen] = useState(false);
  const [composerMode, setComposerMode] = useState<AdminComposerMode>('text');

  // Shared / full update fields
  const [title, setTitle] = useState('');
  const [versionLabel, setVersionLabel] = useState('');
  const [category, setCategory] = useState<AppUpdateCategory>('recurso');
  const [summary, setSummary] = useState('');
  const [highlightsRaw, setHighlightsRaw] = useState('');

  // Survey builder fields
  const [surveyTitle, setSurveyTitle] = useState('');
  const [surveyDescription, setSurveyDescription] = useState('');
  const [surveyType, setSurveyType] = useState<SurveyQuestionType>('single_choice');
  const [surveyOptions, setSurveyOptions] = useState<string[]>(['', '']);
  const [surveyAllowCustomText, setSurveyAllowCustomText] = useState(false);

  const [submitting, setSubmitting] = useState(false);

  const updates = updatesPayload?.updates ?? [];
  const surveys = updatesPayload?.surveys ?? [];
  const unreadCount = updatesPayload?.unreadCount ?? 0;
  const pendingSurveysCount = updatesPayload?.pendingSurveysCount ?? 0;
  const totalAttention = unreadCount + pendingSurveysCount;
  const isAdmin = currentUser?.role === 'admin';

  const handleClose = async () => {
    setUpdatesModalOpen(false);
    if (unreadCount > 0 || pendingSurveysCount > 0) {
      await markUpdatesSeen({
        dismissPendingSurveys: pendingSurveysCount > 0,
      });
    }
  };

  const resetComposer = () => {
    setTitle('');
    setVersionLabel('');
    setSummary('');
    setHighlightsRaw('');
    setSurveyTitle('');
    setSurveyDescription('');
    setSurveyOptions(['', '']);
    setSurveyAllowCustomText(false);
  };

  const handlePublishUpdate = async (e: React.FormEvent) => {
    e.preventDefault();

    if (composerMode === 'text') {
      if (summary.trim().length < 2) {
        pushToast({ message: 'Digite o texto do comunicado para publicar.', tone: 'warning' });
        return;
      }
      setSubmitting(true);
      try {
        await api.post<{ payload: AppUpdatesPayload }>('/admin/updates', {
          displayMode: 'text',
          title: title.trim(),
          summary: summary.trim(),
        });
        await refreshUpdates();
        resetComposer();
        setComposerOpen(false);
        pushToast({
          message: 'Comunicado publicado! Todos os usuários verão no próximo acesso.',
          tone: 'success',
        });
      } catch (err) {
        pushToast({
          message: (err as Error).message || 'Erro ao publicar comunicado.',
          tone: 'error',
        });
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (composerMode === 'full') {
      if (!title.trim() || !summary.trim()) {
        pushToast({ message: 'Informe título e resumo da atualização.', tone: 'warning' });
        return;
      }
      const highlights = highlightsRaw
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean);

      setSubmitting(true);
      try {
        await api.post<{ payload: AppUpdatesPayload }>('/admin/updates', {
          displayMode: 'full',
          title: title.trim(),
          versionLabel: versionLabel.trim() || undefined,
          category,
          summary: summary.trim(),
          highlights,
        });
        await refreshUpdates();
        resetComposer();
        setComposerOpen(false);
        pushToast({
          message: 'Atualização publicada! Todos os usuários verão no próximo acesso.',
          tone: 'success',
        });
      } catch (err) {
        pushToast({
          message: (err as Error).message || 'Erro ao publicar atualização.',
          tone: 'error',
        });
      } finally {
        setSubmitting(false);
      }
      return;
    }

    // Survey creation
    if (surveyTitle.trim().length < 3) {
      pushToast({ message: 'Escreva a pergunta ou título da pesquisa.', tone: 'warning' });
      return;
    }
    const cleanOptions = surveyOptions.map((o) => o.trim()).filter(Boolean);
    if (surveyType !== 'text' && cleanOptions.length < 2) {
      pushToast({ message: 'Adicione pelo menos 2 opções para seleção.', tone: 'warning' });
      return;
    }

    setSubmitting(true);
    try {
      await api.post<{ payload: AppUpdatesPayload }>('/admin/surveys', {
        title: surveyTitle.trim(),
        description: surveyDescription.trim() || undefined,
        questionType: surveyType,
        options: surveyType === 'text' ? [] : cleanOptions,
        allowCustomText: surveyType !== 'text' ? surveyAllowCustomText : false,
      });
      await refreshUpdates();
      resetComposer();
      setComposerOpen(false);
      pushToast({
        message: 'Pesquisa lançada! Aparecerá para os usuários responderem.',
        tone: 'success',
      });
    } catch (err) {
      pushToast({
        message: (err as Error).message || 'Erro ao lançar pesquisa.',
        tone: 'error',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteUpdate = async (id: number) => {
    try {
      await api.del(`/admin/updates/${id}`);
      await refreshUpdates();
      pushToast({ message: 'Atualização removida.', tone: 'info' });
    } catch (err) {
      pushToast({
        message: (err as Error).message || 'Não foi possível remover a atualização.',
        tone: 'error',
      });
    }
  };

  const handleRespondSurvey = async (
    surveyId: number,
    body: { selectedOptions: string[]; textAnswer?: string | null }
  ) => {
    try {
      await respondToSurvey(surveyId, body);
      pushToast({ message: 'Resposta enviada com sucesso!', tone: 'success' });
    } catch (err) {
      pushToast({
        message: (err as Error).message || 'Não foi possível enviar sua resposta.',
        tone: 'error',
      });
      throw err;
    }
  };

  const handleToggleSurveyActive = async (survey: AppSurveyRecord) => {
    try {
      await api.patch(`/admin/surveys/${survey.id}`, { active: !survey.active });
      await refreshUpdates();
      pushToast({
        message: survey.active ? 'Pesquisa encerrada.' : 'Pesquisa reaberta para respostas.',
        tone: 'info',
      });
    } catch (err) {
      pushToast({
        message: (err as Error).message || 'Erro ao atualizar pesquisa.',
        tone: 'error',
      });
    }
  };

  const handleDeleteSurvey = async (surveyId: number) => {
    try {
      await api.del(`/admin/surveys/${surveyId}`);
      await refreshUpdates();
      pushToast({ message: 'Pesquisa removida.', tone: 'info' });
    } catch (err) {
      pushToast({
        message: (err as Error).message || 'Não foi possível remover a pesquisa.',
        tone: 'error',
      });
    }
  };

  return (
    <SpringModal
      open={updatesModalOpen}
      onClose={() => void handleClose()}
      ariaLabel="Novidades, comunicados e pesquisas da plataforma"
      zIndexClass="z-[86]"
      backdropClassName="liquid-backdrop"
      panelClassName="w-full max-w-2xl rounded-[26px] liquid-modal p-5 sm:p-6 space-y-5 max-h-[88vh] overflow-y-auto"
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-2xl bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center shrink-0">
            <Sparkles className="w-5 h-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-display font-bold tracking-tight">Novidades e Pesquisas</h2>
              {totalAttention > 0 && (
                <span className="font-mono-tabular text-[11px] font-bold text-[var(--accent)]">
                  · {totalAttention} {totalAttention === 1 ? 'pendente' : 'pendentes'}
                </span>
              )}
            </div>
            <p className="text-xs text-[var(--text-secondary)]">
              Comunicados, melhorias recentes e pesquisas rápidas da plataforma.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void handleClose()}
          aria-label="Fechar novidades"
          className="p-2 rounded-full hover:bg-[var(--surface-2)] text-[var(--text-secondary)]"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Admin Publisher Drawer */}
      {isAdmin && (
        <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-2)]/55 p-3.5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)]">
              <Megaphone className="w-4 h-4 text-[var(--accent)]" />
              <span>Anunciar nova atualização ou pesquisa (Admin)</span>
            </div>
            <button
              type="button"
              onClick={() => setComposerOpen((v) => !v)}
              className="px-3 py-1 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] text-[11px] font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              {composerOpen ? 'Fechar' : 'Publicar'}
            </button>
          </div>

          {composerOpen && (
            <form onSubmit={handlePublishUpdate} className="space-y-3 pt-2.5 border-t border-[var(--border-hairline)]">
              {/* Composer Mode Segmented Selector */}
              <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-[var(--surface-1)] border border-[var(--border-hairline)]">
                <button
                  type="button"
                  onClick={() => setComposerMode('text')}
                  className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold inline-flex items-center justify-center gap-1.5 transition-colors ${
                    composerMode === 'text'
                      ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <MessageSquareText className="w-3.5 h-3.5 shrink-0" />
                  <span>Somente texto</span>
                </button>
                <button
                  type="button"
                  onClick={() => setComposerMode('full')}
                  className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold inline-flex items-center justify-center gap-1.5 transition-colors ${
                    composerMode === 'full'
                      ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <Sparkles className="w-3.5 h-3.5 shrink-0" />
                  <span>Atualização completa</span>
                </button>
                <button
                  type="button"
                  onClick={() => setComposerMode('survey')}
                  className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold inline-flex items-center justify-center gap-1.5 transition-colors ${
                    composerMode === 'survey'
                      ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <ClipboardList className="w-3.5 h-3.5 shrink-0" />
                  <span>Lançar pesquisa</span>
                </button>
              </div>

              {composerMode === 'text' && (
                <div className="space-y-2.5">
                  <div>
                    <label className="text-[11px] font-semibold text-[var(--text-secondary)] block mb-1">
                      Título curto (opcional)
                    </label>
                    <input
                      type="text"
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      placeholder="Ex.: Aviso rápido sobre o simulado"
                      className="w-full px-3 py-2 rounded-xl bg-[var(--surface-1)] border border-[var(--border-hairline)] text-xs"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-semibold text-[var(--text-secondary)] block mb-1">
                      Mensagem para os usuários
                    </label>
                    <textarea
                      rows={3}
                      value={summary}
                      onChange={(e) => setSummary(e.target.value)}
                      placeholder="Escreva somente o texto que deseja anunciar na tela de entrada..."
                      className="w-full px-3 py-2 rounded-xl bg-[var(--surface-1)] border border-[var(--border-hairline)] text-xs"
                    />
                  </div>
                </div>
              )}

              {composerMode === 'full' && (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <div className="sm:col-span-2">
                      <label className="text-[11px] font-semibold text-[var(--text-secondary)] block mb-1">
                        Título da atualização
                      </label>
                      <input
                        type="text"
                        value={title}
                        onChange={(e) => setTitle(e.target.value)}
                        placeholder="Ex.: Nova aba Revisão de Conteúdos e melhorias no Ranking"
                        className="w-full px-3 py-2 rounded-xl bg-[var(--surface-1)] border border-[var(--border-hairline)] text-xs"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-semibold text-[var(--text-secondary)] block mb-1">
                        Categoria
                      </label>
                      <LiquidSelect
                        value={category}
                        onChange={(v) => setCategory(v as AppUpdateCategory)}
                        options={[
                          { value: 'recurso', label: 'Novo recurso' },
                          { value: 'melhoria', label: 'Melhoria' },
                          { value: 'correcao', label: 'Correção' },
                          { value: 'aviso', label: 'Aviso' },
                        ]}
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <div>
                      <label className="text-[11px] font-semibold text-[var(--text-secondary)] block mb-1">
                        Etiqueta / Período (opcional)
                      </label>
                      <input
                        type="text"
                        value={versionLabel}
                        onChange={(e) => setVersionLabel(e.target.value)}
                        placeholder="Ex.: Atualização Dez/2026"
                        className="w-full px-3 py-2 rounded-xl bg-[var(--surface-1)] border border-[var(--border-hairline)] text-xs"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="text-[11px] font-semibold text-[var(--text-secondary)] block mb-1">
                        Resumo principal
                      </label>
                      <input
                        type="text"
                        value={summary}
                        onChange={(e) => setSummary(e.target.value)}
                        placeholder="Explicação curta do que entrou no ar..."
                        className="w-full px-3 py-2 rounded-xl bg-[var(--surface-1)] border border-[var(--border-hairline)] text-xs"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="text-[11px] font-semibold text-[var(--text-secondary)] block mb-1">
                      Destaques (1 item por linha)
                    </label>
                    <textarea
                      rows={3}
                      value={highlightsRaw}
                      onChange={(e) => setHighlightsRaw(e.target.value)}
                      placeholder={'Revisão espaçada por acertos em listas\nIntegração direta com o Cronograma Semanal'}
                      className="w-full px-3 py-2 rounded-xl bg-[var(--surface-1)] border border-[var(--border-hairline)] text-xs"
                    />
                  </div>
                </>
              )}

              {composerMode === 'survey' && (
                <div className="space-y-3">
                  <div>
                    <label className="text-[11px] font-semibold text-[var(--text-secondary)] block mb-1">
                      Pergunta da pesquisa
                    </label>
                    <input
                      type="text"
                      value={surveyTitle}
                      onChange={(e) => setSurveyTitle(e.target.value)}
                      placeholder="Ex.: Qual vestibular você vai fazer este ano?"
                      className="w-full px-3 py-2 rounded-xl bg-[var(--surface-1)] border border-[var(--border-hairline)] text-xs"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="text-[11px] font-semibold text-[var(--text-secondary)] block mb-1">
                        Formato da resposta
                      </label>
                      <LiquidSelect
                        value={surveyType}
                        onChange={(v) => setSurveyType(v as SurveyQuestionType)}
                        options={[
                          { value: 'single_choice', label: 'Seleção única (1 opção)' },
                          { value: 'multi_choice', label: 'Múltipla escolha (várias)' },
                          { value: 'text', label: 'Texto aberto (usuário digita)' },
                        ]}
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-semibold text-[var(--text-secondary)] block mb-1">
                        Contexto (opcional)
                      </label>
                      <input
                        type="text"
                        value={surveyDescription}
                        onChange={(e) => setSurveyDescription(e.target.value)}
                        placeholder="Ex.: Ajuda a melhorar os editais do Nexo"
                        className="w-full px-3 py-2 rounded-xl bg-[var(--surface-1)] border border-[var(--border-hairline)] text-xs"
                      />
                    </div>
                  </div>

                  {surveyType !== 'text' && (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <label className="text-[11px] font-semibold text-[var(--text-secondary)]">
                          Opções de resposta
                        </label>
                        <button
                          type="button"
                          onClick={() => setSurveyOptions((prev) => [...prev, ''])}
                          className="text-[11px] font-semibold text-[var(--accent)] hover:underline inline-flex items-center gap-1"
                        >
                          <Plus className="w-3 h-3" />
                          Adicionar opção
                        </button>
                      </div>
                      <div className="space-y-1.5">
                        {surveyOptions.map((opt, idx) => (
                          <div key={idx} className="flex items-center gap-1.5">
                            <input
                              type="text"
                              value={opt}
                              onChange={(e) => {
                                const val = e.target.value;
                                setSurveyOptions((prev) => prev.map((item, i) => (i === idx ? val : item)));
                              }}
                              placeholder={`Opção ${idx + 1} (ex.: ${idx === 0 ? 'ENEM' : idx === 1 ? 'UniRV' : 'UFG'})`}
                              className="flex-1 px-3 py-1.5 rounded-xl bg-[var(--surface-1)] border border-[var(--border-hairline)] text-xs"
                            />
                            {surveyOptions.length > 2 && (
                              <button
                                type="button"
                                onClick={() =>
                                  setSurveyOptions((prev) => prev.filter((_, i) => i !== idx))
                                }
                                aria-label={`Remover opção ${idx + 1}`}
                                className="p-1.5 rounded-lg text-[var(--text-tertiary)] hover:text-[var(--semantic-error)]"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        ))}
                      </div>

                      <label className="inline-flex items-center gap-2 text-xs text-[var(--text-secondary)] cursor-pointer select-none pt-1">
                        <input
                          type="checkbox"
                          checked={surveyAllowCustomText}
                          onChange={(e) => setSurveyAllowCustomText(e.target.checked)}
                          className="rounded border-[var(--border-hairline)] accent-[var(--accent)]"
                        />
                        <span>Permitir também um campo de texto opcional ("Outro / comentário")</span>
                      </label>
                    </div>
                  )}
                </div>
              )}

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold disabled:opacity-60"
                >
                  {submitting
                    ? 'Publicando...'
                    : composerMode === 'survey'
                      ? 'Lançar pesquisa para todos'
                      : composerMode === 'text'
                        ? 'Enviar comunicado de texto'
                        : 'Publicar atualização para todos'}
                </button>
              </div>
            </form>
          )}
        </div>
      )}

      {/* Active Surveys Section */}
      {surveys.length > 0 && (
        <section className="space-y-2.5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)]">
              <ClipboardList className="w-4 h-4 text-[var(--accent)]" />
              <span>Pesquisas</span>
            </div>
            {pendingSurveysCount > 0 && (
              <span className="text-[11px] font-mono-tabular text-[var(--accent)] font-semibold">
                {pendingSurveysCount} aguardando sua resposta
              </span>
            )}
          </div>
          <div className="space-y-2.5">
            {surveys.map((survey) => (
              <SurveyCard
                key={survey.id}
                survey={survey}
                isAdmin={isAdmin}
                onRespond={handleRespondSurvey}
                onToggleActive={handleToggleSurveyActive}
                onDelete={handleDeleteSurvey}
              />
            ))}
          </div>
        </section>
      )}

      {/* Updates & Text Announcements Timeline */}
      <section className="space-y-2.5">
        {surveys.length > 0 && updates.length > 0 && (
          <div className="text-xs font-semibold text-[var(--text-primary)]">Atualizações e comunicados</div>
        )}
        {updates.length === 0 && surveys.length === 0 ? (
          <div className="rounded-2xl bg-[var(--surface-2)]/60 p-6 text-center text-xs text-[var(--text-secondary)] space-y-1">
            <Info className="w-5 h-5 mx-auto text-[var(--text-tertiary)]" />
            <div>Nenhuma atualização ou pesquisa registrada ainda.</div>
          </div>
        ) : (
          <div className="space-y-3">
            {updates.map((upd) => {
              const cat = CATEGORY_LABEL[upd.category] ?? CATEGORY_LABEL.recurso;
              const isTextOnly = upd.display_mode === 'text';

              return (
                <article
                  key={upd.id}
                  className={`rounded-2xl border p-4 space-y-2 transition-colors ${
                    !upd.seen
                      ? 'border-[var(--accent)]/45 bg-[var(--accent-soft)]/30'
                      : 'border-[var(--border-hairline)] bg-[var(--surface-2)]/50'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--text-secondary)]">
                        {!upd.seen && (
                          <>
                            <span className="inline-flex items-center gap-1 font-bold text-[var(--accent)]">
                              <span className="w-1.5 h-1.5 rounded-full bg-[var(--accent)]" />
                              Novo
                            </span>
                            <span>·</span>
                          </>
                        )}
                        {isTextOnly ? (
                          <span className="font-semibold text-[var(--text-primary)]">Comunicado</span>
                        ) : (
                          <>
                            <span className={`font-semibold ${cat.colorClass}`}>{cat.label}</span>
                            {upd.version_label && (
                              <>
                                <span>·</span>
                                <span className="font-medium text-[var(--text-secondary)]">{upd.version_label}</span>
                              </>
                            )}
                          </>
                        )}
                        <span>·</span>
                        <span className="text-[var(--text-tertiary)] font-mono-tabular">
                          {formatPublishedDate(upd.published_at)}
                        </span>
                      </div>

                      {upd.title && (
                        <h3 className="text-sm font-display font-bold text-[var(--text-primary)]">{upd.title}</h3>
                      )}
                    </div>

                    {isAdmin && (
                      <button
                        type="button"
                        onClick={() => void handleDeleteUpdate(upd.id)}
                        title="Remover atualização"
                        aria-label={`Remover atualização ${upd.title || 'comunicado'}`}
                        className="p-1.5 rounded-lg text-[var(--text-tertiary)] hover:text-[var(--semantic-error)] shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  <p className="text-xs text-[var(--text-secondary)] leading-relaxed whitespace-pre-wrap">
                    {upd.summary}
                  </p>

                  {!isTextOnly && upd.highlights.length > 0 && (
                    <ul className="space-y-1.5 pt-1">
                      {upd.highlights.map((h, i) => (
                        <li key={i} className="flex items-start gap-2 text-xs text-[var(--text-primary)]">
                          <Check className="w-3.5 h-3.5 text-[var(--accent)] shrink-0 mt-0.5" />
                          <span>{h}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Footer */}
      <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--border-hairline)]">
        <button
          type="button"
          onClick={() => void handleClose()}
          className="px-5 py-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold hover:opacity-95"
        >
          {totalAttention > 0 ? 'Entendi, continuar' : 'Fechar'}
        </button>
      </div>
    </SpringModal>
  );
}
