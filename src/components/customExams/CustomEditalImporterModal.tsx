import React, { useState } from 'react';
import { AlertCircle, CheckCircle2, FileText, Sparkles, Upload, X } from 'lucide-react';
import {
  buildEmptyBlueprint,
  makeCustomId,
  type CustomExamBlueprint,
  type CustomExamDraft,
} from '../../shared/customExam';
import { SpringModal } from '../MotionPrimitives';

interface EditalSourceCitation {
  field: string;
  excerpt: string;
}

interface EditalResponse {
  name: string | null;
  board_name: string | null;
  institution: string | null;
  role_or_course: string | null;
  primary_date: string | null;
  days_count: number | null;
  total_duration_min: number | null;
  phases: Array<{
    name: string;
    day_index: number;
    date: string | null;
    duration_min: number | null;
    cutoff_score: number | null;
  }>;
  sections: Array<{
    group_name: string;
    phase_index: number;
    name: string;
    question_type: 'mc4' | 'mc5' | 'ce' | 'vf' | 'sum' | 'numeric' | 'discursive' | null;
    question_count: number | null;
    weight: number | null;
    points_per_correct: number | null;
    penalty_per_wrong: number | null;
    min_score: number | null;
  }>;
  scoring: {
    points_per_correct: number | null;
    penalty_per_wrong: number | null;
    points_blank: number | null;
    annulled_rule: 'grant_all' | 'redistribute' | 'discard' | null;
    overall_cutoff_score: number | null;
    overall_cutoff_percent: number | null;
    tie_breakers: string[];
  };
  essay_slots: Array<{
    title: string;
    genre: string | null;
    min_lines: number | null;
    max_lines: number | null;
    max_score: number | null;
    min_score: number | null;
    criteria: Array<{ name: string; description: string; max_points: number }>;
    penalties: Array<{ label: string; points: number }>;
    zero_reasons: string[];
  }>;
  syllabus_items: Array<{ section_name: string; title: string }>;
  sources: EditalSourceCitation[];
  missing_fields: string[];
  warnings: string[];
}

interface CustomEditalImporterModalProps {
  open: boolean;
  onClose: () => void;
  onReviewInCreator: (draft: CustomExamDraft) => void;
}

function buildDraftFromEdital(res: EditalResponse): CustomExamDraft {
  const base = buildEmptyBlueprint();
  const phases =
    res.phases.length > 0
      ? res.phases.map((p, idx) => ({
          id: makeCustomId('ph'),
          name: p.name || `Fase ${idx + 1}`,
          day_index: p.day_index || idx + 1,
          date: p.date || null,
          duration_min: p.duration_min ?? null,
          cutoff_score: p.cutoff_score ?? null,
        }))
      : base.phases;

  let cursor = 1;
  const sections = res.sections.map((s) => {
    const phaseIdx = Math.max(0, Math.min(phases.length - 1, (s.phase_index || 1) - 1));
    const count = Math.max(1, Math.floor(s.question_count ?? 10));
    const startQ = cursor;
    cursor += count;
    return {
      id: makeCustomId('sec'),
      group_name: s.group_name || 'Geral',
      phase_id: phases[phaseIdx].id,
      name: s.name || 'Disciplina',
      subject_id: null,
      enem_area: 'OUTRA' as const,
      question_type: s.question_type || 'mc5',
      start_question: startQ,
      question_count: count,
      weight: s.weight && s.weight > 0 ? s.weight : 1,
      points_per_correct: s.points_per_correct ?? null,
      penalty_per_wrong: s.penalty_per_wrong ?? null,
      points_blank: null,
      max_points_override: null,
      min_score: s.min_score ?? null,
    };
  });

  const firstSecId = sections[0]?.id ?? '';
  const secIdByName = new Map(sections.map((s) => [s.name.toLowerCase().trim(), s.id]));

  const essaySlots = res.essay_slots.map((es) => ({
    id: makeCustomId('es'),
    title: es.title || 'Redação',
    phase_id: phases[0]?.id ?? null,
    genre: es.genre || 'Dissertação argumentativa',
    min_lines: es.min_lines ?? null,
    max_lines: es.max_lines ?? null,
    max_score: es.max_score && es.max_score > 0 ? es.max_score : 100,
    min_score: es.min_score ?? null,
    criteria: (es.criteria || []).map((c) => ({
      id: makeCustomId('cr'),
      name: c.name,
      description: c.description || '',
      max_points: c.max_points || 0,
      levels: [],
    })),
    penalties: (es.penalties || []).map((p) => ({
      id: makeCustomId('pn'),
      label: p.label,
      points: p.points || 0,
    })),
    zero_reasons: es.zero_reasons || [],
  }));

  const syllabusItems = (res.syllabus_items || []).map((it) => ({
    id: makeCustomId('top'),
    section_id: secIdByName.get(it.section_name.toLowerCase().trim()) || firstSecId,
    title: it.title,
  }));

  const bp: CustomExamBlueprint = {
    schema_version: 1,
    phases,
    sections: sections.length > 0 ? sections : base.sections,
    scoring: {
      points_per_correct: res.scoring.points_per_correct ?? 1,
      penalty_per_wrong: res.scoring.penalty_per_wrong ?? 0,
      points_blank: res.scoring.points_blank ?? 0,
      annulled_rule: res.scoring.annulled_rule ?? 'grant_all',
      decimal_precision: 2,
      overall_cutoff_score: res.scoring.overall_cutoff_score ?? null,
      overall_cutoff_percent: res.scoring.overall_cutoff_percent ?? null,
      tie_breakers: res.scoring.tie_breakers ?? [],
    },
    essay_slots: essaySlots,
    syllabus_items: syllabusItems.filter((it) => it.section_id),
    days_count: res.days_count ?? Math.max(1, phases.length),
    total_duration_min: res.total_duration_min ?? 0,
  };

  return {
    name: res.name || '',
    board_name: res.board_name || '',
    institution: res.institution || '',
    role_or_course: res.role_or_course || '',
    color: '#8B5CF6',
    icon: 'landmark',
    primary_date: res.primary_date || '',
    blueprint: bp,
    editing_template_id: null,
    step: 1,
    updated_at: Date.now(),
  };
}

