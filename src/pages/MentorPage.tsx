import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Award,
  BookOpen,
  CalendarClock,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  Edit3,
  FileText,
  Flame,
  Plus,
  Repeat,
  ShieldCheck,
  Sparkles,
  Target,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import { api, ApiError } from '../lib/api';
import { ApiFileImage } from '../lib/localFiles';
import { MentorCorrectionWizard } from '../components/mentor/MentorCorrectionWizard';
import { MentorQuickDiagnosisModal } from '../components/mentor/MentorQuickDiagnosisModal';
import { SpringModal } from '../components/MotionPrimitives';
import { LiquidSelect } from '../components/LiquidSelect';
import { MENTOR_REASON_META, MENTOR_SUB_REASONS } from '../shared/mentor';
import { formatDateBR, getExamBlockMeta } from '../shared/rules';
import type {
  ErrorNote,
  MentorOverviewPayload,
  MentorReason,
  MentorRetest,
  MentorRule,
} from '../shared/types';
import { useAppStore } from '../stores/useAppStore';

interface GuideSection {
  id: string;
  title: string;
  subtitle: string;
  items: string[];
}

const MENTOR_GUIDE_SECTIONS: GuideSection[] = [
  {
    id: '6_steps',
    title: 'O método completo em 6 etapas',
    subtitle: 'Corrija como quem quer subir de nota, não como quem só confere o gabarito.',
    items: [
      '1. Preparação (até 48h): folha em branco na mão, resolução comentada fechada e ~3 min reservados por questão errada.',
      '2. Acertos frágeis: marque o que acertou no chute ou com dúvida — acerto frágil é um erro que ainda não apareceu.',
      '3. Refazer sem olhar: tente resolver de novo com calma antes de abrir o gabarito comentado.',
      '4. Diagnóstico guiado: descubra se foi lacuna teórica, interpretação, falta de atenção ou gestão de tempo.',
      '5. Plano de ação: execute ações curtas e específicas (flashcard, bateria dirigida, revisão espaçada ou regra anti-erro).',
      '6. Fechamento e retestes: salve 3 metas para o próximo simulado e valide em D+3, D+10 e D+30.',
    ],
  },
  {
    id: 'active_vs_passive',
    title: 'Correção ativa vs. correção passiva',
    subtitle: 'Ler a resolução pronta dá falsa sensação de aprendizado.',
    items: [
      'Correção passiva: ler a resposta comentada, pensar "ah, era só isso!" e fechar a prova. Em 2 semanas o erro volta igual.',
      'Correção ativa: tentar refazer sem consultar, nomear exatamente por que marcou a errada e criar um gatilho para a próxima prova.',
      'Se você acertou ao refazer com calma, o conteúdo já é seu — o foco vira blindar leitura, contas e ritmo.',
    ],
  },
  {
    id: 'causes_guide',
    title: 'O que fazer em cada causa e subcausa',
    subtitle: 'Cada diagnóstico pede um remédio diferente.',
    items: [
      'Lacuna teórica (nunca estudei / esqueci / não apliquei / base fraca): estude só o recorte do tópico (25–40 min), resolva bateria progressiva, revise pré-requisitos e agende revisão espaçada.',
      'Falta de atenção (comando / conta / unidade / marcação / pressa): transforme em regra anti-erro objetiva para checar antes de passar ao gabarito.',
      'Interpretação (texto-base / gráfico / distrator / extrapolação): reescreva o comando em 1 linha, ache a frase-prova e contraste a certa contra o distrator.',
      'Tempo e ritmo (chute no fim / preso / ordem / cansaço): ajuste teto de minutos por questão e ordem de áreas do seu simulado.',
    ],
  },
  {
    id: 'fragile_hits',
    title: 'Por que revisar acertos no chute ou na dúvida',
    subtitle: 'Eles inflam a nota de hoje e derrubam a do dia oficial.',
    items: [
      'Acertos frágeis nunca entram como "erros" nas suas estatísticas de desempenho, mas ficam sinalizados para você revisar o conceito antes da próxima prova.',
      'Revisar 3 ou 4 acertos no chute de um simulado costuma render pontos imediatos no próximo.',
    ],
  },
  {
    id: 'retests_levels',
    title: 'Como funcionam retestes (D+3 / D+10 / D+30) e Níveis 1–3',
    subtitle: 'Erro superado de verdade é erro comprovado sem consultar.',
    items: [
      'Retestes: D+3 confirma que você entendeu a resolução; D+10 testa memória de médio prazo; D+30 valida domínio real. Acertar D+10 e D+30 sozinho libera a superação.',
      'Se errar um reteste, a questão volta para acompanhamento, sobe de nível e ganha novo reteste em D+3.',
      'Escalonamento automático: Nível 1 (ajuste pontual) → Nível 2 (reforço, dobra baterias após 2–3 erros ou 1 reteste falhado) → Nível 3 (voltar à base + pré-requisitos após 4+ erros ou 2 retestes falhados).',
    ],
  },
];

function retestStepLabel(step: number): string {
  if (step === 1) return 'D+3';
  if (step === 2) return 'D+10';
  if (step === 3) return 'D+30';
  return `Etapa ${step}`;
}

function levelBadgeTone(level: number | null | undefined) {
  if (level === 3) return 'bg-[#DC2626]/15 text-[#DC2626] border-[#DC2626]/35';
  if (level === 2) return 'bg-[#F59E0B]/15 text-[#F59E0B] border-[#F59E0B]/35';
  return 'bg-[var(--accent-soft)] text-[var(--accent)] border-[var(--accent)]/30';
}

