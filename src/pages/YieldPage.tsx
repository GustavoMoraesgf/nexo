import React, { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Activity,
  AlertTriangle,
  BatteryCharging,
  BedDouble,
  CalendarRange,
  Clock,
  Coffee,
  Moon,
  Pencil,
  Plus,
  Sparkles,
  Sun,
  Trash2,
  TrendingUp,
  X,
  Zap,
  BarChart3,
  BookOpen,
} from 'lucide-react';
import {
  ResponsiveContainer,
  ComposedChart,
  BarChart,
  Bar,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Cell,
} from 'recharts';
import { api } from '../lib/api';
import { useAppStore } from '../stores/useAppStore';
import { LiquidDatePicker } from '../components/LiquidDatePicker';
import { LiquidTimePicker } from '../components/LiquidTimePicker';
import { SegmentedPills, SpringModal } from '../components/MotionPrimitives';
import { IOS_SHEET_SPRING } from '../components/motionConfig';
import { computeStudyDay, formatDateBR } from '../shared/rules';
import type {
  StudyCheckin,
  YieldLoadZone,
  YieldPayload,
  YieldSleepStatus,
} from '../shared/types';

type YieldRange = 'all' | '30d' | '90d' | 'cycle' | 'custom';
type YieldSection = 'all' | 'panoramas' | 'sleep' | 'workload' | 'trajectory' | 'diary';
type TrajectoryView = 'exams' | 'readiness' | 'essays';

const TOOLTIP_STYLE = {
  backgroundColor: 'var(--surface-1)',
  border: '1px solid var(--border-hairline)',
  borderRadius: 12,
  fontSize: 12,
};

const ZONE_COLOR_MAP: Record<YieldLoadZone, string> = {
  rest: '#4DA3FF',
  light: '#4CC38A',
  balanced: '#22C55E',
  heavy: '#F59E0B',
  overload: '#EF4444',
};

const SLEEP_STATUS_LABEL: Record<YieldSleepStatus, string> = {
  rested: 'Descansado (7h+)',
  short: 'Sono curto (6–6,9h)',
  deprived: 'Privação (<6h)',
  unknown: 'Sem registro',
};

function verdictBadgeClasses(tag: string) {
  if (tag === 'ideal' || tag === 'rest_boost') {
    return 'bg-[var(--semantic-success)]/15 text-[var(--semantic-success)] border-[var(--semantic-success)]/25';
  }
  if (tag === 'overload' || tag === 'sleep_deprived') {
    return 'bg-[var(--semantic-error)]/15 text-[var(--semantic-error)] border-[var(--semantic-error)]/25';
  }
  return 'bg-[var(--surface-2)] text-[var(--text-secondary)] border-[var(--border-hairline)]';
}

