import React, { useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  BookOpen,
  CalendarClock,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Layers,
  ListChecks,
  Repeat,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { api, ApiError } from '../../lib/api';
import { MENTOR_REASON_META } from '../../shared/mentor';
import type {
  ExamArea,
  ExamBoard,
  MentorAction,
  MentorActionKind,
  MentorProtocol,
} from '../../shared/types';
import { useAppStore } from '../../stores/useAppStore';

interface MentorProtocolCardProps {
  protocol: MentorProtocol;
  errorId?: number;
  area?: ExamArea | null;
  board?: ExamBoard | null;
  compact?: boolean;
  hidePlaybook?: boolean;
  onActionExecuted?: (kind: MentorActionKind) => void;
}

const ACTION_BUTTON_LABELS: Record<MentorActionKind, string> = {
  flashcard: 'Criar flashcard',
  content_review: 'Agendar revisão',
  practice: 'Registrar bateria',
  timer: 'Abrir timer',
  rule: 'Salvar regra',
  retest: 'Ver retestes',
  topic: 'Abrir tópico',
  manual: 'Marcar feito',
};

function getActionIcon(kind: MentorActionKind) {
  switch (kind) {
    case 'flashcard':
      return Layers;
    case 'content_review':
      return CalendarClock;
    case 'practice':
      return ListChecks;
    case 'timer':
      return Clock;
    case 'rule':
      return ShieldCheck;
    case 'retest':
      return Repeat;
    case 'topic':
      return BookOpen;
    case 'manual':
    default:
      return Check;
  }
}

export function MentorProtocolCard({
  protocol,
  errorId,
  area,
  board,
  compact = false,
  hidePlaybook = false,
  onActionExecuted,
}: MentorProtocolCardProps) {
  const { navigate, pushToast, bumpData, playSound } = useAppStore();
  const [doneSteps, setDoneSteps] = useState<Record<string, boolean>>({});
  const [busyStepId, setBusyStepId] = useState<string | null>(null);
  const [playbookOpen, setPlaybookOpen] = useState(false);

  const reasonMeta = MENTOR_REASON_META[protocol.reason];
  const isLevel3 = protocol.level === 3;
  const isLevel2 = protocol.level === 2;

  const levelBadgeClass = isLevel3
    ? 'bg-[#DC2626]/12 text-[#DC2626] border-[#DC2626]/35'
    : isLevel2
      ? 'bg-[#F59E0B]/15 text-[#D97706] border-[#F59E0B]/35'
      : 'bg-[var(--surface-2)] text-[var(--text-secondary)] border-[var(--border-hairline)]';

  const cardHighlightClass = isLevel3
    ? 'border-[#DC2626]/35 bg-[#DC2626]/[0.04]'
    : isLevel2
      ? 'border-[#F59E0B]/30 bg-[#F59E0B]/[0.03]'
      : 'border-[var(--border-hairline)] bg-[var(--surface-1)]/70';

  const executeAction = async (step: MentorAction) => {
    if (step.kind === 'manual') {
      setDoneSteps((prev) => ({ ...prev, [step.id]: !prev[step.id] }));
      playSound('save_item');
      onActionExecuted?.('manual');
      return;
    }

    setBusyStepId(step.id);
    try {
      if (step.kind === 'flashcard') {
        if (!errorId) {
          pushToast({
            message: 'Salve o erro no catálogo primeiro para gerar o flashcard vinculado.',
            tone: 'info',
          });
          return;
        }
        const res = await api.post<{ created: boolean; deck?: { title?: string } }>(
          `/flashcards/from-error/${errorId}`,
          {}
        );
        setDoneSteps((prev) => ({ ...prev, [step.id]: true }));
        bumpData();
        playSound('save_item');
        pushToast({
          message: res.created
            ? `Flashcard criado no baralho "${res.deck?.title || 'Erros'}"!`
            : 'Este erro já possuía flashcard vinculado — pronto para revisar!',
          tone: 'success',
        });
        onActionExecuted?.('flashcard');
        return;
      }

      if (step.kind === 'content_review') {
        if (!step.targetSyllabusKey) {
          pushToast({
            message: 'Vincule um tópico do edital para agendar a revisão espaçada automática.',
            tone: 'info',
          });
          return;
        }
        await api.post('/content-reviews', {
          syllabus_key: step.targetSyllabusKey,
          board: board ?? undefined,
          area: area ?? undefined,
          total_questions: step.suggestedQuestions ?? 10,
          correct_questions: Math.round((step.suggestedQuestions ?? 10) * 0.5),
          feeling: 'bom',
          sync_schedule: true,
        });
        setDoneSteps((prev) => ({ ...prev, [step.id]: true }));
        bumpData();
        playSound('save_item');
        pushToast({
          message: 'Revisão espaçada agendada na sua fila de conteúdos!',
          tone: 'success',
        });
        onActionExecuted?.('content_review');
        return;
      }

      if (step.kind === 'practice') {
        window.dispatchEvent(
          new CustomEvent('nexo:open-practice-log', {
            detail: {
              syllabusKey: step.targetSyllabusKey ?? null,
              suggestedTotal: step.suggestedQuestions ?? 10,
            },
          })
        );
        setDoneSteps((prev) => ({ ...prev, [step.id]: true }));
        onActionExecuted?.('practice');
        return;
      }

      if (step.kind === 'timer') {
        setDoneSteps((prev) => ({ ...prev, [step.id]: true }));
        pushToast({
          message: `Sugestão do Mentor: bloco focado de ${step.suggestedMinutes ?? step.estimatedMin} min no Timer.`,
          tone: 'info',
        });
        navigate('/timer');
        onActionExecuted?.('timer');
        return;
      }

      if (step.kind === 'rule') {
        const res = await api.post<{ reinforced?: boolean; times_reinforced?: number }>('/mentor/rules', {
          text: step.suggestedRuleText || step.label,
          reason: protocol.reason,
          sub_reason: protocol.sub_reason ?? null,
          area: area ?? null,
          source_error_id: errorId ?? null,
        });
        setDoneSteps((prev) => ({ ...prev, [step.id]: true }));
        bumpData();
        playSound('save_item');
        pushToast({
          message: res.reinforced
            ? `Regra anti-erro reforçada (${res.times_reinforced ?? 2}x) no topo do seu checklist!`
            : 'Regra anti-erro salva no seu checklist de prova!',
          tone: 'success',
        });
        onActionExecuted?.('rule');
        return;
      }

      if (step.kind === 'topic') {
        if (step.targetSyllabusKey) {
          navigate(`/conteudos/${encodeURIComponent(step.targetSyllabusKey)}`);
        } else {
          navigate('/conteudos');
        }
        setDoneSteps((prev) => ({ ...prev, [step.id]: true }));
        onActionExecuted?.('topic');
        return;
      }

      if (step.kind === 'retest') {
        setDoneSteps((prev) => ({ ...prev, [step.id]: true }));
        if (onActionExecuted) {
          onActionExecuted('retest');
        } else {
          navigate('/mentor');
        }
      }
    } catch (err) {
      pushToast({
        message: err instanceof ApiError ? err.message : 'Não foi possível executar esta ação.',
        tone: 'error',
      });
    } finally {
      setBusyStepId(null);
    }
  };

  return (
    <div className={`rounded-2xl border p-4 space-y-3.5 ${cardHighlightClass}`}>
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span
              className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border"
              style={{
                backgroundColor: `${reasonMeta.color}18`,
                color: reasonMeta.color,
                borderColor: `${reasonMeta.color}40`,
              }}
            >
              <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: reasonMeta.color }} />
              {reasonMeta.short}
              {protocol.sub_reason_label ? ` · ${protocol.sub_reason_label.split('(')[0].trim()}` : ''}
            </span>
            <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${levelBadgeClass}`}>
              {isLevel3 && <AlertTriangle className="w-3 h-3" />}
              {protocol.levelLabel}
            </span>
          </div>

          <span className="text-[11px] font-mono-tabular text-[var(--text-tertiary)]">
            ~{protocol.steps.reduce((acc, s) => acc + s.estimatedMin, 0)} min
          </span>
        </div>

        <h4 className={`${compact ? 'text-sm' : 'text-base'} font-display font-bold text-[var(--text-primary)]`}>
          {protocol.title}
        </h4>
        <p className="text-xs text-[var(--text-secondary)] leading-relaxed">{protocol.why}</p>
      </div>

      {protocol.trap && (
        <div className="rounded-xl bg-[#F59E0B]/10 border border-[#F59E0B]/35 px-3 py-2.5 text-xs space-y-0.5">
          <div className="flex items-center gap-1.5 font-semibold text-[#D97706]">
            <Sparkles className="w-3.5 h-3.5 shrink-0" />
            <span>Armadilha clássica da banca</span>
          </div>
          <p className="text-[var(--text-primary)] leading-relaxed">{protocol.trap}</p>
        </div>
      )}

      {protocol.prerequisites.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          <span className="text-[var(--text-tertiary)] font-medium">Pré-requisitos sugeridos:</span>
          {protocol.prerequisites.map((pre) => (
            <button
              key={pre.key}
              type="button"
              onClick={() => navigate(`/conteudos/${encodeURIComponent(pre.key)}`)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[var(--surface-2)] hover:bg-[var(--accent-soft)] border border-[var(--border-hairline)] text-[var(--text-primary)] hover:text-[var(--accent)] transition-colors"
            >
              <span>{pre.title}</span>
              <ArrowUpRight className="w-3 h-3" />
            </button>
          ))}
        </div>
      )}

      <div className="space-y-2">
        {protocol.steps.map((step, idx) => {
          const checked = Boolean(doneSteps[step.id]);
          const Icon = getActionIcon(step.kind);
          const isBusy = busyStepId === step.id;

          return (
            <div
              key={step.id}
              className={`rounded-xl border px-3 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 transition-colors ${
                checked
                  ? 'bg-[var(--semantic-success)]/8 border-[var(--semantic-success)]/35'
                  : 'bg-[var(--surface-2)]/70 border-[var(--border-hairline)]'
              }`}
            >
              <div className="flex items-start gap-2.5 min-w-0">
                <button
                  type="button"
                  aria-label={`Marcar passo ${idx + 1} como concluído`}
                  onClick={() => setDoneSteps((prev) => ({ ...prev, [step.id]: !prev[step.id] }))}
                  className={`mt-0.5 w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition-colors ${
                    checked
                      ? 'bg-[var(--semantic-success)] border-[var(--semantic-success)] text-white'
                      : 'bg-[var(--surface-1)] border-[var(--border-hairline)] text-transparent hover:border-[var(--accent)]'
                  }`}
                >
                  <Check className="w-3.5 h-3.5" />
                </button>
                <div className="min-w-0">
                  <div className={`text-xs font-semibold ${checked ? 'line-through text-[var(--text-tertiary)]' : 'text-[var(--text-primary)]'}`}>
                    {idx + 1}. {step.label}
                  </div>
                  <p className="text-[11px] text-[var(--text-secondary)] mt-0.5 leading-snug">{step.detail}</p>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                <span className="text-[10px] font-mono-tabular text-[var(--text-tertiary)]">
                  {step.estimatedMin} min
                </span>
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => void executeAction(step)}
                  className={`px-3 py-1.5 rounded-full text-[11px] font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                    checked
                      ? 'bg-[var(--semantic-success)]/15 text-[var(--semantic-success)] border border-[var(--semantic-success)]/30'
                      : step.kind === 'manual'
                        ? 'bg-[var(--surface-1)] border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                        : 'bg-[var(--accent-soft)] border border-[var(--accent)]/35 text-[var(--accent)] hover:bg-[var(--accent)] hover:text-[var(--accent-fg)]'
                  }`}
                >
                  {checked ? <CheckCircle2 className="w-3.5 h-3.5" /> : <Icon className="w-3.5 h-3.5" />}
                  <span>{isBusy ? 'Executando...' : checked ? 'Concluído' : ACTION_BUTTON_LABELS[step.kind]}</span>
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {!hidePlaybook && (
        <div className="pt-1">
          <button
            type="button"
            onClick={() => setPlaybookOpen((v) => !v)}
            aria-expanded={playbookOpen}
            className="w-full flex items-center justify-between px-3 py-2 rounded-xl bg-[var(--surface-2)] hover:bg-[var(--surface-3)] border border-[var(--border-hairline)] text-xs font-semibold text-[var(--text-secondary)] transition-colors"
          >
            <span>Estratégia da disciplina · {protocol.playbook.label}</span>
            {playbookOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>

          {playbookOpen && (
            <div className="mt-2 rounded-xl bg-[var(--surface-2)]/60 border border-[var(--border-hairline)] p-3.5 space-y-2.5 text-xs">
              <div>
                <div className="font-semibold text-[var(--text-primary)] mb-0.5">Como corrigir questões dessa matéria</div>
                <p className="text-[var(--text-secondary)] leading-relaxed">{protocol.playbook.howToCorrect}</p>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                <div className="rounded-lg bg-[var(--surface-1)] p-2.5 border border-[var(--border-hairline)]">
                  <div className="font-semibold text-[var(--text-primary)] mb-1">Dicas para {reasonMeta.short}</div>
                  <ul className="list-disc pl-4 space-y-1 text-[11px] text-[var(--text-secondary)]">
                    {(protocol.reason === 'lacuna'
                      ? protocol.playbook.whenLacuna
                      : protocol.reason === 'interpretacao'
                        ? protocol.playbook.whenInterpretacao
                        : protocol.playbook.whenDesatencao
                    ).map((tip, i) => (
                      <li key={i}>{tip}</li>
                    ))}
                  </ul>
                </div>
                <div className="rounded-lg bg-[var(--surface-1)] p-2.5 border border-[var(--border-hairline)]">
                  <div className="font-semibold text-[var(--text-primary)] mb-1">3 formas de revisão ativa</div>
                  <ul className="list-disc pl-4 space-y-1 text-[11px] text-[var(--text-secondary)]">
                    {protocol.playbook.activeReviewIdeas.map((idea, i) => (
                      <li key={i}>{idea}</li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
