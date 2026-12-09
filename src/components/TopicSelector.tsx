import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { BookMarked, ChevronDown, Search, X } from 'lucide-react';
import { ALL_SYLLABUS_TOPICS, type SyllabusTopicItem } from '../shared/syllabusData';
import type { EnemArea, ExamBoard } from '../shared/types';
import { computePopoverPosition, type PopoverPositionResult } from './motionConfig';

function normalizeFold(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function findSyllabusTopic(key: string | null | undefined): SyllabusTopicItem | null {
  if (!key) return null;
  return ALL_SYLLABUS_TOPICS.find((t) => t.key === key) ?? null;
}

export function matchTopicToEnemArea(topic: SyllabusTopicItem): EnemArea {
  const a = String(topic.area);
  if (a === 'RED') return 'RED';
  if (a === 'MT' || a === 'UFG_M' || a === 'UNIRV_MAT' || a === 'FUVEST_D2_MAT' || a === 'FUVEST_D2_AREA_MT') return 'MT';
  if (
    a === 'CN' ||
    a === 'UFG_CN' ||
    a === 'UNIRV_BIO' ||
    a === 'UNIRV_QUI' ||
    a === 'UNIRV_FIS' ||
    a === 'FUVEST_D2_FIS' ||
    a === 'FUVEST_D2_QUI' ||
    a === 'FUVEST_D2_BIO' ||
    a === 'FUVEST_D2_AREA_CN'
  )
    return 'CN';
  if (
    a === 'CH' ||
    a === 'UFG_CH' ||
    a === 'UNIRV_HIS' ||
    a === 'UNIRV_GEO' ||
    a === 'FUVEST_D2_HIS' ||
    a === 'FUVEST_D2_GEO' ||
    a === 'FUVEST_D2_FIL' ||
    a === 'FUVEST_D2_SOC' ||
    a === 'FUVEST_D2_AREA_CH'
  )
    return 'CH';
  if (
    a === 'LC' ||
    a === 'UFG_L' ||
    a === 'UNIRV_POR' ||
    a === 'UNIRV_LIT' ||
    a === 'UNIRV_ING' ||
    a === 'FUVEST_D1_POR' ||
    a === 'FUVEST_D1_LING' ||
    a === 'FUVEST_D2_ING' ||
    a === 'FUVEST_D2_ART' ||
    a === 'FUVEST_D2_EF'
  )
    return 'LC';
  return 'OUTRA';
}

interface TopicSelectorProps {
  value: string | null | undefined;
  onChange: (topicKey: string | null, topic: SyllabusTopicItem | null) => void;
  placeholder?: string;
  ariaLabel?: string;
  preferredBoard?: ExamBoard | null;
  preferredArea?: EnemArea | string | null;
  recentTopicKeys?: string[];
  compact?: boolean;
  className?: string;
  allowClear?: boolean;
}

export function TopicSelector({
  value,
  onChange,
  placeholder = 'Vincular conteúdo do edital (opcional)',
  ariaLabel = 'Selecionar conteúdo do edital',
  preferredBoard = null,
  preferredArea = null,
  recentTopicKeys = [],
  compact = false,
  className = '',
  allowClear = true,
}: TopicSelectorProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [boardFilter, setBoardFilter] = useState<'ALL' | ExamBoard>('ALL');
  const [activeIdx, setActiveIdx] = useState(0);
  const [popoverPos, setPopoverPos] = useState<PopoverPositionResult | null>(null);

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const selectedTopic = useMemo(() => findSyllabusTopic(value), [value]);

  const recentSet = useMemo(() => new Set(recentTopicKeys), [recentTopicKeys]);

  const filteredTopics = useMemo(() => {
    const q = normalizeFold(query);
    const terms = q ? q.split(/\s+/).filter(Boolean) : [];

    const scored: Array<{ topic: SyllabusTopicItem; rank: number }> = [];
    for (const topic of ALL_SYLLABUS_TOPICS) {
      if (boardFilter !== 'ALL' && topic.board !== boardFilter) continue;
      const hay = normalizeFold(
        `${topic.title} ${topic.discipline} ${topic.macroTopic} ${topic.board} ${topic.key}`
      );
      if (terms.length > 0 && !terms.every((term) => hay.includes(term))) continue;

      let rank = 0;
      if (topic.key === value) rank += 200;
      if (recentSet.has(topic.key)) rank += 60;
      if (preferredBoard && topic.board === preferredBoard) rank += 25;
      if (preferredArea && matchTopicToEnemArea(topic) === preferredArea) rank += 35;
      if (q && normalizeFold(topic.title).startsWith(q)) rank += 40;
      if (topic.defaultStarred) rank += 10;
      scored.push({ topic, rank });
    }

    scored.sort((a, b) => {
      if (b.rank !== a.rank) return b.rank - a.rank;
      return (b.topic.percent ?? 0) - (a.topic.percent ?? 0);
    });

    return scored.slice(0, 60).map((item) => item.topic);
  }, [query, boardFilter, value, recentSet, preferredBoard, preferredArea]);

  useEffect(() => {
    setActiveIdx(0);
  }, [query, boardFilter, open]);

  useEffect(() => {
    if (!open) return;
    const updatePosition = () => {
      const btn = triggerRef.current;
      if (!btn) {
        setOpen(false);
        return;
      }
      const rect = btn.getBoundingClientRect();
      setPopoverPos(
        computePopoverPosition(
          rect,
          { width: window.innerWidth, height: window.innerHeight },
          Math.max(320, Math.min(440, rect.width + 60)),
          380,
          'left'
        )
      );
    };
    updatePosition();
    window.setTimeout(() => inputRef.current?.focus(), 10);

    const onDown = (ev: MouseEvent) => {
      const target = ev.target as Node;
      if (triggerRef.current?.contains(target) || popoverRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        ev.preventDefault();
        setOpen(false);
      }
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [open]);

  const selectTopic = (topic: SyllabusTopicItem | null) => {
    onChange(topic ? topic.key : null, topic);
    setOpen(false);
    setQuery('');
  };

  const handleSearchKeyDown = (ev: React.KeyboardEvent<HTMLInputElement>) => {
    if (ev.key === 'ArrowDown') {
      ev.preventDefault();
      setActiveIdx((i) => Math.min(Math.max(0, filteredTopics.length - 1), i + 1));
    } else if (ev.key === 'ArrowUp') {
      ev.preventDefault();
      setActiveIdx((i) => Math.max(0, i - 1));
    } else if (ev.key === 'Enter' && filteredTopics[activeIdx]) {
      ev.preventDefault();
      selectTopic(filteredTopics[activeIdx]);
    }
  };

  return (
    <div className={`relative ${className}`}>
      <div className="flex items-center gap-1">
        <button
          ref={triggerRef}
          type="button"
          aria-label={ariaLabel}
          aria-expanded={open}
          onClick={() => setOpen((prev) => !prev)}
          className={`w-full flex items-center justify-between gap-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-2)] text-left transition-colors hover:border-[var(--accent)]/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
            compact ? 'px-2.5 py-1.5 text-xs' : 'px-3 py-2 text-sm'
          }`}
        >
          <span className="flex items-center gap-2 min-w-0 flex-1">
            <BookMarked className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
            {selectedTopic ? (
              <span className="truncate text-[var(--text-primary)] font-medium">
                {selectedTopic.title}{' '}
                <span className="text-[var(--text-tertiary)] font-normal">
                  · {selectedTopic.board} · {selectedTopic.discipline}
                </span>
              </span>
            ) : (
              <span className="truncate text-[var(--text-tertiary)]">{placeholder}</span>
            )}
          </span>
          <ChevronDown className="w-3.5 h-3.5 text-[var(--text-tertiary)] shrink-0" />
        </button>

        {allowClear && selectedTopic && (
          <button
            type="button"
            aria-label="Limpar conteúdo selecionado"
            onClick={() => selectTopic(null)}
            className={`rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-2)] text-[var(--text-tertiary)] hover:text-[var(--text-primary)] shrink-0 ${
              compact ? 'p-1.5' : 'p-2'
            }`}
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {open &&
        popoverPos &&
        createPortal(
          <div
            ref={popoverRef}
            style={{
              position: 'fixed',
              top: popoverPos.top,
              left: popoverPos.left,
              width: popoverPos.minWidth,
              zIndex: 120,
            }}
            className="rounded-2xl liquid-popover border border-[var(--border-hairline)] shadow-2xl p-2.5 space-y-2"
          >
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[var(--text-tertiary)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={handleSearchKeyDown}
                placeholder="Buscar por assunto, disciplina ou banca..."
                aria-label="Buscar assunto no edital"
                className="w-full pl-8 pr-3 py-1.5 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] text-xs outline-none focus:border-[var(--accent)]"
              />
            </div>

            <div className="flex flex-wrap items-center gap-1 text-[11px]">
              {(['ALL', 'ENEM', 'UNIRV', 'UFG', 'FUVEST'] as const).map((b) => (
                <button
                  key={b}
                  type="button"
                  onClick={() => setBoardFilter(b)}
                  className={`px-2 py-1 rounded-lg transition-colors ${
                    boardFilter === b
                      ? 'bg-[var(--accent)] text-[var(--accent-fg)] font-semibold'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--surface-2)]'
                  }`}
                >
                  {b === 'ALL' ? 'Todas' : b}
                </button>
              ))}
              {selectedTopic && (
                <button
                  type="button"
                  onClick={() => selectTopic(null)}
                  className="ml-auto px-2 py-1 rounded-lg text-[var(--text-tertiary)] hover:text-[var(--text-primary)]"
                >
                  Sem vínculo
                </button>
              )}
            </div>

            <div className="max-h-64 overflow-y-auto divide-y divide-[var(--border-hairline)]/60 pr-0.5">
              {filteredTopics.length === 0 ? (
                <div className="py-6 text-center text-xs text-[var(--text-tertiary)]">
                  Nenhum conteúdo encontrado para "{query}".
                </div>
              ) : (
                filteredTopics.map((topic, idx) => {
                  const isSelected = topic.key === value;
                  const isHighlighted = idx === activeIdx;
                  return (
                    <button
                      key={topic.key}
                      type="button"
                      onMouseEnter={() => setActiveIdx(idx)}
                      onClick={() => selectTopic(topic)}
                      className={`w-full text-left px-2.5 py-2 transition-colors rounded-lg ${
                        isSelected
                          ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                          : isHighlighted
                            ? 'bg-[var(--surface-2)] text-[var(--text-primary)]'
                            : 'text-[var(--text-primary)] hover:bg-[var(--surface-2)]'
                      }`}
                    >
                      <div className="text-xs font-medium leading-snug">{topic.title}</div>
                      <div className="text-[11px] text-[var(--text-tertiary)] mt-0.5 font-mono-tabular">
                        {topic.board} · {topic.discipline} · {topic.macroTopic}
                        {topic.incidenceLabel ? ` · ${topic.incidenceLabel}` : ''}
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
