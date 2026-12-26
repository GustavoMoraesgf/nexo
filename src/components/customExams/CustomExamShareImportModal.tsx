import React, { useState } from 'react';
import { AlertCircle, Upload, X } from 'lucide-react';
import { api } from '../../lib/api';
import { useAppStore } from '../../stores/useAppStore';
import type { CustomExamTemplate } from '../../shared/customExam';
import { decodeShareCode } from '../../shared/customScoring';
import { SpringModal } from '../MotionPrimitives';

interface CustomExamShareImportModalProps {
  open: boolean;
  onClose: () => void;
  onImported: (template: CustomExamTemplate) => void;
}

interface ParsedPreview {
  name: string;
  board_name?: string | null;
  section_count: number;
  total_questions: number;
  essay_count: number;
  rawPayload: unknown;
}

export function CustomExamShareImportModal({
  open,
  onClose,
  onImported,
}: CustomExamShareImportModalProps) {
  const { pushToast } = useAppStore();
  const [codeText, setCodeText] = useState('');
  const [preview, setPreview] = useState<ParsedPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);

  const parseInput = (raw: string) => {
    setError(null);
    setPreview(null);
    const trimmed = raw.trim();
    if (!trimmed) return;
    try {
      const decoded = decodeShareCode(trimmed) as {
        format?: string;
        template?: {
          name?: string;
          board_name?: string | null;
          blueprint?: { sections?: Array<{ question_count?: number }>; essay_slots?: unknown[] };
        };
        name?: string;
        board_name?: string | null;
        blueprint?: { sections?: Array<{ question_count?: number }>; essay_slots?: unknown[] };
      };
      const tpl = decoded?.format === 'nexo-custom-exam-v1' && decoded.template ? decoded.template : decoded;
      const sections = tpl?.blueprint?.sections ?? [];
      if (!tpl?.name || !Array.isArray(sections) || sections.length === 0) {
        setError('Não encontramos um nome e seções válidas neste código/arquivo.');
        return;
      }
      const totalQ = sections.reduce((acc, s) => acc + Math.max(0, Number(s?.question_count) || 0), 0);
      setPreview({
        name: String(tpl.name),
        board_name: tpl.board_name ?? null,
        section_count: sections.length,
        total_questions: totalQ,
        essay_count: Array.isArray(tpl.blueprint?.essay_slots) ? tpl.blueprint!.essay_slots!.length : 0,
        rawPayload: trimmed,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Código ou JSON inválido.');
    }
  };

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setCodeText(text);
    parseInput(text);
    e.target.value = '';
  };

  const handleImport = async () => {
    if (!preview) return;
    setImporting(true);
    setError(null);
    try {
      const created = await api.post<CustomExamTemplate>('/custom-exams/import', {
        payload: preview.rawPayload,
      });
      pushToast({ message: `Modelo "${created.name}" importado!`, tone: 'success' });
      onImported(created);
      setCodeText('');
      setPreview(null);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao importar modelo.');
    } finally {
      setImporting(false);
    }
  };

  return (
    <SpringModal
      open={open}
      onClose={onClose}
      ariaLabel="Importar modelo personalizado"
      zIndexClass="z-[100]"
      panelClassName="w-full max-w-lg rounded-[24px] liquid-modal p-5 space-y-4"
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-base font-display font-bold">Importar modelo</h3>
          <p className="text-xs text-[var(--text-secondary)]">
            Cole um código compacto <span className="font-mono-tabular">NEXO-EX1:...</span> ou envie um arquivo{' '}
            <span className="font-mono-tabular">.nexo-exam.json</span>.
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

      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <label className="text-[11px] font-semibold uppercase text-[var(--text-tertiary)]">
            Código ou JSON
          </label>
          <label className="h-7 px-3 rounded-full bg-[var(--surface-2)] hover:bg-[var(--surface-3)] text-[11px] font-semibold flex items-center gap-1.5 cursor-pointer">
            <Upload className="w-3 h-3" />
            Abrir arquivo
            <input type="file" accept=".json,application/json,text/plain" className="hidden" onChange={handleFile} />
          </label>
        </div>
        <textarea
          rows={5}
          value={codeText}
          onChange={(e) => {
            setCodeText(e.target.value);
            parseInput(e.target.value);
          }}
          placeholder="NEXO-EX1:... ou cole o conteúdo JSON aqui"
          className="w-full p-3 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] text-xs font-mono-tabular focus:outline-none focus:border-[var(--accent)]"
        />
      </div>

      {error && (
        <div className="flex items-start gap-2 rounded-xl bg-[var(--semantic-error)]/10 border border-[var(--semantic-error)]/30 p-3 text-xs text-[var(--semantic-error)]">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {preview && (
        <div className="rounded-xl bg-[var(--surface-2)]/70 border border-[var(--accent)]/40 p-3 space-y-1 text-xs">
          <div className="font-bold text-[var(--text-primary)]">{preview.name}</div>
          <div className="text-[var(--text-secondary)]">
            {preview.board_name ? `${preview.board_name} · ` : ''}
            {preview.section_count} seção(ões) · {preview.total_questions} questão(ões)
            {preview.essay_count > 0 ? ` · ${preview.essay_count} redação(ões)` : ''}
          </div>
          <div className="text-[10px] text-[var(--text-tertiary)]">
            Apenas a estrutura será importada (nenhuma nota, tentativa ou anexo).
          </div>
        </div>
      )}

      <div className="flex items-center justify-end gap-2">
        <button
          type="button"
          onClick={onClose}
          className="h-9 px-4 rounded-full bg-[var(--surface-2)] text-xs font-semibold"
        >
          Cancelar
        </button>
        <button
          type="button"
          disabled={!preview || importing}
          onClick={handleImport}
          className="h-9 px-4 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] disabled:opacity-45 text-xs font-semibold"
        >
          {importing ? 'Importando...' : 'Importar estrutura'}
        </button>
      </div>
    </SpringModal>
  );
}

export default CustomExamShareImportModal;
