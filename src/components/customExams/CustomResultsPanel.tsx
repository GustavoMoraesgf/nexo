import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  CalendarPlus,
  Check,
  CheckCircle2,
  Send,
  SlidersHorizontal,
  Sparkles,
  Target,
  TrendingUp,
  X,
  XCircle,
} from 'lucide-react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { api } from '../../lib/api';
import { useAppStore } from '../../stores/useAppStore';
import type { CustomExamBlueprint } from '../../shared/customExam';
import {
  simulateWhatIfScore,
  type CustomScoreResult,
} from '../../shared/customScoring';
import { SpringModal } from '../MotionPrimitives';

export interface CustomAttemptSummary {
  id: number;
  name: string;
  date: string;
  status: string;
  exam_edition: string | null;
  custom_phase_key: string | null;
  template_version: number;
  duration_sec: number;
  score_obtained: number | null;
  score_max: number | null;
  percent: number | null;
  passed_overall: boolean | null;
}

interface ScheduleSuggestion {
  id: string;
  section_id: string;
  section_name: string;
  subject_id: number | null;
  title: string;
  date: string;
  duration_min: number;
  reason: string;
}

interface CustomResultsPanelProps {
  examId: number;
  blueprint: CustomExamBlueprint;
  score: CustomScoreResult;
  prelimScore: CustomScoreResult | null;
  goals: Record<string, number | null>;
  attempts: CustomAttemptSummary[];
  onSaveGoals: (nextGoals: Record<string, number | null>) => Promise<void>;
  onPushAllWrongToErrors: () => Promise<void>;
  pushingErrors: boolean;
}

function fmtSec(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  if (h > 0) return `${h}h${String(m).padStart(2, '0')}`;
  if (m > 0) return `${m}m${r > 0 ? `${String(r).padStart(2, '0')}s` : ''}`;
  return `${r}s`;
}

