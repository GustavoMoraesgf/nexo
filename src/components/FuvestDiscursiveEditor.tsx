import React, { useEffect, useMemo, useState } from 'react';
import { AlertCircle, AlertTriangle, ChevronDown, ChevronUp, Plus, Save, Trash2 } from 'lucide-react';
import { api } from '../lib/api';
import { computeFuvestDayScore, getExamBlockMeta } from '../shared/rules';
import { useAppStore } from '../stores/useAppStore';
import type { Exam, ExamArea, ExamBlock, ExamDiscursiveItem, FuvestPhase } from '../shared/types';

interface QuestionRowDraft {
  key: string;
  area: ExamArea;
  question_number: number;
  useSubitems: boolean;
  directPoints: string;
  subitems: Array<{ label: string; points: string }>;
  my_answer: string;
  expected_answer: string;
  discount_reason: string;
  notes: string;
  self_assessed: boolean;
  expanded: boolean;
}

const DISCOUNT_REASONS = [
  { value: '', label: 'Nenhum motivo registrado' },
  { value: 'lacuna', label: 'Lacuna de conteúdo' },
  { value: 'nao_respondeu', label: 'Não respondeu ao que foi pedido' },
  { value: 'faltou_justificar', label: 'Faltou justificar / resolução incompleta' },
  { value: 'leitura_obrigatoria', label: 'Obra / Leitura obrigatória' },
  { value: 'gramatica', label: 'Gramática / norma culta' },
  { value: 'desatencao', label: 'Desatenção' },
] as const;

function buildInitialDrafts(blocks: ExamBlock[], existingItems: ExamDiscursiveItem[]): QuestionRowDraft[] {
  const byAreaQ = new Map<string, ExamDiscursiveItem[]>();
  for (const it of existingItems) {
    const k = `${it.area}:${it.question_number}`;
    const list = byAreaQ.get(k) ?? [];
    list.push(it);
    byAreaQ.set(k, list);
  }

  const rows: QuestionRowDraft[] = [];
  for (const blk of blocks) {
    const startQ = blk.start_question && blk.start_question > 0 ? blk.start_question : 1;
    const count = Math.max(0, blk.questions || 0);
    for (let i = 0; i < count; i++) {
      const qNum = startQ + i;
      const k = `${blk.area}:${qNum}`;
      const found = byAreaQ.get(k) ?? [];
      const subRows = found.filter((x) => Boolean(x.subitem));
      const useSubitems = subRows.length > 0;
      const first = found[0];
      rows.push({
        key: k,
        area: blk.area,
        question_number: qNum,
        useSubitems,
        directPoints: !useSubitems && first?.points !== null && first?.points !== undefined ? String(first.points) : '',
        subitems: useSubitems
          ? subRows.map((s) => ({
              label: s.subitem || 'a',
              points: s.points !== null && s.points !== undefined ? String(s.points) : '',
            }))
          : [
              { label: 'a', points: '' },
              { label: 'b', points: '' },
            ],
        my_answer: first?.my_answer || '',
        expected_answer: first?.expected_answer || '',
        discount_reason: first?.discount_reason || '',
        notes: first?.notes || '',
        self_assessed: first ? Number(first.self_assessed ?? 1) === 1 : true,
        expanded: Boolean(first?.my_answer || first?.expected_answer || first?.discount_reason || first?.notes),
      });
    }
  }
  return rows;
}

function getRowPoints(row: QuestionRowDraft): number | null {
  if (row.useSubitems) {
    const filled = row.subitems.filter((s) => s.points.trim() !== '' && Number.isFinite(Number(s.points)));
    if (filled.length === 0) return null;
    const sum = filled.reduce((acc, s) => acc + Math.max(0, Number(s.points)), 0);
    return Math.min(5, Math.round(sum * 100) / 100);
  }
  if (row.directPoints.trim() === '' || !Number.isFinite(Number(row.directPoints))) return null;
  return Math.max(0, Math.min(5, Math.round(Number(row.directPoints) * 100) / 100));
}