function RatingPills({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number;
  onChange: (val: number) => void;
}) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between text-xs">
        <span className="text-[var(--text-secondary)] font-medium">{label}</span>
        <span className="font-mono-tabular font-semibold text-[var(--text-primary)]">{value}/5</span>
      </div>
      <div className="grid grid-cols-5 gap-1.5">
        {[1, 2, 3, 4, 5].map((n) => {
          const active = value === n;
          return (
            <button
              key={n}
              type="button"
              onClick={() => onChange(n)}
              className={`py-1.5 rounded-xl text-xs font-semibold border transition-colors ${
                active
                  ? 'bg-[var(--accent)] text-[var(--accent-fg)] border-transparent shadow-sm'
                  : 'bg-[var(--surface-2)]/65 text-[var(--text-secondary)] border-[var(--border-hairline)] hover:text-[var(--text-primary)]'
              }`}
            >
              {n}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function YieldPage() {
  const { pushToast, dataVersion, bumpData, navigate, settings, updateSettings, playSound } = useAppStore();
  const [range, setRange] = useState<YieldRange>('all');
  const [section, setSection] = useState<YieldSection>('all');
  const [trajectoryView, setTrajectoryView] = useState<TrajectoryView>('exams');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [data, setData] = useState<YieldPayload | null>(null);
  const [loading, setLoading] = useState(true);

  // Check-in Modal State
  const todayIso = computeStudyDay(Date.now(), Number(settings.rolloverHour ?? 5));
  const [checkinOpen, setCheckinOpen] = useState(false);
  const [ciDate, setCiDate] = useState(todayIso);
  const [ciSleepHours, setCiSleepHours] = useState('7.5');
  const [ciBedtime, setCiBedtime] = useState('23:00');
  const [ciWakeTime, setCiWakeTime] = useState('06:30');
  const [ciSleepQuality, setCiSleepQuality] = useState(4);
  const [ciEnergy, setCiEnergy] = useState(4);
  const [ciFatigue, setCiFatigue] = useState(2);
  const [ciCaffeineLate, setCiCaffeineLate] = useState(false);
  const [ciNotes, setCiNotes] = useState('');
  const [savingCheckin, setSavingCheckin] = useState(false);

  const loadYield = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ range });
      if (range === 'custom' && customFrom && customTo) {
        qs.set('from', customFrom);
        qs.set('to', customTo);
      }
      const res = await api.get<YieldPayload>(`/yield/full?${qs.toString()}`);
      setData(res);
      if (!customFrom) setCustomFrom(res.meta.from);
      if (!customTo) setCustomTo(res.meta.to);
    } catch (err) {
      pushToast({ message: err instanceof Error ? err.message : 'Erro ao carregar análise de rendimento', tone: 'error' });
    } finally {
      setLoading(false);
    }
  }, [range, customFrom, customTo, pushToast]);

  useEffect(() => {
    if (range === 'custom' && (!customFrom || !customTo)) return;
    void loadYield();
  }, [loadYield, dataVersion, range]);

  useEffect(() => {
    const onNewCheckin = (ev: Event) => {
      const prefill = (ev as CustomEvent<{ prefill?: { date?: string } }>).detail?.prefill;
      openCheckinModal();
      if (prefill?.date && /^\d{4}-\d{2}-\d{2}$/.test(prefill.date)) {
        setCiDate(prefill.date);
      }
    };
    window.addEventListener('enemhub:new-checkin', onNewCheckin);
    return () => window.removeEventListener('enemhub:new-checkin', onNewCheckin);
  }, [todayIso]);

  const showSec = (key: Exclude<YieldSection, 'all'>) => section === 'all' || section === key;

  const openCheckinModal = (existing?: StudyCheckin) => {
    if (existing) {
      setCiDate(existing.date);
      setCiSleepHours(existing.sleep_hours !== null ? String(existing.sleep_hours) : '');
      setCiBedtime(existing.bedtime ?? '');
      setCiWakeTime(existing.wake_time ?? '');
      setCiSleepQuality(existing.sleep_quality ?? 3);
      setCiEnergy(existing.energy_level ?? 3);
      setCiFatigue(existing.fatigue_level ?? 3);
      setCiCaffeineLate(Number(existing.caffeine_late) === 1);
      setCiNotes(existing.notes ?? '');
    } else {
      setCiDate(todayIso);
      setCiSleepHours('7.5');
      setCiBedtime('23:00');
      setCiWakeTime('06:30');
      setCiSleepQuality(4);
      setCiEnergy(4);
      setCiFatigue(2);
      setCiCaffeineLate(false);
      setCiNotes('');
    }
    setCheckinOpen(true);
  };

  const handleSaveCheckin = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingCheckin(true);
    try {
      const parsedSleep = ciSleepHours.trim() ? Number(ciSleepHours.replace(',', '.')) : null;
      await api.post('/yield/checkin', {
        date: ciDate,
        sleep_hours: parsedSleep !== null && !Number.isNaN(parsedSleep) ? parsedSleep : null,
        sleep_quality: ciSleepQuality,
        energy_level: ciEnergy,
        fatigue_level: ciFatigue,
        bedtime: ciBedtime.trim() || null,
        wake_time: ciWakeTime.trim() || null,
        caffeine_late: ciCaffeineLate ? 1 : 0,
        notes: ciNotes.trim() || null,
      });
      playSound('save_item');
      pushToast({ message: `Check-in de ${formatDateBR(ciDate)} salvo e correlações atualizadas.`, tone: 'success' });
      setCheckinOpen(false);
      bumpData();
      await loadYield();
    } catch (err) {
      pushToast({ message: err instanceof Error ? err.message : 'Erro ao salvar check-in', tone: 'error' });
    } finally {
      setSavingCheckin(false);
    }
  };

  const handleDeleteCheckin = async (date: string) => {
    try {
      await api.del(`/yield/checkin/${encodeURIComponent(date)}`);
      pushToast({ message: `Check-in de ${formatDateBR(date)} removido.`, tone: 'info' });
      bumpData();
      await loadYield();
    } catch (err) {
      pushToast({ message: err instanceof Error ? err.message : 'Erro ao remover check-in', tone: 'error' });
    }
  };

  const handleToggleIgnoreLeisureNight = async () => {
    const current = data?.settings?.ignoreLeisureNightReading ?? Boolean(settings.ignoreLeisureNightReading);
    const next = !current;
    try {
      await updateSettings({ ignoreLeisureNightReading: next });
      bumpData();
      await loadYield();
      pushToast({
        message: next
          ? 'Leituras de lazer após 22h ignoradas na análise de sono.'
          : 'Todas as sessões noturnas voltaram a contar na análise de sono.',
        tone: 'info',
      });
    } catch (err) {
      pushToast({ message: err instanceof Error ? err.message : 'Erro ao atualizar preferência', tone: 'error' });
    }
  };

  if (loading && !data) {
    return (
      <div className="space-y-4">
        <div className="h-28 rounded-[22px] liquid-glass animate-pulse" />
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-28 rounded-[22px] liquid-glass animate-pulse" />
          ))}
        </div>
      </div>
    );
  }

  if (!data) return null;

  const { meta, kpis, panoramas, byPrevDayZone, sleepImpact, lateNightEpisodes, examCorrelations, trajectory, checkins } = data;

  const zoneChartData = byPrevDayZone.map((z) => ({
    ...z,
    shortLabel: z.zone === 'rest' ? '0h' : z.zone === 'light' ? '0–4h' : z.zone === 'balanced' ? '4–9,5h' : z.zone === 'heavy' ? '9,6–12h' : '12h+',
    examPctVal: z.avgExamPercent ?? 0,
  }));

  const sleepChartData = sleepImpact.map((s) => ({
    ...s,
    shortLabel: s.status === 'rested' ? '7h+' : s.status === 'short' ? '6–6,9h' : '<6h / Madrug.',
    examPctVal: s.avgExamPercent ?? 0,
    taskPctVal: s.taskCompletionPct ?? 0,
  }));

  return (
    <div className="space-y-6">
      {/* Header & Controls */}
      <section className="rounded-[22px] liquid-glass p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2.5">
              <TrendingUp className="w-5 h-5 text-[var(--accent)]" />
              <h2 className="text-xl font-display font-bold tracking-tight">Rendimento & Correlações</h2>
            </div>
            <p className="text-xs text-[var(--text-secondary)]">
              Cruzamento automático entre carga horária pré-prova, estudos na madrugada, sono e notas em simulados e redações ·{' '}
              <span className="font-mono-tabular font-semibold text-[var(--text-primary)]">
                {formatDateBR(meta.from)} — {formatDateBR(meta.to)}
              </span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => navigate('/estatisticas')}
              className="px-3.5 py-2 rounded-xl bg-[var(--surface-2)]/70 hover:bg-[var(--surface-2)] border border-[var(--border-hairline)] text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap"
            >
              <BarChart3 className="w-3.5 h-3.5 text-[var(--accent)]" />
              Ver Estatísticas
            </button>
            <button
              type="button"
              onClick={() => openCheckinModal()}
              className="px-3.5 py-2 rounded-xl bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold flex items-center gap-1.5 shadow-sm hover:opacity-95 transition-opacity whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              Registrar sono / energia
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[var(--border-hairline)]/50">
          <div className="flex flex-wrap items-center gap-1.5">
            <SegmentedPills
              groupId="yield-range"
              variant="soft"
              value={range}
              onChange={(k) => setRange(k)}
              buttonClassName="px-3 font-medium"
              options={[
                { value: 'all', label: 'Tudo' },
                { value: '30d', label: '30 dias' },
                { value: '90d', label: '90 dias' },
                { value: 'cycle', label: 'Ciclo' },
                { value: 'custom', label: 'Período' },
              ]}
            />

            <AnimatePresence initial={false}>
              {range === 'custom' && (
                <motion.div
                  key="yield-custom-dates"
                  initial={{ opacity: 0, x: -8, scale: 0.96 }}
                  animate={{ opacity: 1, x: 0, scale: 1 }}
                  exit={{ opacity: 0, x: -8, scale: 0.96 }}
                  transition={IOS_SHEET_SPRING}
                  className="flex items-center gap-1.5 ml-1"
                >
                  <LiquidDatePicker
                    compact
                    ariaLabel="Data inicial"
                    value={customFrom}
                    onChange={(iso) => setCustomFrom(iso)}
                  />
                  <span className="text-xs text-[var(--text-tertiary)]">até</span>
                  <LiquidDatePicker
                    compact
                    ariaLabel="Data final"
                    value={customTo}
                    onChange={(iso) => setCustomTo(iso)}
                  />
                  <button
                    type="button"
                    onClick={loadYield}
                    className="px-3 py-1 rounded-lg bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold whitespace-nowrap shrink-0"
                  >
                    Aplicar
                  </button>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          <div className="max-w-full overflow-x-auto pb-0.5">
            <SegmentedPills
              groupId="yield-section"
              variant="soft"
              value={section}
              onChange={(k) => setSection(k)}
              buttonClassName="px-3 font-medium"
              options={[
                { value: 'all', label: 'Tudo' },
                { value: 'panoramas', label: 'Panoramas' },
                { value: 'sleep', label: 'Sono & Madrugada' },
                { value: 'workload', label: 'Carga Pré-Prova' },
                { value: 'trajectory', label: 'Trajetória' },
                { value: 'diary', label: 'Diário de Sono' },
              ]}
            />
          </div>
        </div>
      </section>

      {/* 4 KPI Cards */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-[22px] liquid-glass p-4 space-y-2">
          <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
            <span className="font-medium">Prontidão Atual</span>
            <BatteryCharging className="w-4 h-4 text-[var(--accent)]" />
          </div>
          <div className="text-2xl font-display font-bold font-mono-tabular">
            {kpis.latestReadiness}
            <span className="text-sm font-normal text-[var(--text-tertiary)]">/100</span>
          </div>
          <p className="text-xs text-[var(--text-tertiary)]">
            Média do período: <span className="font-semibold text-[var(--text-secondary)]">{kpis.avgReadiness}/100</span> · {kpis.examsAnalyzed} prova(s)
          </p>
        </div>

        <div className="rounded-[22px] liquid-glass p-4 space-y-2">
          <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
            <span className="font-medium">Impacto do Sono</span>
            <BedDouble className="w-4 h-4 text-[var(--semantic-success)]" />
          </div>
          <div className="text-2xl font-display font-bold font-mono-tabular">
            {kpis.sleepImpactDeltaPct !== null
              ? `${kpis.sleepImpactDeltaPct >= 0 ? '+' : ''}${kpis.sleepImpactDeltaPct} p.p.`
              : kpis.avgSleepHours !== null
                ? `${kpis.avgSleepHours}h`
                : '—'}
          </div>
          <p className="text-xs text-[var(--text-tertiary)]">
            {kpis.sleepImpactDeltaPct !== null
              ? `Diferença (7h+ vs <7h) · média ${kpis.avgSleepHours ?? '—'}h`
              : `Média estimada: ${kpis.avgSleepHours !== null ? `${kpis.avgSleepHours}h/noite` : 'registre ou estude em sequência'}`}
          </p>
        </div>

        <div className="rounded-[22px] liquid-glass p-4 space-y-2">
          <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
            <span className="font-medium">Faixa Ouro Pré-Prova</span>
            <Zap className="w-4 h-4 text-[var(--semantic-warning)]" />
          </div>
          <div className="text-lg font-display font-bold leading-tight">
            {kpis.optimalZoneLabel ?? 'Sem provas no filtro'}
          </div>
          <p className="text-xs text-[var(--text-tertiary)]">
            {kpis.optimalZoneAvgPct !== null
              ? `${kpis.optimalZoneAvgPct}% média de acertos nesta faixa`
              : 'Conclua simulados para descobrir sua carga ideal'}
          </p>
        </div>

        <div className="rounded-[22px] liquid-glass p-4 space-y-2">
          <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
            <span className="font-medium">Madrugada + Manhã Cedo</span>
            <Moon className="w-4 h-4 text-[var(--semantic-error)]" />
          </div>
          <div className="text-2xl font-display font-bold font-mono-tabular">
            {kpis.lateNightThenEarlyCount}
            <span className="text-xs font-normal text-[var(--text-tertiary)] ml-1.5">crítico(s)</span>
          </div>
          <p className="text-xs text-[var(--text-tertiary)]">
            {kpis.lateNightDaysCount} noite(s) com estudo após 23h · {kpis.checkinsCount} check-in(s)
          </p>
        </div>
      </section>

      {/* Panoramas */}
      {showSec('panoramas') && (
        <section className="space-y-3">
          <div className="flex items-center gap-2 px-1">
            <Sparkles className="w-4 h-4 text-[var(--accent)]" />
            <h3 className="text-sm font-display font-semibold tracking-tight">Panoramas & Correlações Detectadas</h3>
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {panoramas.map((p) => {
              const badgeCls =
                p.kind === 'warning'
                  ? 'bg-[var(--semantic-error)]/14 text-[var(--semantic-error)] border-[var(--semantic-error)]/25'
                  : p.kind === 'positive'
                    ? 'bg-[var(--semantic-success)]/14 text-[var(--semantic-success)] border-[var(--semantic-success)]/25'
                    : 'bg-[var(--accent)]/14 text-[var(--accent)] border-[var(--accent)]/25';

              return (
                <article key={p.id} className="rounded-[22px] liquid-glass p-5 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${badgeCls}`}>
                      {p.badge}
                    </span>
                    {p.kind === 'warning' && <AlertTriangle className="w-4 h-4 text-[var(--semantic-warning)] shrink-0" />}
                  </div>
                  <h4 className="text-base font-display font-bold leading-snug">{p.title}</h4>
                  <p className="text-xs text-[var(--text-secondary)] leading-relaxed">{p.summary}</p>
                  {(p.metricLeft || p.metricRight) && (
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      {p.metricLeft && (
                        <span className="px-2.5 py-1 rounded-xl bg-[var(--surface-2)]/70 border border-[var(--border-hairline)] text-xs font-mono-tabular font-medium">
                          {p.metricLeft}
                        </span>
                      )}
                      {p.metricRight && (
                        <span className="px-2.5 py-1 rounded-xl bg-[var(--surface-2)]/70 border border-[var(--border-hairline)] text-xs font-mono-tabular font-medium text-[var(--text-secondary)]">
                          {p.metricRight}
                        </span>
                      )}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        </section>
      )}

      {/* Sono, Madrugada & Manhã Seguinte */}
      {showSec('sleep') && (
        <section className="rounded-[22px] liquid-glass p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-display font-bold flex items-center gap-2">
                <BedDouble className="w-4 h-4 text-[var(--accent)]" />
                Impacto do Sono, Madrugada & Manhã Seguinte
              </h3>
              <p className="text-xs text-[var(--text-secondary)]">
                Comparação automática usando seus check-ins de sono e o intervalo noturno real entre sessões cronometradas.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleToggleIgnoreLeisureNight()}
              className={`px-3 py-1.5 rounded-xl border text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                (data.settings?.ignoreLeisureNightReading ?? Boolean(settings.ignoreLeisureNightReading))
                  ? 'bg-[var(--accent-soft)] border-[var(--accent)]/40 text-[var(--accent)]'
                  : 'bg-[var(--surface-2)]/65 border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <BookOpen className="w-3.5 h-3.5" />
              {(data.settings?.ignoreLeisureNightReading ?? Boolean(settings.ignoreLeisureNightReading))
                ? 'Ignorando lazer noturno (22h+)'
                : 'Considerar lazer noturno no sono'}
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
            <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-3 gap-3 items-stretch">
              {sleepImpact.map((bucket) => {
                const accent =
                  bucket.status === 'rested'
                    ? 'text-[var(--semantic-success)]'
                    : bucket.status === 'short'
                      ? 'text-[var(--semantic-warning)]'
                      : 'text-[var(--semantic-error)]';
                return (
                  <div
                    key={bucket.status}
                    className="h-full rounded-2xl bg-[var(--surface-2)]/50 border border-[var(--border-hairline)] p-4 flex flex-col justify-between gap-3"
                  >
                    <div className="space-y-2">
                      <div className={`text-xs font-bold ${accent}`}>{bucket.label}</div>
                      <div className="text-2xl font-display font-bold font-mono-tabular">
                        {bucket.avgExamPercent !== null ? `${bucket.avgExamPercent}%` : `${bucket.avgStudyHours}h`}
                        <span className="text-[11px] font-normal text-[var(--text-tertiary)] ml-1">
                          {bucket.avgExamPercent !== null ? 'em provas' : '/dia estudo'}
                        </span>
                      </div>
                      <p className="text-[11px] text-[var(--text-tertiary)] leading-snug">{bucket.description}</p>
                    </div>
                    <div className="pt-2 border-t border-[var(--border-hairline)]/60 space-y-1 text-xs text-[var(--text-secondary)]">
                      <div className="flex justify-between">
                        <span>Dias mapeados</span>
                        <span className="font-mono-tabular font-semibold">{bucket.daysCount}</span>
                      </div>
                      <div className="flex justify-between">
                        <span>Estudo médio</span>
                        <span className="font-mono-tabular font-semibold">{bucket.avgStudyHours}h/dia</span>
                      </div>
                      <div className="flex justify-between">
                        <span>Tarefas concluídas</span>
                        <span className="font-mono-tabular font-semibold">
                          {bucket.taskCompletionPct !== null ? `${bucket.taskCompletionPct}%` : '—'}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span>Erros p/ desatenção</span>
                        <span className="font-mono-tabular font-semibold">
                          {bucket.distractionErrorPct !== null ? `${bucket.distractionErrorPct}%` : '—'}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="lg:col-span-5 rounded-2xl bg-[var(--surface-2)]/40 border border-[var(--border-hairline)] p-4 space-y-2">
              <div className="text-xs font-semibold text-[var(--text-secondary)]">Acertos (%) & Tarefas (%) por Qualidade de Sono</div>
              <div className="h-52">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={sleepChartData} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border-hairline)" opacity={0.45} />
                    <XAxis dataKey="shortLabel" tick={{ fontSize: 11, fill: 'var(--text-secondary)' }} />
                    <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: 'var(--text-secondary)' }} />
                    <Tooltip contentStyle={TOOLTIP_STYLE} />
                    <Bar dataKey="examPctVal" name="Provas (%)" fill="var(--accent)" radius={[6, 6, 0, 0]} animationDuration={280} />
                    <Bar dataKey="taskPctVal" name="Tarefas (%)" fill="#4CC38A" radius={[6, 6, 0, 0]} animationDuration={280} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          {/* Madrugada Episodes */}
          <div className="space-y-2.5 pt-2 border-t border-[var(--border-hairline)]/50">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-tertiary)]">
                Episódios de Estudo de Madrugada (23h–04h59) → Dia Seguinte
              </h4>
              <span className="text-xs font-mono-tabular text-[var(--text-secondary)]">
                {lateNightEpisodes.length} registro(s)
              </span>
            </div>

            {lateNightEpisodes.length === 0 ? (
              <div className="rounded-2xl bg-[var(--surface-2)]/40 border border-[var(--border-hairline)] p-4 text-xs text-[var(--text-secondary)]">
                Nenhum episódio de madrugada (após 23h) detectado no período selecionado — ótimo sinal para a regularidade do sono!
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {lateNightEpisodes.slice(0, 8).map((ep) => (
                  <div
                    key={ep.date}
                    className="rounded-2xl bg-[var(--surface-2)]/50 border border-[var(--border-hairline)] p-3.5 flex flex-col gap-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-[var(--text-primary)]">{ep.weekdayPair}</span>
                      <span className="text-[11px] font-mono-tabular text-[var(--text-tertiary)]">
                        {formatDateBR(ep.prevDate)} → {formatDateBR(ep.date)}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="px-2 py-0.5 rounded-lg bg-[var(--semantic-error)]/12 text-[var(--semantic-error)] font-mono-tabular font-semibold">
                        Parou às {ep.latestEndClock} ({ep.lateNightMin} min madrug.)
                      </span>
                      {ep.nextStartClock && (
                        <span className="px-2 py-0.5 rounded-lg bg-[var(--semantic-warning)]/12 text-[var(--semantic-warning)] font-mono-tabular font-semibold">
                          Início: {ep.nextStartClock}
                        </span>
                      )}
                      {ep.overnightGapHours !== null && (
                        <span className="px-2 py-0.5 rounded-lg bg-[var(--surface-1)] border border-[var(--border-hairline)] font-mono-tabular">
                          Intervalo: {ep.overnightGapHours}h
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-[var(--text-secondary)] flex flex-wrap gap-x-4 gap-y-1">
                      <span>Estudo no dia seguinte: <strong>{ep.nextDayStudyHours}h</strong></span>
                      {ep.nextDayExamName && (
                        <span>
                          Prova: <strong>{ep.nextDayExamName}</strong>
                          {ep.nextDayExamPercent !== null ? ` (${ep.nextDayExamPercent}%)` : ''}
                        </span>
                      )}
                      {ep.nextDayTaskPct !== null && (
                        <span>Tarefas cumpridas: <strong>{ep.nextDayTaskPct}%</strong></span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      )}

      {/* Carga Pré-Prova & Tabela Prova a Prova */}
      {showSec('workload') && (
        <section className="rounded-[22px] liquid-glass p-5 space-y-5">
          {data.scheduleSummary?.hasSchedule && (
            <div className="rounded-2xl bg-[var(--surface-2)]/65 border border-[var(--border-hairline)] p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-xs font-semibold text-[var(--accent)]">
                  <CalendarRange className="w-4 h-4" />
                  <span>Cronograma Semanal × Carga & Fadiga</span>
                </div>
                <div className="text-sm font-display font-bold">
                  Grade semanal de {data.scheduleSummary.plannedWeeklyHours}h · Dia mais pesado:{' '}
                  {data.scheduleSummary.heaviestWeekdayLabel
                    ? `${data.scheduleSummary.heaviestWeekdayLabel.replace('-feira', '')} (${data.scheduleSummary.heaviestWeekdayHours}h)`
                    : '—'}
                </div>
                <p className="text-xs text-[var(--text-secondary)]">
                  {data.scheduleSummary.entriesCount} bloco(s) programado(s) na semana atual ·{' '}
                  {data.scheduleSummary.doneCount} concluído(s), {data.scheduleSummary.partialCount} parcial(is),{' '}
                  {data.scheduleSummary.missedCount} faltou(aram)
                  {data.scheduleSummary.overloadDaysCount > 0
                    ? ` · Atenção: ${data.scheduleSummary.overloadDaysCount} dia(s) com 8h+ planejadas`
                    : ''}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                <div className="rounded-xl bg-[var(--surface-1)]/80 border border-[var(--border-hairline)] px-3 py-1.5 text-center">
                  <div className="text-[10px] text-[var(--text-tertiary)]">Aderência</div>
                  <div className="text-xs font-mono-tabular font-bold">
                    {data.scheduleSummary.adherencePct !== null ? `${data.scheduleSummary.adherencePct}%` : '—'}
                  </div>
                </div>
                <div className="rounded-xl bg-[var(--surface-1)]/80 border border-[var(--border-hairline)] px-3 py-1.5 text-center">
                  <div className="text-[10px] text-[var(--text-tertiary)]">Foco / Cansaço</div>
                  <div className="text-xs font-mono-tabular font-bold">
                    {data.scheduleSummary.avgFeedbackFocus ?? '—'} / {data.scheduleSummary.avgFeedbackFatigue ?? '—'}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => navigate('/cronograma')}
                  className="px-3.5 py-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold whitespace-nowrap shrink-0"
                >
                  Abrir Cronograma
                </button>
              </div>
            </div>
          )}

          <div>
            <h3 className="text-base font-display font-bold flex items-center gap-2">
              <Zap className="w-4 h-4 text-[var(--accent)]" />
              Carga Horária da Véspera (D-1) × Resultado Acadêmico
            </h3>
            <p className="text-xs text-[var(--text-secondary)]">
              Veja exatamente em qual carga horária de véspera você rende melhor — evitando sobrecarga (12h+) antes de simulados e ENEM.
            </p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-center">
            <div className="lg:col-span-6 h-60 rounded-2xl bg-[var(--surface-2)]/40 border border-[var(--border-hairline)] p-4">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={zoneChartData} margin={{ top: 10, right: 10, left: -16, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border-hairline)" opacity={0.45} />
                  <XAxis dataKey="shortLabel" tick={{ fontSize: 11, fill: 'var(--text-secondary)' }} />
                  <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: 'var(--text-secondary)' }} />
                  <Tooltip
                    contentStyle={TOOLTIP_STYLE}
                    formatter={(value: unknown, _name, item) => [
                      `${value}% (${item?.payload?.examsCount ?? 0} prova(s))`,
                      'Média em Provas',
                    ]}
                  />
                  <Bar dataKey="examPctVal" name="Média em Provas (%)" radius={[8, 8, 0, 0]} animationDuration={280}>
                    {zoneChartData.map((entry) => (
                      <Cell key={entry.zone} fill={ZONE_COLOR_MAP[entry.zone]} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>

            <div className="lg:col-span-6 space-y-2">
              {byPrevDayZone.map((z) => (
                <div
                  key={z.zone}
                  className="rounded-xl bg-[var(--surface-2)]/50 border border-[var(--border-hairline)] px-3.5 py-2.5 flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: ZONE_COLOR_MAP[z.zone] }}
                    />
                    <div className="min-w-0">
                      <div className="text-xs font-semibold truncate">{z.label}</div>
                      <div className="text-[11px] text-[var(--text-tertiary)]">{z.rangeHint}</div>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-sm font-mono-tabular font-bold">
                      {z.avgExamPercent !== null ? `${z.avgExamPercent}%` : z.avgEssayTotal !== null ? `${z.avgEssayTotal} pts` : '—'}
                    </div>
                    <div className="text-[11px] text-[var(--text-tertiary)]">
                      {z.examsCount} prova(s) · {z.essaysCount} redação(ões)
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Prova-a-prova */}
          <div className="space-y-2.5 pt-2 border-t border-[var(--border-hairline)]/50">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-tertiary)]">
              Diagnóstico Individual (Simulados, Provas Anteriores & Redações)
            </h4>
            {examCorrelations.length === 0 ? (
              <div className="rounded-2xl bg-[var(--surface-2)]/40 border border-[var(--border-hairline)] p-4 text-xs text-[var(--text-secondary)]">
                Conclua ao menos um simulado ou redação corrigida no período para visualizar o cruzamento individual com a véspera.
              </div>
            ) : (
              <div className="space-y-2.5">
                {examCorrelations.map((c) => (
                  <div
                    key={`${c.kind}-${c.id}`}
                    className="rounded-2xl bg-[var(--surface-2)]/45 border border-[var(--border-hairline)] p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3"
                  >
                    <div className="space-y-1.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-display font-bold truncate">{c.title}</span>
                        <span className="text-xs text-[var(--text-tertiary)] font-mono-tabular">
                          {c.weekdayShort}, {formatDateBR(c.date)}
                        </span>
                        <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${verdictBadgeClasses(c.verdictTag)}`}>
                          {c.verdictLabel}
                        </span>
                      </div>
                      <p className="text-xs text-[var(--text-secondary)] leading-relaxed">{c.explanation}</p>
                    </div>

                    <div className="flex flex-wrap items-center gap-3 shrink-0 text-xs">
                      <div className="rounded-xl bg-[var(--surface-1)]/70 border border-[var(--border-hairline)] px-3 py-1.5 text-center">
                        <div className="text-[10px] text-[var(--text-tertiary)]">Véspera (D-1)</div>
                        <div className="font-mono-tabular font-bold">{c.prevDayHours}h</div>
                      </div>
                      <div className="rounded-xl bg-[var(--surface-1)]/70 border border-[var(--border-hairline)] px-3 py-1.5 text-center">
                        <div className="text-[10px] text-[var(--text-tertiary)]">
                          Sono {c.sleepSource === 'checkin' ? '(check-in)' : c.sleepSource === 'inferred' ? '(estimado)' : ''}
                        </div>
                        <div className="font-mono-tabular font-bold">
                          {c.effectiveSleepHours !== null ? `${c.effectiveSleepHours}h` : SLEEP_STATUS_LABEL[c.sleepStatus]}
                        </div>
                      </div>
                      <div className="rounded-xl bg-[var(--surface-1)]/70 border border-[var(--border-hairline)] px-3 py-1.5 text-center">
                        <div className="text-[10px] text-[var(--text-tertiary)]">Prontidão</div>
                        <div className="font-mono-tabular font-bold">{c.readinessScore}/100</div>
                      </div>
                      <div className="rounded-xl bg-[var(--accent)]/12 border border-[var(--accent)]/25 px-3 py-1.5 text-center min-w-[76px]">
                        <div className="text-[10px] text-[var(--accent)] font-medium">
                          {c.kind === 'essay' ? 'Redação' : c.triScore ? 'Acertos / TRI' : 'Acertos'}
                        </div>
                        <div className="font-mono-tabular font-bold text-[var(--accent)]">
                          {c.kind === 'essay'
                            ? `${c.essayTotal ?? 0} pts`
                            : c.triScore
                              ? `${c.scorePercent ?? 0}% · ${c.triScore}`
                              : `${c.scorePercent ?? 0}%`}
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      )}

      {/* Trajetória Completa ao Longo do Tempo */}
      {showSec('trajectory') && (
        <section className="rounded-[22px] liquid-glass p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-display font-bold flex items-center gap-2">
                <Activity className="w-4 h-4 text-[var(--accent)]" />
                Trajetória Completa ao Longo do Tempo
              </h3>
              <p className="text-xs text-[var(--text-secondary)]">
                Evolução diária conectando horas estudadas, sono, prontidão cognitiva e desempenho em avaliações.
              </p>
            </div>
            <SegmentedPills
              groupId="yield-traj-metric"
              variant="soft"
              value={trajectoryView}
              onChange={(v) => setTrajectoryView(v)}
              buttonClassName="px-3 text-xs font-medium"
              options={[
                { value: 'exams', label: 'Horas + Provas %' },
                { value: 'readiness', label: 'Sono + Prontidão' },
                { value: 'essays', label: 'Carga D-1 + Redações' },
              ]}
            />
          </div>

          <div className="h-72 rounded-2xl bg-[var(--surface-2)]/40 border border-[var(--border-hairline)] p-4">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={trajectory} margin={{ top: 10, right: 12, left: -12, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border-hairline)" opacity={0.45} />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: 'var(--text-secondary)' }} minTickGap={16} />
                <YAxis yAxisId="left" tick={{ fontSize: 11, fill: 'var(--text-secondary)' }} />
                <YAxis yAxisId="right" orientation="right" tick={{ fontSize: 11, fill: 'var(--text-secondary)' }} />
                <Tooltip
                  contentStyle={TOOLTIP_STYLE}
                  labelFormatter={(_label, items) => {
                    const pt = items?.[0]?.payload;
                    return pt ? `${pt.weekdayShort}, ${formatDateBR(pt.date)}` : String(_label);
                  }}
                />
                {trajectoryView === 'exams' && (
                  <>
                    <Bar
                      yAxisId="left"
                      dataKey="studyHours"
                      name="Estudo do dia (h)"
                      fill="var(--accent)"
                      fillOpacity={0.75}
                      radius={[5, 5, 0, 0]}
                      animationDuration={280}
                    />
                    <Line
                      yAxisId="right"
                      type="monotone"
                      dataKey="examPercent"
                      name="Simulado (%)"
                      stroke="#22C55E"
                      strokeWidth={2.5}
                      dot={{ r: 4, fill: '#22C55E' }}
                      connectNulls
                      animationDuration={280}
                    />
                  </>
                )}
                {trajectoryView === 'readiness' && (
                  <>
                    <Bar
                      yAxisId="left"
                      dataKey="effectiveSleepHours"
                      name="Sono (h)"
                      fill="#4DA3FF"
                      fillOpacity={0.78}
                      radius={[5, 5, 0, 0]}
                      animationDuration={280}
                    />
                    <Line
                      yAxisId="right"
                      type="monotone"
                      dataKey="readinessScore"
                      name="Prontidão (0-100)"
                      stroke="#F59E0B"
                      strokeWidth={2.5}
                      dot={false}
                      animationDuration={280}
                    />
                  </>
                )}
                {trajectoryView === 'essays' && (
                  <>
                    <Bar
                      yAxisId="left"
                      dataKey="prevDayHours"
                      name="Carga véspera D-1 (h)"
                      fill="#A855F7"
                      fillOpacity={0.72}
                      radius={[5, 5, 0, 0]}
                      animationDuration={280}
                    />
                    <Line
                      yAxisId="right"
                      type="monotone"
                      dataKey="essayTotal"
                      name="Redação (pts)"
                      stroke="var(--accent)"
                      strokeWidth={2.5}
                      dot={{ r: 4, fill: 'var(--accent)' }}
                      connectNulls
                      animationDuration={280}
                    />
                  </>
                )}
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </section>
      )}

      {/* Diário de Sono & Energia */}
      {showSec('diary') && (
        <section className="rounded-[22px] liquid-glass p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-display font-bold flex items-center gap-2">
                <Sun className="w-4 h-4 text-[var(--accent)]" />
                Diário de Sono, Energia & Fadiga
              </h3>
              <p className="text-xs text-[var(--text-secondary)]">
                Registros rápidos de 10 segundos para calibrar suas análises com dados subjetivos de descanso.
              </p>
            </div>
            <button
              type="button"
              onClick={() => openCheckinModal()}
              className="px-3 py-1.5 rounded-xl bg-[var(--surface-2)]/70 hover:bg-[var(--surface-2)] border border-[var(--border-hairline)] text-xs font-semibold flex items-center gap-1.5"
            >
              <Plus className="w-3.5 h-3.5 text-[var(--accent)]" />
              Novo check-in
            </button>
          </div>

          {checkins.length === 0 ? (
            <div className="rounded-2xl bg-[var(--surface-2)]/40 border border-[var(--border-hairline)] p-4 text-xs text-[var(--text-secondary)]">
              Nenhum check-in registrado ainda. Clique em "Novo check-in" para registrar suas horas de sono, energia e cansaço.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {checkins.map((c) => (
                <div
                  key={c.date}
                  className="rounded-2xl bg-[var(--surface-2)]/50 border border-[var(--border-hairline)] p-4 space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-display font-bold">{formatDateBR(c.date)}</span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => openCheckinModal(c)}
                        aria-label={`Editar check-in de ${c.date}`}
                        className="p-1.5 rounded-lg hover:bg-[var(--surface-1)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteCheckin(c.date)}
                        aria-label={`Excluir check-in de ${c.date}`}
                        className="p-1.5 rounded-lg hover:bg-[var(--surface-1)] text-[var(--text-secondary)] hover:text-[var(--semantic-error)]"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="px-2.5 py-0.5 rounded-lg bg-[var(--surface-1)] border border-[var(--border-hairline)] font-mono-tabular font-semibold flex items-center gap-1">
                      <BedDouble className="w-3 h-3 text-[var(--accent)]" />
                      {c.sleep_hours !== null ? `${c.sleep_hours}h sono` : 'Sono não informado'}
                    </span>
                    {c.bedtime && c.wake_time && (
                      <span className="px-2 py-0.5 rounded-lg bg-[var(--surface-1)] border border-[var(--border-hairline)] font-mono-tabular text-[var(--text-secondary)] flex items-center gap-1">
                        <Clock className="w-3 h-3" /> {c.bedtime} → {c.wake_time}
                      </span>
                    )}
                    {Number(c.caffeine_late) === 1 && (
                      <span className="px-2 py-0.5 rounded-lg bg-[var(--semantic-warning)]/14 text-[var(--semantic-warning)] font-semibold flex items-center gap-1">
                        <Coffee className="w-3 h-3" /> Cafeína tarde
                      </span>
                    )}
                  </div>

                  <div className="grid grid-cols-3 gap-2 text-center text-[11px] pt-1">
                    <div className="rounded-xl bg-[var(--surface-1)]/70 py-1.5">
                      <div className="text-[var(--text-tertiary)]">Qualidade</div>
                      <div className="font-mono-tabular font-bold">{c.sleep_quality ?? '—'}/5</div>
                    </div>
                    <div className="rounded-xl bg-[var(--surface-1)]/70 py-1.5">
                      <div className="text-[var(--text-tertiary)]">Energia</div>
                      <div className="font-mono-tabular font-bold">{c.energy_level ?? '—'}/5</div>
                    </div>
                    <div className="rounded-xl bg-[var(--surface-1)]/70 py-1.5">
                      <div className="text-[var(--text-tertiary)]">Fadiga</div>
                      <div className="font-mono-tabular font-bold">{c.fatigue_level ?? '—'}/5</div>
                    </div>
                  </div>

                  {c.notes && (
                    <p className="text-xs text-[var(--text-secondary)] line-clamp-2 italic">"{c.notes}"</p>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Check-in Modal */}
      <SpringModal
        open={checkinOpen}
        onClose={() => setCheckinOpen(false)}
        ariaLabel="Registrar sono e energia"
        panelClassName="w-full max-w-md max-h-[90vh] overflow-y-auto rounded-[22px] liquid-modal"
      >
        <form onSubmit={handleSaveCheckin} className="p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-base font-display font-bold flex items-center gap-2">
              <BedDouble className="w-4 h-4 text-[var(--accent)]" />
              Check-in de Sono & Energia
            </h3>
            <button
              type="button"
              onClick={() => setCheckinOpen(false)}
              aria-label="Fechar modal"
              className="p-1.5 rounded-full text-[var(--text-secondary)] hover:bg-[var(--surface-2)]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1 text-xs">
              <span className="block text-[var(--text-secondary)] font-medium">Data</span>
              <LiquidDatePicker
                required
                ariaLabel="Data do check-in"
                value={ciDate}
                onChange={(iso) => setCiDate(iso)}
                className="w-full"
              />
            </div>
            <label className="space-y-1 text-xs">
              <span className="text-[var(--text-secondary)] font-medium">Horas dormidas</span>
              <input
                type="number"
                step="0.1"
                min="0"
                max="24"
                value={ciSleepHours}
                onChange={(e) => setCiSleepHours(e.target.value)}
                placeholder="Ex: 7.5"
                className="w-full px-3 py-2 rounded-xl bg-[var(--surface-2)]/70 border border-[var(--border-hairline)] text-sm font-mono-tabular"
              />
            </label>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1 text-xs">
              <span className="block text-[var(--text-secondary)] font-medium">Dormiu às</span>
              <LiquidTimePicker
                ariaLabel="Dormiu às"
                value={ciBedtime}
                onChange={(nextBed) => {
                  setCiBedtime(nextBed);
                  const mBed = /^(\d{2}):(\d{2})$/.exec(nextBed);
                  const mWake = /^(\d{2}):(\d{2})$/.exec(ciWakeTime);
                  if (mBed && mWake) {
                    const b = Number(mBed[1]) * 60 + Number(mBed[2]);
                    const w = Number(mWake[1]) * 60 + Number(mWake[2]);
                    const diff = w >= b ? w - b : 24 * 60 - b + w;
                    if (diff > 30 && diff <= 18 * 60) {
                      setCiSleepHours((diff / 60).toFixed(1));
                    }
                  }
                }}
                className="w-full"
              />
            </div>
            <div className="space-y-1 text-xs">
              <span className="block text-[var(--text-secondary)] font-medium">Acordou às</span>
              <LiquidTimePicker
                ariaLabel="Acordou às"
                value={ciWakeTime}
                onChange={(nextWake) => {
                  setCiWakeTime(nextWake);
                  const mBed = /^(\d{2}):(\d{2})$/.exec(ciBedtime);
                  const mWake = /^(\d{2}):(\d{2})$/.exec(nextWake);
                  if (mBed && mWake) {
                    const b = Number(mBed[1]) * 60 + Number(mBed[2]);
                    const w = Number(mWake[1]) * 60 + Number(mWake[2]);
                    const diff = w >= b ? w - b : 24 * 60 - b + w;
                    if (diff > 30 && diff <= 18 * 60) {
                      setCiSleepHours((diff / 60).toFixed(1));
                    }
                  }
                }}
                className="w-full"
              />
            </div>
          </div>

          <RatingPills label="Qualidade do sono" value={ciSleepQuality} onChange={setCiSleepQuality} />
          <RatingPills label="Energia ao acordar" value={ciEnergy} onChange={setCiEnergy} />
          <RatingPills label="Nível de fadiga" value={ciFatigue} onChange={setCiFatigue} />

          <button
            type="button"
            onClick={() => setCiCaffeineLate((v) => !v)}
            className={`w-full px-3.5 py-2.5 rounded-xl border text-xs font-medium flex items-center justify-between transition-colors ${
              ciCaffeineLate
                ? 'bg-[var(--semantic-warning)]/14 border-[var(--semantic-warning)]/40 text-[var(--semantic-warning)]'
                : 'bg-[var(--surface-2)]/60 border-[var(--border-hairline)] text-[var(--text-secondary)]'
            }`}
          >
            <span className="flex items-center gap-2">
              <Coffee className="w-4 h-4" /> Consumo de cafeína/energético à noite
            </span>
            <span className="font-bold">{ciCaffeineLate ? 'Sim' : 'Não'}</span>
          </button>

          <label className="block space-y-1 text-xs">
            <span className="text-[var(--text-secondary)] font-medium">Observações (opcional)</span>
            <textarea
              rows={2}
              value={ciNotes}
              onChange={(e) => setCiNotes(e.target.value)}
              placeholder="Ex: Estudei até tarde, acordei cansado antes do simulado..."
              className="w-full px-3 py-2 rounded-xl bg-[var(--surface-2)]/70 border border-[var(--border-hairline)] text-xs resize-none"
            />
          </label>

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setCheckinOpen(false)}
              className="px-4 py-2 rounded-xl bg-[var(--surface-2)] text-xs font-semibold"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={savingCheckin}
              className="px-4 py-2 rounded-xl bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold disabled:opacity-60"
            >
              {savingCheckin ? 'Salvando...' : 'Salvar check-in'}
            </button>
          </div>
        </form>
      </SpringModal>
    </div>
  );
}
