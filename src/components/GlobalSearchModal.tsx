import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Search, X } from 'lucide-react';
import { useAppStore } from '../stores/useAppStore';
import { useGlobalSearch, type SearchTypeFilter } from '../hooks/useGlobalSearch';
import {
  SearchResultsList,
  buildSearchModel,
  getVisibleFlatOptions,
  type FlatSearchOption,
} from './SearchResultsList';
import { SpringModal } from './MotionPrimitives';

export function GlobalSearchModal() {
  const { searchOpen, setSearchOpen } = useAppStore();
  const listboxId = useId();
  const inputRef = useRef<HTMLInputElement | null>(null);

  const [query, setQuery] = useState('');
  const [activeFilter, setActiveFilter] = useState<SearchTypeFilter>('all');
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});
  const [activeIndex, setActiveIndex] = useState(0);

  const search = useGlobalSearch({
    query,
    enabled: searchOpen,
    onClose: () => setSearchOpen(false),
    setDashboardRange: (range) => {
      window.dispatchEvent(new CustomEvent('enemhub:set-dashboard-range', { detail: { range } }));
    },
  });

  useEffect(() => {
    if (!searchOpen) {
      setQuery('');
      setActiveFilter('all');
      setExpandedGroups({});
      setActiveIndex(0);
    } else {
      window.setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [searchOpen]);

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

    if (e.key === 'Tab' && visibleFlatOptions.length > 0) {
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
        setSearchOpen(false);
      }
    }
  };

  const activeDescendantId =
    visibleFlatOptions[activeIndex] ? `${listboxId}-opt-${activeIndex}` : undefined;

  return (
    <SpringModal
      open={searchOpen}
      onClose={() => setSearchOpen(false)}
      ariaLabel="Busca global e comandos"
      zIndexClass="z-[84]"
      alignTop
      panelClassName="w-full max-w-2xl rounded-[22px] liquid-modal overflow-hidden"
    >
      <div className="flex items-center gap-3 px-4 py-3.5 border-b border-[var(--border-hairline)]">
        <Search className="w-5 h-5 text-[var(--text-tertiary)] shrink-0" />
        <input
          ref={inputRef}
          autoFocus
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={handleKeyDown}
          role="combobox"
          aria-expanded={searchOpen}
          aria-controls={listboxId}
          aria-activedescendant={activeDescendantId}
          aria-label="Buscar matérias, itens ou executar comando"
          placeholder="Buscar matérias, redações, simulados ou digitar um comando..."
          autoComplete="off"
          spellCheck={false}
          className="flex-1 bg-transparent text-sm sm:text-base outline-none placeholder:text-[var(--text-tertiary)]"
        />
        {query && (
          <button
            type="button"
            aria-label="Limpar busca"
            onClick={() => {
              setQuery('');
              inputRef.current?.focus();
            }}
            className="p-1 text-[var(--text-tertiary)] hover:text-[var(--text-primary)]"
          >
            <X className="w-4 h-4" />
          </button>
        )}
        <button
          type="button"
          aria-label="Fechar busca"
          onClick={() => setSearchOpen(false)}
          className="p-1 text-[var(--text-tertiary)] hover:text-[var(--text-primary)]"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="max-h-[65vh] overflow-y-auto p-3">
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
      </div>
    </SpringModal>
  );
}
