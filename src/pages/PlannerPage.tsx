import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Calendar,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Compass,
  Play,
  Plus,
  RotateCw,
  Settings2,
  SkipForward,
  Sparkles,
  Target,
  Trash2,
  TrendingUp,
  X,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { api, ApiError } from '../lib/api';
import { useAppStore } from '../stores/useAppStore';
import { LiquidDatePicker } from '../components/LiquidDatePicker';
import { LiquidSelect } from '../components/LiquidSelect';
import { SpringModal } from '../components/MotionPrimitives';
import { TopicSelector } from '../components/TopicSelector';
import { WEEKDAY_KEYS_ORDER, WEEKDAY_LABELS_PT } from '../shared/planner';
import { addDaysISO, formatDateBR, formatShortDayTitle, getExamBlockMeta } from '../shared/rules';
import type {
  ExamBoard,
  PlanBlockKind,
  PlanBlockStatus,
  PlannerOverviewPayload,
  StudyPlanBlock,
  Subject,
  TopicPriorityItem,
  WeekdayShortKey,
} from '../shared/types';

const BOARD_OPTIONS = [
  { value: 'ENEM', label: 'ENEM (TRI + Redação)' },
  { value: 'UNIRV', label: 'UniRV — Medicina' },
  { value: 'UFG', label: 'UFG — Instituto Verbena' },
  { value: 'FUVEST', label: 'FUVEST — USP' },
];

const BLOCK_KIND_LABELS: Record<PlanBlockKind, string> = {
  topic: 'Tópico do edital',
  practice: 'Questões',
  review: 'Revisão SRS',
  essay: 'Redação',
  exam: 'Simulado',
};

const BLOCK_KIND_OPTIONS = [
  { value: 'topic', label: 'Tópico do edital' },
  { value: 'practice', label: 'Bateria de questões' },
  { value: 'review', label: 'Revisão SRS' },
  { value: 'essay', label: 'Redação' },
  { value: 'exam', label: 'Simulado' },
];

function formatDurationPt(minutes: number): string {
  const m = Math.max(0, Math.round(minutes));
  const h = Math.floor(m / 60);
  const rem = m % 60;
  if (h <= 0) return `${rem} min`;
  if (rem === 0) return `${h}h`;
  return `${h}h ${String(rem).padStart(2, '0')}m`;
}

function ProjectionTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: Array<{ payload?: { label?: string; date?: string; score?: number } }>;
}) {
  if (!active || !payload || payload.length === 0 || !payload[0]?.payload) return null;
  const pt = payload[0].payload;
  return (
    <div className="rounded-xl bg-[var(--surface-1)] border border-[var(--border-hairline)] px-3 py-2 shadow-lg text-xs space-y-0.5">
      <div className="font-semibold text-[var(--text-primary)]">{pt.label}</div>
      {pt.date && <div className="text-[11px] text-[var(--text-tertiary)] font-mono-tabular">{formatDateBR(pt.date)}</div>}
      <div className="font-mono-tabular font-bold text-[var(--accent)]">{pt.score?.toFixed(1)} pts</div>
    </div>
  );
}