export function MentorPage() {
  const { dataVersion, bumpData, pushToast, playSound, navigate } = useAppStore();

  const [overview, setOverview] = useState<MentorOverviewPayload | null>(null);
  const [rules, setRules] = useState<MentorRule[]>([]);
  const [loading, setLoading] = useState(true);

  const [wizardExamId, setWizardExamId] = useState<number | null>(null);
  const [quickModalOpen, setQuickModalOpen] = useState(false);
  const [checklistModalOpen, setChecklistModalOpen] = useState(false);
  const [checkedRuleIds, setCheckedRuleIds] = useState<Record<number, boolean>>({});

  // Retest inline controls
  const [completingRetestId, setCompletingRetestId] = useState<number | null>(null);
  const [retestNoteDrafts, setRetestNoteDrafts] = useState<Record<number, string>>({});
  const [resolvePrompt, setResolvePrompt] = useState<{
    errorId: number;
    topic: string;
    message: string;
  } | null>(null);
  const [resolvingError, setResolvingError] = useState(false);

  // Rules management
  const [newRuleText, setNewRuleText] = useState('');
  const [newRuleReason, setNewRuleReason] = useState<MentorReason>('desatencao');
  const [savingRule, setSavingRule] = useState(false);
  const [editingRuleId, setEditingRuleId] = useState<number | null>(null);
  const [editingRuleText, setEditingRuleText] = useState('');
  const [confirmDeleteRuleId, setConfirmDeleteRuleId] = useState<number | null>(null);

  // Guide accordion
  const [openGuideId, setOpenGuideId] = useState<string>('6_steps');

  const loadData = useCallback(() => {
    setLoading((prev) => (overview ? prev : true));
    Promise.all([
      api.get<MentorOverviewPayload>('/mentor/overview'),
      api.get<MentorRule[]>('/mentor/rules'),
    ])
      .then(([ov, rls]) => {
        setOverview(ov);
        setRules(Array.isArray(rls) ? rls : []);
      })
      .catch((err) => {
        pushToast({
          message: err instanceof ApiError ? err.message : 'Erro ao carregar dados do Mentor.',
          tone: 'error',
        });
      })
      .finally(() => setLoading(false));
  }, [dataVersion]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    const onOpenQuick = () => setQuickModalOpen(true);
    const onOpenWizard = (ev: Event) => {
      const detail = (ev as CustomEvent<{ examId?: number }>).detail;
      if (detail?.examId) {
        setWizardExamId(Number(detail.examId));
      }
    };
    window.addEventListener('nexo:open-quick-mentor-error', onOpenQuick);
    window.addEventListener('nexo:open-mentor-wizard', onOpenWizard);
    return () => {
      window.removeEventListener('nexo:open-quick-mentor-error', onOpenQuick);
      window.removeEventListener('nexo:open-mentor-wizard', onOpenWizard);
    };
  }, []);

  const dueRetests = useMemo(() => {
    if (!overview) return [];
    return [...overview.retestsOverdue, ...overview.retestsToday];
  }, [overview]);

  const activeRules = useMemo(() => rules.filter((r) => Number(r.active) === 1), [rules]);

  const handleCompleteRetest = async (
    retest: MentorRetest,
    result: 'acertei' | 'acertei_com_dificuldade' | 'errei'
  ) => {
    setCompletingRetestId(retest.id);
    try {
      const note = (retestNoteDrafts[retest.id] ?? '').trim() || null;
      const res = await api.post<{
        retest: MentorRetest | null;
        error: ErrorNote | null;
        suggestResolve?: boolean;
        celebrationMessage?: string | null;
        relapsed?: boolean;
      }>(`/mentor/retests/${retest.id}/complete`, { result, note });

      playSound(result === 'errei' ? 'save_item' : 'task_done');

      if (res.relapsed) {
        pushToast({
          message: `Erro voltou para Nível ${res.error?.mentor_level ?? 2} com novo reteste agendado em D+3.`,
          tone: 'warning',
        });
      } else if (res.suggestResolve && res.celebrationMessage) {
        setResolvePrompt({
          errorId: retest.error_id,
          topic: retest.error_topic || 'Questão revisada',
          message: res.celebrationMessage,
        });
        pushToast({
          message: 'Reteste concluído! Você provou que domina essa questão.',
          tone: 'success',
        });
      } else {
        pushToast({
          message:
            result === 'acertei'
              ? 'Excelente! Reteste concluído com domínio.'
              : 'Reteste registrado! Bom esforço de recuperação.',
          tone: 'success',
        });
      }
      bumpData();
    } catch (err) {
      pushToast({
        message: err instanceof ApiError ? err.message : 'Falha ao concluir reteste.',
        tone: 'error',
      });
    } finally {
      setCompletingRetestId(null);
    }
  };

  const handleConfirmResolveError = async () => {
    if (!resolvePrompt) return;
    setResolvingError(true);
    try {
      await api.post(`/errors/${resolvePrompt.errorId}/resolve`, { resolved: true });
      playSound('task_done');
      pushToast({
        message: `"${resolvePrompt.topic}" marcado como superado na Central de Erros!`,
        tone: 'success',
      });
      setResolvePrompt(null);
      bumpData();
    } catch {
      pushToast({ message: 'Não foi possível marcar o erro como superado.', tone: 'error' });
    } finally {
      setResolvingError(false);
    }
  };

  const handleCreateRule = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newRuleText.trim();
    if (trimmed.length < 3 || savingRule) return;
    setSavingRule(true);
    try {
      const res = await api.post<MentorRule & { reinforced?: boolean }>('/mentor/rules', {
        text: trimmed,
        reason: newRuleReason,
      });
      playSound('save_item');
      setNewRuleText('');
      pushToast({
        message: res.reinforced
          ? `Regra parecida já existia — reforçada para ${res.times_reinforced}x!`
          : 'Regra anti-erro adicionada ao seu checklist!',
        tone: 'success',
      });
      bumpData();
    } catch (err) {
      pushToast({
        message: err instanceof ApiError ? err.message : 'Erro ao salvar regra.',
        tone: 'error',
      });
    } finally {
      setSavingRule(false);
    }
  };

  const handleToggleRuleActive = async (rule: MentorRule) => {
    try {
      await api.patch(`/mentor/rules/${rule.id}`, { active: Number(rule.active) === 1 ? 0 : 1 });
      playSound('save_item');
      bumpData();
    } catch {
      pushToast({ message: 'Falha ao atualizar status da regra.', tone: 'error' });
    }
  };

  const handleSaveRuleEdit = async (ruleId: number) => {
    const trimmed = editingRuleText.trim();
    if (trimmed.length < 3) return;
    try {
      await api.patch(`/mentor/rules/${ruleId}`, { text: trimmed });
      setEditingRuleId(null);
      setEditingRuleText('');
      playSound('save_item');
      pushToast({ message: 'Regra atualizada!', tone: 'success' });
      bumpData();
    } catch {
      pushToast({ message: 'Erro ao editar regra.', tone: 'error' });
    }
  };

  const handleDeleteRule = async (ruleId: number) => {
    try {
      await api.del(`/mentor/rules/${ruleId}`);
      setConfirmDeleteRuleId(null);
      playSound('save_item');
      pushToast({ message: 'Regra removida.', tone: 'info' });
      bumpData();
    } catch {
      pushToast({ message: 'Falha ao remover regra.', tone: 'error' });
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1 max-w-2xl">
          <div className="inline-flex items-center gap-2 text-xs font-semibold text-[var(--accent)]">
            <Sparkles className="w-4 h-4" />
            <span>Correção ativa · Regras determinísticas offline</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-display font-bold tracking-tight">Mentor de Estudos</h1>
          <p className="text-xs sm:text-sm text-[var(--text-secondary)]">
            Corrija como quem quer subir de nota, não como quem quer só conferir o gabarito.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              setCheckedRuleIds({});
              setChecklistModalOpen(true);
            }}
            className="px-4 py-2 rounded-full liquid-glass border border-[var(--border-hairline)] hover:border-[var(--accent)] text-xs font-semibold inline-flex items-center gap-1.5"
          >
            <ShieldCheck className="w-4 h-4 text-[var(--accent)]" />
            Checklist antes da prova ({activeRules.length})
          </button>

          <button
            type="button"
            onClick={() => setQuickModalOpen(true)}
            className="px-4 py-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold inline-flex items-center gap-1.5 shadow-sm"
          >
            <Zap className="w-4 h-4" />
            Errei uma questão agora
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-[20px] liquid-glass p-4 space-y-1">
          <div className="text-[11px] text-[var(--text-secondary)] inline-flex items-center gap-1.5">
            <ClipboardCheck className="w-3.5 h-3.5 text-[var(--accent)]" />
            Correções pendentes
          </div>
          <div className="text-2xl font-display font-bold font-mono-tabular">
            {overview?.pendingCorrections.length ?? 0}
          </div>
          <div className="text-[11px] text-[var(--text-tertiary)]">Simulados e provas com erros</div>
        </div>

        <div className="rounded-[20px] liquid-glass p-4 space-y-1">
          <div className="text-[11px] text-[var(--text-secondary)] inline-flex items-center gap-1.5">
            <Repeat className="w-3.5 h-3.5 text-[var(--accent)]" />
            Retestes de hoje
          </div>
          <div className="text-2xl font-display font-bold font-mono-tabular text-[var(--accent)]">
            {dueRetests.length}
          </div>
          <div className="text-[11px] text-[var(--text-tertiary)]">
            {(overview?.retestsOverdue.length ?? 0) > 0
              ? `${overview?.retestsOverdue.length} atrasado(s) · ${overview?.retestsToday.length ?? 0} hoje`
              : `${overview?.retestsUpcoming.length ?? 0} próximo(s) na fila`}
          </div>
        </div>

        <div className="rounded-[20px] liquid-glass p-4 space-y-1">
          <div className="text-[11px] text-[var(--text-secondary)] inline-flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-[var(--accent)]" />
            Regras de prova ativas
          </div>
          <div className="text-2xl font-display font-bold font-mono-tabular">
            {overview?.activeRulesCount ?? activeRules.length}
          </div>
          <div className="text-[11px] text-[var(--text-tertiary)] truncate">
            {overview?.topRule ? `Mais reforçada: ${overview.topRule.times_reinforced}x` : 'Crie seu checklist pessoal'}
          </div>
        </div>

        <div className="rounded-[20px] liquid-glass p-4 space-y-1">
          <div className="text-[11px] text-[var(--text-secondary)] inline-flex items-center gap-1.5">
            <AlertTriangle className="w-3.5 h-3.5 text-[#F59E0B]" />
            Acertos frágeis / ativos
          </div>
          <div className="text-2xl font-display font-bold font-mono-tabular">
            {overview?.unreviewedFragileCount ?? 0}
          </div>
          <div className="text-[11px] text-[var(--text-tertiary)]">
            Chutes/dúvidas pendentes · {overview?.activeErrorsCount ?? 0} erros ativos
          </div>
        </div>
      </div>

      {/* Main 2-column grid */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* LEFT COLUMN (7 cols): Pending Corrections + Retests */}
        <div className="xl:col-span-7 space-y-5">
          {/* Correções Pendentes */}
          <section className="rounded-[22px] liquid-glass p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-display font-bold">Correções pendentes</h2>
                <p className="text-xs text-[var(--text-secondary)]">
                  Vamos transformar cada erro recente em ponto na próxima prova.
                </p>
              </div>
              <button
                type="button"
                onClick={() => navigate('/enem')}
                className="text-xs font-semibold text-[var(--accent)] hover:underline inline-flex items-center gap-1"
              >
                Ir às Provas <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {loading && !overview ? (
              <div className="py-6 text-center text-xs text-[var(--text-tertiary)]">Carregando correções...</div>
            ) : !overview || overview.pendingCorrections.length === 0 ? (
              <div className="rounded-2xl bg-[var(--surface-2)]/65 border border-[var(--border-hairline)] p-5 text-center space-y-2.5">
                <CheckCircle2 className="w-7 h-7 text-[#16A34A] mx-auto" />
                <div className="text-sm font-semibold">Nenhuma prova aguardando correção guiada</div>
                <p className="text-xs text-[var(--text-secondary)] max-w-md mx-auto">
                  Sempre que você concluir um simulado ou prova anterior com erros no gabarito, ele aparecerá aqui pronto para a correção em 6 etapas.
                </p>
                <div className="flex flex-wrap justify-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => navigate('/simulados')}
                    className="px-3.5 py-1.5 rounded-full bg-[var(--surface-1)] border border-[var(--border-hairline)] text-xs font-semibold hover:border-[var(--accent)]"
                  >
                    Abrir Simulados
                  </button>
                  <button
                    type="button"
                    onClick={() => setQuickModalOpen(true)}
                    className="px-3.5 py-1.5 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] text-xs font-semibold"
                  >
                    Registrar questão avulsa
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                {overview.pendingCorrections.map((card) => {
                  const pct =
                    card.wrong_count > 0
                      ? Math.min(100, Math.round((card.diagnosed_count / card.wrong_count) * 100))
                      : 0;
                  const inProgress = card.correction_status === 'in_progress';
                  return (
                    <div
                      key={card.exam_id}
                      className="rounded-2xl bg-[var(--surface-2)]/70 border border-[var(--border-hairline)] p-4 space-y-2.5"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-mono-tabular">
                            <span className="px-2 py-0.5 rounded-md bg-[var(--accent-soft)] text-[var(--accent)] font-bold">
                              {card.exam_board}
                            </span>
                            <span className="text-[var(--text-tertiary)]">{formatDateBR(card.exam_date)}</span>
                            <span aria-hidden="true" className="text-[var(--text-tertiary)]">·</span>
                            <span className="font-semibold text-[var(--text-secondary)]">
                              {card.wrong_count} questão(ões) para corrigir
                            </span>
                          </div>
                          <h3 className="text-sm font-display font-bold truncate">{card.exam_name}</h3>
                        </div>

                        <button
                          type="button"
                          onClick={() => setWizardExamId(card.exam_id)}
                          className="px-4 py-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold inline-flex items-center gap-1.5 shrink-0"
                        >
                          <Sparkles className="w-3.5 h-3.5" />
                          {inProgress ? 'Continuar' : 'Corrigir'}
                        </button>
                      </div>

                      {inProgress && (
                        <div className="space-y-1">
                          <div className="flex items-center justify-between text-[11px] text-[var(--text-secondary)] font-mono-tabular">
                            <span>
                              Em andamento · Etapa {Math.min(6, card.current_step + 1)} de 6
                            </span>
                            <span>
                              {card.diagnosed_count} de {card.wrong_count} diagnosticada(s) ({pct}%)
                            </span>
                          </div>
                          <div className="h-1.5 rounded-full bg-[var(--surface-1)] overflow-hidden">
                            <div
                              className="h-full rounded-full bg-[var(--accent)] transition-all"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Retestes de Hoje */}
          <section className="rounded-[22px] liquid-glass p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-display font-bold">Retestes de hoje</h2>
                <p className="text-xs text-[var(--text-secondary)]">
                  Refaça a mesma questão sem olhar a resolução. Acertar no D+10 e no D+30 comprova o domínio.
                </p>
              </div>
              {dueRetests.length > 0 && (
                <span className="px-2.5 py-1 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] text-xs font-mono-tabular font-bold">
                  {dueRetests.length} pendente(s)
                </span>
              )}
            </div>

            {dueRetests.length === 0 ? (
              <div className="rounded-2xl bg-[var(--surface-2)]/65 border border-[var(--border-hairline)] p-6 text-center space-y-2">
                <div className="text-sm font-semibold">Nenhum reteste hoje. Seus erros estão sob controle 👏</div>
                <p className="text-xs text-[var(--text-secondary)]">
                  Quando você conclui uma correção guiada ou registra um erro no Mentor, os retestes aparecem aqui nas datas D+3, D+10 e D+30.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {dueRetests.map((rt) => {
                  const isOverdue = overview ? rt.due_date < overview.todayIso : false;
                  const areaMeta = rt.error_area ? getExamBlockMeta(rt.error_area) : null;
                  const rMeta = rt.error_reason ? MENTOR_REASON_META[rt.error_reason] : null;
                  const imageFiles = (rt.error_files ?? []).filter((f) => f.mime !== 'application/pdf');
                  const pdfFiles = (rt.error_files ?? []).filter((f) => f.mime === 'application/pdf');
                  const busy = completingRetestId === rt.id;

                  return (
                    <div
                      key={rt.id}
                      className="rounded-2xl bg-[var(--surface-2)]/75 border border-[var(--border-hairline)] p-4 space-y-3"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-mono-tabular">
                            <span className="px-2 py-0.5 rounded-md bg-[var(--accent)] text-[var(--accent-fg)] font-bold">
                              {retestStepLabel(rt.step)}
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded-md font-semibold ${
                                isOverdue
                                  ? 'bg-[#DC2626]/15 text-[#DC2626]'
                                  : 'bg-[var(--surface-1)] text-[var(--text-secondary)]'
                              }`}
                            >
                              {isOverdue ? `Atrasado (${formatDateBR(rt.due_date)})` : 'Para hoje'}
                            </span>
                            {rt.error_mentor_level && (
                              <span
                                className={`px-2 py-0.5 rounded-md border font-semibold ${levelBadgeTone(rt.error_mentor_level)}`}
                              >
                                Nível {rt.error_mentor_level}
                              </span>
                            )}
                            {areaMeta && (
                              <span className="text-[var(--text-tertiary)]">
                                {rt.error_board} · {areaMeta.short}
                              </span>
                            )}
                            {rt.error_question_number && (
                              <span className="font-semibold text-[var(--text-primary)]">
                                Q.{String(rt.error_question_number).padStart(2, '0')}
                              </span>
                            )}
                          </div>

                          <h3 className="text-sm font-semibold">{rt.error_topic || 'Questão em reteste'}</h3>
                          <div className="text-xs text-[var(--text-secondary)] flex flex-wrap items-center gap-2">
                            <span>Origem: {rt.error_origin || 'Simulado'}</span>
                            {rMeta && (
                              <span style={{ color: rMeta.color }} className="font-medium">
                                · {rMeta.short}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      {(rt.error_why_wrong || rt.error_key_insight) && (
                        <div className="rounded-xl bg-[var(--surface-1)]/70 border border-[var(--border-hairline)] p-3 space-y-1 text-xs">
                          {rt.error_why_wrong && (
                            <div className="text-[var(--text-secondary)]">
                              <strong className="text-[var(--text-primary)]">Armadilha anterior:</strong>{' '}
                              {rt.error_why_wrong}
                            </div>
                          )}
                          {rt.error_key_insight && (
                            <div className="text-[var(--text-secondary)]">
                              <strong className="text-[var(--accent)]">Sacada para lembrar:</strong>{' '}
                              {rt.error_key_insight}
                            </div>
                          )}
                        </div>
                      )}

                      {(imageFiles.length > 0 || pdfFiles.length > 0) && (
                        <div className="flex flex-wrap items-center gap-2">
                          {imageFiles.map((f) => (
                            <ApiFileImage
                              key={f.id}
                              apiPath={`/api/files/error/${f.id}`}
                              alt={f.original_name}
                              className="w-20 h-20 rounded-xl object-cover border border-[var(--border-hairline)]"
                            />
                          ))}
                          {pdfFiles.map((f) => (
                            <span
                              key={f.id}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[var(--surface-1)] border border-[var(--border-hairline)] text-[11px]"
                            >
                              <FileText className="w-3.5 h-3.5 text-[var(--accent)]" />
                              {f.original_name}
                            </span>
                          ))}
                        </div>
                      )}

                      <input
                        type="text"
                        value={retestNoteDrafts[rt.id] ?? ''}
                        onChange={(e) =>
                          setRetestNoteDrafts((prev) => ({ ...prev, [rt.id]: e.target.value }))
                        }
                        placeholder="Observação rápida após refazer (opcional)..."
                        className="w-full px-3 py-1.5 rounded-xl bg-[var(--surface-1)] border border-[var(--border-hairline)] text-xs"
                      />

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleCompleteRetest(rt, 'acertei')}
                          className="px-3.5 py-1.5 rounded-full bg-[#16A34A]/15 border border-[#16A34A]/40 text-[#16A34A] text-xs font-semibold hover:bg-[#16A34A]/25 disabled:opacity-50"
                        >
                          Acertei
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleCompleteRetest(rt, 'acertei_com_dificuldade')}
                          className="px-3.5 py-1.5 rounded-full bg-[#F59E0B]/15 border border-[#F59E0B]/40 text-[#F59E0B] text-xs font-semibold hover:bg-[#F59E0B]/25 disabled:opacity-50"
                        >
                          Acertei com dificuldade
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleCompleteRetest(rt, 'errei')}
                          className="px-3.5 py-1.5 rounded-full bg-[#DC2626]/15 border border-[#DC2626]/40 text-[#DC2626] text-xs font-semibold hover:bg-[#DC2626]/25 disabled:opacity-50"
                        >
                          Errei
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Upcoming peek */}
            {(overview?.retestsUpcoming.length ?? 0) > 0 && (
              <div className="pt-2 border-t border-[var(--border-hairline)] space-y-2">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-tertiary)] inline-flex items-center gap-1.5">
                  <CalendarClock className="w-3.5 h-3.5 text-[var(--accent)]" />
                  Próximos retestes agendados
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {overview!.retestsUpcoming.slice(0, 4).map((up) => (
                    <div
                      key={up.id}
                      className="rounded-xl bg-[var(--surface-2)]/50 border border-[var(--border-hairline)] px-3 py-2 flex items-center justify-between gap-2 text-xs"
                    >
                      <span className="truncate font-medium">{up.error_topic}</span>
                      <span className="font-mono-tabular text-[11px] text-[var(--text-tertiary)] shrink-0">
                        {retestStepLabel(up.step)} · {formatDateBR(up.due_date).slice(0, 5)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>

          {/* Guia: Como corrigir um simulado */}
          <section className="rounded-[22px] liquid-glass p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-display font-bold inline-flex items-center gap-1.5">
                  <BookOpen className="w-4 h-4 text-[var(--accent)]" />
                  Guia: Como corrigir um simulado
                </h2>
                <p className="text-xs text-[var(--text-secondary)]">
                  Referência prática sempre que tiver dúvida sobre o próximo passo.
                </p>
              </div>
            </div>

            <div className="space-y-2">
              {MENTOR_GUIDE_SECTIONS.map((sec) => {
                const isOpen = openGuideId === sec.id;
                return (
                  <div
                    key={sec.id}
                    className="rounded-2xl bg-[var(--surface-2)]/60 border border-[var(--border-hairline)] overflow-hidden"
                  >
                    <button
                      type="button"
                      onClick={() => setOpenGuideId((prev) => (prev === sec.id ? '' : sec.id))}
                      className="w-full text-left px-4 py-3 flex items-center justify-between gap-3 hover:bg-[var(--surface-2)] transition-colors"
                    >
                      <div className="min-w-0">
                        <div className="text-xs sm:text-sm font-semibold">{sec.title}</div>
                        <div className="text-[11px] text-[var(--text-tertiary)] truncate">{sec.subtitle}</div>
                      </div>
                      {isOpen ? (
                        <ChevronUp className="w-4 h-4 text-[var(--text-tertiary)] shrink-0" />
                      ) : (
                        <ChevronDown className="w-4 h-4 text-[var(--text-tertiary)] shrink-0" />
                      )}
                    </button>
                    {isOpen && (
                      <ul className="px-4 pb-3.5 pt-1 space-y-1.5 border-t border-[var(--border-hairline)]/60 text-xs text-[var(--text-secondary)] leading-relaxed">
                        {sec.items.map((item, idx) => (
                          <li key={idx} className="flex items-start gap-2">
                            <span className="w-1.5 h-1.5 rounded-full bg-[var(--accent)] mt-1.5 shrink-0" />
                            <span>{item}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        </div>

        {/* RIGHT COLUMN (5 cols): Minhas regras de prova + Prioridades do Mentor */}
        <div className="xl:col-span-5 space-y-5">
          {/* Minhas Regras de Prova */}
          <section className="rounded-[22px] liquid-glass p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-display font-bold inline-flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-[var(--accent)]" />
                  Minhas regras de prova
                </h2>
                <p className="text-xs text-[var(--text-secondary)]">
                  Regras que aparecem com frequência sobem ao topo do seu checklist.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setCheckedRuleIds({});
                  setChecklistModalOpen(true);
                }}
                className="px-3 py-1.5 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] text-xs font-semibold whitespace-nowrap"
              >
                Modo leitura
              </button>
            </div>

            <form onSubmit={handleCreateRule} className="space-y-2">
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={newRuleText}
                  onChange={(e) => setNewRuleText(e.target.value)}
                  placeholder='Ex.: "Circular EXCETO / NÃO antes das alternativas"'
                  className="flex-1 min-w-0 px-3 py-2 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] text-xs"
                />
                <LiquidSelect
                  ariaLabel="Causa da regra"
                  compact
                  value={newRuleReason}
                  onChange={(v) => setNewRuleReason(v as MentorReason)}
                  options={(['desatencao', 'interpretacao', 'tempo', 'lacuna'] as MentorReason[]).map((r) => ({
                    value: r,
                    label: MENTOR_REASON_META[r].short,
                    dotColor: MENTOR_REASON_META[r].color,
                  }))}
                  className="sm:w-36 text-xs"
                />
              </div>
              <button
                type="submit"
                disabled={savingRule || newRuleText.trim().length < 3}
                className="w-full px-4 py-2 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] hover:border-[var(--accent)] text-xs font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
              >
                <Plus className="w-3.5 h-3.5 text-[var(--accent)]" />
                {savingRule ? 'Salvando...' : 'Adicionar regra anti-erro'}
              </button>
            </form>

            {rules.length === 0 ? (
              <div className="rounded-2xl bg-[var(--surface-2)]/60 p-4 text-center text-xs text-[var(--text-tertiary)]">
                Nenhuma regra cadastrada ainda. Ao diagnosticar um erro de desatenção ou tempo, o Mentor sugere regras prontas aqui.
              </div>
            ) : (
              <div className="space-y-2 max-h-[420px] overflow-y-auto no-scrollbar">
                {rules.map((rule) => {
                  const isActive = Number(rule.active) === 1;
                  const isEditing = editingRuleId === rule.id;
                  const isDeleting = confirmDeleteRuleId === rule.id;
                  const rMeta = rule.reason ? MENTOR_REASON_META[rule.reason] : null;
                  const subLabel =
                    rule.reason && rule.sub_reason
                      ? MENTOR_SUB_REASONS[rule.reason]?.find((s) => s.id === rule.sub_reason)?.id
                      : null;

                  return (
                    <div
                      key={rule.id}
                      className={`rounded-2xl border p-3 space-y-2 transition-opacity ${
                        isActive
                          ? 'bg-[var(--surface-2)]/75 border-[var(--border-hairline)]'
                          : 'bg-[var(--surface-2)]/35 border-[var(--border-hairline)] opacity-60'
                      }`}
                    >
                      {isEditing ? (
                        <div className="space-y-2">
                          <textarea
                            rows={2}
                            value={editingRuleText}
                            onChange={(e) => setEditingRuleText(e.target.value)}
                            className="w-full px-2.5 py-1.5 rounded-xl bg-[var(--surface-1)] border border-[var(--accent)] text-xs"
                          />
                          <div className="flex justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setEditingRuleId(null)}
                              className="px-2.5 py-1 rounded-lg text-xs text-[var(--text-secondary)]"
                            >
                              Cancelar
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleSaveRuleEdit(rule.id)}
                              className="px-3 py-1 rounded-lg bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold"
                            >
                              Salvar
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 space-y-1">
                            <p className={`text-xs font-medium leading-snug ${!isActive ? 'line-through' : ''}`}>
                              {rule.text}
                            </p>
                            <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-mono-tabular">
                              {rule.times_reinforced > 1 && (
                                <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-[#F59E0B]/15 text-[#F59E0B] font-bold">
                                  <Flame className="w-3 h-3" /> {rule.times_reinforced}x reforçada
                                </span>
                              )}
                              {rMeta && (
                                <span style={{ color: rMeta.color }} className="font-semibold">
                                  {rMeta.short}
                                  {subLabel ? ` · ${subLabel}` : ''}
                                </span>
                              )}
                            </div>
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              aria-label={isActive ? 'Desativar regra' : 'Ativar regra'}
                              onClick={() => void handleToggleRuleActive(rule)}
                              className={`px-2 py-1 rounded-lg text-[10px] font-semibold border ${
                                isActive
                                  ? 'bg-[#16A34A]/10 border-[#16A34A]/30 text-[#16A34A]'
                                  : 'bg-[var(--surface-1)] border-[var(--border-hairline)] text-[var(--text-tertiary)]'
                              }`}
                            >
                              {isActive ? 'Ativa' : 'Inativa'}
                            </button>
                            <button
                              type="button"
                              aria-label="Editar regra"
                              onClick={() => {
                                setEditingRuleId(rule.id);
                                setEditingRuleText(rule.text);
                              }}
                              className="p-1.5 rounded-lg text-[var(--text-tertiary)] hover:text-[var(--text-primary)]"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              aria-label="Excluir regra"
                              onClick={() => setConfirmDeleteRuleId(isDeleting ? null : rule.id)}
                              className="p-1.5 rounded-lg text-[var(--text-tertiary)] hover:text-[#DC2626]"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      )}

                      {isDeleting && (
                        <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--border-hairline)] text-[11px]">
                          <span className="text-[var(--text-secondary)]">Remover esta regra do checklist?</span>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteRuleId(null)}
                              className="px-2 py-1 rounded-lg bg-[var(--surface-1)]"
                            >
                              Não
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDeleteRule(rule.id)}
                              className="px-2.5 py-1 rounded-lg bg-[#DC2626] text-white font-semibold"
                            >
                              Remover
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Prioridades do Mentor (Top 5 globais) */}
          <section className="rounded-[22px] liquid-glass p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-display font-bold inline-flex items-center gap-1.5">
                  <Target className="w-4 h-4 text-[var(--accent)]" />
                  Prioridades do Mentor
                </h2>
                <p className="text-xs text-[var(--text-secondary)]">
                  Top 5 assuntos cruzando seu histórico de erros × incidência no edital.
                </p>
              </div>
              <button
                type="button"
                onClick={() => navigate('/erros')}
                className="text-xs font-semibold text-[var(--accent)] hover:underline whitespace-nowrap"
              >
                Ver Central
              </button>
            </div>

            {!overview || overview.globalPriorities.length === 0 ? (
              <div className="rounded-2xl bg-[var(--surface-2)]/60 p-4 text-center text-xs text-[var(--text-tertiary)]">
                Sem gargalos ativos de conteúdo ou interpretação no momento 👏
              </div>
            ) : (
              <div className="space-y-2">
                {overview.globalPriorities.map((item, idx) => (
                  <div
                    key={`${item.key ?? item.title}-${idx}`}
                    className="rounded-2xl bg-[var(--surface-2)]/70 border border-[var(--border-hairline)] p-3 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-mono-tabular">
                        <span className="font-bold text-[var(--accent)]">#{idx + 1}</span>
                        <span className={`px-1.5 py-0.5 rounded border font-semibold ${levelBadgeTone(item.level)}`}>
                          Nível {item.level}
                        </span>
                        {item.board && <span className="text-[var(--text-tertiary)]">{item.board}</span>}
                        {item.percent !== null && (
                          <span className="text-[var(--text-tertiary)]">· {item.percent.toFixed(1)}% edital</span>
                        )}
                      </div>
                      {item.key ? (
                        <button
                          type="button"
                          onClick={() => navigate(`/conteudos/${encodeURIComponent(item.key!)}`)}
                          className="text-xs sm:text-sm font-semibold text-left hover:text-[var(--accent)] hover:underline truncate block w-full"
                        >
                          {item.title}
                        </button>
                      ) : (
                        <div className="text-xs sm:text-sm font-semibold truncate">{item.title}</div>
                      )}
                      <div className="text-[11px] text-[var(--text-tertiary)]">
                        {item.errorCount} erro(s) ({item.recentErrorCount} nos últimos 60d)
                        {item.discipline ? ` · ${item.discipline}` : ''}
                      </div>
                    </div>

                    {item.key && (
                      <button
                        type="button"
                        aria-label={`Abrir protocolo de ${item.title}`}
                        onClick={() => navigate(`/conteudos/${encodeURIComponent(item.key!)}`)}
                        className="p-2 rounded-xl bg-[var(--surface-1)] border border-[var(--border-hairline)] hover:border-[var(--accent)] shrink-0"
                      >
                        <ArrowRight className="w-3.5 h-3.5 text-[var(--accent)]" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>

      {/* Modal: Checklist antes da prova (modo leitura grande) */}
      <SpringModal
        open={checklistModalOpen}
        onClose={() => setChecklistModalOpen(false)}
        ariaLabel="Checklist antes da prova"
        zIndexClass="z-[86]"
        panelClassName="w-full max-w-2xl rounded-[24px] liquid-modal p-6 sm:p-8 max-h-[90vh] overflow-y-auto no-scrollbar space-y-5"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="text-xs font-semibold uppercase tracking-wider text-[var(--accent)] inline-flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4" /> Ritual pré-prova
            </div>
            <h2 className="text-xl sm:text-2xl font-display font-bold mt-1">Checklist antes de abrir o caderno</h2>
            <p className="text-xs sm:text-sm text-[var(--text-secondary)] mt-0.5">
              Leia estas regras com calma antes de iniciar seu simulado. As mais repetidas ficam no topo.
            </p>
          </div>
          <button
            type="button"
            aria-label="Fechar checklist"
            onClick={() => setChecklistModalOpen(false)}
            className="p-2 rounded-full hover:bg-[var(--surface-2)]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {activeRules.length === 0 ? (
          <div className="rounded-2xl bg-[var(--surface-2)]/70 p-6 text-center space-y-2">
            <p className="text-sm font-semibold">Você ainda não tem regras anti-erro ativas.</p>
            <p className="text-xs text-[var(--text-secondary)]">
              Adicione suas regras na seção "Minhas regras de prova" ou conclua uma correção guiada.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {activeRules.map((rule, idx) => {
              const checked = Boolean(checkedRuleIds[rule.id]);
              return (
                <button
                  key={rule.id}
                  type="button"
                  onClick={() =>
                    setCheckedRuleIds((prev) => ({ ...prev, [rule.id]: !prev[rule.id] }))
                  }
                  className={`w-full text-left rounded-2xl border p-4 flex items-start gap-3.5 transition-colors ${
                    checked
                      ? 'bg-[#16A34A]/10 border-[#16A34A]/40'
                      : 'bg-[var(--surface-2)]/80 border-[var(--border-hairline)] hover:border-[var(--accent)]'
                  }`}
                >
                  <div
                    className={`w-6 h-6 rounded-lg border flex items-center justify-center shrink-0 mt-0.5 ${
                      checked
                        ? 'bg-[#16A34A] border-[#16A34A] text-white'
                        : 'border-[var(--border-hairline)] bg-[var(--surface-1)]'
                    }`}
                  >
                    {checked ? <Check className="w-4 h-4" /> : <span className="text-xs font-mono-tabular font-bold">{idx + 1}</span>}
                  </div>
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className={`text-base sm:text-lg font-medium leading-snug ${checked ? 'line-through opacity-70' : ''}`}>
                      {rule.text}
                    </div>
                    {rule.times_reinforced > 1 && (
                      <div className="text-xs font-mono-tabular text-[#F59E0B] font-semibold">
                        Reforçada {rule.times_reinforced}x nos seus últimos simulados
                      </div>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        )}

        <div className="flex justify-end pt-2">
          <button
            type="button"
            onClick={() => setChecklistModalOpen(false)}
            className="px-5 py-2.5 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold"
          >
            Estou pronto para a prova
          </button>
        </div>
      </SpringModal>

      {/* Modal: Celebração de superação após D+10 e D+30 */}
      <SpringModal
        open={Boolean(resolvePrompt)}
        onClose={() => setResolvePrompt(null)}
        ariaLabel="Erro pronto para ser superado"
        zIndexClass="z-[88]"
        panelClassName="w-full max-w-md rounded-[24px] liquid-modal p-6 space-y-4 text-center"
      >
        {resolvePrompt && (
          <>
            <div className="w-12 h-12 rounded-2xl bg-[#16A34A]/15 text-[#16A34A] flex items-center justify-center mx-auto">
              <Award className="w-6 h-6" />
            </div>
            <div className="space-y-1">
              <h3 className="text-lg font-display font-bold">Erro superado de verdade!</h3>
              <p className="text-xs font-semibold text-[var(--accent)]">{resolvePrompt.topic}</p>
              <p className="text-xs text-[var(--text-secondary)] leading-relaxed pt-1">{resolvePrompt.message}</p>
            </div>
            <div className="flex items-center justify-center gap-2 pt-2">
              <button
                type="button"
                onClick={() => setResolvePrompt(null)}
                className="px-4 py-2 rounded-full border border-[var(--border-hairline)] text-xs font-medium"
              >
                Manter ativo
              </button>
              <button
                type="button"
                disabled={resolvingError}
                onClick={() => void handleConfirmResolveError()}
                className="px-5 py-2 rounded-full bg-[#16A34A] text-white text-xs font-semibold disabled:opacity-60"
              >
                {resolvingError ? 'Salvando...' : 'Marcar como superado'}
              </button>
            </div>
          </>
        )}
      </SpringModal>

      {/* Correction Wizard & Quick Error Diagnosis Modal */}
      <MentorCorrectionWizard
        open={wizardExamId !== null}
        examId={wizardExamId}
        onClose={() => setWizardExamId(null)}
      />

      <MentorQuickDiagnosisModal
        open={quickModalOpen}
        onClose={() => setQuickModalOpen(false)}
      />
    </div>
  );
}
