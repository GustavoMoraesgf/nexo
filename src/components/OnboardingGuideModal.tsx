import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BrainCircuit,
  CalendarRange,
  CheckCircle2,
  ClipboardCheck,
  Compass,
  HardDrive,
  HelpCircle,
  Sparkles,
  Timer,
  Trophy,
  X,
} from 'lucide-react';
import { SpringModal } from './MotionPrimitives';
import { useAppStore } from '../stores/useAppStore';

interface OnboardingStep {
  badge: string;
  title: string;
  subtitle: string;
  icon: React.ComponentType<{ className?: string }>;
  highlights: Array<{
    title: string;
    detail: string;
    icon: React.ComponentType<{ className?: string }>;
  }>;
}

const ONBOARDING_STEPS: OnboardingStep[] = [
  {
    badge: 'Boas-vindas ao Nexo',
    title: 'Seu centro completo de preparação',
    subtitle:
      'Tudo aqui foi conectado para você planejar, focar sem distrações, revisar no tempo exato e acompanhar evolução real em provas.',
    icon: Sparkles,
    highlights: [
      {
        title: '4 bancas integradas de ponta a ponta',
        detail: 'ENEM, Medicina UniRV, UFG e FUVEST com editais, provas anteriores e grades oficiais de redação.',
        icon: ClipboardCheck,
      },
      {
        title: 'Cada registro alimenta o resto do app',
        detail: 'Horas do timer, acertos em listas e notas de simulados ajustam automaticamente seu domínio e prioridades.',
        icon: Compass,
      },
      {
        title: 'Barra rápida personalizável + Ctrl+K',
        detail: 'Fixe os módulos que mais usa na barra inferior ou digite comandos diretos na busca global.',
        icon: HelpCircle,
      },
    ],
  },
  {
    badge: 'Passo 1 · Planejamento',
    title: 'Cronograma Por Horário ou Por Tempo',
    subtitle:
      'Estude no formato que combina com a sua rotina — sem precisar se prender a relógio se você preferir estudar por sequência.',
    icon: CalendarRange,
    highlights: [
      {
        title: 'Cronograma Por Horário',
        detail: 'Grade hora a hora de Segunda a Domingo com copiar/colar, arraste estilo Excel e execução semanal.',
        icon: CalendarRange,
      },
      {
        title: 'Novo Cronograma Por Tempo',
        detail: 'Organize seu dia em 1º Tempo, Intervalo, 2º Tempo... definindo só matéria, Frente e duração.',
        icon: Timer,
      },
      {
        title: 'Frentes + Plano Adaptativo',
        detail: 'Separe matérias em Frente A/B/C e receba sugestões de foco conforme incidência e seu desempenho.',
        icon: Compass,
      },
    ],
  },
  {
    badge: 'Passo 2 · Execução & Memória',
    title: 'Foco profundo e revisão inteligente',
    subtitle:
      'Mantenha o conteúdo vivo até a data da prova combinando cronômetro contínuo com algoritmos espaçados.',
    icon: BrainCircuit,
    highlights: [
      {
        title: 'Revisão de Conteúdos por acertos',
        detail: 'Informe quantos acertos teve na lista de questões para o algoritmo programar a volta ideal do tema.',
        icon: BrainCircuit,
      },
      {
        title: 'Flashcards SM-2 & Central de Erros',
        detail: 'Puxe questões erradas das provas direto para o caderno de erros e transforme em revisão ativa.',
        icon: CheckCircle2,
      },
      {
        title: 'Timer Contínuo com Studicons',
        detail: 'Tolerância de 3 minutos entre pausas para continuar acumulando tempo focado sem perder o ritmo.',
        icon: Timer,
      },
    ],
  },
  {
    badge: 'Passo 3 · Evolução & Segurança',
    title: 'Gamificação, Ranking e Backup portátil',
    subtitle:
      'Acompanhe sua consistência em 6 pilares de maestria e mantenha seus dados protegidos a qualquer momento.',
    icon: Trophy,
    highlights: [
      {
        title: 'XP, Níveis, Marcos & 20 Conquistas',
        detail: 'Horas estudadas, redações, simulados, leituras e sequência ativa geram XP com multiplicador de streak.',
        icon: Trophy,
      },
      {
        title: 'Ranking comparativo completo',
        detail: 'Veja o Top 5 geral, gráficos do Top 10, médias por banca e breakdown detalhado de evolução.',
        icon: Sparkles,
      },
      {
        title: 'Backup em arquivo .enembackup',
        detail: 'Exporte e restaure sua base completa com segurança sempre que trocar de dispositivo.',
        icon: HardDrive,
      },
    ],
  },
];