export function PlannerPage() {
  const { pushToast, bumpData, dataVersion, playSound, navigate, startTimer } = useAppStore();

  const [weekStart, setWeekStart] = useState<string>('');
  const [data, setData] = useState<PlannerOverviewPayload | null>(null);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);

  // Config Modal State
  const [configOpen, setConfigOpen] = useState(false);
  const [savingConfig, setSavingConfig] = useState(false);
  const [cfgBoard, setCfgBoard] = useState<ExamBoard>('ENEM');
  const [cfgCourse, setCfgCourse] = useState('Medicina');
  const [cfgTargetScore, setCfgTargetScore] = useState('790');
  const [cfgWeeklyHours, setCfgWeeklyHours] = useState('30');
  const [cfgWeights, setCfgWeights] = useState({ lc: '1', ch: '1', cn: '2', mt: '2', red: '3' });
  const [cfgDays, setCfgDays] = useState<WeekdayShortKey[]>(['seg', 'ter', 'qua', 'qui', 'sex', 'sab']);

  // Add Manual Block Modal State
  const [addOpen, setAddOpen] = useState(false);
  const [savingBlock, setSavingBlock] = useState(false);
  const [newDate, setNewDate] = useState('');
  const [newKind, setNewKind] = useState<PlanBlockKind>('topic');
  const [newTitle, setNewTitle] = useState('');
  const [newSyllabusKey, setNewSyllabusKey] = useState<string | null>(null);
  const [newSubjectId, setNewSubjectId] = useState<string>('');
  const [newDuration, setNewDuration] = useState('60');

  const loadPlanner = useCallback(async (targetWeek?: string) => {
    setLoading(true);
    try {
      const qs = targetWeek ? `?weekStart=${encodeURIComponent(targetWeek)}` : '';
      const [overview, subList] = await Promise.all([
        api.get<PlannerOverviewPayload>(`/planner${qs}`),
        api.get<Subject[]>('/subjects').catch(() => [] as Subject[]),
      ]);
      setData(overview);
      setWeekStart(overview.weekStart);
      setSubjects(Array.isArray(subList) ? subList.filter((s) => !s.deleted_at && !s.archived) : []);
    } catch (err) {
      pushToast({ message: err instanceof Error ? err.message : 'Erro ao carregar plano.', tone: 'error' });
    } finally {
      setLoading(false);
    }
  }, [pushToast]);

  useEffect(() => {
    loadPlanner(weekStart || undefined);
  }, [dataVersion]); // eslint-disable-line react-hooks/exhaustive-deps

  const openConfigModal = () => {
    if (!data) return;
    const c = data.config;
    setCfgBoard(c.board);
    setCfgCourse(c.target_course);
    setCfgTargetScore(String(c.target_score));
    setCfgWeeklyHours(String(c.weekly_hours_target));
    setCfgWeights({
      lc: String(c.weight_lc),
      ch: String(c.weight_ch),
      cn: String(c.weight_cn),
      mt: String(c.weight_mt),
      red: String(c.weight_red),
    });
    setCfgDays([...c.available_days]);
    setConfigOpen(true);
  };

  const openAddBlockModal = (datePreset?: string) => {
    setNewDate(datePreset || data?.todayIso || '');
    setNewKind('topic');
    setNewTitle('');
    setNewSyllabusKey(null);
    setNewSubjectId('');
    setNewDuration('60');
    setAddOpen(true);
  };

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (cfgDays.length === 0) {
      pushToast({ message: 'Selecione pelo menos 1 dia disponível na semana.', tone: 'warning' });
      return;
    }
    setSavingConfig(true);
    try {
      const qs = weekStart ? `?weekStart=${encodeURIComponent(weekStart)}` : '';
      const updated = await api.put<PlannerOverviewPayload>(`/planner/config${qs}`, {
        board: cfgBoard,
        target_course: cfgCourse.trim() || 'Medicina',
        target_score: Math.max(0, Math.min(cfgBoard === 'ENEM' ? 1000 : 100, Number(cfgTargetScore) || 0)),
        weekly_hours_target: Math.max(2, Math.min(100, Number(cfgWeeklyHours) || 20)),
        weight_lc: Math.max(0.5, Number(cfgWeights.lc) || 1),
        weight_ch: Math.max(0.5, Number(cfgWeights.ch) || 1),
        weight_cn: Math.max(0.5, Number(cfgWeights.cn) || 1),
        weight_mt: Math.max(0.5, Number(cfgWeights.mt) || 1),
        weight_red: Math.max(0.5, Number(cfgWeights.red) || 1),
        available_days: cfgDays,
      });
      setData(updated);
      setConfigOpen(false);
      playSound('save_item');
      pushToast({ message: 'Preferências e pesos do plano atualizados!', tone: 'success' });
      bumpData();
    } catch (err) {
      pushToast({ message: err instanceof ApiError ? err.message : 'Erro ao salvar configuração.', tone: 'error' });
    } finally {
      setSavingConfig(false);
    }
  };

  const handleGenerateWeek = async () => {
    setGenerating(true);
    try {
      const updated = await api.post<PlannerOverviewPayload>('/planner/generate', {
        weekStart: weekStart || undefined,
      });
      setData(updated);
      playSound('save_item');
      pushToast({
        message: 'Agenda semanal adaptativa gerada com base no seu domínio e prioridades!',
        tone: 'success',
      });
      bumpData();
    } catch (err) {
      pushToast({ message: err instanceof ApiError ? err.message : 'Erro ao gerar semana.', tone: 'error' });
    } finally {
      setGenerating(false);
    }
  };

  const handleToggleDayChip = (day: WeekdayShortKey) => {
    setCfgDays((prev) =>
      prev.includes(day) ? (prev.length > 1 ? prev.filter((d) => d !== day) : prev) : [...prev, day]
    );
  };

  const handleAddBlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim() || !newDate) {
      pushToast({ message: 'Informe a data e o título do bloco.', tone: 'warning' });
      return;
    }
    setSavingBlock(true);
    try {
      await api.post('/planner/blocks', {
        plan_date: newDate,
        kind: newKind,
        title: newTitle.trim(),
        syllabus_key: newSyllabusKey,
        subject_id: newSubjectId ? Number(newSubjectId) : null,
        duration_min: Math.max(10, Math.min(600, Number(newDuration) || 60)),
      });
      setAddOpen(false);
      playSound('save_item');
      pushToast({ message: 'Bloco adicionado ao plano!', tone: 'success' });
      await loadPlanner(weekStart || undefined);
      bumpData();
    } catch (err) {
      pushToast({ message: err instanceof ApiError ? err.message : 'Erro ao criar bloco.', tone: 'error' });
    } finally {
      setSavingBlock(false);
    }
  };

  const handleBlockStatus = async (block: StudyPlanBlock, status: PlanBlockStatus) => {
    try {
      await api.patch(`/planner/blocks/${block.id}`, { status });
      if (status === 'done') playSound('task_done');
      await loadPlanner(weekStart || undefined);
      bumpData();
    } catch (err) {
      pushToast({ message: err instanceof ApiError ? err.message : 'Erro ao atualizar bloco.', tone: 'error' });
    }
  };

  const handleDeleteBlock = async (blockId: number) => {
    try {
      await api.del(`/planner/blocks/${blockId}`);
      await loadPlanner(weekStart || undefined);
      bumpData();
    } catch (err) {
      pushToast({ message: err instanceof ApiError ? err.message : 'Erro ao remover bloco.', tone: 'error' });
    }
  };

  const handleStartBlockAction = async (block: StudyPlanBlock) => {
    if (block.kind === 'review') {
      navigate('/revisoes');
      return;
    }
    if (block.kind === 'essay') {
      navigate('/redacoes');
      return;
    }
    if (block.kind === 'exam') {
      navigate('/simulados');
      return;
    }
    await startTimer(block.subject_id ?? null, null, null, 'stopwatch', block.syllabus_key ?? null);
    navigate('/timer');
  };

  const handleStartPriority = async (item: TopicPriorityItem) => {
    const discLow = item.discipline.toLowerCase();
    const cat = getExamBlockMeta(item.area).enemCategory;
    const matchedSubject =
      subjects.find((s) => s.name.toLowerCase().includes(discLow) || discLow.includes(s.name.toLowerCase())) ??
      subjects.find((s) => s.area === item.area || s.area === cat) ??
      subjects[0] ??
      null;
    await startTimer(matchedSubject?.id ?? null, null, null, 'stopwatch', item.topicKey);
    navigate('/timer');
  };

  const weekDays = useMemo(() => {
    if (!data) return [];
    return WEEKDAY_KEYS_ORDER.map((dayKey, idx) => {
      const date = addDaysISO(data.weekStart, idx);
      const blocks = data.blocks.filter((b) => b.plan_date === date);
      return {
        dayKey,
        label: WEEKDAY_LABELS_PT[dayKey],
        date,
        isToday: date === data.todayIso,
        blocks,
      };
    });
  }, [data]);

  const subjectOptions = useMemo(
    () => [
      { value: '', label: 'Sem matéria vinculada' },
      ...subjects.map((s) => ({ value: String(s.id), label: s.name, dotColor: s.color })),
    ],
    [subjects]
  );

  if (loading && !data) {
    return (
      <div className="rounded-[24px] liquid-glass p-8 text-center text-sm text-[var(--text-secondary)]">
        Calculando prioridades e carregando plano adaptativo...
      </div>
    );
  }

  const config = data?.config;
  const projection = data?.projection;
  const unitSuffix = config?.board === 'ENEM' ? 'pts' : '%';

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2.5">
            <Compass className="w-5 h-5 text-[var(--accent)] shrink-0" />
            <h1 className="text-2xl sm:text-3xl font-display font-bold tracking-tight">Plano Adaptativo</h1>
          </div>
          {config && (
            <p className="text-xs sm:text-sm text-[var(--text-secondary)] font-mono-tabular">
              {config.target_course} ({config.board}) · Corte alvo {config.target_score} {unitSuffix} ·{' '}
              {config.weekly_hours_target}h/semana
              {data?.nearestDday
                ? ` · ${data.nearestDday.title} em ${data.nearestDday.daysRemaining}d`
                : ''}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={openConfigModal}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[var(--surface-2)] hover:bg-[var(--surface-3)] text-xs font-medium whitespace-nowrap transition-colors"
          >
            <Settings2 className="w-3.5 h-3.5" />
            Configurar plano
          </button>
          <button
            type="button"
            onClick={() => openAddBlockModal()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[var(--surface-2)] hover:bg-[var(--surface-3)] text-xs font-medium whitespace-nowrap transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            Bloco manual
          </button>
          <button
            type="button"
            disabled={generating}
            onClick={handleGenerateWeek}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold whitespace-nowrap hover:opacity-95 disabled:opacity-60 transition-opacity"
          >
            <Sparkles className="w-3.5 h-3.5" />
            {generating ? 'Gerando...' : 'Gerar semana adaptativa'}
          </button>
        </div>
      </div>

      {/* Top Row: Cut-Score Projection + Top Priorities */}
      {data && projection && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Cut-Score Projection */}
          <div className="lg:col-span-5 rounded-[24px] liquid-glass p-5 space-y-4 flex flex-col justify-between">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <Target className="w-4 h-4 text-[var(--accent)]" />
                  <h2 className="text-base font-display font-semibold">Projeção de Nota de Corte</h2>
                </div>
                <p className="text-xs text-[var(--text-tertiary)] mt-0.5">
                  Regressão linear sobre provas avaliadas ({projection.board})
                </p>
              </div>
              <span className="text-xs font-mono-tabular font-semibold text-[var(--text-secondary)] whitespace-nowrap">
                Meta {projection.targetScore} {unitSuffix}
              </span>
            </div>

            {projection.status === 'insufficient_data' ? (
              <div className="rounded-2xl bg-[var(--surface-2)]/70 border border-[var(--border-hairline)] p-4 space-y-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-[var(--text-primary)] inline-flex items-center gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5 text-[#D97706]" />
                    Dados insuficientes
                  </span>
                  <span className="font-mono-tabular text-[var(--text-secondary)]">
                    {projection.pointsCount}/{projection.minRequiredPoints} provas
                  </span>
                </div>
                <div className="h-1.5 rounded-full bg-[var(--surface-3)] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[var(--accent)] transition-all"
                    style={{
                      width: `${Math.min(100, Math.round((projection.pointsCount / projection.minRequiredPoints) * 100))}%`,
                    }}
                  />
                </div>
                <p className="text-xs text-[var(--text-secondary)] leading-relaxed">{projection.message}</p>
                {projection.currentScore !== null && (
                  <div className="text-xs font-mono-tabular text-[var(--text-tertiary)]">
                    Média atual parcial: <strong className="text-[var(--text-primary)]">{projection.currentScore.toFixed(1)}</strong> {unitSuffix}
                  </div>
                )}
                <div className="pt-1">
                  <button
                    type="button"
                    onClick={() => navigate('/simulados')}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--accent)] hover:underline"
                  >
                    Registrar simulado ou nota TRI <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="grid grid-cols-3 gap-2.5">
                  <div className="rounded-2xl bg-[var(--surface-2)]/65 px-3 py-2.5">
                    <div className="text-[11px] text-[var(--text-tertiary)]">Atual (3 últ.)</div>
                    <div className="text-lg font-display font-bold font-mono-tabular">
                      {projection.currentScore?.toFixed(1)}
                    </div>
                  </div>
                  <div className="rounded-2xl bg-[var(--surface-2)]/65 px-3 py-2.5">
                    <div className="text-[11px] text-[var(--text-tertiary)]">Projeção</div>
                    <div className="text-lg font-display font-bold font-mono-tabular text-[var(--accent)]">
                      {projection.projectedScore?.toFixed(1)}
                    </div>
                    {projection.margin !== null && (
                      <div className="text-[10px] font-mono-tabular text-[var(--text-tertiary)]">
                        ±{projection.margin.toFixed(1)}
                      </div>
                    )}
                  </div>
                  <div className="rounded-2xl bg-[var(--surface-2)]/65 px-3 py-2.5">
                    <div className="text-[11px] text-[var(--text-tertiary)]">Ritmo/sem</div>
                    <div
                      className={`text-lg font-display font-bold font-mono-tabular ${
                        (projection.weeklyRate ?? 0) >= 0 ? 'text-[#10B981]' : 'text-[#EF4444]'
                      }`}
                    >
                      {(projection.weeklyRate ?? 0) >= 0 ? '+' : ''}
                      {projection.weeklyRate?.toFixed(1)}
                    </div>
                  </div>
                </div>

                <div className="h-44 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={projection.series} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
                      <defs>
                        <linearGradient id="plannerProjFill" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="var(--accent)" stopOpacity={0.3} />
                          <stop offset="95%" stopColor="var(--accent)" stopOpacity={0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" stroke="var(--border-hairline)" vertical={false} />
                      <XAxis
                        dataKey="date"
                        tickFormatter={(d) => formatDateBR(String(d)).slice(0, 5)}
                        tick={{ fontSize: 10, fill: 'var(--text-tertiary)' }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <YAxis
                        domain={['auto', 'auto']}
                        tick={{ fontSize: 10, fill: 'var(--text-tertiary)' }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <Tooltip content={<ProjectionTooltip />} />
                      <ReferenceLine
                        y={projection.targetScore}
                        stroke="#10B981"
                        strokeDasharray="4 4"
                        strokeWidth={1.5}
                      />
                      <Area
                        type="monotone"
                        dataKey="score"
                        stroke="var(--accent)"
                        strokeWidth={2}
                        fill="url(#plannerProjFill)"
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>

                <p className="text-xs text-[var(--text-secondary)] leading-relaxed">{projection.message}</p>
              </div>
            )}

            <div className="flex items-center justify-between pt-2 border-t border-[var(--border-hairline)] text-xs text-[var(--text-secondary)]">
              <span>Revisões SRS pendentes hoje</span>
              <button
                type="button"
                onClick={() => navigate('/revisoes')}
                className="font-mono-tabular font-semibold text-[var(--accent)] hover:underline inline-flex items-center gap-1"
              >
                {data.dueReviewsCount} na fila <ArrowRight className="w-3 h-3" />
              </button>
            </div>
          </div>

          {/* What to study today (Top Priorities) */}
          <div className="lg:col-span-7 rounded-[24px] liquid-glass p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="flex items-center gap-2">
                  <TrendingUp className="w-4 h-4 text-[var(--accent)]" />
                  <h2 className="text-base font-display font-semibold">O que estudar hoje (Top Prioridades)</h2>
                </div>
                <p className="text-xs text-[var(--text-tertiary)] mt-0.5">
                  Ordenado por incidência na banca, lacuna de domínio bayesiano, esfriamento e erros ativos
                </p>
              </div>
              <button
                type="button"
                onClick={() => navigate('/conteudos')}
                className="text-xs text-[var(--accent)] hover:underline inline-flex items-center gap-1 whitespace-nowrap"
              >
                Ver edital <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {data.topPriorities.length === 0 ? (
              <div className="rounded-2xl bg-[var(--surface-2)]/65 p-5 text-xs text-[var(--text-secondary)]">
                Nenhum tópico cadastrado para a banca selecionada.
              </div>
            ) : (
              <div className="space-y-2 max-h-[340px] overflow-y-auto pr-1">
                {data.topPriorities.slice(0, 7).map((item, idx) => (
                  <div
                    key={item.topicKey}
                    className="rounded-2xl bg-[var(--surface-2)]/65 border border-[var(--border-hairline)] px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] font-mono-tabular font-bold text-[var(--accent)] shrink-0">
                          #{idx + 1}
                        </span>
                        <button
                          type="button"
                          onClick={() => navigate(`/conteudos/${encodeURIComponent(item.topicKey)}`)}
                          className="text-sm font-semibold text-[var(--text-primary)] hover:text-[var(--accent)] hover:underline truncate text-left"
                        >
                          {item.title}
                        </button>
                      </div>
                      <div className="text-[11px] text-[var(--text-secondary)] font-mono-tabular truncate">
                        {item.discipline} · Domínio {item.masteryScore}% · {item.reason}
                      </div>
                      <div className="h-1 rounded-full bg-[var(--surface-3)] overflow-hidden max-w-xs">
                        <div
                          className="h-full rounded-full transition-all"
                          style={{
                            width: `${Math.max(4, item.masteryScore)}%`,
                            backgroundColor: item.isCooling
                              ? '#D97706'
                              : item.masteryScore >= 80
                                ? '#10B981'
                                : 'var(--accent)',
                          }}
                        />
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => navigate(`/conteudos/${encodeURIComponent(item.topicKey)}`)}
                        className="px-2.5 py-1.5 rounded-full bg-[var(--surface-1)]/80 hover:bg-[var(--surface-1)] text-[11px] font-medium whitespace-nowrap transition-colors"
                      >
                        Dossiê
                      </button>
                      <button
                        type="button"
                        onClick={() => handleStartPriority(item)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-[11px] font-semibold whitespace-nowrap hover:opacity-95"
                      >
                        <Play className="w-3 h-3" /> Estudar
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Weekly Agenda */}
      {data && (
        <div className="rounded-[24px] liquid-glass p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-0.5">
              <div className="flex items-center gap-2">
                <Calendar className="w-4 h-4 text-[var(--accent)]" />
                <h2 className="text-base font-display font-semibold">Agenda Semanal</h2>
              </div>
              <p className="text-xs text-[var(--text-secondary)] font-mono-tabular">
                {formatDateBR(data.weekStart)} a {formatDateBR(data.weekEnd)} ·{' '}
                {data.weekCompliance.doneBlocks}/{data.weekCompliance.totalBlocks} blocos (
                {formatDurationPt(data.weekCompliance.completedMinutes)} /{' '}
                {formatDurationPt(data.weekCompliance.plannedMinutes)}) · {data.weekCompliance.compliancePct}%
              </p>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                aria-label="Semana anterior"
                onClick={() => loadPlanner(addDaysISO(data.weekStart, -7))}
                className="p-2 rounded-full bg-[var(--surface-2)] hover:bg-[var(--surface-3)] transition-colors"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => loadPlanner(data.todayIso)}
                className="px-3 py-1.5 rounded-full bg-[var(--surface-2)] hover:bg-[var(--surface-3)] text-xs font-medium whitespace-nowrap transition-colors"
              >
                Esta semana
              </button>
              <button
                type="button"
                aria-label="Próxima semana"
                onClick={() => loadPlanner(addDaysISO(data.weekStart, 7))}
                className="p-2 rounded-full bg-[var(--surface-2)] hover:bg-[var(--surface-3)] transition-colors"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          {data.blocks.length === 0 ? (
            <div className="rounded-2xl bg-[var(--surface-2)]/60 p-6 text-center space-y-3">
              <p className="text-sm font-medium text-[var(--text-primary)]">
                Nenhum bloco programado para esta semana ainda.
              </p>
              <p className="text-xs text-[var(--text-secondary)] max-w-lg mx-auto">
                Clique em "Gerar semana adaptativa" para distribuir automaticamente revisões SRS, redação e tópicos prioritários nos seus dias disponíveis.
              </p>
              <div className="flex items-center justify-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={handleGenerateWeek}
                  disabled={generating}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  Gerar semana adaptativa
                </button>
                <button
                  type="button"
                  onClick={() => openAddBlockModal(data.todayIso)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[var(--surface-3)] text-xs font-medium"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Adicionar bloco manual
                </button>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-7 gap-3">
              {weekDays.map((day) => {
                const totalDayMin = day.blocks
                  .filter((b) => b.status !== 'skipped')
                  .reduce((acc, b) => acc + b.duration_min, 0);
                return (
                  <div
                    key={day.date}
                    className={`rounded-2xl p-3 space-y-2.5 border transition-colors ${
                      day.isToday
                        ? 'bg-[var(--accent-soft)]/35 border-[var(--accent)]/40'
                        : 'bg-[var(--surface-2)]/55 border-[var(--border-hairline)]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <div>
                        <div className="text-xs font-semibold text-[var(--text-primary)]">{day.label}</div>
                        <div className="text-[11px] font-mono-tabular text-[var(--text-tertiary)]">
                          {formatShortDayTitle(day.date)}
                          {totalDayMin > 0 ? ` · ${formatDurationPt(totalDayMin)}` : ''}
                        </div>
                      </div>
                      <button
                        type="button"
                        title={`Adicionar bloco em ${formatDateBR(day.date)}`}
                        onClick={() => openAddBlockModal(day.date)}
                        className="p-1.5 rounded-full hover:bg-[var(--surface-3)] text-[var(--text-secondary)]"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <div className="space-y-2">
                      {day.blocks.length === 0 ? (
                        <div className="text-[11px] text-[var(--text-tertiary)] py-3 text-center">Dia livre</div>
                      ) : (
                        day.blocks.map((block) => {
                          const isDone = block.status === 'done';
                          const isSkipped = block.status === 'skipped';
                          return (
                            <div
                              key={block.id}
                              className={`rounded-xl p-2.5 bg-[var(--surface-1)]/85 border border-[var(--border-hairline)] space-y-1.5 text-xs ${
                                isDone ? 'opacity-75' : isSkipped ? 'opacity-50' : ''
                              }`}
                            >
                              <div className="flex items-start justify-between gap-1.5">
                                <button
                                  type="button"
                                  title={isDone ? 'Marcar como pendente' : 'Concluir bloco'}
                                  onClick={() => handleBlockStatus(block, isDone ? 'pending' : 'done')}
                                  className={`mt-0.5 w-4 h-4 rounded-md border flex items-center justify-center shrink-0 transition-colors ${
                                    isDone
                                      ? 'bg-[#10B981] border-[#10B981] text-white'
                                      : 'border-[var(--text-tertiary)] hover:border-[var(--accent)]'
                                  }`}
                                >
                                  {isDone && <Check className="w-3 h-3" />}
                                </button>
                                <span
                                  className={`flex-1 font-semibold leading-snug ${
                                    isDone || isSkipped ? 'line-through text-[var(--text-tertiary)]' : 'text-[var(--text-primary)]'
                                  }`}
                                >
                                  {block.title}
                                </span>
                              </div>

                              <div className="text-[10px] font-mono-tabular text-[var(--text-tertiary)] flex items-center gap-1.5">
                                <Clock className="w-3 h-3 shrink-0" />
                                <span>
                                  {BLOCK_KIND_LABELS[block.kind]} · {block.duration_min} min
                                </span>
                              </div>

                              {block.reason && (
                                <p className="text-[10px] text-[var(--text-secondary)] line-clamp-2 leading-snug">
                                  {block.reason}
                                </p>
                              )}

                              <div className="flex items-center justify-between gap-1 pt-1 border-t border-[var(--border-hairline)]">
                                <button
                                  type="button"
                                  onClick={() => handleStartBlockAction(block)}
                                  className="inline-flex items-center gap-1 text-[10px] font-semibold text-[var(--accent)] hover:underline whitespace-nowrap"
                                >
                                  {block.kind === 'review' ? (
                                    <>
                                      <RotateCw className="w-2.5 h-2.5" /> Abrir fila
                                    </>
                                  ) : block.kind === 'essay' ? (
                                    <>
                                      <ArrowRight className="w-2.5 h-2.5" /> Redação
                                    </>
                                  ) : block.kind === 'exam' ? (
                                    <>
                                      <ArrowRight className="w-2.5 h-2.5" /> Simulado
                                    </>
                                  ) : (
                                    <>
                                      <Play className="w-2.5 h-2.5" /> Timer
                                    </>
                                  )}
                                </button>

                                <div className="flex items-center gap-1">
                                  {!isDone && (
                                    <button
                                      type="button"
                                      title={isSkipped ? 'Reativar bloco' : 'Pular bloco'}
                                      onClick={() => handleBlockStatus(block, isSkipped ? 'pending' : 'skipped')}
                                      className="p-1 rounded-md hover:bg-[var(--surface-2)] text-[var(--text-tertiary)]"
                                    >
                                      <SkipForward className="w-3 h-3" />
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    title="Excluir bloco"
                                    onClick={() => handleDeleteBlock(block.id)}
                                    className="p-1 rounded-md hover:text-[#EF4444] text-[var(--text-tertiary)]"
                                  >
                                    <Trash2 className="w-3 h-3" />
                                  </button>
                                </div>
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Config Modal */}
      <SpringModal
        open={configOpen}
        onClose={() => setConfigOpen(false)}
        ariaLabel="Configurar plano adaptativo"
        panelClassName="w-full max-w-xl rounded-[26px] liquid-modal p-5 sm:p-6 space-y-5 max-h-[90vh] overflow-y-auto"
      >
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-lg font-display font-bold">Configurar Plano Adaptativo</h3>
            <p className="text-xs text-[var(--text-secondary)]">
              Defina sua banca, curso, pesos e dias disponíveis para recalcular prioridades.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setConfigOpen(false)}
            aria-label="Fechar configuração"
            className="p-2 rounded-full hover:bg-[var(--surface-2)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSaveConfig} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-medium text-[var(--text-secondary)]">Banca alvo</label>
              <LiquidSelect
                value={cfgBoard}
                onChange={(val) => {
                  const next = val as ExamBoard;
                  setCfgBoard(next);
                  setCfgTargetScore(next === 'ENEM' ? '790' : '78');
                }}
                options={BOARD_OPTIONS}
                ariaLabel="Banca alvo"
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium text-[var(--text-secondary)]">Curso desejado</label>
              <input
                type="text"
                value={cfgCourse}
                onChange={(e) => setCfgCourse(e.target.value)}
                placeholder="Ex.: Medicina"
                className="w-full px-3.5 py-2 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] text-sm"
                required
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium text-[var(--text-secondary)]">
                Nota de corte alvo ({cfgBoard === 'ENEM' ? '0–1000' : '0–100%'})
              </label>
              <input
                type="number"
                step="0.5"
                min="0"
                max={cfgBoard === 'ENEM' ? 1000 : 100}
                value={cfgTargetScore}
                onChange={(e) => setCfgTargetScore(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] text-sm font-mono-tabular"
                required
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium text-[var(--text-secondary)]">Meta semanal (horas)</label>
              <input
                type="number"
                step="1"
                min="2"
                max="100"
                value={cfgWeeklyHours}
                onChange={(e) => setCfgWeeklyHours(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] text-sm font-mono-tabular"
                required
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-[var(--text-secondary)]">
              Pesos por área (SISU / edital)
            </label>
            <div className="grid grid-cols-5 gap-2">
              {(
                [
                  ['lc', 'LC'],
                  ['ch', 'CH'],
                  ['cn', 'CN'],
                  ['mt', 'MT'],
                  ['red', 'RED'],
                ] as const
              ).map(([k, label]) => (
                <div key={k} className="space-y-1">
                  <span className="block text-[11px] font-mono-tabular text-[var(--text-tertiary)] text-center">
                    {label}
                  </span>
                  <input
                    type="number"
                    step="0.5"
                    min="0.5"
                    max="10"
                    value={cfgWeights[k]}
                    onChange={(e) => setCfgWeights((prev) => ({ ...prev, [k]: e.target.value }))}
                    className="w-full px-2 py-1.5 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] text-xs text-center font-mono-tabular"
                  />
                </div>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-[var(--text-secondary)]">Dias disponíveis na semana</label>
            <div className="flex flex-wrap gap-1.5">
              {WEEKDAY_KEYS_ORDER.map((day) => {
                const active = cfgDays.includes(day);
                return (
                  <button
                    key={day}
                    type="button"
                    onClick={() => handleToggleDayChip(day)}
                    className={`px-3 py-1.5 rounded-full text-xs font-medium transition-colors ${
                      active
                        ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                        : 'bg-[var(--surface-2)] text-[var(--text-secondary)]'
                    }`}
                  >
                    {WEEKDAY_LABELS_PT[day]}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--border-hairline)]">
            <button
              type="button"
              onClick={() => setConfigOpen(false)}
              className="px-4 py-2 rounded-full bg-[var(--surface-2)] text-xs font-medium"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={savingConfig}
              className="px-5 py-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold disabled:opacity-60"
            >
              {savingConfig ? 'Salvando...' : 'Salvar configuração'}
            </button>
          </div>
        </form>
      </SpringModal>

      {/* Add Manual Block Modal */}
      <SpringModal
        open={addOpen}
        onClose={() => setAddOpen(false)}
        ariaLabel="Adicionar bloco manual ao plano"
        panelClassName="w-full max-w-lg rounded-[26px] liquid-modal p-5 sm:p-6 space-y-5 max-h-[90vh] overflow-y-auto"
      >
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-lg font-display font-bold">Adicionar Bloco ao Plano</h3>
          <button
            type="button"
            onClick={() => setAddOpen(false)}
            aria-label="Fechar"
            className="p-2 rounded-full hover:bg-[var(--surface-2)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleAddBlock} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-medium text-[var(--text-secondary)]">Data</label>
              <LiquidDatePicker value={newDate} onChange={setNewDate} ariaLabel="Data do bloco" />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium text-[var(--text-secondary)]">Tipo de bloco</label>
              <LiquidSelect
                value={newKind}
                onChange={(v) => setNewKind(v as PlanBlockKind)}
                options={BLOCK_KIND_OPTIONS}
                ariaLabel="Tipo de bloco"
              />
            </div>
          </div>

          <div className="space-y-1">
            <label className="text-xs font-medium text-[var(--text-secondary)]">Título</label>
            <input
              type="text"
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="Ex.: Lista de Eletrodinâmica (25 questões)"
              className="w-full px-3.5 py-2 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] text-sm"
              required
            />
          </div>

          <div className="space-y-1">
            <label className="text-xs font-medium text-[var(--text-secondary)]">
              Tópico do edital (opcional)
            </label>
            <TopicSelector
              value={newSyllabusKey}
              preferredBoard={config?.board ?? 'ENEM'}
              onChange={(key, topic) => {
                setNewSyllabusKey(key);
                if (topic && !newTitle.trim()) {
                  setNewTitle(`${topic.discipline}: ${topic.title}`);
                }
              }}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-medium text-[var(--text-secondary)]">Matéria no Timer (opcional)</label>
              <LiquidSelect
                value={newSubjectId}
                onChange={setNewSubjectId}
                options={subjectOptions}
                ariaLabel="Matéria vinculada"
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium text-[var(--text-secondary)]">Duração (minutos)</label>
              <input
                type="number"
                min="10"
                max="600"
                step="5"
                value={newDuration}
                onChange={(e) => setNewDuration(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] text-sm font-mono-tabular"
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--border-hairline)]">
            <button
              type="button"
              onClick={() => setAddOpen(false)}
              className="px-4 py-2 rounded-full bg-[var(--surface-2)] text-xs font-medium"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={savingBlock}
              className="px-5 py-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold disabled:opacity-60"
            >
              {savingBlock ? 'Adicionando...' : 'Adicionar bloco'}
            </button>
          </div>
        </form>
      </SpringModal>
    </div>
  );
}
