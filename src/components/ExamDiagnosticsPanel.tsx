import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Flame,
  Gauge,
  Target,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { computeSplitsPaceSegments } from '../shared/examAnalytics';
import { formatDateBR, formatHMS } from '../shared/rules';
import type { Exam, ExamBoard, ExamDiagnosticsPayload } from '../shared/types';

function formatMinPerQ(sec: number | null): string {
  if (sec === null || sec <= 0) return '—';
  return `${(sec / 60).toFixed(2).replace('.', ',')} min/q`;
}

export function ExamDiagnosticsOverview({
  diagnostics,
  onOpenExam,
}: {
  diagnostics: ExamDiagnosticsPayload | null;
  onOpenExam: (examId: number) => void;
}) {
  if (!diagnostics || diagnostics.doneExamsCount === 0) return null;

  const { fatigue, pace, calibration } = diagnostics;

  const biasCopy =
    calibration.biasLabel === 'otimista'
      ? `Otimista (${calibration.biasPercent !== null ? `${calibration.biasPercent > 0 ? '+' : ''}${calibration.biasPercent} p.p.` : ''})`
      : calibration.biasLabel === 'pessimista'
        ? `Subestima resultado (+${calibration.biasPercent ?? 0} p.p.)`
        : calibration.biasLabel === 'calibrado'
          ? 'Bem calibrado (±4 p.p.)'
          : 'Sem previsões ainda';

  const latestSplitExam = pace.latestSplits[0] ?? null;

  return (
    <div className="rounded-[22px] liquid-glass p-5 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-base font-display font-bold flex items-center gap-2">
            <Activity className="w-4 h-4 text-[var(--accent)]" />
            Diagnóstico de Execução: Ritmo, Fadiga & Calibração
          </h3>
          <p className="text-xs text-[var(--text-secondary)]">
            Baseado em {diagnostics.doneExamsCount} prova(s) finalizada(s) · parciais do cronômetro e previsões pré/pós-prova.
          </p>
        </div>
      </div>

      {/* 3 Metric Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
        {/* Calibração */}
        <div className="rounded-2xl bg-[var(--surface-2)]/70 border border-[var(--border-hairline)] p-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
            <span className="flex items-center gap-1.5 font-medium">
              <Target className="w-3.5 h-3.5 text-[var(--accent)]" /> Calibração de Previsão
            </span>
            <span className="font-mono-tabular text-[11px] text-[var(--text-tertiary)]">
              {calibration.count} prova(s)
            </span>
          </div>
          <div className="text-sm font-bold">{biasCopy}</div>
          <div className="text-[11px] text-[var(--text-secondary)] font-mono-tabular">
            {calibration.maePercent !== null
              ? `Erro médio absoluto: ${calibration.maePercent} p.p.${calibration.maeScore !== null ? ` · ${calibration.maeScore} pts TRI` : ''}`
              : 'Preencha "% previsto" ao criar ou revisar um simulado.'}
          </div>
        </div>

        {/* Fadiga */}
        <div className="rounded-2xl bg-[var(--surface-2)]/70 border border-[var(--border-hairline)] p-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
            <span className="flex items-center gap-1.5 font-medium">
              <Flame className="w-3.5 h-3.5 text-[#F59E0B]" /> Fadiga na 2ª Metade
            </span>
            {fatigue.fatigueDetected ? (
              <span className="text-[11px] font-semibold text-[#F59E0B] flex items-center gap-1">
                <AlertTriangle className="w-3 h-3" /> Alerta
              </span>
            ) : (
              <span className="text-[11px] font-semibold text-[#16A34A] flex items-center gap-1">
                <CheckCircle2 className="w-3 h-3" /> Estável
              </span>
            )}
          </div>
          <div className="text-sm font-bold font-mono-tabular">
            {fatigue.avgDropPct !== null
              ? `${fatigue.avgDropPct > 0 ? '+' : ''}${fatigue.avgDropPct} p.p. nos blocos finais`
              : 'Sem blocos comparáveis'}
          </div>
          <p className="text-[11px] text-[var(--text-secondary)] leading-relaxed">
            {fatigue.lateErrorRateHint || 'Adicione provas com 2+ blocos ou marque parciais para medir queda de rendimento.'}
          </p>
        </div>

        {/* Ritmo */}
        <div className="rounded-2xl bg-[var(--surface-2)]/70 border border-[var(--border-hairline)] p-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
            <span className="flex items-center gap-1.5 font-medium">
              <Gauge className="w-3.5 h-3.5 text-[#0284C7]" /> Ritmo via Parciais
            </span>
            <span className="font-mono-tabular text-[11px] text-[var(--text-tertiary)]">
              {pace.examsWithSplitsCount} cronometrada(s)
            </span>
          </div>
          <div className="text-sm font-bold font-mono-tabular">
            {pace.avgSecPerQuestion !== null
              ? `${formatMinPerQ(pace.avgSecPerQuestion)} em média`
              : 'Nenhuma parcial salva'}
          </div>
          <p className="text-[11px] text-[var(--text-secondary)]">
            {pace.bottleneckArea
              ? `Gargalo principal: ${pace.bottleneckArea} (acima da meta da banca).`
              : 'Use "Marcar parcial" no cronômetro de prova para identificar blocos lentos.'}
          </p>
        </div>
      </div>

      {/* Charts + Latest Splits Breakdown */}
      {(calibration.points.length >= 2 || latestSplitExam) && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {calibration.points.length >= 2 && (
            <div className={`${latestSplitExam ? 'lg:col-span-6' : 'lg:col-span-12'} rounded-2xl bg-[var(--surface-2)]/50 border border-[var(--border-hairline)] p-4 space-y-2`}>
              <div className="text-xs font-semibold text-[var(--text-secondary)]">
                Previsão vs. Aproveitamento Real (%)
              </div>
              <div className="h-44">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={calibration.points.slice(-6).map((p) => ({
                      name: p.name.length > 16 ? `${p.name.slice(0, 15)}…` : p.name,
                      Previsto: p.predictedPercent ?? 0,
                      Real: p.actualPercent ?? 0,
                    }))}
                    margin={{ top: 6, right: 8, left: -20, bottom: 0 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border-hairline)" vertical={false} />
                    <XAxis dataKey="name" tick={{ fill: 'var(--text-tertiary)', fontSize: 10 }} axisLine={false} tickLine={false} />
                    <YAxis domain={[0, 100]} tick={{ fill: 'var(--text-tertiary)', fontSize: 10 }} axisLine={false} tickLine={false} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: 'var(--surface-1)',
                        border: '1px solid var(--border-hairline)',
                        borderRadius: 12,
                        fontSize: 12,
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    <Bar dataKey="Previsto" fill="var(--text-tertiary)" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="Real" fill="var(--accent)" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}

          {latestSplitExam && (
            <div className={`${calibration.points.length >= 2 ? 'lg:col-span-6' : 'lg:col-span-12'} rounded-2xl bg-[var(--surface-2)]/50 border border-[var(--border-hairline)] p-4 space-y-2.5`}>
              <div className="flex items-center justify-between gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => onOpenExam(latestSplitExam.examId)}
                  className="font-semibold text-[var(--text-primary)] hover:text-[var(--accent)] truncate"
                >
                  Parciais: {latestSplitExam.name}
                </button>
                <span className="font-mono-tabular text-[11px] text-[var(--text-tertiary)]">
                  {formatDateBR(latestSplitExam.date)} · {formatHMS(latestSplitExam.totalDurationSec)}
                </span>
              </div>
              <div className="divide-y divide-[var(--border-hairline)] text-xs">
                {latestSplitExam.segments.map((seg, i) => (
                  <div key={i} className="py-1.5 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <span className="font-medium">{seg.label}</span>
                      {seg.estimatedQuestions > 0 && (
                        <span className="text-[11px] text-[var(--text-tertiary)] ml-1.5 font-mono-tabular">
                          ({seg.estimatedQuestions}q)
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-3 font-mono-tabular shrink-0">
                      <span className="text-[var(--text-secondary)]">{formatHMS(seg.deltaSec)}</span>
                      <span
                        className={`font-semibold ${
                          seg.status === 'lento'
                            ? 'text-[#F59E0B]'
                            : seg.status === 'rapido'
                              ? 'text-[#16A34A]'
                              : 'text-[var(--text-primary)]'
                        }`}
                      >
                        {formatMinPerQ(seg.secPerQuestion)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function ExamPostDiagnosticsCard({
  exam,
  onSaveMeta,
}: {
  exam: Exam;
  onSaveMeta: (patch: {
    predicted_percent?: number | null;
    predicted_score?: number | null;
    perceived_fatigue?: number | null;
    calibration_note?: string | null;
  }) => Promise<void>;
}) {
  const [predPct, setPredPct] = useState(exam.predicted_percent != null ? String(exam.predicted_percent) : '');
  const [predScore, setPredScore] = useState(exam.predicted_score != null ? String(exam.predicted_score) : '');
  const [fatigue, setFatigue] = useState<number | null>(exam.perceived_fatigue ?? null);
  const [note, setNote] = useState(exam.calibration_note ?? '');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setPredPct(exam.predicted_percent != null ? String(exam.predicted_percent) : '');
    setPredScore(exam.predicted_score != null ? String(exam.predicted_score) : '');
    setFatigue(exam.perceived_fatigue ?? null);
    setNote(exam.calibration_note ?? '');
  }, [exam.id, exam.predicted_percent, exam.predicted_score, exam.perceived_fatigue, exam.calibration_note]);

  const segments = useMemo(
    () =>
      computeSplitsPaceSegments(
        exam.splits ?? [],
        exam.blocks ?? [],
        (exam.exam_board ?? 'ENEM') as ExamBoard,
        exam.duration_sec ?? 0
      ),
    [exam.splits, exam.blocks, exam.exam_board, exam.duration_sec]
  );

  const actualPct = exam.status === 'done' ? (exam.percent ?? null) : null;
  const parsedPredPct = predPct.trim() !== '' && Number.isFinite(Number(predPct)) ? Number(predPct) : null;
  const deltaPct =
    actualPct !== null && parsedPredPct !== null ? Math.round((actualPct - parsedPredPct) * 10) / 10 : null;

  const handleSave = async () => {
    setSaving(true);
    try {
      await onSaveMeta({
        predicted_percent: parsedPredPct,
        predicted_score: predScore.trim() !== '' && Number.isFinite(Number(predScore)) ? Number(predScore) : null,
        perceived_fatigue: fatigue,
        calibration_note: note.trim() || null,
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="rounded-[20px] liquid-glass p-4 space-y-4">
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-semibold flex items-center gap-2">
          <Target className="w-4 h-4 text-[var(--accent)]" />
          Calibração, Fadiga & Ritmo
        </span>
        {deltaPct !== null && (
          <span
            className={`text-xs font-mono-tabular font-semibold ${
              Math.abs(deltaPct) <= 4
                ? 'text-[#16A34A]'
                : deltaPct < 0
                  ? 'text-[#F59E0B]'
                  : 'text-[#0284C7]'
            }`}
          >
            Desvio: {deltaPct > 0 ? '+' : ''}
            {deltaPct} p.p.
          </span>
        )}
      </div>

      <div className="grid grid-cols-2 gap-2.5 text-xs">
        <div>
          <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Previsão de acerto (%)</label>
          <input
            type="number"
            min={0}
            max={100}
            step="0.5"
            value={predPct}
            onChange={(e) => setPredPct(e.target.value)}
            placeholder="Ex.: 76"
            className="w-full rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] px-3 py-1.5 font-mono-tabular"
          />
        </div>
        <div>
          <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Previsão nota / TRI</label>
          <input
            type="number"
            min={0}
            max={1100}
            step="1"
            value={predScore}
            onChange={(e) => setPredScore(e.target.value)}
            placeholder="Ex.: 740"
            className="w-full rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] px-3 py-1.5 font-mono-tabular"
          />
        </div>
      </div>

      <div className="space-y-1.5">
        <label className="block text-[11px] text-[var(--text-secondary)]">
          Fadiga percebida durante a prova (1 = leve · 5 = exausto)
        </label>
        <div className="grid grid-cols-5 gap-1.5">
          {[1, 2, 3, 4, 5].map((lvl) => (
            <button
              key={lvl}
              type="button"
              onClick={() => setFatigue(fatigue === lvl ? null : lvl)}
              className={`py-1.5 rounded-xl border text-xs font-mono-tabular font-semibold transition-colors ${
                fatigue === lvl
                  ? 'bg-[var(--accent)] text-[var(--accent-fg)] border-transparent'
                  : 'bg-[var(--surface-2)] border-[var(--border-hairline)] text-[var(--text-secondary)]'
              }`}
            >
              {lvl}
            </button>
          ))}
        </div>
      </div>

      <div>
        <input
          type="text"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Nota rápida sobre ritmo/cansaço (ex.: travei em Matemática nos últimos 40 min)"
          className="w-full rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] px-3 py-1.5 text-xs"
        />
      </div>

      <button
        type="button"
        disabled={saving}
        onClick={() => void handleSave()}
        className="w-full py-2 rounded-xl bg-[var(--surface-2)] hover:bg-[var(--surface-3)] border border-[var(--border-hairline)] text-xs font-semibold transition-colors disabled:opacity-50"
      >
        {saving ? 'Salvando...' : 'Salvar calibração e fadiga'}
      </button>

      {segments.length > 0 && (
        <div className="pt-2 border-t border-[var(--border-hairline)] space-y-2">
          <div className="text-[11px] font-semibold text-[var(--text-secondary)] flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5 text-[var(--accent)]" />
            Parciais registradas no cronômetro
          </div>
          <div className="space-y-1 text-xs">
            {segments.map((seg, i) => (
              <div key={i} className="flex items-center justify-between py-1 px-2.5 rounded-lg bg-[var(--surface-2)]/70">
                <span className="truncate font-medium">
                  {seg.label}
                  {seg.estimatedQuestions > 0 ? ` · ${seg.estimatedQuestions}q` : ''}
                </span>
                <span className="font-mono-tabular shrink-0 flex items-center gap-2">
                  <span className="text-[var(--text-secondary)]">{formatHMS(seg.deltaSec)}</span>
                  {seg.secPerQuestion !== null && (
                    <span
                      className={`font-semibold ${
                        seg.status === 'lento'
                          ? 'text-[#F59E0B]'
                          : seg.status === 'rapido'
                            ? 'text-[#16A34A]'
                            : ''
                      }`}
                    >
                      ({formatMinPerQ(seg.secPerQuestion)})
                    </span>
                  )}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