export function FuvestDiscursiveEditor({
  exam,
  onSaved,
  onToast,
}: {
  exam: Exam;
  onSaved: (updated: Exam) => void;
  onToast: (msg: string, tone?: 'success' | 'error' | 'info') => void;
}) {
  const { bumpData } = useAppStore();
  const phase: FuvestPhase = exam.fuvest_phase || 'fase2_dia2';
  const blocks = exam.blocks ?? [];
  const [drafts, setDrafts] = useState<QuestionRowDraft[]>(() =>
    buildInitialDrafts(blocks, exam.discursive_items ?? [])
  );
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setDrafts(buildInitialDrafts(exam.blocks ?? [], exam.discursive_items ?? []));
  }, [exam.id, exam.updated_at, exam.blocks?.length, exam.discursive_items?.length]);

  const liveStats = useMemo(() => {
    const synthesizedItems: ExamDiscursiveItem[] = [];
    let anyScored = false;
    for (const r of drafts) {
      const pts = getRowPoints(r);
      if (pts !== null) {
        anyScored = true;
        synthesizedItems.push({
          id: 0,
          exam_id: exam.id,
          area: r.area,
          question_number: r.question_number,
          subitem: null,
          points: pts,
          max_points: 5,
          self_assessed: r.self_assessed ? 1 : 0,
          created_at: 0,
          updated_at: 0,
        });
      }
    }
    const calc = computeFuvestDayScore({
      phase,
      blocks,
      discursiveItems: anyScored ? synthesizedItems : [],
      essayTotal: exam.essay_total,
    });
    return { calc, anyScored };
  }, [drafts, phase, blocks, exam.id, exam.essay_total]);

  const updateRow = (key: string, updater: (prev: QuestionRowDraft) => QuestionRowDraft) => {
    setDrafts((prev) => prev.map((r) => (r.key === key ? updater(r) : r)));
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const itemsPayload: Array<{
        area: ExamArea;
        question_number: number;
        subitem: string | null;
        points: number | null;
        max_points: number;
        self_assessed: boolean;
        my_answer: string | null;
        expected_answer: string | null;
        discount_reason: string | null;
        notes: string | null;
      }> = [];

      for (const r of drafts) {
        if (r.useSubitems) {
          const validSubs = r.subitems.filter((s) => s.label.trim().length > 0);
          let runningSum = 0;
          validSubs.forEach((s, idx) => {
            const raw = s.points.trim() === '' ? null : Number(s.points);
            if (raw !== null && (!Number.isFinite(raw) || raw < 0 || raw > 5)) {
              throw new Error(`Q.${r.question_number}(${s.label}) deve ficar entre 0 e 5 pontos.`);
            }
            if (raw !== null) runningSum += raw;
            const capped = raw !== null ? Math.round(Math.max(0, Math.min(5, raw)) * 100) / 100 : null;
            itemsPayload.push({
              area: r.area,
              question_number: r.question_number,
              subitem: s.label.trim(),
              points: capped,
              max_points: 5,
              self_assessed: r.self_assessed,
              my_answer: idx === 0 ? r.my_answer || null : null,
              expected_answer: idx === 0 ? r.expected_answer || null : null,
              discount_reason: idx === 0 ? r.discount_reason || null : null,
              notes: idx === 0 ? r.notes || null : null,
            });
          });
          if (runningSum > 5) {
            throw new Error(`A soma dos subitens da Q.${r.question_number} ultrapassou 5,0 pontos.`);
          }
        } else {
          const raw = r.directPoints.trim() === '' ? null : Number(r.directPoints);
          if (raw !== null && (!Number.isFinite(raw) || raw < 0 || raw > 5)) {
            throw new Error(`Nota da Q.${r.question_number} deve ficar entre 0 e 5 pontos.`);
          }
          const hasAnyContent =
            raw !== null || r.my_answer.trim() || r.expected_answer.trim() || r.discount_reason.trim() || r.notes.trim();
          if (hasAnyContent) {
            itemsPayload.push({
              area: r.area,
              question_number: r.question_number,
              subitem: null,
              points: raw !== null ? Math.round(raw * 100) / 100 : null,
              max_points: 5,
              self_assessed: r.self_assessed,
              my_answer: r.my_answer || null,
              expected_answer: r.expected_answer || null,
              discount_reason: r.discount_reason || null,
              notes: r.notes || null,
            });
          }
        }
      }

      const updated = await api.put<Exam>(`/exams/${exam.id}/discursive-items`, {
        items: itemsPayload,
        status: liveStats.anyScored ? 'done' : 'in_progress',
      });
      onSaved(updated);
      onToast('Notas discursivas salvas!', 'success');
    } catch (err) {
      onToast((err as Error).message || 'Não foi possível salvar as notas discursivas.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleRegisterError = async (row: QuestionRowDraft) => {
    const areaMeta = getExamBlockMeta(row.area);
    const pts = getRowPoints(row);
    const reasonMapped =
      row.discount_reason === 'desatencao'
        ? 'desatencao'
        : row.discount_reason === 'interpretacao'
          ? 'interpretacao'
          : 'lacuna';
    try {
      await api.post('/errors', {
        origin: exam.name,
        exam_id: exam.id,
        board: 'FUVEST',
        area: row.area,
        question_number: row.question_number,
        topic: `${areaMeta.short} · Questão discursiva ${row.question_number}${pts !== null ? ` (${pts}/5 pts)` : ''}`,
        reason: reasonMapped,
        action_plan: row.expected_answer.trim() || row.notes.trim() || 'Refazer questão discursiva com foco na grade esperada.',
        error_date: exam.date,
      });
      bumpData();
      onToast(`Erro da Q.${row.question_number} registrado no Caderno de Erros (FUVEST)!`, 'success');
    } catch (err) {
      onToast((err as Error).message || 'Erro ao registrar no Caderno de Erros.', 'error');
    }
  };

  const groupedByBlock = useMemo(() => {
    return blocks.map((blk) => ({
      block: blk,
      meta: getExamBlockMeta(blk.area),
      rows: drafts.filter((d) => d.area === blk.area),
    }));
  }, [blocks, drafts]);

  return (
    <div className="space-y-4">
      <div className="rounded-[20px] liquid-glass p-4 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-display font-bold">
              {phase === 'fase2_dia1' ? 'Questões Discursivas — Dia 1 (0 a 5 pts cada)' : 'Questões Discursivas — Dia 2 (0 a 5 pts cada)'}
            </h3>
            <p className="text-[11px] text-[var(--text-secondary)]">
              Lançamento por questão ou subitens (a, b, c). Em questões com cálculo, registre a resolução e a grade esperada.
              {exam.fuvest_format === 'v2028' && ' · Regra v2028 (pressuposto até o guia 2028).'}
            </p>
          </div>
          <div className="text-right font-mono-tabular">
            <div className="text-lg font-bold text-[#F59E0B]">
              {liveStats.calc.rawPoints !== null ? `${liveStats.calc.rawPoints.toFixed(1).replace('.', ',')} / ${liveStats.calc.maxRawPoints}` : `— / ${liveStats.calc.maxRawPoints}`}
            </div>
            <div className="text-[11px] text-[var(--text-secondary)]">
              {phase === 'fase2_dia1'
                ? `Questões: ${liveStats.calc.questionsNormalized50 ?? '—'}/50 · Total dia: ${liveStats.calc.dayTotal100 ?? '—'}/100`
                : `Dia 2 normalizado: ${liveStats.calc.dayTotal100 ?? '—'}/100`}
            </div>
          </div>
        </div>

        {liveStats.anyScored && liveStats.calc.hasZeroQuestions && (
          <div className="rounded-xl border border-[var(--semantic-error)]/40 bg-[var(--semantic-error)]/10 px-3 py-2 flex items-center gap-2 text-xs text-[var(--semantic-error)]">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>Pontuação zero no conjunto das questões deste dia elimina do vestibular FUVEST.</span>
          </div>
        )}
      </div>

      {groupedByBlock.map(({ block, meta, rows }) => {
        const blockRaw = rows.reduce((acc, r) => acc + (getRowPoints(r) ?? 0), 0);
        const blockMax = block.questions * 5;
        return (
          <div key={block.id} className="rounded-[20px] liquid-glass p-4 space-y-3">
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-[var(--border-hairline)]">
              <div className="flex items-center gap-2">
                <span className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: meta.color }} />
                <span className="text-sm font-bold">{meta.name}</span>
                <span className="text-[11px] text-[var(--text-tertiary)] font-mono-tabular">({block.questions} q.)</span>
              </div>
              <span className="text-xs font-mono-tabular font-semibold">
                {blockRaw.toFixed(1).replace('.', ',')} / {blockMax} pts
              </span>
            </div>

            <div className="space-y-2.5">
              {rows.map((row) => {
                const pts = getRowPoints(row);
                const pct = pts !== null ? Math.round((pts / 5) * 100) : 0;
                return (
                  <div key={row.key} className="rounded-xl bg-[var(--surface-2)]/65 border border-[var(--border-hairline)] p-3 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="text-xs font-mono-tabular font-bold shrink-0">Q.{String(row.question_number).padStart(2, '0')}</span>
                        <div className="w-20 h-1.5 rounded-full bg-[var(--surface-3)] overflow-hidden hidden sm:block">
                          <div className="h-full rounded-full bg-[#F59E0B] transition-all" style={{ width: `${pct}%` }} />
                        </div>
                        <button
                          type="button"
                          onClick={() => updateRow(row.key, (p) => ({ ...p, useSubitems: !p.useSubitems }))}
                          className="text-[11px] px-2 py-0.5 rounded-md border border-[var(--border-hairline)] bg-[var(--surface-1)] hover:border-[#F59E0B] whitespace-nowrap"
                        >
                          {row.useSubitems ? 'Nota única (0–5)' : 'Subitens (a, b, c)'}
                        </button>
                      </div>

                      <div className="flex items-center gap-2">
                        {!row.useSubitems && (
                          <div className="flex items-center gap-1.5">
                            <input
                              type="number"
                              min={0}
                              max={5}
                              step="0.5"
                              placeholder="0–5"
                              aria-label={`Nota Q.${row.question_number}`}
                              value={row.directPoints}
                              onChange={(e) => {
                                const val = e.target.value;
                                if (val !== '' && Number(val) > 5) return;
                                updateRow(row.key, (p) => ({ ...p, directPoints: val }));
                              }}
                              className="w-20 rounded-lg bg-[var(--surface-1)] border border-[var(--border-hairline)] px-2.5 py-1 text-xs font-mono-tabular text-right"
                            />
                            <span className="text-[11px] text-[var(--text-tertiary)] font-mono-tabular">/ 5</span>
                          </div>
                        )}
                        <span className="text-xs font-mono-tabular font-bold min-w-[42px] text-right">
                          {pts !== null ? `${pts.toFixed(1).replace('.', ',')}` : '—'}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleRegisterError(row)}
                          className="px-2.5 py-1 rounded-lg bg-[var(--surface-1)] border border-[var(--border-hairline)] hover:border-[#F59E0B] text-[11px] flex items-center gap-1 whitespace-nowrap"
                          title="Enviar questão para a Central de Erros"
                        >
                          <AlertCircle className="w-3 h-3" /> Registrar erro
                        </button>
                        <button
                          type="button"
                          onClick={() => updateRow(row.key, (p) => ({ ...p, expanded: !p.expanded }))}
                          aria-label={`Detalhes da questão ${row.question_number}`}
                          className="p-1 rounded-lg hover:bg-[var(--surface-1)] text-[var(--text-secondary)]"
                        >
                          {row.expanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>

                    {row.useSubitems && (
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        {row.subitems.map((sub, sIdx) => (
                          <div key={sIdx} className="inline-flex items-center gap-1 rounded-lg bg-[var(--surface-1)] border border-[var(--border-hairline)] px-2 py-1 text-xs">
                            <span className="font-mono-tabular font-semibold text-[var(--text-secondary)]">{sub.label})</span>
                            <input
                              type="number"
                              min={0}
                              max={5}
                              step="0.5"
                              placeholder="0"
                              value={sub.points}
                              onChange={(e) => {
                                const val = e.target.value;
                                updateRow(row.key, (p) => ({
                                  ...p,
                                  subitems: p.subitems.map((x, i) => (i === sIdx ? { ...x, points: val } : x)),
                                }));
                              }}
                              className="w-14 bg-transparent text-right font-mono-tabular focus:outline-none"
                            />
                            {row.subitems.length > 1 && (
                              <button
                                type="button"
                                onClick={() =>
                                  updateRow(row.key, (p) => ({
                                    ...p,
                                    subitems: p.subitems.filter((_, i) => i !== sIdx),
                                  }))
                                }
                                className="text-[var(--text-tertiary)] hover:text-[var(--semantic-error)]"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                        ))}
                        {row.subitems.length < 4 && (
                          <button
                            type="button"
                            onClick={() => {
                              const nextLetter = String.fromCharCode(97 + row.subitems.length);
                              updateRow(row.key, (p) => ({
                                ...p,
                                subitems: [...p.subitems, { label: nextLetter, points: '' }],
                              }));
                            }}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-dashed border-[var(--border-hairline)] text-[11px] text-[var(--text-secondary)] hover:border-[#F59E0B]"
                          >
                            <Plus className="w-3 h-3" /> Subitem
                          </button>
                        )}
                      </div>
                    )}

                    {row.expanded && (
                      <div className="pt-2 border-t border-[var(--border-hairline)]/60 grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                        <div>
                          <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Minha resposta / resolução</label>
                          <textarea
                            rows={2}
                            value={row.my_answer}
                            onChange={(e) => updateRow(row.key, (p) => ({ ...p, my_answer: e.target.value }))}
                            placeholder="Resumo da sua resposta ou passos de cálculo..."
                            className="w-full rounded-xl bg-[var(--surface-1)] border border-[var(--border-hairline)] px-2.5 py-1.5 text-xs"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Resposta esperada / grade da banca</label>
                          <textarea
                            rows={2}
                            value={row.expected_answer}
                            onChange={(e) => updateRow(row.key, (p) => ({ ...p, expected_answer: e.target.value }))}
                            placeholder="Critérios da grade oficial ou pontos-chave esperados..."
                            className="w-full rounded-xl bg-[var(--surface-1)] border border-[var(--border-hairline)] px-2.5 py-1.5 text-xs"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Motivo do desconto</label>
                          <select
                            value={row.discount_reason}
                            onChange={(e) => updateRow(row.key, (p) => ({ ...p, discount_reason: e.target.value }))}
                            className="w-full rounded-xl bg-[var(--surface-1)] border border-[var(--border-hairline)] px-2.5 py-1.5 text-xs"
                          >
                            {DISCOUNT_REASONS.map((dr) => (
                              <option key={dr.value} value={dr.value}>
                                {dr.label}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="flex items-end justify-between gap-2">
                          <label className="inline-flex items-center gap-2 text-[11px] text-[var(--text-secondary)] cursor-pointer pb-1.5">
                            <input
                              type="checkbox"
                              checked={!row.self_assessed}
                              onChange={(e) => updateRow(row.key, (p) => ({ ...p, self_assessed: !e.target.checked }))}
                              className="accent-[#F59E0B] w-3.5 h-3.5"
                            />
                            <span>Corrigida por professor/banca</span>
                          </label>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}

      <button
        type="button"
        disabled={saving}
        onClick={handleSave}
        className="w-full py-3 rounded-full bg-[#F59E0B] text-slate-950 text-xs font-semibold hover:opacity-90 disabled:opacity-50 flex items-center justify-center gap-1.5"
      >
        <Save className="w-3.5 h-3.5" />
        {saving ? 'Salvando notas discursivas...' : 'Salvar notas discursivas'}
      </button>
    </div>
  );
}
