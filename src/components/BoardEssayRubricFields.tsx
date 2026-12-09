import React from 'react';
import { AlertTriangle, CheckCircle2, Info } from 'lucide-react';
import {
  EXAM_BOARD_META,
  FUVEST_ESSAY_CRITERIA_META,
  FUVEST_ZERO_REASONS,
  UNIRV_GRAMMAR_BRACKETS,
  computeFuvestEssayScore,
  computeUfgEssayScore,
  computeUniRvEssayScore,
  createDefaultFuvestCriteria,
  createDefaultFuvestRubric,
  createDefaultUfgCriteria,
  createDefaultUfgRubric,
  createDefaultUniRvRubric,
} from '../shared/rules';
import type {
  Essay,
  ExamBoard,
  FuvestEssayCriteria,
  FuvestEssayRubric,
  FuvestZeroReason,
  UfgEssayCriteria,
  UfgEssayRubric,
  UniRvEssayRubric,
} from '../shared/types';

export function BoardBadge({ board = 'ENEM' }: { board?: ExamBoard }) {
  const meta = EXAM_BOARD_META[board] ?? EXAM_BOARD_META.ENEM;
  return (
    <span
      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold tracking-wide border"
      style={{
        borderColor: `${meta.color}44`,
        backgroundColor: `${meta.color}18`,
        color: meta.color,
      }}
    >
      <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: meta.color }} />
      {meta.short}
    </span>
  );
}