export function CustomEditalImporterModal({
  open,
  onClose,
  onReviewInCreator,
}: CustomEditalImporterModalProps) {
  const [text, setText] = useState('');
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<EditalResponse | null>(null);

  const handleAnalyze = async () => {
    setError(null);
    if (!text.trim() && !pdfFile) {
      setError('Cole o trecho do edital ou anexe um arquivo PDF.');
      return;
    }
    setAnalyzing(true);
    try {
      const fd = new FormData();
      if (text.trim()) fd.append('text', text.trim());
      if (pdfFile) fd.append('file', pdfFile);

      const res = await fetch('/api/custom-exams/import-edital', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'X-Requested-With': 'Nexo' },
        body: fd,
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        const msg =
          (json && typeof json === 'object' && 'error' in json && (json.error as { message?: string })?.message) ||
          'Não foi possível analisar o edital. Verifique se está online e com a chave Gemini configurada no servidor.';
        setError(msg);
        return;
      }
      setResult(json as EditalResponse);
    } catch {
      setError('Sem conexão com o servidor (a leitura de edital por IA requer internet).');
    } finally {
      setAnalyzing(false);
    }
  };

  const handleProceed = () => {
    if (!result) return;
    onReviewInCreator(buildDraftFromEdital(result));
    onClose();
  };

  return (
    <SpringModal
      open={open}
      onClose={onClose}
      ariaLabel="Importar modelo do edital"
      zIndexClass="z-[100]"
      panelClassName="w-full max-w-2xl max-h-[90vh] flex flex-col rounded-[24px] liquid-modal overflow-hidden"
    >
      <div className="px-5 py-4 border-b border-[var(--border-hairline)] flex items-start justify-between gap-3">
        <div>
          <h3 className="text-base font-display font-bold flex items-center gap-1.5">
            <Sparkles className="w-4 h-4 text-[var(--accent)]" />
            Importar do edital (com revisão obrigatória)
          </h3>
          <p className="text-xs text-[var(--text-secondary)]">
            Nada é salvo automaticamente. Campos ausentes no edital ficam em branco e cada dado extraído exibe o trecho literal de origem.
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Fechar"
          className="p-1.5 rounded-full hover:bg-[var(--surface-2)]"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="flex-1 overflow-auto p-5 space-y-4">
        {!result ? (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="text-[11px] font-semibold uppercase text-[var(--text-tertiary)]">
                Anexar PDF do edital (opcional)
              </label>
              <label className="h-8 px-3.5 rounded-full bg-[var(--surface-2)] hover:bg-[var(--surface-3)] text-xs font-semibold flex items-center gap-1.5 cursor-pointer">
                <Upload className="w-3.5 h-3.5" />
                {pdfFile ? pdfFile.name : 'Escolher PDF'}
                <input
                  type="file"
                  accept="application/pdf"
                  className="hidden"
                  onChange={(e) => setPdfFile(e.target.files?.[0] ?? null)}
                />
              </label>
            </div>
            {pdfFile && (
              <div className="flex items-center justify-between gap-2 rounded-xl bg-[var(--surface-2)] px-3 py-2 text-xs">
                <span className="flex items-center gap-1.5 truncate">
                  <FileText className="w-3.5 h-3.5 text-[var(--accent)]" />
                  {pdfFile.name}
                </span>
                <button
                  type="button"
                  onClick={() => setPdfFile(null)}
                  className="text-[var(--text-tertiary)] hover:text-[var(--semantic-error)]"
                >
                  Remover
                </button>
              </div>
            )}

            <div>
              <label className="block text-[11px] font-semibold uppercase text-[var(--text-tertiary)] mb-1">
                Ou cole o texto das seções de prova, pontuação e conteúdo
              </label>
              <textarea
                rows={7}
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder="Ex.: A prova objetiva será composta por 120 itens (Certo/Errado), sendo 50 de Conhecimentos Básicos e 70 de Conhecimentos Específicos..."
                className="w-full p-3 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] text-xs leading-relaxed focus:outline-none focus:border-[var(--accent)]"
              />
            </div>

            {error && (
              <div className="flex items-start gap-2 rounded-xl bg-[var(--semantic-error)]/10 border border-[var(--semantic-error)]/30 p-3 text-xs text-[var(--semantic-error)]">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}
          </>
        ) : (
          <div className="space-y-4">
            <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/30 p-3 flex items-start gap-2 text-xs text-emerald-500">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                Extração concluída! Confira os dados e os trechos de origem abaixo antes de abrir no Criador.
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
              <div className="rounded-xl bg-[var(--surface-2)]/60 p-2.5">
                <div className="text-[10px] text-[var(--text-tertiary)] uppercase">Nome</div>
                <div className="font-semibold">{result.name || '— (em branco)'}</div>
              </div>
              <div className="rounded-xl bg-[var(--surface-2)]/60 p-2.5">
                <div className="text-[10px] text-[var(--text-tertiary)] uppercase">Banca / Órgão</div>
                <div className="font-semibold">
                  {[result.board_name, result.institution].filter(Boolean).join(' · ') || '— (em branco)'}
                </div>
              </div>
              <div className="rounded-xl bg-[var(--surface-2)]/60 p-2.5">
                <div className="text-[10px] text-[var(--text-tertiary)] uppercase">Seções encontradas</div>
                <div className="font-semibold">{result.sections.length} seção(ões)</div>
              </div>
              <div className="rounded-xl bg-[var(--surface-2)]/60 p-2.5">
                <div className="text-[10px] text-[var(--text-tertiary)] uppercase">Redações / Edital</div>
                <div className="font-semibold">
                  {result.essay_slots.length} redação(ões) · {result.syllabus_items.length} tópico(s)
                </div>
              </div>
            </div>

            {result.missing_fields.length > 0 && (
              <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 p-3 text-xs space-y-1">
                <div className="font-semibold text-amber-500">Campos não encontrados (deixados em branco):</div>
                <div className="text-[11px] text-[var(--text-secondary)]">
                  {result.missing_fields.join(', ')}
                </div>
              </div>
            )}

            {result.sources.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-[11px] font-semibold uppercase text-[var(--text-tertiary)]">
                  Trechos de origem citados
                </div>
                <div className="max-h-52 overflow-auto space-y-1.5">
                  {result.sources.map((src, idx) => (
                    <div key={idx} className="rounded-xl bg-[var(--surface-2)]/50 border border-[var(--border-hairline)] p-2.5 text-[11px]">
                      <div className="font-semibold text-[var(--accent)]">{src.field}</div>
                      <div className="text-[var(--text-secondary)] italic">&ldquo;{src.excerpt}&rdquo;</div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      <div className="px-5 py-3.5 border-t border-[var(--border-hairline)] flex items-center justify-end gap-2">
        {result ? (
          <>
            <button
              type="button"
              onClick={() => setResult(null)}
              className="h-9 px-4 rounded-full bg-[var(--surface-2)] text-xs font-semibold"
            >
              Voltar
            </button>
            <button
              type="button"
              onClick={handleProceed}
              className="h-9 px-4 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold"
            >
              Abrir no Criador para revisar
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              onClick={onClose}
              className="h-9 px-4 rounded-full bg-[var(--surface-2)] text-xs font-semibold"
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={analyzing}
              onClick={handleAnalyze}
              className="h-9 px-4 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] disabled:opacity-50 text-xs font-semibold flex items-center gap-1.5"
            >
              <Sparkles className="w-3.5 h-3.5" />
              {analyzing ? 'Analisando edital...' : 'Extrair estrutura'}
            </button>
          </>
        )}
      </div>
    </SpringModal>
  );
}

export default CustomEditalImporterModal;