export function OnboardingGuideModal() {
  const {
    currentUser,
    onboardingModalOpen,
    markOnboardingSeen,
    navigate,
  } = useAppStore();

  const [stepIndex, setStepIndex] = useState(0);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (onboardingModalOpen) {
      setStepIndex(0);
    }
  }, [onboardingModalOpen]);

  if (!onboardingModalOpen) return null;

  const step = ONBOARDING_STEPS[stepIndex] ?? ONBOARDING_STEPS[0];
  const StepIcon = step.icon;
  const isFirst = stepIndex === 0;
  const isLast = stepIndex === ONBOARDING_STEPS.length - 1;
  const firstName = currentUser?.display_name?.split(/\s+/)[0] || 'estudante';

  const handleClose = async (openHowItWorks = false) => {
    if (submitting) return;
    setSubmitting(true);
    try {
      await markOnboardingSeen();
      if (openHowItWorks) {
        navigate('/como-funciona');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SpringModal
      open={onboardingModalOpen}
      onClose={() => void handleClose(false)}
      ariaLabel="Guia inicial de boas-vindas do Nexo"
      zIndexClass="z-[94]"
      backdropClassName="liquid-backdrop"
      panelClassName="w-full max-w-2xl rounded-[28px] liquid-modal p-5 sm:p-7 space-y-5 max-h-[90vh] overflow-y-auto"
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-11 h-11 rounded-2xl bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center shrink-0">
            <StepIcon className="w-5 h-5" />
          </div>
          <div className="min-w-0 space-y-0.5">
            <div className="text-[11px] font-mono-tabular font-semibold uppercase tracking-wider text-[var(--accent)]">
              {step.badge} · Olá, {firstName}
            </div>
            <h2 className="text-lg sm:text-xl font-display font-bold text-[var(--text-primary)] leading-tight">
              {step.title}
            </h2>
          </div>
        </div>

        <button
          type="button"
          aria-label="Fechar guia inicial"
          onClick={() => void handleClose(false)}
          disabled={submitting}
          className="p-2 rounded-full hover:bg-[var(--surface-2)] text-[var(--text-secondary)] shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <p className="text-xs sm:text-sm text-[var(--text-secondary)] leading-relaxed">
        {step.subtitle}
      </p>

      {/* Step Cards */}
      <div className="space-y-2.5">
        {step.highlights.map((item) => {
          const ItemIcon = item.icon;
          return (
            <div
              key={item.title}
              className="rounded-2xl bg-[var(--surface-2)]/60 border border-[var(--border-hairline)]/80 p-3.5 flex items-start gap-3"
            >
              <div className="w-8 h-8 rounded-xl bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center shrink-0 mt-0.5">
                <ItemIcon className="w-4 h-4" />
              </div>
              <div className="min-w-0 space-y-0.5">
                <div className="text-xs sm:text-sm font-semibold text-[var(--text-primary)]">
                  {item.title}
                </div>
                <p className="text-xs text-[var(--text-secondary)] leading-relaxed">{item.detail}</p>
              </div>
            </div>
          );
        })}
      </div>

      {/* Step Progress Dots */}
      <div className="flex items-center justify-center gap-2 pt-1">
        {ONBOARDING_STEPS.map((s, idx) => (
          <button
            key={s.badge}
            type="button"
            aria-label={`Ir para etapa ${idx + 1}`}
            onClick={() => setStepIndex(idx)}
            className={`h-2 rounded-full transition-all ${
              idx === stepIndex
                ? 'w-7 bg-[var(--accent)]'
                : 'w-2 bg-[var(--surface-3)] hover:bg-[var(--text-tertiary)]'
            }`}
          />
        ))}
      </div>

      {/* Footer Actions */}
      <div className="pt-3 border-t border-[var(--border-hairline)]/70 flex flex-wrap items-center justify-between gap-2.5">
        <button
          type="button"
          onClick={() => void handleClose(true)}
          disabled={submitting}
          className="px-3.5 py-2 rounded-full bg-[var(--surface-2)] border border-[var(--border-hairline)] hover:border-[var(--accent)] text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
        >
          <HelpCircle className="w-3.5 h-3.5 text-[var(--accent)]" />
          <span>Ver guia completo (Como funciona)</span>
        </button>

        <div className="flex items-center gap-2 ml-auto">
          {!isFirst && (
            <button
              type="button"
              onClick={() => setStepIndex((i) => Math.max(0, i - 1))}
              disabled={submitting}
              className="px-3.5 py-2 rounded-full bg-[var(--surface-2)] hover:bg-[var(--surface-3)] text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Anterior</span>
            </button>
          )}

          {!isLast ? (
            <button
              type="button"
              onClick={() => setStepIndex((i) => Math.min(ONBOARDING_STEPS.length - 1, i + 1))}
              className="px-4 py-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shadow-sm"
            >
              <span>Próximo</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void handleClose(false)}
              disabled={submitting}
              className="px-5 py-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shadow-sm"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>Começar a estudar</span>
            </button>
          )}
        </div>
      </div>
    </SpringModal>
  );
}
