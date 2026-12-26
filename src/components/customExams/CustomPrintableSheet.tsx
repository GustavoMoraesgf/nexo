import React from 'react';
import { Printer, X } from 'lucide-react';
import {
  CUSTOM_QUESTION_TYPE_META,
  type CustomExamBlueprint,
} from '../../shared/customExam';
import { SpringModal } from '../MotionPrimitives';

interface CustomPrintableSheetProps {
  open: boolean;
  onClose: () => void;
  examName: string;
  examDate: string;
  boardName?: string | null;
  blueprint: CustomExamBlueprint;
}

export function CustomPrintableSheet({
  open,
  onClose,
  examName,
  examDate,
  boardName,
  blueprint,
}: CustomPrintableSheetProps) {
  const handlePrint = () => {
    window.print();
  };

  return (
    <SpringModal
      open={open}
      onClose={onClose}
      ariaLabel="Cartão-resposta imprimível"
      zIndexClass="z-[110]"
      panelClassName="w-full max-w-4xl max-h-[90vh] flex flex-col rounded-[24px] liquid-modal overflow-hidden"
    >
      <div className="px-5 py-3.5 border-b border-[var(--border-hairline)] flex items-center justify-between gap-3 print:hidden">
        <div>
          <h3 className="text-base font-display font-bold">Cartão-resposta imprimível</h3>
          <p className="text-xs text-[var(--text-secondary)]">
            Gerado a partir da estrutura desta prova ({blueprint.sections.length} seção(ões)).
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handlePrint}
            className="h-9 px-4 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold flex items-center gap-1.5"
          >
            <Printer className="w-3.5 h-3.5" />
            Imprimir / Salvar PDF
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="p-2 rounded-full hover:bg-[var(--surface-2)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-auto p-6 bg-white text-black print:p-0 print:overflow-visible">
        <div className="max-w-3xl mx-auto space-y-5">
          <div className="border-b-2 border-black pb-3 flex items-end justify-between gap-4">
            <div>
              <div className="text-lg font-bold leading-tight">{examName}</div>
              <div className="text-xs text-neutral-600">
                {boardName ? `Banca: ${boardName} · ` : ''}Data: {examDate}
              </div>
            </div>
            <div className="text-right text-[11px] text-neutral-700">
              <div>Nome: ______________________________</div>
              <div className="mt-1">Tempo total: _______ min</div>
            </div>
          </div>

          {blueprint.sections.map((sec) => {
            const typeMeta = CUSTOM_QUESTION_TYPE_META[sec.question_type];
            const options =
              sec.question_type === 'mc4'
                ? ['A', 'B', 'C', 'D']
                : sec.question_type === 'mc5'
                  ? ['A', 'B', 'C', 'D', 'E']
                  : sec.question_type === 'ce'
                    ? ['C', 'E']
                    : null;

            return (
              <div key={sec.id} className="break-inside-avoid border border-neutral-300 rounded-lg p-3">
                <div className="flex items-center justify-between gap-2 mb-2 pb-1.5 border-b border-neutral-200">
                  <span className="text-xs font-bold">
                    {sec.name} <span className="font-normal text-neutral-600">({sec.group_name})</span>
                  </span>
                  <span className="text-[10px] font-medium text-neutral-600">
                    {typeMeta.label} · {sec.question_count} item(ns) · Peso {sec.weight}
                  </span>
                </div>

                {sec.question_type === 'discursive' ? (
                  <div className="space-y-3">
                    {Array.from({ length: sec.question_count }, (_, idx) => (
                      <div key={idx} className="border border-neutral-300 rounded p-2">
                        <div className="text-[10px] font-semibold mb-1">
                          Questão {sec.start_question + idx} (Nota: _____ /{' '}
                          {sec.max_points_override !== null
                            ? (sec.max_points_override / Math.max(1, sec.question_count)).toFixed(1)
                            : blueprint.scoring.points_per_correct}
                          )
                        </div>
                        <div className="h-8 border-b border-dashed border-neutral-300" />
                        <div className="h-8 border-b border-dashed border-neutral-300" />
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-x-4 gap-y-1.5 text-[11px]">
                    {Array.from({ length: sec.question_count }, (_, idx) => {
                      const qNum = sec.start_question + idx;
                      return (
                        <div key={qNum} className="flex items-center gap-1.5 py-0.5">
                          <span className="w-7 text-right font-mono font-bold text-neutral-800 shrink-0">
                            {String(qNum).padStart(2, '0')}
                          </span>
                          {options ? (
                            <div className="flex items-center gap-1">
                              {options.map((opt) => (
                                <span
                                  key={opt}
                                  className="w-4.5 h-4.5 rounded-full border border-neutral-700 inline-flex items-center justify-center text-[9px] font-semibold"
                                >
                                  {opt}
                                </span>
                              ))}
                            </div>
                          ) : sec.question_type === 'vf' ? (
                            <div className="flex items-center gap-1 text-[9px]">
                              {Array.from({ length: sec.vf_propositions || 4 }, (_, p) => (
                                <span key={p} className="border border-neutral-500 px-1 rounded">
                                  V/F
                                </span>
                              ))}
                            </div>
                          ) : (
                            <span className="flex-1 border-b border-neutral-700 min-w-[44px]" />
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}

          {blueprint.essay_slots.length > 0 && (
            <div className="border border-neutral-300 rounded-lg p-3 break-inside-avoid">
              <div className="text-xs font-bold mb-1">Redação / Discursiva</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px] text-neutral-700">
                {blueprint.essay_slots.map((es) => (
                  <div key={es.id} className="border border-dashed border-neutral-400 rounded p-2">
                    <div className="font-semibold">{es.title}</div>
                    <div>
                      Gênero: {es.genre} · Máx: {es.max_score} pts
                      {es.min_lines || es.max_lines ? ` · Linhas: ${es.min_lines ?? '?'}–${es.max_lines ?? '?'}` : ''}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </SpringModal>
  );
}

export default CustomPrintableSheet;
