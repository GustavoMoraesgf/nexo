import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Search, X } from 'lucide-react';
import { useAppStore } from '../stores/useAppStore';
import { useGlobalSearch, type SearchTypeFilter } from '../hooks/useGlobalSearch';
import {
  SearchResultsList,
  buildSearchModel,
  getVisibleFlatOptions,
  type FlatSearchOption,
} from './SearchResultsList';
import { IOS_PILL_SPRING, IOS_SHEET_SPRING } from './motionConfig';

const ROTATING_PLACEHOLDERS = [
  'Buscar redações, livros, simulados ou erros...',
  'Comando rápido: "adicionar redação" ou "nova tarefa amanhã 14h"...',
  'Experimente "iniciar timer matemática" ou "mudar formato da data"...',
  'Pesquise anotações, repertórios, tarefas ou compromissos...',
];

interface HomeSearchBarProps {
  setDashboardRange?: (range: 'day' | 'week' | 'month' | 'cycle' | 'all') => void;
}

export function HomeSearchBar({ setDashboardRange }: HomeSearchBarProps) {
  const { searchOpen, dayDrawerDate, focusModeOpen } = useAppStore();
  const prefersReduced = useReducedMotion();
  const listboxId = useId();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const pillRef = useRef<HTMLDivElement | null>(null);
  const dropdownRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [focused, setFocused] = useState(false);
  const [placeholderIdx, setPlaceholderIdx] = useState(0);
  const [activeFilter, setActiveFilter] = useState<SearchTypeFilter>('all');
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});
  const [activeIndex, setActiveIndex] = useState(0);
  const [dropdownPos, setDropdownPos] = useState<{
    top: number;
    left: number;
    width: number;
    maxHeight: number;
  } | null>(null);

  const updateDropdownPos = useCallback(() => {
    const el = pillRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const width = Math.min(rect.width, window.innerWidth - 24);
    const left = Math.max(12, Math.min(rect.left, window.innerWidth - width - 12));
    const availableBelow = Math.max(220, window.innerHeight - rect.bottom - 20);
    setDropdownPos({
      top: Math.round(rect.bottom + 10),
      left: Math.round(left),
      width: Math.round(width),
      maxHeight: Math.round(Math.min(460, availableBelow)),
    });
  }, []);

  const search = useGlobalSearch({
    query,
    enabled: open,
    onClose: () => {
      setOpen(false);
      inputRef.current?.blur();
    },
    setDashboardRange,
  });

  // Rotate placeholder every 3.5s while idle
  useEffect(() => {
    if (query.trim().length > 0 || focused) return;
    const timer = window.setInterval(() => {
      setPlaceholderIdx((prev) => (prev + 1) % ROTATING_PLACEHOLDERS.length);
    }, 3500);
    return () => window.clearInterval(timer);
  }, [query, focused]);

  // Global "/" shortcut when no input is focused
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
      if (searchOpen || dayDrawerDate || focusModeOpen) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      e.preventDefault();
      setOpen(true);
      inputRef.current?.focus();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [searchOpen, dayDrawerDate, focusModeOpen]);

  // Position portaled dropdown & bring pill clear of fixed topbar if scrolled partially beneath it
  useEffect(() => {
    if (!open) {
      setDropdownPos(null);
      return;
    }
    const rect = pillRef.current?.getBoundingClientRect();
    if (rect && rect.top < 76) {
      window.scrollBy({ top: rect.top - 80, behavior: 'smooth' });
    }
    updateDropdownPos();

    const onScrollOrResize = (e: Event) => {
      if (e.type === 'scroll' && dropdownRef.current && e.target instanceof Node && dropdownRef.current.contains(e.target)) {
        return;
      }
      updateDropdownPos();
    };
    window.addEventListener('resize', onScrollOrResize);
    window.addEventListener('scroll', onScrollOrResize, true);
    return () => {
      window.removeEventListener('resize', onScrollOrResize);
      window.removeEventListener('scroll', onScrollOrResize, true);
    };
  }, [open, updateDropdownPos]);

  useEffect(() => {
    if (searchOpen || focusModeOpen) {
      setOpen(false);
    }
  }, [searchOpen, focusModeOpen]);

  // Outside click / touch dismiss (checks both search pill and portaled dropdown)
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (containerRef.current?.contains(target) || dropdownRef.current?.contains(target)) {
        return;
      }
      setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('touchstart', onPointerDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('touchstart', onPointerDown);
    };
  }, [open]);

  // Reset filter & active index when query changes
  useEffect(() => {
    setActiveFilter('all');
    setExpandedGroups({});
    setActiveIndex(0);
  }, [query]);

  const model = useMemo(
    () =>
      buildSearchModel(
        query,
        search.actionResult,
        search.results,
        search.staticHits,
        search.topQuickActions,
        activeFilter
      ),
    [query, search.actionResult, search.results, search.staticHits, search.topQuickActions, activeFilter]
  );

  const visibleFlatOptions = useMemo(
    () => getVisibleFlatOptions(model.sections, query, expandedGroups, activeFilter),
    [model.sections, query, expandedGroups, activeFilter]
  );

  useEffect(() => {
    if (activeIndex >= visibleFlatOptions.length) {
      setActiveIndex(Math.max(0, visibleFlatOptions.length - 1));
    }
  }, [visibleFlatOptions.length, activeIndex]);

  const handleSelectFlat = async (opt: FlatSearchOption) => {
    if (opt.kind === 'action') {
      await search.executeAction(opt.item);
    } else if (opt.kind === 'quick-action') {
      await search.executeAction({ action: opt.action, params: { rawQuery: query } });
    } else if (opt.kind === 'subject') {
      await search.startSubjectTimer(opt.subject.id);
    } else if (opt.kind === 'navigate') {
      search.navigateResult(opt.route);
    }
  };

  const handleKeyDown = async (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!open && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      setOpen(true);
      return;
    }

    if (e.key === 'ArrowDown') {
      if (visibleFlatOptions.length === 0) return;
      e.preventDefault();
      setActiveIndex((prev) => (prev + 1) % visibleFlatOptions.length);
      return;
    }

    if (e.key === 'ArrowUp') {
      if (visibleFlatOptions.length === 0) return;
      e.preventDefault();
      setActiveIndex((prev) => (prev - 1 + visibleFlatOptions.length) % visibleFlatOptions.length);
      return;
    }

    if (e.key === 'Enter') {
      const target = visibleFlatOptions[activeIndex];
      if (target) {
        e.preventDefault();
        await handleSelectFlat(target);
      }
      return;
    }

    if (e.key === 'Tab' && open && visibleFlatOptions.length > 0) {
      const first = visibleFlatOptions[activeIndex] ?? visibleFlatOptions[0];
      if (first.kind === 'action') {
        e.preventDefault();
        setQuery(`${first.item.action.label} `);
        return;
      }
      if (first.kind === 'quick-action') {
        e.preventDefault();
        setQuery(`${first.action.label} `);
        return;
      }
    }

    if (e.key === 'Escape') {
      e.preventDefault();
      if (query) {
        setQuery('');
      } else {
        setOpen(false);
        inputRef.current?.blur();
      }
    }
  };

  const activeDescendantId =
    open && visibleFlatOptions[activeIndex] ? `${listboxId}-opt-${activeIndex}` : undefined;

  return (
    <div ref={containerRef} className="relative w-full max-w-2xl mx-auto z-20">
      <motion.div
        ref={pillRef}
        animate={prefersReduced ? undefined : { scale: focused ? 1.01 : 1 }}
        transition={IOS_PILL_SPRING}
        className={`relative h-12 sm:h-14 rounded-full liquid-glass flex items-center gap-3 px-4 sm:px-5 transition-shadow border ${
          focused
            ? 'ring-2 ring-[var(--accent)]/40 border-[var(--accent)]/45 shadow-lg'
            : 'border-[var(--border-hairline)] hover:border-[var(--accent)]/30 shadow-sm'
        }`}
      >
        <Search className="w-5 h-5 text-[var(--text-tertiary)] shrink-0" />

        <div className="relative flex-1 h-full flex items-center min-w-0">
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              if (!open) setOpen(true);
            }}
            onFocus={() => {
              setFocused(true);
              setOpen(true);
            }}
            onBlur={() => setFocused(false)}
            onKeyDown={handleKeyDown}
            role="combobox"
            aria-expanded={open}
            aria-controls={listboxId}
            aria-activedescendant={activeDescendantId}
            aria-label="Buscar ou executar um comando"
            autoComplete="off"
            spellCheck={false}
            className="w-full h-full bg-transparent text-base outline-none text-[var(--text-primary)] z-10"
          />

          {!query && (
            <div className="pointer-events-none absolute inset-0 flex items-center overflow-hidden">
              <AnimatePresence mode="wait">
                <motion.span
                  key={placeholderIdx}
                  initial={prefersReduced ? { opacity: 1 } : { opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={prefersReduced ? { opacity: 0 } : { opacity: 0, y: -4 }}
                  transition={{ duration: 0.22 }}
                  className="text-sm sm:text-base text-[var(--text-tertiary)] truncate w-full text-left"
                >
                  {ROTATING_PLACEHOLDERS[placeholderIdx]}
                </motion.span>
              </AnimatePresence>
            </div>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {query ? (
            <button
              type="button"
              aria-label="Limpar busca"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                setQuery('');
                inputRef.current?.focus();
              }}
              className="p-1.5 rounded-full text-[var(--text-tertiary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-2)]/70 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          ) : (
            <div className="hidden sm:inline-flex items-center gap-1 text-[11px] text-[var(--text-tertiary)] select-none">
              <kbd className="px-1.5 py-0.5 rounded-md bg-[var(--surface-2)]/80 border border-[var(--border-hairline)] font-mono">
                Ctrl K
              </kbd>
              <kbd className="px-1.5 py-0.5 rounded-md bg-[var(--surface-2)]/80 border border-[var(--border-hairline)] font-mono">
                /
              </kbd>
            </div>
          )}
        </div>
      </motion.div>

      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {open && dropdownPos && (
              <motion.div
                ref={dropdownRef}
                key="home-search-dropdown"
                initial={prefersReduced ? { opacity: 0 } : { opacity: 0, y: -6, scale: 0.99 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={prefersReduced ? { opacity: 0 } : { opacity: 0, y: -6, scale: 0.99 }}
                transition={IOS_SHEET_SPRING}
                style={{
                  position: 'fixed',
                  top: dropdownPos.top,
                  left: dropdownPos.left,
                  width: dropdownPos.width,
                  maxHeight: dropdownPos.maxHeight,
                }}
                className="z-[70] rounded-[24px] liquid-popover shadow-2xl border border-[var(--border-hairline)] p-3 overflow-y-auto text-left"
              >
                <SearchResultsList
                  query={query}
                  loading={search.loading}
                  results={search.results}
                  staticHits={search.staticHits}
                  actionResult={search.actionResult}
                  recentQueries={search.recentQueries}
                  topQuickActions={search.topQuickActions}
                  activeFilter={activeFilter}
                  onChangeFilter={(f) => {
                    setActiveFilter(f);
                    setActiveIndex(0);
                  }}
                  expandedGroups={expandedGroups}
                  onExpandGroup={(key) => setExpandedGroups((prev) => ({ ...prev, [key]: true }))}
                  activeIndex={activeIndex}
                  onHoverIndex={setActiveIndex}
                  onSelectFlatItem={handleSelectFlat}
                  onPickRecent={(rq) => {
                    setQuery(rq);
                    inputRef.current?.focus();
                  }}
                  onClearRecent={search.clearRecent}
                  onSelectSuggestion={(sug) => {
                    setQuery(sug);
                    inputRef.current?.focus();
                  }}
                  listboxId={listboxId}
                />
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )}
    </div>
  );
}