export function CustomResultsPanel({
  examId,
  blueprint,
  score,
  prelimScore,
  goals,
  attempts,
  onSaveGoals,
  onPushAllWrongToErrors,
  pushingErrors,
}: CustomResultsPanelProps) {
  const { pushToast } = useAppStore();
  const [extraCorrect, setExtraCorrect] = useState<Record<string, number>>({});
  const [goalDraft, setGoalDraft] = useState<Record<string, string>>(() => {
    const map: Record<string, string> = {};
    for (const s of blueprint.sections) {
      map[s.id] = goals[s.id] !== undefined && goals[s.id] !== null ? String(goals[s.id]) : '';
    }
    return map;
  });
  const [savingGoals, setSavingGoals] = useState(false);

  const [suggestOpen, setSuggestOpen] = useState(false);
  const [suggestions, setSuggestions] = useState<ScheduleSuggestion[]>([]);
  const [selectedSug, setSelectedSug] = useState<Record<string, boolean>>({});
  const [loadingSug, setLoadingSug] = useState(false);
  const [confirmingSug, setConfirmingSug] = useState(false);

  const whatIf = useMemo(
    () => simulateWhatIfScore(blueprint, score, extraCorrect),
    [blueprint, score, extraCorrect]
  );

  const chartData = useMemo(
    () =>
      attempts
        .filter((a) => typeof a.percent === 'number')
        .map((a, idx) => ({
          label: a.exam_edition || a.date.slice(5) || `#${idx + 1}`,
          percent: a.percent as number,
          version: `v${a.template_version}`,
          name: a.name,
        })),
    [attempts]
  );

  const handleOpenSuggestions = async () => {
    setSuggestOpen(true);
    setLoadingSug(true);
    try {
      const res = await api.post<{ suggestions: ScheduleSuggestion[] }>(
        `/custom-exams/exams/${examId}/suggest-schedule`
      );
      setSuggestions(res.suggestions || []);
      const init: Record<string, boolean> = {};
      for (const s of res.suggestions || []) init[s.id] = true;
      setSelectedSug(init);
    } catch (err) {
      pushToast({
        message: err instanceof Error ? err.message : 'Erro ao gerar sugestões.',
        tone: 'error',
      });
    } finally {
      setLoadingSug(false);
    }
  };

  const handleConfirmSuggestions = async () => {
    const blocks = suggestions
      .filter((s) => selectedSug[s.id])
      .map((s) => ({
        title: s.title,
        date: s.date,
        duration_min: s.duration_min,
        subject_id: s.subject_id,
        reason: s.reason,
      }));
    if (blocks.length === 0) {
      pushToast({ message: 'Selecione pelo menos um bloco para adicionar.', tone: 'warning' });
      return;
    }
    setConfirmingSug(true);
    try {
      const res = await api.post<{ ok: boolean; created: number }>(
        `/custom-exams/exams/${examId}/confirm-schedule`,
        { blocks }
      );
      pushToast({
        message: `${res.created} bloco(s) adicionado(s) ao Cronograma / To-Do!`,
        tone: 'success',
      });
      setSuggestOpen(false);
    } catch (err) {
      pushToast({
        message: err instanceof Error ? err.message : 'Erro ao salvar blocos.',
        tone: 'error',
      });
    } finally {
      setConfirmingSug(false);
    }
  };

  const handleSaveGoalsClick = async () => {
    setSavingGoals(true);
    try {
      const next: Record<string, number | null> = {};
      for (const s of blueprint.sections) {
        const raw = goalDraft[s.id]?.trim();
        if (!raw) {
          next[s.id] = null;
        } else {
          const num = Number(raw.replace(',', '.'));
          next[s.id] = Number.isFinite(num) ? Math.max(0, Math.min(100, num)) : null;
        }
      }
      await onSaveGoals(next);
      pushToast({ message: 'Metas por seção salvas!', tone: 'success' });
    } finally {
      setSavingGoals(false);
    }
  };

  const deltaPrelim = prelimScore ? Math.round((score.obtained - prelimScore.obtained) * 100) / 100 : null;

  return (
    <div className="space-y-4">
      {/* KPI summary */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-1)] p-4">
          <div className="text-[11px] text-[var(--text-tertiary)] font-medium">Nota total</div>
          <div className="text-2xl font-display font-bold font-mono-tabular mt-1">
            {score.obtained}{' '}
            <span className="text-sm font-normal text-[var(--text-tertiary)]">/ {score.max}</span>
          </div>
          {deltaPrelim !== null && deltaPrelim !== 0 && (
            <div className="text-[11px] mt-1 font-medium text-[var(--accent)]">
              {deltaPrelim > 0 ? '+' : ''}
              {deltaPrelim} vs preliminar
            </div>
          )}
        </div>

        <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-1)] p-4">
          <div className="text-[11px] text-[var(--text-tertiary)] font-medium">Aproveitamento</div>
          <div className="text-2xl font-display font-bold font-mono-tabular mt-1">
            {score.percent}%
          </div>
          <div className="text-[11px] text-[var(--text-tertiary)] mt-1">
            {score.total_correct}C · {score.total_wrong}E · {score.total_blank}B
            {score.total_annulled > 0 ? ` · ${score.total_annulled}A` : ''}
          </div>
        </div>

        <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-1)] p-4">
          <div className="text-[11px] text-[var(--text-tertiary)] font-medium">Situação vs corte</div>
          {score.passed_overall === true ? (
            <div className="flex items-center gap-1.5 text-lg font-bold text-[var(--semantic-success)] mt-1">
              <CheckCircle2 className="w-5 h-5" />
              Atingiu
            </div>
          ) : score.passed_overall === false ? (
            <div className="flex items-center gap-1.5 text-lg font-bold text-[var(--semantic-error)] mt-1">
              <XCircle className="w-5 h-5" />
              Abaixo
            </div>
          ) : (
            <div className="text-lg font-bold text-[var(--text-secondary)] mt-1">Sem corte</div>
          )}
          {score.overall_cutoff_gap !== null && (
            <div className="text-[11px] text-[var(--text-tertiary)] mt-1">
              {score.overall_cutoff_gap >= 0
                ? `+${score.overall_cutoff_gap} pts acima`
                : `Faltam ${Math.abs(score.overall_cutoff_gap)} pts`}
            </div>
          )}
        </div>

        <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-1)] p-4">
          <div className="text-[11px] text-[var(--text-tertiary)] font-medium">Incerteza</div>
          <div className="text-2xl font-display font-bold font-mono-tabular mt-1">
            {score.doubt_count + score.guess_count}
          </div>
          <div className="text-[11px] text-[var(--text-tertiary)] mt-1">
            {score.doubt_count} dúvida(s) · {score.guess_count} chute(s)
          </div>
        </div>
      </div>

      {/* Where to gain points + actions */}
      <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-1)] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-[var(--accent)]" />
            <h4 className="text-sm font-display font-bold">Onde ganhar mais pontos</h4>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={pushingErrors || score.total_wrong === 0}
              onClick={onPushAllWrongToErrors}
              className="h-8 px-3 rounded-full bg-[var(--surface-2)] hover:bg-[var(--surface-3)] disabled:opacity-45 text-xs font-semibold flex items-center gap-1.5"
            >
              <Send className="w-3.5 h-3.5" />
              {pushingErrors ? 'Enviando...' : 'Enviar erros para Central'}
            </button>
            <button
              type="button"
              disabled={score.where_to_gain.length === 0}
              onClick={handleOpenSuggestions}
              className="h-8 px-3 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] disabled:opacity-45 text-xs font-semibold flex items-center gap-1.5"
            >
              <CalendarPlus className="w-3.5 h-3.5" />
              Sugerir blocos no Cronograma
            </button>
          </div>
        </div>

        {score.where_to_gain.length === 0 ? (
          <p className="text-xs text-[var(--text-tertiary)]">
            Preencha suas respostas ou lançamento rápido para ver onde estão os maiores ganhos.
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {score.where_to_gain.slice(0, 4).map((item) => (
              <div
                key={item.section_id}
                className="rounded-xl bg-[var(--surface-2)]/70 border border-[var(--border-hairline)] p-3 flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="text-xs font-bold truncate">{item.section_name}</div>
                  <div className="text-[11px] text-[var(--text-secondary)] truncate">{item.reason}</div>
                </div>
                <div className="text-right shrink-0">
                  <div className="text-xs font-bold font-mono-tabular text-[var(--accent)]">
                    +{item.recoverable_points} pts
                  </div>
                  <div className="text-[10px] text-[var(--text-tertiary)]">recuperáveis</div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Sections breakdown + goals */}
      <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-1)] p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Target className="w-4 h-4 text-[var(--accent)]" />
            <h4 className="text-sm font-display font-bold">Desempenho, tempo e metas por seção</h4>
          </div>
          <button
            type="button"
            onClick={handleSaveGoalsClick}
            disabled={savingGoals}
            className="h-7 px-3 rounded-full bg-[var(--surface-2)] hover:bg-[var(--surface-3)] text-[11px] font-semibold"
          >
            {savingGoals ? 'Salvando...' : 'Salvar metas'}
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-[10px] uppercase text-[var(--text-tertiary)] border-b border-[var(--border-hairline)]">
                <th className="text-left py-2 pr-2">Seção</th>
                <th className="text-center py-2 px-1">C/E/B</th>
                <th className="text-right py-2 px-2">Nota</th>
                <th className="text-right py-2 px-2">%</th>
                <th className="text-right py-2 px-2">Tempo</th>
                <th className="text-right py-2 px-2">Corte</th>
                <th className="text-right py-2 pl-2">Meta (%)</th>
              </tr>
            </thead>
            <tbody>
              {score.sections.map((s) => {
                const targetPct = goals[s.section_id];
                const metGoal = targetPct !== undefined && targetPct !== null && s.percent >= targetPct;
                return (
                  <tr key={s.section_id} className="border-b border-[var(--border-hairline)]/60">
                    <td className="py-2 pr-2 font-medium">
                      <div>{s.name}</div>
                      <div className="text-[10px] text-[var(--text-tertiary)]">
                        {s.group_name} · peso {s.weight}
                      </div>
                    </td>
                    <td className="text-center py-2 px-1 font-mono-tabular whitespace-nowrap">
                      {s.correct}/{s.wrong}/{s.blank}
                    </td>
                    <td className="text-right py-2 px-2 font-mono-tabular whitespace-nowrap">
                      {s.obtained}/{s.max}
                    </td>
                    <td
                      className={`text-right py-2 px-2 font-mono-tabular font-semibold ${
                        metGoal ? 'text-[var(--semantic-success)]' : ''
                      }`}
                    >
                      {s.percent}%
                    </td>
                    <td className="text-right py-2 px-2 font-mono-tabular text-[var(--text-secondary)]">
                      {s.time_sec > 0 ? fmtSec(s.time_sec) : '—'}
                    </td>
                    <td className="text-right py-2 px-2 whitespace-nowrap">
                      {s.min_score === null ? (
                        <span className="text-[var(--text-tertiary)]">—</span>
                      ) : s.passed_cutoff ? (
                        <span className="text-[var(--semantic-success)] font-semibold">OK</span>
                      ) : (
                        <span className="text-[var(--semantic-error)] font-semibold inline-flex items-center gap-0.5">
                          <AlertTriangle className="w-3 h-3" />
                          {s.cutoff_gap}
                        </span>
                      )}
                    </td>
                    <td className="text-right py-2 pl-2">
                      <input
                        type="number"
                        min={0}
                        max={100}
                        value={goalDraft[s.section_id] ?? ''}
                        onChange={(e) =>
                          setGoalDraft((prev) => ({ ...prev, [s.section_id]: e.target.value }))
                        }
                        placeholder="—"
                        className="w-16 h-7 px-2 text-right rounded-lg bg-[var(--surface-2)] border border-[var(--border-hairline)] text-xs font-mono-tabular focus:outline-none focus:border-[var(--accent)]"
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Phase & essay cutoffs */}
        {(score.phases.length > 1 || score.essays.length > 0) && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2">
            {score.phases.length > 1 &&
              score.phases.map((p) => (
                <div
                  key={p.phase_id}
                  className="rounded-xl bg-[var(--surface-2)]/60 px-3 py-2 flex items-center justify-between text-xs"
                >
                  <span className="font-medium truncate">{p.name}</span>
                  <span className="font-mono-tabular shrink-0">
                    {p.obtained}/{p.max} ({p.percent}%)
                  </span>
                </div>
              ))}
            {score.essays.map((es) => (
              <div
                key={es.slot_id}
                className="rounded-xl bg-[var(--surface-2)]/60 px-3 py-2 flex items-center justify-between text-xs"
              >
                <span className="font-medium truncate">
                  {es.title}
                  {es.is_ai_estimate && (
                    <span className="ml-1.5 text-[10px] px-1.5 py-0.5 rounded-full bg-amber-500/15 text-amber-500 font-semibold">
                      IA estim.
                    </span>
                  )}
                </span>
                <span className="font-mono-tabular shrink-0">
                  {es.obtained}/{es.max}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* What-if simulator */}
      <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-1)] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <SlidersHorizontal className="w-4 h-4 text-[var(--accent)]" />
            <h4 className="text-sm font-display font-bold">Simulador: &ldquo;Se eu acertar +X&rdquo;</h4>
          </div>
          <div className="text-xs font-mono-tabular">
            Projeção:{' '}
            <span className="font-bold text-[var(--accent)]">
              {whatIf.obtained}/{whatIf.max} ({whatIf.percent}%)
            </span>
            {whatIf.delta > 0 && (
              <span className="ml-1.5 text-[var(--semantic-success)] font-semibold">
                +{whatIf.delta} pts
              </span>
            )}
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {score.sections.map((s) => {
            const maxAdd = Math.max(0, s.wrong + s.blank);
            const cur = extraCorrect[s.section_id] ?? 0;
            return (
              <div key={s.section_id} className="rounded-xl bg-[var(--surface-2)]/60 p-2.5 space-y-1">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-medium truncate">{s.name}</span>
                  <span className="font-mono-tabular font-semibold">+{cur}</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={Math.max(0, maxAdd)}
                  value={Math.min(cur, maxAdd)}
                  disabled={maxAdd === 0}
                  onChange={(e) =>
                    setExtraCorrect((prev) => ({
                      ...prev,
                      [s.section_id]: Number(e.target.value),
                    }))
                  }
                  className="w-full accent-[var(--accent)]"
                />
              </div>
            );
          })}
        </div>
      </div>

      {/* Attempts evolution (ALWAYS percent-based across versions/scales) */}
      <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-1)] p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-[var(--accent)]" />
            <h4 className="text-sm font-display font-bold">Evolução das tentativas (%)</h4>
          </div>
          <span className="text-[10px] text-[var(--text-tertiary)]">
            Comparação entre versões e escalas apenas em percentual
          </span>
        </div>

        {chartData.length < 2 ? (
          <div className="flex items-center gap-2 text-xs text-[var(--text-tertiary)] py-4">
            <BarChart3 className="w-4 h-4" />
            Conclua pelo menos 2 tentativas deste modelo para acompanhar o gráfico de evolução.
          </div>
        ) : (
          <div className="h-52 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={chartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.2)" />
                <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                <YAxis domain={[0, 100]} unit="%" tick={{ fontSize: 11 }} />
                <Tooltip
                  formatter={(value) => [`${String(value ?? 0)}%`, 'Aproveitamento']}
                />
                <Line
                  type="monotone"
                  dataKey="percent"
                  stroke="var(--accent)"
                  strokeWidth={2.5}
                  dot={{ r: 4 }}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>

      {/* Explicit Confirmation Modal for Schedule Suggestions */}
      <SpringModal
        open={suggestOpen}
        onClose={() => setSuggestOpen(false)}
        ariaLabel="Confirmar blocos no cronograma"
        zIndexClass="z-[105]"
        panelClassName="w-full max-w-lg rounded-[24px] liquid-modal p-5 space-y-4"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-base font-display font-bold">Sugestões para o Cronograma</h3>
            <p className="text-xs text-[var(--text-secondary)]">
              Nada é adicionado automaticamente. Marque os blocos que você deseja confirmar.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setSuggestOpen(false)}
            aria-label="Fechar"
            className="p-1.5 rounded-full hover:bg-[var(--surface-2)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {loadingSug ? (
          <div className="py-6 text-center text-xs text-[var(--text-tertiary)]">
            Calculando sugestões a partir dos pontos recuperáveis...
          </div>
        ) : suggestions.length === 0 ? (
          <div className="py-6 text-center text-xs text-[var(--text-tertiary)]">
            Nenhuma sugestão disponível no momento.
          </div>
        ) : (
          <div className="space-y-2 max-h-72 overflow-auto">
            {suggestions.map((s) => {
              const checked = Boolean(selectedSug[s.id]);
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() =>
                    setSelectedSug((prev) => ({ ...prev, [s.id]: !prev[s.id] }))
                  }
                  className={`w-full text-left p-3 rounded-xl border transition-colors flex items-start gap-2.5 ${
                    checked
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)]/50'
                      : 'border-[var(--border-hairline)] bg-[var(--surface-2)]/50'
                  }`}
                >
                  <div
                    className={`w-4 h-4 rounded flex items-center justify-center mt-0.5 shrink-0 border ${
                      checked
                        ? 'bg-[var(--accent)] border-[var(--accent)] text-[var(--accent-fg)]'
                        : 'border-[var(--border-hairline)]'
                    }`}
                  >
                    {checked && <Check className="w-3 h-3" />}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-semibold">{s.title}</div>
                    <div className="text-[11px] text-[var(--text-secondary)]">
                      {s.date} · {s.duration_min} min · {s.reason}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )}

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--border-hairline)]">
          <button
            type="button"
            onClick={() => setSuggestOpen(false)}
            className="h-9 px-4 rounded-full bg-[var(--surface-2)] text-xs font-semibold"
          >
            Cancelar
          </button>
          <button
            type="button"
            disabled={confirmingSug || loadingSug || suggestions.length === 0}
            onClick={handleConfirmSuggestions}
            className="h-9 px-4 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] disabled:opacity-50 text-xs font-semibold"
          >
            {confirmingSug ? 'Adicionando...' : 'Confirmar blocos selecionados'}
          </button>
        </div>
      </SpringModal>
    </div>
  );
}

export default CustomResultsPanel;
