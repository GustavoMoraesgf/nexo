import React, { useState } from 'react';
import { AlertCircle, Check, Save, Sparkles } from 'lucide-react';
import { api } from '../../lib/api';
import { useAppStore } from '../../stores/useAppStore';
import type { CustomEssaySlot } from '../../shared/customExam';
import type { CustomEssayGradeData } from '../../shared/customScoring';

interface StoredEssaySlotData extends CustomEssayGradeData {
  essay_id?: number;
  text?: string | null;
  status?: string;
}

interface CustomEssaysPanelProps {
  examId: number;
  slots: CustomEssaySlot[];
  essays: Record<string, StoredEssaySlotData>;
  onUpdated: (payload: unknown) => void;
}

function EssaySlotCard({
  examId,
  slot,
  initial,
  onUpdated,
}: {
  examId: number;
  slot: CustomEssaySlot;
  initial?: StoredEssaySlotData;
  onUpdated: (payload: unknown) => void;
}) {
  const { pushToast } = useAppStore();
  const [theme, setTheme] = useState(initial?.theme || '');
  const [text, setText] = useState(initial?.text || '');
  const [lineCount, setLineCount] = useState(
    initial?.line_count !== null && initial?.line_count !== undefined ? String(initial.line_count) : ''
  );
  const [manualScore, setManualScore] = useState(
    initial?.score !== null && initial?.score !== undefined ? String(initial.score) : ''
  );
  const [zeroReason, setZeroReason] = useState(initial?.zero_reason || '');
  const [comment, setComment] = useState(initial?.comment || '');
  const [isAiEstimate, setIsAiEstimate] = useState(Boolean(initial?.is_ai_estimate));
  const [criteriaScores, setCriteriaScores] = useState<Record<string, { score: number; comment?: string }>>(
    initial?.criteria_scores ?? {}
  );
  const [penalties, setPenalties] = useState<string[]>(initial?.penalties_applied ?? []);
  const [saving, setSaving] = useState(false);
  const [gradingAi, setGradingAi] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);

  const computedScore = (() => {
    if (zeroReason) return 0;
    let sum = 0;
    if (slot.criteria.length > 0) {
      for (const c of slot.criteria) {
        sum += Math.max(0, Math.min(c.max_points, Number(criteriaScores[c.id]?.score ?? 0)));
      }
    } else {
      sum = Number(manualScore || 0);
    }
    for (const p of slot.penalties) {
      if (penalties.includes(p.id)) sum = Math.max(0, sum - p.points);
    }
    return Math.round(Math.max(0, Math.min(slot.max_score, sum)) * 100) / 100;
  })();

  const handleSave = async () => {
    setSaving(true);
    try {
      const updated = await api.post(`/custom-exams/exams/${examId}/essays/${slot.id}`, {
        theme: theme.trim() || slot.title,
        text: text || null,
        line_count: lineCount.trim() ? Number(lineCount) : null,
        score: slot.criteria.length === 0 && manualScore.trim() ? Number(manualScore) : computedScore,
        zero_reason: zeroReason || null,
        comment: comment || null,
        is_ai_estimate: isAiEstimate,
        criteria_scores: criteriaScores,
        penalties_applied: penalties,
      });
      onUpdated(updated);
      pushToast({ message: `Redação "${slot.title}" salva!`, tone: 'success' });
    } catch (err) {
      pushToast({
        message: err instanceof Error ? err.message : 'Erro ao salvar redação.',
        tone: 'error',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleEstimateWithAi = async () => {
    setAiError(null);
    if (text.trim().length < 30) {
      setAiError('Cole ou escreva ao menos 30 caracteres da redação para gerar uma estimativa.');
      return;
    }
    setGradingAi(true);
    try {
      const res = await fetch(`/api/custom-exams/exams/${examId}/essays/${encodeURIComponent(slot.id)}/ai-grade`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'Nexo' },
        body: JSON.stringify({
          theme: theme.trim() || slot.title,
          text: text.trim(),
          line_count: lineCount.trim() ? Number(lineCount) : null,
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        const msg =
          (json && typeof json === 'object' && 'error' in json && (json.error as { message?: string })?.message) ||
          'Serviço de IA indisponível no modo offline ou sem chave configurada.';
        setAiError(msg);
        return;
      }
      setCriteriaScores(json.criteria_scores ?? {});
      setPenalties(Array.isArray(json.penalties_applied) ? json.penalties_applied : []);
      setZeroReason(json.zero_reason || '');
      if (slot.criteria.length === 0 && typeof json.total === 'number') {
        setManualScore(String(json.total));
      }
      setComment(json.summary_comment || '');
      setIsAiEstimate(true);
      pushToast({
        message: 'Estimativa preenchida pela IA! Revise os valores e clique em Salvar.',
        tone: 'info',
      });
    } catch {
      setAiError('Não foi possível conectar ao servidor para estimar com IA (modo offline?).');
    } finally {
      setGradingAi(false);
    }
  };

  return (
    <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-1)] p-4 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            <h4 className="text-sm font-display font-bold">{slot.title}</h4>
            {isAiEstimate && (
              <span className="px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-500 text-[10px] font-semibold">
                Estimativa por IA
              </span>
            )}
          </div>
          <p className="text-[11px] text-[var(--text-tertiary)]">
            {slot.genre} · Máx: {slot.max_score} pts
            {slot.min_score !== null ? ` · Mín: ${slot.min_score} pts` : ''}
            {slot.min_lines || slot.max_lines ? ` · ${slot.min_lines ?? 0}–${slot.max_lines ?? '?'} linhas` : ''}
          </p>
        </div>
        <div className="text-right">
          <div className="text-xl font-display font-bold font-mono-tabular">
            {computedScore}
            <span className="text-xs text-[var(--text-tertiary)]">/{slot.max_score}</span>
          </div>
          {slot.min_score !== null && (
            <div
              className={`text-[10px] font-semibold ${
                computedScore >= slot.min_score ? 'text-[var(--semantic-success)]' : 'text-[var(--semantic-error)]'
              }`}
            >
              {computedScore >= slot.min_score ? 'Acima do mínimo' : `Faltam ${(slot.min_score - computedScore).toFixed(1)} pts`}
            </div>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
        <div className="sm:col-span-2">
          <label className="block text-[10px] font-semibold uppercase text-[var(--text-tertiary)] mb-1">
            Tema proposto
          </label>
          <input
            type="text"
            value={theme}
            onChange={(e) => setTheme(e.target.value)}
            placeholder="Ex.: Desafios da mobilidade urbana no Brasil"
            className="w-full h-9 px-3 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] text-xs focus:outline-none focus:border-[var(--accent)]"
          />
        </div>
        <div>
          <label className="block text-[10px] font-semibold uppercase text-[var(--text-tertiary)] mb-1">
            Nº de linhas
          </label>
          <input
            type="number"
            min={0}
            value={lineCount}
            onChange={(e) => setLineCount(e.target.value)}
            placeholder="Ex.: 28"
            className="w-full h-9 px-3 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] text-xs font-mono-tabular focus:outline-none focus:border-[var(--accent)]"
          />
        </div>
      </div>

      <div>
        <div className="flex items-center justify-between mb-1">
          <label className="text-[10px] font-semibold uppercase text-[var(--text-tertiary)]">
            Texto da redação (opcional — necessário para estimativa por IA)
          </label>
          <button
            type="button"
            disabled={gradingAi}
            onClick={handleEstimateWithAi}
            className="h-7 px-3 rounded-full bg-amber-500/15 hover:bg-amber-500/25 text-amber-500 text-[11px] font-semibold flex items-center gap-1 disabled:opacity-50"
          >
            <Sparkles className="w-3 h-3" />
            {gradingAi ? 'Analisando...' : 'Estimar com IA'}
          </button>
        </div>
        <textarea
          rows={5}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Cole aqui o texto para guardar junto à prova ou estimar sua nota pelos critérios deste modelo..."
          className="w-full p-3 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] text-xs leading-relaxed focus:outline-none focus:border-[var(--accent)]"
        />
        {aiError && (
          <div className="mt-1.5 flex items-start gap-1.5 text-[11px] text-[var(--semantic-error)]">
            <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            <span>{aiError}</span>
          </div>
        )}
      </div>

      {/* Zero reason selector */}
      {slot.zero_reasons.length > 0 && (
        <div>
          <label className="block text-[10px] font-semibold uppercase text-[var(--text-tertiary)] mb-1">
            Motivo de nota zero (se aplicável)
          </label>
          <select
            value={zeroReason}
            onChange={(e) => {
              setZeroReason(e.target.value);
              setIsAiEstimate(false);
            }}
            className="w-full sm:w-auto h-9 px-3 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] text-xs focus:outline-none focus:border-[var(--accent)]"
          >
            <option value="">Nenhum (correção normal)</option>
            {slot.zero_reasons.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
        </div>
      )}

      {/* Criteria scoring */}
      {!zeroReason && slot.criteria.length > 0 ? (
        <div className="space-y-2.5">
          {slot.criteria.map((c) => {
            const cur = criteriaScores[c.id] ?? { score: 0, comment: '' };
            return (
              <div key={c.id} className="rounded-xl bg-[var(--surface-2)]/60 border border-[var(--border-hairline)] p-3 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-bold">{c.name}</div>
                    {c.description && <div className="text-[11px] text-[var(--text-tertiary)]">{c.description}</div>}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="number"
                      min={0}
                      max={c.max_points}
                      step="0.5"
                      value={cur.score}
                      onChange={(e) => {
                        setIsAiEstimate(false);
                        setCriteriaScores((prev) => ({
                          ...prev,
                          [c.id]: { ...cur, score: Math.max(0, Math.min(c.max_points, Number(e.target.value) || 0)) },
                        }));
                      }}
                      className="w-16 h-7 px-2 text-right rounded-lg bg-[var(--surface-1)] border border-[var(--border-hairline)] text-xs font-mono-tabular"
                    />
                    <span className="text-[11px] text-[var(--text-tertiary)]">/ {c.max_points}</span>
                  </div>
                </div>
                {c.levels.length > 0 && (
                  <div className="flex flex-wrap gap-1">
                    {c.levels.map((lv) => (
                      <button
                        key={lv}
                        type="button"
                        onClick={() => {
                          setIsAiEstimate(false);
                          setCriteriaScores((prev) => ({ ...prev, [c.id]: { ...cur, score: lv } }));
                        }}
                        className={`px-2 py-0.5 rounded-full text-[11px] font-mono-tabular border transition-colors ${
                          Math.abs(cur.score - lv) < 0.01
                            ? 'bg-[var(--accent)] border-[var(--accent)] text-[var(--accent-fg)]'
                            : 'bg-[var(--surface-1)] border-[var(--border-hairline)] hover:border-[var(--accent)]/50'
                        }`}
                      >
                        {lv}
                      </button>
                    ))}
                  </div>
                )}
                <input
                  type="text"
                  value={cur.comment || ''}
                  onChange={(e) =>
                    setCriteriaScores((prev) => ({
                      ...prev,
                      [c.id]: { ...cur, comment: e.target.value },
                    }))
                  }
                  placeholder="Observação deste critério..."
                  className="w-full h-8 px-2.5 rounded-lg bg-[var(--surface-1)] border border-[var(--border-hairline)] text-[11px]"
                />
              </div>
            );
          })}
        </div>
      ) : !zeroReason ? (
        <div className="max-w-xs">
          <label className="block text-[10px] font-semibold uppercase text-[var(--text-tertiary)] mb-1">
            Nota manual (0–{slot.max_score})
          </label>
          <input
            type="number"
            min={0}
            max={slot.max_score}
            step="0.5"
            value={manualScore}
            onChange={(e) => {
              setIsAiEstimate(false);
              setManualScore(e.target.value);
            }}
            className="w-full h-9 px-3 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] text-xs font-mono-tabular"
          />
        </div>
      ) : null}

      {/* Penalties */}
      {!zeroReason && slot.penalties.length > 0 && (
        <div className="space-y-1.5">
          <div className="text-[10px] font-semibold uppercase text-[var(--text-tertiary)]">Penalidades</div>
          <div className="flex flex-wrap gap-2">
            {slot.penalties.map((p) => {
              const active = penalties.includes(p.id);
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    setIsAiEstimate(false);
                    setPenalties((prev) => (active ? prev.filter((x) => x !== p.id) : [...prev, p.id]));
                  }}
                  className={`px-3 py-1.5 rounded-full text-xs border flex items-center gap-1.5 transition-colors ${
                    active
                      ? 'bg-[var(--semantic-error)]/15 border-[var(--semantic-error)] text-[var(--semantic-error)]'
                      : 'bg-[var(--surface-2)] border-[var(--border-hairline)]'
                  }`}
                >
                  {active && <Check className="w-3 h-3" />}
                  {p.label} (-{p.points})
                </button>
              );
            })}
          </div>
        </div>
      )}

      <div>
        <label className="block text-[10px] font-semibold uppercase text-[var(--text-tertiary)] mb-1">
          Comentário geral
        </label>
        <textarea
          rows={2}
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          placeholder="Feedback geral da redação..."
          className="w-full p-2.5 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] text-xs"
        />
      </div>

      <div className="flex items-center justify-end">
        <button
          type="button"
          disabled={saving}
          onClick={handleSave}
          className="h-9 px-4 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50"
        >
          <Save className="w-3.5 h-3.5" />
          {saving ? 'Salvando...' : 'Salvar redação'}
        </button>
      </div>
    </div>
  );
}

export function CustomEssaysPanel({ examId, slots, essays, onUpdated }: CustomEssaysPanelProps) {
  if (slots.length === 0) {
    return (
      <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-1)] p-6 text-center text-xs text-[var(--text-tertiary)]">
        Este modelo não possui redações ou provas discursivas configuradas.
      </div>
    );
  }
  return (
    <div className="space-y-4">
      {slots.map((slot) => (
        <EssaySlotCard
          key={slot.id}
          examId={examId}
          slot={slot}
          initial={essays[slot.id]}
          onUpdated={onUpdated}
        />
      ))}
    </div>
  );
}

export default CustomEssaysPanel;