function DecimalCriterionRow({
  label,
  value,
  max,
  step = 0.1,
  onChange,
}: {
  label: string;
  value: number;
  max: number;
  step?: number;
  onChange: (val: number) => void;
}) {
  const presets =
    step === 0.5
      ? Array.from({ length: Math.round(max / 0.5) + 1 }, (_, i) => Number((i * 0.5).toFixed(1))).filter((v) =>
          max <= 5 ? v % 1 === 0 || v === max : v % 1.5 === 0 || v === max || v === 0
        )
      : [0, Number((max / 2).toFixed(2)), max];

  return (
    <div className="p-2.5 rounded-xl bg-[var(--surface-1)] border border-[var(--border-hairline)] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
      <div className="min-w-0">
        <div className="text-xs font-medium text-[var(--text-primary)]">{label}</div>
        <div className="text-[10px] text-[var(--text-tertiary)]">Máximo: {max.toFixed(1).replace('.', ',')} pt</div>
      </div>
      <div className="flex items-center gap-1.5 shrink-0">
        {presets.slice(0, 4).map((p) => (
          <button
            key={p}
            type="button"
            onClick={() => onChange(p)}
            className={`px-2 py-1 rounded-lg text-[11px] font-mono-tabular transition-colors ${
              Math.abs(value - p) < 0.001
                ? 'bg-[var(--accent)] text-[var(--accent-fg)] font-bold'
                : 'bg-[var(--surface-2)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            {p.toFixed(1).replace('.', ',')}
          </button>
        ))}
        <input
          type="number"
          min={0}
          max={max}
          step={step}
          aria-label={label}
          value={value}
          onChange={(e) => {
            const raw = parseFloat(e.target.value);
            const clamped = Number.isFinite(raw) ? Math.max(0, Math.min(max, Math.round(raw * 100) / 100)) : 0;
            onChange(clamped);
          }}
          className="w-16 px-2 py-1 rounded-lg bg-[var(--surface-2)] border border-[var(--border-hairline)] text-xs font-mono-tabular text-right"
        />
      </div>
    </div>
  );
}

export function UniRvRubricForm({
  rubric,
  onChange,
  lineCount,
  onLineCountChange,
  essayTitle,
  onEssayTitleChange,
  status,
}: {
  rubric: UniRvEssayRubric;
  onChange: (next: UniRvEssayRubric) => void;
  lineCount: number | null;
  onLineCountChange: (val: number | null) => void;
  essayTitle: string;
  onEssayTitleChange: (val: string) => void;
  status?: string;
}) {
  const safe = { ...createDefaultUniRvRubric(), ...rubric, board: 'UNIRV' as const };
  const computed = computeUniRvEssayScore(safe, lineCount, status);

  const patch = (partial: Partial<UniRvEssayRubric>) => onChange({ ...safe, ...partial });

  return (
    <div className="space-y-4">
      {/* Cabeçalho UniRV: Opção A/B, Título e Linhas */}
      <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 p-3.5 rounded-2xl bg-[var(--surface-2)] border border-[var(--border-hairline)]">
        <div className="sm:col-span-3">
          <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">Proposta</label>
          <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[var(--surface-1)] border border-[var(--border-hairline)]">
            {(['A', 'B'] as const).map((opt) => (
              <button
                key={opt}
                type="button"
                onClick={() => patch({ theme_option: opt })}
                className={`py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                  (safe.theme_option ?? 'A') === opt
                    ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                Opção {opt}
              </button>
            ))}
          </div>
        </div>

        <div className="sm:col-span-6">
          <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
            Título da redação (obrigatório na UniRV)
          </label>
          <input
            type="text"
            value={essayTitle}
            onChange={(e) => onEssayTitleChange(e.target.value)}
            placeholder="Ex.: O preço da invisibilidade tecnológica"
            className="w-full rounded-xl bg-[var(--surface-1)] border border-[var(--border-hairline)] px-3 py-2 text-xs"
          />
        </div>

        <div className="sm:col-span-3">
          <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
            Nº de linhas (20–25)
          </label>
          <input
            type="number"
            min={0}
            max={40}
            aria-label="Número de linhas UniRV"
            value={lineCount ?? ''}
            onChange={(e) => {
              const v = e.target.value === '' ? null : Math.max(0, Math.min(40, parseInt(e.target.value, 10) || 0));
              onLineCountChange(v);
              if (v !== null && v > 0 && v < 20) {
                patch({ menos_20_linhas: true });
              } else if (v !== null && v >= 20 && safe.menos_20_linhas) {
                patch({ menos_20_linhas: false });
              }
            }}
            placeholder="Ex.: 24"
            className="w-full rounded-xl bg-[var(--surface-1)] border border-[var(--border-hairline)] px-3 py-2 text-xs font-mono-tabular"
          />
        </div>
      </div>

      {/* I – Apresentação do Texto (máx 1,0) */}
      <div className="p-4 rounded-2xl bg-[var(--surface-2)] border border-[var(--border-hairline)] space-y-2.5">
        <div className="flex items-center justify-between">
          <div>
            <div className="text-xs font-bold text-[var(--text-primary)]">I – Apresentação do Texto</div>
            <div className="text-[11px] text-[var(--text-tertiary)]">Critérios formais e condições eliminatórias</div>
          </div>
          <span className="text-sm font-mono-tabular font-bold text-[var(--accent)]">
            {computed.subI.toFixed(1).replace('.', ',')} / 1,0
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <label className="flex items-center gap-2 p-2.5 rounded-xl bg-[var(--surface-1)] border border-[var(--border-hairline)] text-xs cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(safe.fuga_tema_proposta_plagio)}
              onChange={(e) => patch({ fuga_tema_proposta_plagio: e.target.checked })}
            />
            <span>a/b) Fuga ao tema/proposta ou plágio (Elimina)</span>
          </label>
          <label className="flex items-center gap-2 p-2.5 rounded-xl bg-[var(--surface-1)] border border-[var(--border-hairline)] text-xs cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(safe.menos_20_linhas)}
              onChange={(e) => patch({ menos_20_linhas: e.target.checked })}
            />
            <span>b) Menos de 20 linhas (Elimina)</span>
          </label>
        </div>

        <div className="space-y-2">
          <DecimalCriterionRow
            label="c) Adequação ao tema proposto"
            value={safe.i_c_adequacao_tema}
            max={0.3}
            onChange={(v) => patch({ i_c_adequacao_tema: v })}
          />
          <DecimalCriterionRow
            label="d) Letra legível"
            value={safe.i_d_letra_legivel}
            max={0.3}
            onChange={(v) => patch({ i_d_letra_legivel: v })}
          />
          <DecimalCriterionRow
            label="e) Respeito às margens"
            value={safe.i_e_margens}
            max={0.2}
            onChange={(v) => patch({ i_e_margens: v })}
          />
          <DecimalCriterionRow
            label="f) Ausência de rasuras"
            value={safe.i_f_rasuras}
            max={0.2}
            onChange={(v) => patch({ i_f_rasuras: v })}
          />
        </div>
      </div>

      {/* II – Aspectos Gramaticais (máx 3,0) */}
      <div className="p-4 rounded-2xl bg-[var(--surface-2)] border border-[var(--border-hairline)] space-y-2.5">
        <div className="flex items-center justify-between">
          <div>
            <div className="text-xs font-bold text-[var(--text-primary)]">II – Aspectos Gramaticais</div>
            <div className="text-[11px] text-[var(--text-tertiary)]">
              Pontuação regressiva pela quantidade de desvios gramaticais
            </div>
          </div>
          <span className="text-sm font-mono-tabular font-bold text-[var(--accent)]">
            {computed.subII.toFixed(1).replace('.', ',')} / 3,0
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {UNIRV_GRAMMAR_BRACKETS.map((br) => {
            const active = safe.ii_error_bracket === br.key;
            return (
              <button
                key={br.key}
                type="button"
                onClick={() => patch({ ii_error_bracket: br.key })}
                className={`p-2.5 rounded-xl border text-left transition-colors ${
                  active
                    ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--accent)]'
                    : 'bg-[var(--surface-1)] border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <div className="text-xs font-bold">{br.label}</div>
                <div className="text-[11px] font-mono-tabular mt-0.5">{br.score.toFixed(1).replace('.', ',')} pts</div>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-3 pt-1">
          <label className="text-xs text-[var(--text-secondary)]">Qtd. exata de erros (opcional):</label>
          <input
            type="number"
            min={0}
            max={99}
            value={safe.ii_error_count ?? ''}
            onChange={(e) => {
              const count = e.target.value === '' ? null : Math.max(0, parseInt(e.target.value, 10) || 0);
              const autoBracket: UniRvEssayRubric['ii_error_bracket'] =
                count === null
                  ? safe.ii_error_bracket
                  : count <= 3
                    ? '0-3'
                    : count <= 7
                      ? '4-7'
                      : count <= 10
                        ? '8-10'
                        : '11+';
              patch({ ii_error_count: count, ii_error_bracket: autoBracket });
            }}
            placeholder="Ex.: 2"
            className="w-20 rounded-xl bg-[var(--surface-1)] border border-[var(--border-hairline)] px-2.5 py-1.5 text-xs font-mono-tabular"
          />
        </div>
      </div>

      {/* III – Aspectos Estruturais (máx 4,0) */}
      <div className="p-4 rounded-2xl bg-[var(--surface-2)] border border-[var(--border-hairline)] space-y-2.5">
        <div className="flex items-center justify-between">
          <div>
            <div className="text-xs font-bold text-[var(--text-primary)]">III – Aspectos Estruturais</div>
            <div className="text-[11px] text-[var(--text-tertiary)]">Título, coesão, vocabulário, coerência e consistência</div>
          </div>
          <span className="text-sm font-mono-tabular font-bold text-[var(--accent)]">
            {computed.subIII.toFixed(1).replace('.', ',')} / 4,0
          </span>
        </div>

        <div className="space-y-2">
          <DecimalCriterionRow
            label="a) Título adequado e bem articulado"
            value={safe.iii_a_titulo}
            max={0.4}
            onChange={(v) => patch({ iii_a_titulo: v })}
          />
          <DecimalCriterionRow
            label="b) Coesão textual"
            value={safe.iii_b_coesao}
            max={0.8}
            onChange={(v) => patch({ iii_b_coesao: v })}
          />
          <DecimalCriterionRow
            label="c) Norma culta e precisão vocabular"
            value={safe.iii_c_norma_vocabulario}
            max={0.8}
            onChange={(v) => patch({ iii_c_norma_vocabulario: v })}
          />
          <DecimalCriterionRow
            label="d) Coerência e progressão de ideias"
            value={safe.iii_d_coerencia}
            max={1.0}
            onChange={(v) => patch({ iii_d_coerencia: v })}
          />
          <DecimalCriterionRow
            label="e) Consistência argumentativa"
            value={safe.iii_e_consistencia}
            max={1.0}
            onChange={(v) => patch({ iii_e_consistencia: v })}
          />
        </div>
      </div>

      {/* VI – Penalidade (-1,0) */}
      <div className="p-3.5 rounded-2xl bg-[var(--surface-2)] border border-[var(--border-hairline)]">
        <label className="flex items-start gap-2.5 text-xs cursor-pointer">
          <input
            type="checkbox"
            checked={Boolean(safe.vi_penalidade_citacao_copia)}
            onChange={(e) => patch({ vi_penalidade_citacao_copia: e.target.checked })}
            className="mt-0.5"
          />
          <div>
            <div className="font-semibold text-[var(--text-primary)]">VI – Penalidade (-1,0 ponto)</div>
            <div className="text-[11px] text-[var(--text-tertiary)]">
              Citação de autores/obras, cópia dos textos motivadores, filmes, sites ou programas de TV
            </div>
          </div>
        </label>
      </div>

      {/* Resumo ao vivo ANEXO III */}
      <div className="rounded-2xl bg-[var(--surface-2)] border border-[var(--border-hairline)] p-4 flex items-center justify-between gap-4">
        <div className="space-y-0.5">
          <div className="text-xs text-[var(--text-secondary)]">Nota final UniRV (ANEXO III)</div>
          <div className="text-[11px] text-[var(--text-tertiary)] font-mono-tabular">
            I ({computed.subI.toFixed(1)}) + II ({computed.subII.toFixed(1)}) + III ({computed.subIII.toFixed(1)})
            {computed.penalty < 0 ? ' − 1,0 (penalidade)' : ''}
            {computed.isEliminated && computed.eliminationReason ? ` · ${computed.eliminationReason}` : ''}
          </div>
        </div>
        <div
          className={`text-3xl font-mono-tabular font-bold ${
            computed.isEliminated ? 'text-[var(--semantic-error)]' : 'text-[var(--semantic-success)]'
          }`}
        >
          {computed.total.toFixed(1).replace('.', ',')} <span className="text-sm text-[var(--text-tertiary)]">/ 8,0</span>
        </div>
      </div>
    </div>
  );
}

export function UfgRubricForm({
  rubric,
  onChange,
  lineCount,
  onLineCountChange,
  essayTitle,
  onEssayTitleChange,
  status,
}: {
  rubric: UfgEssayRubric;
  onChange: (next: UfgEssayRubric) => void;
  lineCount: number | null;
  onLineCountChange: (val: number | null) => void;
  essayTitle: string;
  onEssayTitleChange: (val: string) => void;
  status?: string;
}) {
  const safe: UfgEssayRubric = {
    ...createDefaultUfgRubric(),
    ...rubric,
    board: 'UFG',
    criteria_1: { ...createDefaultUfgCriteria(), ...(rubric?.criteria_1 ?? {}) },
  };
  const computed = computeUfgEssayScore(safe, status);

  const patch = (partial: Partial<UfgEssayRubric>) => onChange({ ...safe, ...partial });
  const patchC1 = (partial: Partial<UfgEssayCriteria>) =>
    patch({ criteria_1: { ...safe.criteria_1, ...partial } });
  const patchC2 = (partial: Partial<UfgEssayCriteria>) =>
    patch({ criteria_2: { ...(safe.criteria_2 ?? createDefaultUfgCriteria()), ...partial } });

  const renderCriteriaBlock = (title: string, c: UfgEssayCriteria, onUpdate: (p: Partial<UfgEssayCriteria>) => void) => (
    <div className="p-3.5 rounded-2xl bg-[var(--surface-2)] border border-[var(--border-hairline)] space-y-2.5">
      <div className="flex items-center justify-between">
        <span className="text-xs font-bold">{title}</span>
        <span className="text-xs font-mono-tabular font-semibold text-[var(--accent)]">
          {(c.tema + c.genero + c.modalidade + c.coesao_coerencia).toFixed(1).replace('.', ',')} / 24,0
        </span>
      </div>
      <DecimalCriterionRow label="1. Tema e abordagem" value={c.tema} max={9} step={0.5} onChange={(v) => onUpdate({ tema: v })} />
      <DecimalCriterionRow label="2. Gênero textual" value={c.genero} max={5} step={0.5} onChange={(v) => onUpdate({ genero: v })} />
      <DecimalCriterionRow label="3. Modalidade escrita" value={c.modalidade} max={5} step={0.5} onChange={(v) => onUpdate({ modalidade: v })} />
      <DecimalCriterionRow
        label="4. Coesão e coerência"
        value={c.coesao_coerencia}
        max={5}
        step={0.5}
        onChange={(v) => onUpdate({ coesao_coerencia: v })}
      />
    </div>
  );

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 p-3.5 rounded-2xl bg-[var(--surface-2)] border border-[var(--border-hairline)]">
        <div className="sm:col-span-5">
          <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
            Título (opcional na UFG)
          </label>
          <input
            type="text"
            value={essayTitle}
            onChange={(e) => onEssayTitleChange(e.target.value)}
            placeholder="Se a proposta exigir título..."
            className="w-full rounded-xl bg-[var(--surface-1)] border border-[var(--border-hairline)] px-3 py-2 text-xs"
          />
        </div>
        <div className="sm:col-span-3">
          <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
            Nº de linhas (até 30)
          </label>
          <input
            type="number"
            min={0}
            max={40}
            aria-label="Número de linhas UFG"
            value={lineCount ?? ''}
            onChange={(e) =>
              onLineCountChange(e.target.value === '' ? null : Math.max(0, Math.min(40, parseInt(e.target.value, 10) || 0)))
            }
            placeholder="Ex.: 28"
            className="w-full rounded-xl bg-[var(--surface-1)] border border-[var(--border-hairline)] px-3 py-2 text-xs font-mono-tabular"
          />
        </div>
        <div className="sm:col-span-4">
          <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">Modo de correção</label>
          <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[var(--surface-1)] border border-[var(--border-hairline)]">
            <button
              type="button"
              onClick={() => patch({ use_two_graders: false })}
              className={`py-1.5 rounded-lg text-[11px] font-semibold transition-colors ${
                !safe.use_two_graders ? 'bg-[var(--accent)] text-[var(--accent-fg)]' : 'text-[var(--text-secondary)]'
              }`}
            >
              1 Corretor
            </button>
            <button
              type="button"
              onClick={() =>
                patch({
                  use_two_graders: true,
                  criteria_2: safe.criteria_2 ?? { ...safe.criteria_1 },
                })
              }
              className={`py-1.5 rounded-lg text-[11px] font-semibold transition-colors ${
                safe.use_two_graders ? 'bg-[var(--accent)] text-[var(--accent-fg)]' : 'text-[var(--text-secondary)]'
              }`}
            >
              2 Corretores
            </button>
          </div>
        </div>
      </div>

      {/* Eliminação UFG */}
      <div className="p-3 rounded-2xl bg-[var(--surface-2)] border border-[var(--border-hairline)] flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-medium text-[var(--text-secondary)]">Situação eliminatória (UFG):</span>
        <div className="flex flex-wrap gap-1.5">
          {[
            { value: null, label: 'Válida' },
            { value: 'fuga_tema', label: 'Fuga ao tema' },
            { value: 'letra_ilegivel', label: 'Ilegível' },
            { value: 'nao_prosa', label: 'Não prosa' },
            { value: 'em_branco', label: 'Em branco' },
          ].map((opt) => {
            const active = (safe.elimination_reason ?? null) === opt.value;
            return (
              <button
                key={String(opt.value)}
                type="button"
                onClick={() => patch({ elimination_reason: opt.value as UfgEssayRubric['elimination_reason'] })}
                className={`px-2.5 py-1 rounded-full text-[11px] font-medium border transition-colors ${
                  active
                    ? opt.value
                      ? 'bg-[var(--semantic-error)]/15 border-[var(--semantic-error)] text-[var(--semantic-error)]'
                      : 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--accent)]'
                    : 'border-[var(--border-hairline)] text-[var(--text-secondary)]'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      {!safe.elimination_reason && (
        <div className="space-y-3">
          {renderCriteriaBlock(
            safe.use_two_graders ? 'Corretor 1 (Banca UFG)' : 'Critérios UFG (0 a 24 pontos)',
            safe.criteria_1,
            patchC1
          )}
          {safe.use_two_graders &&
            renderCriteriaBlock('Corretor 2 (Média aritmética)', safe.criteria_2 ?? safe.criteria_1, patchC2)}
        </div>
      )}

      <div className="rounded-2xl bg-[var(--surface-2)] border border-[var(--border-hairline)] p-4 flex items-center justify-between gap-4">
        <div className="space-y-0.5">
          <div className="text-xs text-[var(--text-secondary)]">Nota final UFG (mínimo 10,0)</div>
          <div className="text-[11px] flex items-center gap-1.5">
            {computed.isEliminated ? (
              <span className="text-[var(--semantic-error)] flex items-center gap-1">
                <AlertTriangle className="w-3.5 h-3.5" /> Eliminada
              </span>
            ) : computed.belowMinCutoff ? (
              <span className="text-[var(--semantic-warning)] flex items-center gap-1">
                <AlertTriangle className="w-3.5 h-3.5" /> Abaixo da nota mínima (10,0)
              </span>
            ) : (
              <span className="text-[var(--semantic-success)] flex items-center gap-1">
                <CheckCircle2 className="w-3.5 h-3.5" /> Acima da nota mínima (10,0)
              </span>
            )}
          </div>
        </div>
        <div
          className={`text-3xl font-mono-tabular font-bold ${
            computed.isEliminated || computed.belowMinCutoff
              ? 'text-[var(--semantic-error)]'
              : 'text-[var(--semantic-success)]'
          }`}
        >
          {computed.total.toFixed(1).replace('.', ',')} <span className="text-sm text-[var(--text-tertiary)]">/ 24</span>
        </div>
      </div>
    </div>
  );
}

export function BoardRubricDetail({ essay }: { essay: Essay }) {
  const board: ExamBoard = essay.exam_board ?? 'ENEM';
  if (board === 'UNIRV') {
    const rubric = (essay.rubric_data?.board === 'UNIRV' ? essay.rubric_data : null) as UniRvEssayRubric | null;
    const computed = computeUniRvEssayScore(rubric, essay.line_count, essay.status);
    return (
      <div className="space-y-2.5">
        <div className="p-3 rounded-xl bg-[var(--surface-2)] text-xs space-y-1">
          {essay.essay_title && (
            <div>
              <span className="text-[var(--text-tertiary)]">Título: </span>
              <span className="font-semibold">{essay.essay_title}</span>
            </div>
          )}
          <div className="flex flex-wrap items-center gap-3 text-[11px] text-[var(--text-secondary)]">
            <span>Proposta: Opção {essay.theme_option || rubric?.theme_option || 'A'}</span>
            {essay.line_count ? <span>{essay.line_count} linhas (20–25)</span> : null}
          </div>
        </div>

        <div className="p-3 rounded-xl bg-[var(--surface-2)] space-y-1.5 text-xs">
          <div className="flex justify-between font-semibold">
            <span>I – Apresentação do Texto</span>
            <span className="font-mono-tabular">{computed.subI.toFixed(1).replace('.', ',')} / 1,0</span>
          </div>
          {rubric && (
            <div className="grid grid-cols-2 gap-1 text-[11px] text-[var(--text-secondary)]">
              <span>Adequação tema: {rubric.i_c_adequacao_tema.toFixed(1)}</span>
              <span>Letra legível: {rubric.i_d_letra_legivel.toFixed(1)}</span>
              <span>Margens: {rubric.i_e_margens.toFixed(1)}</span>
              <span>Rasuras: {rubric.i_f_rasuras.toFixed(1)}</span>
            </div>
          )}
        </div>

        <div className="p-3 rounded-xl bg-[var(--surface-2)] flex items-center justify-between text-xs">
          <div>
            <div className="font-semibold">II – Aspectos Gramaticais</div>
            {rubric && (
              <div className="text-[11px] text-[var(--text-secondary)]">
                Faixa {rubric.ii_error_bracket} erros
                {typeof rubric.ii_error_count === 'number' ? ` (${rubric.ii_error_count} desvios)` : ''}
              </div>
            )}
          </div>
          <span className="font-mono-tabular font-bold">{computed.subII.toFixed(1).replace('.', ',')} / 3,0</span>
        </div>

        <div className="p-3 rounded-xl bg-[var(--surface-2)] space-y-1.5 text-xs">
          <div className="flex justify-between font-semibold">
            <span>III – Aspectos Estruturais</span>
            <span className="font-mono-tabular">{computed.subIII.toFixed(1).replace('.', ',')} / 4,0</span>
          </div>
          {rubric && (
            <div className="grid grid-cols-2 gap-1 text-[11px] text-[var(--text-secondary)]">
              <span>Título: {rubric.iii_a_titulo.toFixed(1)} / 0,4</span>
              <span>Coesão: {rubric.iii_b_coesao.toFixed(1)} / 0,8</span>
              <span>Norma/Vocab.: {rubric.iii_c_norma_vocabulario.toFixed(1)} / 0,8</span>
              <span>Coerência: {rubric.iii_d_coerencia.toFixed(1)} / 1,0</span>
              <span>Consistência: {rubric.iii_e_consistencia.toFixed(1)} / 1,0</span>
            </div>
          )}
        </div>

        {computed.penalty < 0 && (
          <div className="p-2.5 rounded-xl bg-[var(--semantic-error)]/10 text-[var(--semantic-error)] text-xs font-semibold flex justify-between">
            <span>VI – Penalidade (citação/cópia)</span>
            <span className="font-mono-tabular">-1,0</span>
          </div>
        )}
      </div>
    );
  }

  if (board === 'UFG') {
    const rubric = (essay.rubric_data?.board === 'UFG' ? essay.rubric_data : null) as UfgEssayRubric | null;
    const computed = computeUfgEssayScore(rubric, essay.status);
    const items = [
      { label: 'Tema e abordagem', val: computed.avgCriteria.tema, max: 9 },
      { label: 'Gênero textual', val: computed.avgCriteria.genero, max: 5 },
      { label: 'Modalidade escrita', val: computed.avgCriteria.modalidade, max: 5 },
      { label: 'Coesão e coerência', val: computed.avgCriteria.coesao_coerencia, max: 5 },
    ];
    return (
      <div className="space-y-2.5">
        {(essay.essay_title || essay.line_count) && (
          <div className="p-3 rounded-xl bg-[var(--surface-2)] text-xs flex flex-wrap gap-3 text-[var(--text-secondary)]">
            {essay.essay_title && <span>Título: <strong className="text-[var(--text-primary)]">{essay.essay_title}</strong></span>}
            {essay.line_count ? <span>{essay.line_count} linhas (máx. 30)</span> : null}
            {rubric?.use_two_graders && <span>Média de 2 corretores</span>}
          </div>
        )}
        {items.map((it) => (
          <div key={it.label} className="p-3 rounded-xl bg-[var(--surface-2)] flex items-center justify-between text-xs">
            <span className="font-semibold">{it.label}</span>
            <span className="font-mono-tabular font-bold">
              {it.val.toFixed(1).replace('.', ',')} <span className="text-[var(--text-tertiary)]">/ {it.max}</span>
            </span>
          </div>
        ))}
      </div>
    );
  }

  if (board === 'FUVEST') {
    const rubric = (essay.rubric_data?.board === 'FUVEST' ? essay.rubric_data : null) as FuvestEssayRubric | null;
    const computed = computeFuvestEssayScore(rubric, essay.status);
    const maxLevel = computed.rubricVersion === 'simulado_2025' ? 3 : 4;
    const generoLabels: Record<FuvestEssayRubric['genero'], string> = {
      dissertativo_argumentativo: 'Dissertativo-argumentativo',
      carta: 'Carta',
      narrativo: 'Texto narrativo',
      outro: rubric?.genero_outro?.trim() ? `Outro (${rubric.genero_outro.trim()})` : 'Outro gênero',
    };
    const zeroMeta = FUVEST_ZERO_REASONS.find((r) => r.value === computed.zeroReason);
    return (
      <div className="space-y-2.5">
        <div className="p-3 rounded-xl bg-[var(--surface-2)] text-xs space-y-1">
          {essay.essay_title && (
            <div>
              <span className="text-[var(--text-tertiary)]">Título: </span>
              <span className="font-semibold">{essay.essay_title}</span>
            </div>
          )}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[var(--text-secondary)]">
            <span>Proposta {rubric?.proposta ?? 1}</span>
            <span>· {generoLabels[rubric?.genero ?? 'dissertativo_argumentativo']}</span>
            <span>· {computed.rubricVersion === 'simulado_2025' ? 'Simulado 2025 (1–3)' : 'Guia 2027 (1–4)'}</span>
            {essay.line_count ? <span>· {essay.line_count} linhas</span> : null}
            {computed.grader3Raw !== null ? (
              <span>· 3 correções (discrepância)</span>
            ) : computed.grader2Raw !== null ? (
              <span>· Média de 2 corretores</span>
            ) : null}
          </div>
        </div>

        {computed.isEliminated && (
          <div className="p-3 rounded-xl bg-[var(--semantic-error)]/12 border border-[var(--semantic-error)]/40 text-[var(--semantic-error)] text-xs space-y-0.5">
            <div className="font-bold flex items-center gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5" /> Zerada — elimina da FUVEST
            </div>
            {zeroMeta && <div className="text-[11px] opacity-90">{zeroMeta.label}: {zeroMeta.description}</div>}
          </div>
        )}

        {FUVEST_ESSAY_CRITERIA_META.map((cm) => {
          const item = computed.perCriterion[cm.key];
          const maxWeighted = cm.weight * maxLevel;
          return (
            <div key={cm.key} className="p-3 rounded-xl bg-[var(--surface-2)] flex items-center justify-between gap-3 text-xs">
              <div className="min-w-0">
                <div className="font-semibold">
                  {cm.code}. {cm.short}
                </div>
                <div className="text-[10px] text-[var(--text-tertiary)]">
                  Peso {cm.weight} · Nível médio {item.level.toFixed(1).replace('.', ',')} / {maxLevel}
                </div>
              </div>
              <span className="font-mono-tabular font-bold shrink-0">
                {item.weighted.toFixed(1).replace('.', ',')} <span className="text-[var(--text-tertiary)]">/ {maxWeighted}</span>
              </span>
            </div>
          );
        })}

        <div className="p-3 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] flex items-center justify-between text-xs">
          <div>
            <div className="font-semibold">Soma ponderada (S = {computed.weightedRaw.toFixed(1).replace('.', ',')} / {computed.weightedMax})</div>
            <div className="text-[10px] text-[var(--text-tertiary)]">Nota /50 é estimativa (conversão proporcional)</div>
          </div>
          <span className="font-mono-tabular font-bold text-sm text-[var(--accent)]">
            {computed.total50.toFixed(1).replace('.', ',')} / 50
          </span>
        </div>
      </div>
    );
  }

  return null;
}

export function FuvestRubricForm({
  rubric,
  onChange,
  lineCount,
  onLineCountChange,
  essayTitle,
  onEssayTitleChange,
  status,
}: {
  rubric: FuvestEssayRubric;
  onChange: (next: FuvestEssayRubric) => void;
  lineCount: number | null;
  onLineCountChange: (val: number | null) => void;
  essayTitle: string;
  onEssayTitleChange: (val: string) => void;
  status?: string;
}) {
  const safe: FuvestEssayRubric = {
    ...createDefaultFuvestRubric(),
    ...(rubric ?? {}),
    board: 'FUVEST',
    criteria_1: {
      ...createDefaultFuvestCriteria(),
      ...(rubric?.criteria_1 ?? {}),
    },
  };
  const maxLevel: 3 | 4 = safe.rubric_version === 'simulado_2025' ? 3 : 4;
  const levels = maxLevel === 3 ? ([1, 2, 3] as const) : ([1, 2, 3, 4] as const);
  const computed = computeFuvestEssayScore(safe, status);

  const patch = (partial: Partial<FuvestEssayRubric>) => onChange({ ...safe, ...partial });

  const clampCriteriaToMax = (c: FuvestEssayCriteria, nextMax: 3 | 4): FuvestEssayCriteria => ({
    tema_coletanea_autoria: Math.min(nextMax, Math.max(1, c.tema_coletanea_autoria)),
    tipo_genero: Math.min(nextMax, Math.max(1, c.tipo_genero)),
    coesao_coerencia: Math.min(nextMax, Math.max(1, c.coesao_coerencia)),
    norma_vocabulario: Math.min(nextMax, Math.max(1, c.norma_vocabulario)),
  });

  const handleVersionChange = (ver: FuvestEssayRubric['rubric_version']) => {
    const nextMax: 3 | 4 = ver === 'simulado_2025' ? 3 : 4;
    patch({
      rubric_version: ver,
      criteria_1: clampCriteriaToMax(safe.criteria_1, nextMax),
      criteria_2: safe.criteria_2 ? clampCriteriaToMax(safe.criteria_2, nextMax) : null,
      criteria_3: safe.criteria_3 ? clampCriteriaToMax(safe.criteria_3, nextMax) : null,
    });
  };

  const patchGraderCriteria = (
    slot: 'criteria_1' | 'criteria_2' | 'criteria_3',
    key: keyof FuvestEssayCriteria,
    level: number
  ) => {
    const base =
      slot === 'criteria_1'
        ? safe.criteria_1
        : slot === 'criteria_2'
          ? safe.criteria_2 ?? safe.criteria_1
          : safe.criteria_3 ?? safe.criteria_1;
    patch({
      [slot]: {
        ...base,
        [key]: level,
      },
    });
  };

  const renderCriteriaBlock = (
    heading: string,
    slot: 'criteria_1' | 'criteria_2' | 'criteria_3',
    c: FuvestEssayCriteria
  ) => {
    const rawSlot =
      c.tema_coletanea_autoria * 3 +
      c.tipo_genero * 2 +
      c.coesao_coerencia * 3 +
      c.norma_vocabulario * 2;
    return (
      <div className="p-3.5 rounded-2xl bg-[var(--surface-2)] border border-[var(--border-hairline)] space-y-2.5">
        <div className="flex items-center justify-between">
          <span className="text-xs font-bold text-[var(--text-primary)]">{heading}</span>
          <span className="text-xs font-mono-tabular font-semibold text-[var(--accent)]">
            S = {rawSlot} / {maxLevel * 10}
          </span>
        </div>
        <div className="space-y-2.5">
          {FUVEST_ESSAY_CRITERIA_META.map((cm) => {
            const currentLevel = Math.min(maxLevel, Math.max(1, c[cm.key] ?? 3)) as 1 | 2 | 3 | 4;
            const descMap =
              safe.rubric_version === 'simulado_2025'
                ? cm.levelsSimulado2025
                : cm.levelsGuia2027;
            const selectedDesc =
              descMap[currentLevel as keyof typeof descMap] ?? '';
            return (
              <div
                key={`${slot}-${cm.key}`}
                className="p-3 rounded-xl bg-[var(--surface-1)] border border-[var(--border-hairline)] space-y-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-xs font-bold text-[var(--text-primary)]">
                        {cm.code}. {cm.title}
                      </span>
                      <span className="px-1.5 py-0.5 rounded-md bg-[var(--accent-soft)] text-[var(--accent)] text-[10px] font-bold">
                        Peso {cm.weight}
                      </span>
                    </div>
                    {selectedDesc && (
                      <div className="text-[11px] text-[var(--text-secondary)] mt-0.5 leading-snug">
                        {selectedDesc}
                      </div>
                    )}
                  </div>
                  <div className="text-xs font-mono-tabular font-bold text-[var(--accent)] shrink-0">
                    {currentLevel * cm.weight}/{maxLevel * cm.weight}
                  </div>
                </div>
                <div className={`grid ${maxLevel === 4 ? 'grid-cols-4' : 'grid-cols-3'} gap-1.5`}>
                  {levels.map((lvl) => {
                    const active = currentLevel === lvl;
                    const tooltip = descMap[lvl as keyof typeof descMap] ?? `Nível ${lvl}`;
                    return (
                      <button
                        key={lvl}
                        type="button"
                        title={tooltip}
                        onClick={() => patchGraderCriteria(slot, cm.key, lvl)}
                        className={`py-1.5 px-2 rounded-lg text-xs font-semibold border transition-colors ${
                          active
                            ? 'bg-[var(--accent)] text-[var(--accent-fg)] border-[var(--accent)]'
                            : 'bg-[var(--surface-2)] border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        Nível {lvl}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-4">
      {/* Alertas didáticos fixos FUVEST */}
      <div className="space-y-2">
        <div className="p-3 rounded-2xl bg-[#F59E0B]/10 border border-[#F59E0B]/30 text-xs flex items-start gap-2 text-[var(--text-primary)]">
          <Info className="w-4 h-4 text-[#F59E0B] shrink-0 mt-0.5" />
          <span>Marque a proposta escolhida na folha. Sem marcação a nota é zero.</span>
        </div>
        {safe.genero === 'carta' && (
          <div className="p-3 rounded-2xl bg-[var(--semantic-warning)]/12 border border-[var(--semantic-warning)]/35 text-xs flex items-start gap-2 text-[var(--text-primary)]">
            <AlertTriangle className="w-4 h-4 text-[var(--semantic-warning)] shrink-0 mt-0.5" />
            <span>Assine apenas com o termo pedido pela proposta (ex.: &apos;Nome&apos;). Nunca se identifique.</span>
          </div>
        )}
      </div>

      {/* Proposta, Gênero, Escala e Correção */}
      <div className="p-3.5 rounded-2xl bg-[var(--surface-2)] border border-[var(--border-hairline)] space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
          <div className="sm:col-span-4">
            <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
              Proposta escolhida *
            </label>
            <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[var(--surface-1)] border border-[var(--border-hairline)]">
              {([1, 2] as const).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => patch({ proposta: p })}
                  className={`py-1.5 rounded-lg text-[11px] font-semibold transition-colors ${
                    safe.proposta === p ? 'bg-[var(--accent)] text-[var(--accent-fg)]' : 'text-[var(--text-secondary)]'
                  }`}
                >
                  Proposta {p}
                </button>
              ))}
            </div>
          </div>

          <div className="sm:col-span-8">
            <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
              Gênero textual da proposta
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1 p-1 rounded-xl bg-[var(--surface-1)] border border-[var(--border-hairline)]">
              {[
                { value: 'dissertativo_argumentativo' as const, label: 'Dissertativo' },
                { value: 'carta' as const, label: 'Carta' },
                { value: 'narrativo' as const, label: 'Narrativo' },
                { value: 'outro' as const, label: 'Outro' },
              ].map((g) => (
                <button
                  key={g.value}
                  type="button"
                  onClick={() => patch({ genero: g.value })}
                  className={`py-1.5 px-2 rounded-lg text-[11px] font-semibold transition-colors ${
                    safe.genero === g.value
                      ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                      : 'text-[var(--text-secondary)]'
                  }`}
                >
                  {g.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {safe.genero === 'outro' && (
          <div>
            <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
              Especificar gênero textual
            </label>
            <input
              type="text"
              value={safe.genero_outro ?? ''}
              onChange={(e) => patch({ genero_outro: e.target.value })}
              placeholder="Ex.: Crônica, manifesto, relato..."
              className="w-full rounded-xl bg-[var(--surface-1)] border border-[var(--border-hairline)] px-3 py-2 text-xs"
            />
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
          <div className="sm:col-span-5">
            <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
              Título (opcional)
            </label>
            <input
              type="text"
              value={essayTitle}
              onChange={(e) => onEssayTitleChange(e.target.value)}
              placeholder="Ex.: O espelho da sociedade"
              className="w-full rounded-xl bg-[var(--surface-1)] border border-[var(--border-hairline)] px-3 py-2 text-xs"
            />
          </div>
          <div className="sm:col-span-3">
            <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
              Nº linhas (opcional · não elimina)
            </label>
            <input
              type="number"
              min={0}
              max={40}
              aria-label="Número de linhas FUVEST"
              value={lineCount ?? ''}
              onChange={(e) =>
                onLineCountChange(
                  e.target.value === '' ? null : Math.max(0, Math.min(40, parseInt(e.target.value, 10) || 0))
                )
              }
              placeholder="Sem mínimo"
              className="w-full rounded-xl bg-[var(--surface-1)] border border-[var(--border-hairline)] px-3 py-2 text-xs font-mono-tabular"
            />
          </div>
          <div className="sm:col-span-4">
            <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
              Escala da grade
            </label>
            <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[var(--surface-1)] border border-[var(--border-hairline)]">
              <button
                type="button"
                onClick={() => handleVersionChange('guia_2027')}
                className={`py-1.5 rounded-lg text-[11px] font-semibold transition-colors ${
                  safe.rubric_version === 'guia_2027'
                    ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                    : 'text-[var(--text-secondary)]'
                }`}
              >
                Guia 2027 (1–4)
              </button>
              <button
                type="button"
                onClick={() => handleVersionChange('simulado_2025')}
                className={`py-1.5 rounded-lg text-[11px] font-semibold transition-colors ${
                  safe.rubric_version === 'simulado_2025'
                    ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                    : 'text-[var(--text-secondary)]'
                }`}
              >
                Simulado 2025 (1–3)
              </button>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-[var(--border-hairline)]">
          <span className="text-[11px] font-medium text-[var(--text-secondary)]">Correção:</span>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => patch({ use_two_graders: false, criteria_3: null })}
              className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border transition-colors ${
                !safe.use_two_graders
                  ? 'bg-[var(--accent)] text-[var(--accent-fg)] border-[var(--accent)]'
                  : 'bg-[var(--surface-1)] border-[var(--border-hairline)] text-[var(--text-secondary)]'
              }`}
            >
              1 Corretor
            </button>
            <button
              type="button"
              onClick={() =>
                patch({
                  use_two_graders: true,
                  criteria_2: safe.criteria_2 ?? { ...safe.criteria_1 },
                })
              }
              className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border transition-colors ${
                safe.use_two_graders
                  ? 'bg-[var(--accent)] text-[var(--accent-fg)] border-[var(--accent)]'
                  : 'bg-[var(--surface-1)] border-[var(--border-hairline)] text-[var(--text-secondary)]'
              }`}
            >
              2 Corretores
            </button>
            {safe.use_two_graders && (
              <button
                type="button"
                onClick={() =>
                  patch({
                    criteria_3: safe.criteria_3 ? null : { ...safe.criteria_1 },
                  })
                }
                className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border transition-colors ${
                  safe.criteria_3
                    ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--accent)]'
                    : 'bg-[var(--surface-1)] border-[var(--border-hairline)] text-[var(--text-secondary)]'
                }`}
              >
                {safe.criteria_3 ? '✓ 3ª correção ativa' : '+ 3ª correção (discrepância)'}
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Causas de Nota Zero FUVEST */}
      <div className="p-3.5 rounded-2xl bg-[var(--surface-2)] border border-[var(--border-hairline)] space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-[var(--text-secondary)]">
            Situações que levam à nota zero (elimina da FUVEST)
          </span>
          {safe.zero_reason && (
            <button
              type="button"
              onClick={() => patch({ zero_reason: null })}
              className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--surface-1)] border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              Limpar (redação válida)
            </button>
          )}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
          {FUVEST_ZERO_REASONS.map((zr) => {
            const active = safe.zero_reason === zr.value;
            return (
              <button
                key={zr.value}
                type="button"
                onClick={() =>
                  patch({ zero_reason: active ? null : (zr.value as FuvestZeroReason) })
                }
                className={`p-2 rounded-xl border text-left transition-colors ${
                  active
                    ? 'bg-[var(--semantic-error)]/12 border-[var(--semantic-error)] text-[var(--semantic-error)]'
                    : 'bg-[var(--surface-1)] border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <div className="text-[11px] font-semibold">{zr.label}</div>
                <div className="text-[10px] opacity-80 leading-snug mt-0.5">{zr.description}</div>
              </button>
            );
          })}
        </div>
      </div>

      {computed.isEliminated ? (
        <div className="p-3.5 rounded-2xl bg-[var(--semantic-error)]/12 border border-[var(--semantic-error)]/40 text-xs text-[var(--semantic-error)] flex items-center gap-2 font-semibold">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>Zerada — elimina da FUVEST. Os 4 quesitos são desconsiderados enquanto uma causa de zero estiver marcada.</span>
        </div>
      ) : (
        <div className="space-y-3">
          {renderCriteriaBlock(
            safe.use_two_graders ? 'Corretor 1' : `4 Quesitos FUVEST (${maxLevel === 3 ? 'Simulado 2025 · 1–3' : 'Guia 2027 · 1–4'})`,
            'criteria_1',
            safe.criteria_1
          )}
          {safe.use_two_graders &&
            renderCriteriaBlock('Corretor 2', 'criteria_2', safe.criteria_2 ?? safe.criteria_1)}
          {safe.use_two_graders &&
            safe.criteria_3 &&
            renderCriteriaBlock('3ª correção (discrepância)', 'criteria_3', safe.criteria_3)}
        </div>
      )}

      {/* Resumo da nota ao vivo */}
      <div className="rounded-2xl bg-[var(--surface-2)] border border-[var(--border-hairline)] p-4 flex items-center justify-between gap-4">
        <div className="space-y-0.5">
          <div className="text-xs font-semibold text-[var(--text-primary)]">
            Nota Redação FUVEST — estimativa (conversão proporcional)
          </div>
          <div className="text-[11px] flex items-center gap-1.5">
            {computed.isEliminated ? (
              <span className="text-[var(--semantic-error)] flex items-center gap-1 font-semibold">
                <AlertTriangle className="w-3.5 h-3.5" /> Zerada — elimina da FUVEST
              </span>
            ) : (
              <span className="text-[var(--text-secondary)] flex items-center gap-1">
                <CheckCircle2 className="w-3.5 h-3.5 text-[#F59E0B]" /> Soma ponderada S = {computed.weightedRaw.toFixed(1).replace('.', ',')} / {computed.weightedMax} (pesos 3-2-3-2)
              </span>
            )}
          </div>
        </div>
        <div className="text-right shrink-0">
          <div className={`text-3xl font-mono-tabular font-bold ${computed.isEliminated ? 'text-[var(--semantic-error)]' : 'text-[#F59E0B]'}`}>
            {computed.total50.toFixed(1).replace('.', ',')} <span className="text-sm text-[var(--text-tertiary)]">/ 50</span>
          </div>
          <div className="text-[10px] text-[var(--text-tertiary)]">estimativa</div>
        </div>
      </div>
    </div>
  );
}
