import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, Eye, FileText, Image as ImageIcon } from 'lucide-react';
import { useApiBinaryUrl } from '../lib/localFiles';
import type { ExamQuestion, VisualBbox } from '../shared/types';

interface ContentBlock {
  type: 'text' | 'table';
  lines: string[];
}

function isTableSeparatorLine(line: string): boolean {
  const trimmed = line.trim();
  return /^\|?(\s*:?-{2,}:?\s*\|)+\s*:?-{0,}:?\s*\|?$/.test(trimmed);
}

function splitTableRow(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  return trimmed.split('|').map((cell) => cell.trim());
}

function parseContentBlocks(raw: string): ContentBlock[] {
  const lines = raw.split(/\r?\n/);
  const blocks: ContentBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const nextLine = lines[i + 1];
    const looksLikeTableStart =
      line.includes('|') &&
      nextLine !== undefined &&
      isTableSeparatorLine(nextLine);

    if (looksLikeTableStart) {
      const tableLines: string[] = [line, nextLine];
      i += 2;
      while (i < lines.length && lines[i].includes('|') && lines[i].trim() !== '') {
        tableLines.push(lines[i]);
        i++;
      }
      blocks.push({ type: 'table', lines: tableLines });
    } else {
      const textLines: string[] = [line];
      i++;
      while (i < lines.length) {
        const cur = lines[i];
        const nxt = lines[i + 1];
        if (cur.includes('|') && nxt !== undefined && isTableSeparatorLine(nxt)) {
          break;
        }
        textLines.push(cur);
        i++;
      }
      const joined = textLines.join('\n').trim();
      if (joined) {
        blocks.push({ type: 'text', lines: [joined] });
      }
    }
  }

  return blocks;
}

