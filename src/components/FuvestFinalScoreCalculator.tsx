import React, { useMemo, useState } from 'react';
import { AlertTriangle, Calculator, ExternalLink } from 'lucide-react';
import { LiquidSelect } from './LiquidSelect';
import { computeFuvestFinalScore, detectFuvestEliminations } from '../shared/rules';
import type { FuvestPastEdition } from '../shared/types';

export interface FuvestCalculatorEditionPreset {
  edition: string;
  fase1_correct?: number | null;
  fase1_questions?: number | null;
  d1_total?: number | null;
  d2_total?: number | null;
  ce_score?: number | null;
}

export function FuvestFinalScoreCalculator({
  editions = [],
  compact = false,
}: {
  editions?: Array<FuvestPastEdition | FuvestCalculatorEditionPreset>;
  compact?: boolean;
}) {
  const [selectedEdition, setSelectedEdition] = useState<string>('');
  const [f1Correct, setF1Correct] = useState<string>('56');
  const [f1Questions, setF1Questions] = useState<string>('80');
  const [d1Score, setD1Score] = useState<string>('72');
  const [d2Score, setD2Score] = useState<string>('68');
  const [usesCe, setUsesCe] = useState<boolean>(false);
  const [ceScore, setCeScore] = useState<string>('');
  const [courseCutoff, setCourseCutoff] = useState<string>('');

  const handleLoadEdition = (editionName: string) => {
    setSelectedEdition(editionName);
    const ed = editions.find((e) => e.edition === editionName);
    if (!ed) return;
    setF1Correct(String(ed.fase1_correct ?? 0));
    setF1Questions(String(ed.fase1_questions || 80));
    setD1Score(ed.d1_total !== null && ed.d1_total !== undefined ? String(ed.d1_total) : '');
    setD2Score(ed.d2_total !== null && ed.d2_total !== undefined ? String(ed.d2_total) : '');
    if (ed.ce_score !== null && ed.ce_score !== undefined) {
      setUsesCe(true);
      setCeScore(String(ed.ce_score));
    } else {
      setUsesCe(false);
      setCeScore('');
    }
  };

  const parsed = useMemo(() => {
    const f1C = f1Correct.trim() === '' ? null : Number(f1Correct);
    const f1Q = f1Questions.trim() === '' ? 80 : Math.max(1, Number(f1Questions));
    const f1Norm =
      f1C !== null && Number.isFinite(f1C) && Number.isFinite(f1Q) && f1Q > 0
        ? Number(((Math.max(0, Math.min(f1Q, f1C)) / f1Q) * 100).toFixed(2))
        : null;
    const d1Val = d1Score.trim() === '' ? null : Math.max(0, Math.min(100, Number(d1Score)));
    const d2Val = d2Score.trim() === '' ? null : Math.max(0, Math.min(100, Number(d2Score)));
    const ceVal = usesCe && ceScore.trim() !== '' ? Math.max(0, Math.min(100, Number(ceScore))) : null;

    const nf = computeFuvestFinalScore({
      f1: f1Norm,
      d1: Number.isFinite(d1Val as number) ? d1Val : null,
      d2: Number.isFinite(d2Val as number) ? d2Val : null,
      ce: usesCe && ceVal !== null && Number.isFinite(ceVal) ? ceVal : null,
    });

    const elims = detectFuvestEliminations({
      f1Correct: f1C !== null && Number.isFinite(f1C) ? f1C : null,
      f1TotalQuestions: Number.isFinite(f1Q) ? f1Q : null,
      d1QuestionsRaw: d1Val === 0 ? 0 : null,
      d2QuestionsRaw: d2Val === 0 ? 0 : null,
      ceScore: usesCe && ceVal !== null && Number.isFinite(ceVal) ? ceVal : null,
    });

    const cutoffNum = courseCutoff.trim() !== '' && Number.isFinite(Number(courseCutoff)) ? Number(courseCutoff) : null;
    const cutoffDiff =
      nf.scale1000 !== null && cutoffNum !== null ? Number((nf.scale1000 - cutoffNum).toFixed(2)) : null;

    return { f1Norm, f1C, f1Q, d1Val, d2Val, ceVal, nf, elims, cutoffNum, cutoffDiff };
  }, [f1Correct, f1Questions, d1Score, d2Score, usesCe, ceScore, courseCutoff]);

  return (
    <div className={`rounded-[20px] liquid-glass ${compact ? 'p-4' : 'p-5'} space-y-4`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Calculator className="w-4 h-4 text-[#F59E0B] shrink-0" />
          <div>
            <h3 className="text-sm font-display font-bold">Calculadora de Nota Final FUVEST (base 1000)</h3>
            <p className="text-[11px] text-[var(--text-secondary)]">
              {usesCe ? 'NF = (F1 + D1 + D2 + 2 × CE) / 5 × 10' : 'NF = (F1 + D1 + D2) / 3 × 10'} · Escala oficial com 2 casas decimais
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {editions.length > 0 && (
            <div className="w-48">
              <LiquidSelect
                ariaLabel="Carregar edição FUVEST registrada"
                compact
                value={selectedEdition}
                onChange={(v) => handleLoadEdition(String(v))}
                options={[
                  { value: '', label: 'Preencher de edição...' },
                  ...editions.map((ed) => ({ value: ed.edition, label: `FUVEST ${ed.edition}` })),
                ]}
              />
            </div>
          )}
          <a
            href="https://www.fuvest.br/acervo-vestibular/"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full border border-[var(--border-hairline)] bg-[var(--surface-2)] text-[11px] font-medium hover:border-[#F59E0B] whitespace-nowrap shrink-0"
          >
            Acervo FUVEST <ExternalLink className="w-3 h-3" />
          </a>
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3 text-xs">
        <div>
          <label className="block text-[11px] text-[var(--text-secondary)] mb-1">1ª Fase (acertos)</label>
          <input
            type="number"
            min={0}
            max={Number(f1Questions) || 90}
            value={f1Correct}
            onChange={(e) => setF1Correct(e.target.value)}
            className="w-full rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] px-3 py-2 font-mono-tabular"
          />
        </div>
        <div>
          <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Questões 1ª Fase</label>
          <input
            type="number"
            min={10}
            max={120}
            value={f1Questions}
            onChange={(e) => setF1Questions(e.target.value)}
            className="w-full rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] px-3 py-2 font-mono-tabular"
          />
        </div>
        <div>
          <label className="block text-[11px] text-[var(--text-secondary)] mb-1">F1 normalizada (/100)</label>
          <div className="rounded-xl bg-[var(--surface-2)]/60 border border-[var(--border-hairline)] px-3 py-2 font-mono-tabular font-semibold">
            {parsed.f1Norm !== null ? parsed.f1Norm.toFixed(2).replace('.', ',') : '—'}
          </div>
        </div>
        <div>
          <label className="block text-[11px] text-[var(--text-secondary)] mb-1">2ª Fase Dia 1 (/100)</label>
          <input
            type="number"
            min={0}
            max={100}
            step="0.5"
            placeholder="0–100"
            value={d1Score}
            onChange={(e) => setD1Score(e.target.value)}
            className="w-full rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] px-3 py-2 font-mono-tabular"
          />
        </div>
        <div>
          <label className="block text-[11px] text-[var(--text-secondary)] mb-1">2ª Fase Dia 2 (/100)</label>
          <input
            type="number"
            min={0}
            max={100}
            step="0.5"
            placeholder="0–100"
            value={d2Score}
            onChange={(e) => setD2Score(e.target.value)}
            className="w-full rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] px-3 py-2 font-mono-tabular"
          />
        </div>
        <div>
          <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Nota de corte do meu curso</label>
          <input
            type="number"
            min={0}
            max={1000}
            step="0.01"
            placeholder="Manual (0–1000)"
            value={courseCutoff}
            onChange={(e) => setCourseCutoff(e.target.value)}
            className="w-full rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] px-3 py-2 font-mono-tabular"
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
        <label className="inline-flex items-center gap-2 text-xs text-[var(--text-secondary)] cursor-pointer">
          <input
            type="checkbox"
            checked={usesCe}
            onChange={(e) => setUsesCe(e.target.checked)}
            className="accent-[#F59E0B] w-4 h-4 rounded"
          />
          <span>Carreira exige Competências Específicas (peso 2)</span>
        </label>

        {usesCe && (
          <div className="flex items-center gap-2 text-xs">
            <span className="text-[var(--text-secondary)]">Nota CE (0–100):</span>
            <input
              type="number"
              min={0}
              max={100}
              step="0.5"
              placeholder="Mín. 50"
              value={ceScore}
              onChange={(e) => setCeScore(e.target.value)}
              className="w-28 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] px-3 py-1.5 font-mono-tabular"
            />
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-[var(--border-hairline)]">
        <div className="rounded-xl bg-[var(--surface-2)]/70 p-3">
          <div className="text-[11px] text-[var(--text-secondary)]">Nota Final (escala 1000)</div>
          <div className="text-2xl font-mono-tabular font-bold text-[#F59E0B] mt-0.5">
            {parsed.nf.scale1000 !== null ? parsed.nf.scale1000.toFixed(2).replace('.', ',') : '—'}
          </div>
          <div className="text-[11px] text-[var(--text-tertiary)] font-mono-tabular">
            {parsed.nf.nf100 !== null ? `${parsed.nf.nf100.toFixed(2).replace('.', ',')} / 100` : 'Preencha F1, D1 e D2'}
          </div>
        </div>

        <div className="rounded-xl bg-[var(--surface-2)]/70 p-3">
          <div className="text-[11px] text-[var(--text-secondary)]">Diferença p/ nota de corte</div>
          <div
            className={`text-2xl font-mono-tabular font-bold mt-0.5 ${
              parsed.cutoffDiff === null
                ? 'text-[var(--text-tertiary)]'
                : parsed.cutoffDiff >= 0
                  ? 'text-[var(--semantic-success)]'
                  : 'text-[var(--semantic-error)]'
            }`}
          >
            {parsed.cutoffDiff !== null
              ? `${parsed.cutoffDiff >= 0 ? '+' : ''}${parsed.cutoffDiff.toFixed(2).replace('.', ',')} pts`
              : '—'}
          </div>
          <div className="text-[11px] text-[var(--text-tertiary)]">
            {parsed.cutoffNum !== null
              ? `Corte informado: ${parsed.cutoffNum.toFixed(2).replace('.', ',')} pts`
              : 'Consulte o histórico no Acervo FUVEST'}
          </div>
        </div>

        <div className="rounded-xl bg-[var(--surface-2)]/70 p-3">
          <div className="text-[11px] text-[var(--text-secondary)]">Critérios eliminatórios</div>
          <div className="text-sm font-semibold mt-1">
            {parsed.elims.length === 0 ? (
              <span className="text-[var(--semantic-success)]">Sem critério eliminatório acionado</span>
            ) : (
              <span className="text-[var(--semantic-error)]">{parsed.elims.length} alerta(s) ativo(s)</span>
            )}
          </div>
          <div className="text-[11px] text-[var(--text-tertiary)] mt-0.5">
            F1 &lt; 30% · Redação 0 · Dia D1/D2 = 0 · CE &lt; 50
          </div>
        </div>
      </div>

      {parsed.elims.length > 0 && (
        <div className="rounded-xl border border-[var(--semantic-error)]/40 bg-[var(--semantic-error)]/10 p-3 space-y-1">
          {parsed.elims.map((msg, idx) => (
            <div key={idx} className="flex items-start gap-2 text-xs text-[var(--semantic-error)]">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>{msg}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