export function RichQuestionText({
  text,
  className = 'text-sm leading-relaxed text-[var(--text-primary)]',
}: {
  text: string;
  className?: string;
}) {
  const blocks = useMemo(() => parseContentBlocks(text), [text]);

  return (
    <div className="space-y-2.5">
      {blocks.map((block, idx) => {
        if (block.type === 'table') {
          const headers = splitTableRow(block.lines[0] ?? '');
          const rows = block.lines.slice(2).map(splitTableRow);
          return (
            <div
              key={idx}
              className="overflow-x-auto rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-2)]/50"
            >
              <table className="w-full text-xs text-left border-collapse tabular-nums">
                <thead>
                  <tr className="border-b border-[var(--border-hairline)] bg-[var(--surface-2)]/85">
                    {headers.map((h, cIdx) => (
                      <th
                        key={cIdx}
                        className="px-3 py-2 font-semibold text-[var(--text-primary)] whitespace-nowrap"
                      >
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((cells, rIdx) => (
                    <tr
                      key={rIdx}
                      className="border-b border-[var(--border-hairline)]/50 last:border-b-0"
                    >
                      {headers.map((_, cIdx) => (
                        <td key={cIdx} className="px-3 py-1.5 text-[var(--text-secondary)]">
                          {cells[cIdx] ?? ''}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        }

        return (
          <p key={idx} className={`${className} whitespace-pre-wrap`}>
            {block.lines[0]}
          </p>
        );
      })}
    </div>
  );
}

export function CroppedQuestionVisual({
  apiPath,
  bbox,
  alt,
  pageNumber,
  onOpenFull,
}: {
  apiPath: string;
  bbox: VisualBbox;
  alt: string;
  pageNumber?: number | null;
  onOpenFull?: () => void;
}) {
  const imageUrl = useApiBinaryUrl(apiPath);
  const [naturalSize, setNaturalSize] = useState<{ w: number; h: number } | null>(null);

  const [yminRaw, xminRaw, ymaxRaw, xmaxRaw] = bbox;
  const ymin = Math.max(0, Math.min(990, yminRaw));
  const xmin = Math.max(0, Math.min(990, xminRaw));
  const ymax = Math.max(ymin + 10, Math.min(1000, ymaxRaw));
  const xmax = Math.max(xmin + 10, Math.min(1000, xmaxRaw));

  const boxWidthPct = Math.max(5, (xmax - xmin) / 10);
  const boxHeightPct = Math.max(5, (ymax - ymin) / 10);

  const aspectRatio = useMemo(() => {
    if (!naturalSize || naturalSize.w <= 0 || naturalSize.h <= 0) return 16 / 9;
    const cropW = naturalSize.w * ((xmax - xmin) / 1000);
    const cropH = naturalSize.h * ((ymax - ymin) / 1000);
    if (cropH <= 0) return 16 / 9;
    return Math.max(0.5, Math.min(3.4, cropW / cropH));
  }, [naturalSize, xmin, xmax, ymin, ymax]);

  if (!imageUrl) {
    return (
      <div className="rounded-xl bg-[var(--surface-2)]/60 border border-[var(--border-hairline)] p-3 text-xs text-[var(--text-tertiary)]">
        Carregando recorte da figura...
      </div>
    );
  }

  const widthScalePct = (100 / boxWidthPct) * 100;
  const heightScalePct = (100 / boxHeightPct) * 100;
  const leftOffsetPct = -(xmin / 10) * (100 / boxWidthPct);
  const topOffsetPct = -(ymin / 10) * (100 / boxHeightPct);

  return (
    <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-2)]/50 p-2.5 space-y-2">
      <div
        className="relative w-full max-w-lg mx-auto overflow-hidden rounded-lg bg-white border border-[var(--border-hairline)]"
        style={{ aspectRatio: String(aspectRatio) }}
      >
        <img
          src={imageUrl}
          alt={alt}
          onLoad={(e) => {
            const img = e.currentTarget;
            if (img.naturalWidth > 0 && img.naturalHeight > 0) {
              setNaturalSize({ w: img.naturalWidth, h: img.naturalHeight });
            }
          }}
          style={{
            position: 'absolute',
            maxWidth: 'none',
            width: `${widthScalePct}%`,
            height: `${heightScalePct}%`,
            left: `${leftOffsetPct}%`,
            top: `${topOffsetPct}%`,
            objectFit: 'fill',
          }}
        />
      </div>

      {onOpenFull && (
        <div className="flex items-center justify-end">
          <button
            type="button"
            onClick={onOpenFull}
            className="text-[11px] font-medium text-[var(--accent)] hover:underline inline-flex items-center gap-1 whitespace-nowrap shrink-0"
          >
            <Eye className="w-3 h-3" />
            {pageNumber ? `Ver na prova (pág. ${pageNumber})` : 'Ver imagem completa'}
          </button>
        </div>
      )}
    </div>
  );
}

interface QuestionContentViewProps {
  question: ExamQuestion;
  showSupportExpanded?: boolean;
  onToggleSupport?: () => void;
  onOpenFile?: (apiPath: string, page?: number | null, title?: string, mime?: string | null) => void;
  statementClassName?: string;
}

export function QuestionContentView({
  question,
  showSupportExpanded,
  onToggleSupport,
  onOpenFile,
  statementClassName = 'text-sm leading-relaxed text-[var(--text-primary)] max-w-[78ch]',
}: QuestionContentViewProps) {
  const [localExpanded, setLocalExpanded] = useState(false);
  const isExpanded = showSupportExpanded !== undefined ? showSupportExpanded : localExpanded;
  const toggleSupport = onToggleSupport ?? (() => setLocalExpanded((v) => !v));

  const fileApiPath = question.file_id
    ? `/api/files/exam/${question.file_id}`
    : question.practice_file_id
      ? `/api/files/practice/${question.practice_file_id}`
      : null;

  const fileMime = question.file_mime ?? question.practice_file_mime ?? null;
  const isImageAttachment = Boolean(fileMime && fileMime.startsWith('image/'));
  const fileTitle = question.question_number
    ? `Q.${question.question_number} · ${question.file_name || question.practice_file_title || 'Prova'}`
    : question.file_name || question.practice_file_title || 'Arquivo da questão';

  const sourceCaption = question.support_source_label || question.source_label;

  return (
    <div className="space-y-3">
      {/* Shared / Collapsible Support Text */}
      {question.support_text && (
        <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-2)]/50 px-3 py-2">
          <button
            type="button"
            onClick={toggleSupport}
            className="w-full flex items-center justify-between gap-2 text-xs font-medium text-[var(--accent)] hover:underline"
          >
            <span className="truncate text-left">
              {isExpanded ? 'Ocultar texto de apoio' : 'Ler texto de apoio'}
              {question.support_title ? ` · ${question.support_title}` : ''}
            </span>
            {isExpanded ? (
              <ChevronUp className="w-3.5 h-3.5 shrink-0" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5 shrink-0" />
            )}
          </button>

          {isExpanded && (
            <div className="mt-2.5 pt-2.5 border-t border-[var(--border-hairline)]/60 space-y-2">
              <RichQuestionText
                text={question.support_text}
                className="text-xs leading-relaxed text-[var(--text-secondary)]"
              />
              {sourceCaption && (
                <p className="text-[11px] italic text-[var(--text-tertiary)] text-right">
                  {sourceCaption}
                </p>
              )}
            </div>
          )}
        </div>
      )}

      {/* Visual Asset: Cropped Image OR Description + "Ver na prova (pág. X)" */}
      {question.has_visual === 1 && (
        <div className="space-y-2">
          {isImageAttachment && fileApiPath && question.visual_bbox ? (
            <CroppedQuestionVisual
              apiPath={fileApiPath}
              bbox={question.visual_bbox}
              alt={question.visual_description || `Figura da questão ${question.question_number ?? question.id}`}
              pageNumber={question.page_number}
              onOpenFull={
                onOpenFile
                  ? () => onOpenFile(fileApiPath, question.page_number, fileTitle, fileMime)
                  : undefined
              }
            />
          ) : null}

          {(question.visual_description || (!isImageAttachment && fileApiPath)) && (
            <div className="rounded-xl bg-[var(--surface-2)]/55 border border-[var(--border-hairline)] px-3 py-2.5 flex flex-wrap items-start justify-between gap-2.5 text-xs">
              <div className="flex items-start gap-2 min-w-0 flex-1">
                {isImageAttachment ? (
                  <ImageIcon className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                ) : (
                  <FileText className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                )}
                <div className="min-w-0 space-y-0.5">
                  <div className="font-semibold text-amber-300 text-[11px]">
                    Figura / Gráfico / Charge na questão
                  </div>
                  {question.visual_description && (
                    <p className="text-[var(--text-secondary)] leading-relaxed">
                      {question.visual_description}
                    </p>
                  )}
                </div>
              </div>

              {fileApiPath && onOpenFile && (
                <button
                  type="button"
                  onClick={() => onOpenFile(fileApiPath, question.page_number, fileTitle, fileMime)}
                  className="px-2.5 py-1 rounded-lg bg-[var(--surface-1)] border border-[var(--border-hairline)] text-[11px] font-semibold text-[var(--accent)] hover:border-[var(--accent)] flex items-center gap-1 whitespace-nowrap shrink-0"
                >
                  <Eye className="w-3.5 h-3.5" />
                  {question.page_number
                    ? `Ver na prova (pág. ${question.page_number})`
                    : 'Ver na prova'}
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/* Statement */}
      <RichQuestionText text={question.statement} className={statementClassName} />
    </div>
  );
}
