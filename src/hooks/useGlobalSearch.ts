import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../lib/api';
import { useAppStore } from '../stores/useAppStore';
import { ALL_APP_ROUTES_META, computeStudyDay } from '../shared/rules';
import { MILESTONE_DEFINITIONS } from '../shared/milestones';
import {
  ACTIONS,
  getActionUsageMap,
  normalizeQuery,
  rankActions,
  runAction,
  type ActionDefinition,
  type ActionRunDeps,
  type ParsedActionParams,
  type RankActionsResult,
  type RankedActionItem,
} from '../shared/searchActions';
import type { SearchResult, Subject } from '../shared/types';

export const SEARCH_RECENT_KEY = 'eh_search_recent';
const MAX_RECENT = 6;

export interface StaticSearchHit {
  id: string;
  kind: 'route' | 'setting' | 'milestone' | 'achievement' | 'quest';
  title: string;
  subtitle: string;
  route: string;
  badge: string;
}

export type SearchTypeFilter =
  | 'all'
  | 'actions'
  | 'subjects'
  | 'essays'
  | 'exams'
  | 'exam_sessions'
  | 'custom_templates'
  | 'exam_questions'
  | 'tasks'
  | 'events'
  | 'ddays'
  | 'graders'
  | 'books'
  | 'highlights'
  | 'repertoires'
  | 'axes'
  | 'errors'
  | 'library'
  | 'checkins'
  | 'study_sessions'
  | 'day_offs'
  | 'static';

interface SettingsSectionHit {
  id: string;
  title: string;
  subtitle: string;
  keywords: string;
  route: string;
}

const SETTINGS_SECTIONS: SettingsSectionHit[] = [
  {
    id: 'set-date',
    title: 'Data da Saudação',
    subtitle: 'Personalizar formato da data acima da frase no Início',
    keywords: 'data cabecalho formato data saudacao customizar',
    route: '/ajustes?section=data-saudacao',
  },
  {
    id: 'set-appearance',
    title: 'Aparência e Liquid Glass',
    subtitle: 'Tema claro/escuro, cor de destaque e transparência',
    keywords: 'tema cor aparencia vidro dock liquid glass',
    route: '/ajustes?section=aparencia',
  },
  {
    id: 'set-profile',
    title: 'Perfil / Nome do Estudante',
    subtitle: 'Nome exibido na saudação e rollover do dia de estudo',
    keywords: 'nome usuario perfil rollover virada horario',
    route: '/ajustes?section=perfil',
  },
  {
    id: 'set-goals',
    title: 'Metas e Horas de Estudo',
    subtitle: 'Meta semanal, meta diária, mínimo de streak e leitura',
    keywords: 'meta horas semanal diaria streak leitura',
    route: '/ajustes?section=metas-horas',
  },
  {
    id: 'set-pomodoro',
    title: 'Configurações do Pomodoro',
    subtitle: 'Tempos de foco, pausa curta, pausa longa e som',
    keywords: 'pomodoro foco pausa ciclos som timer',
    route: '/ajustes?section=pomodoro',
  },
  {
    id: 'set-cycle',
    title: 'Ciclo ENEM e Datas Oficiais',
    subtitle: 'Datas do ciclo ativo e dias de aplicação do ENEM',
    keywords: 'ciclo enem dia 1 dia 2 datas oficiais',
    route: '/ajustes?section=ciclo',
  },
  {
    id: 'set-danger',
    title: 'Zona de Perigo (Limpar Dados)',
    subtitle: 'Apagar registros mantendo backups seguros',
    keywords: 'apagar tudo limpar dados resetar zona de perigo',
    route: '/ajustes?section=zona-perigo',
  },
];

function loadRecentQueries(): string[] {
  try {
    const raw = window.localStorage.getItem(SEARCH_RECENT_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string' && x.trim().length > 0).slice(0, MAX_RECENT) : [];
  } catch {
    return [];
  }
}

function saveRecentQueries(list: string[]) {
  try {
    window.localStorage.setItem(SEARCH_RECENT_KEY, JSON.stringify(list.slice(0, MAX_RECENT)));
  } catch {
    // ignore storage errors
  }
}

const DEFAULT_QUICK_ACTION_IDS = ['new-task', 'new-essay', 'new-exam', 'start-timer', 'open-settings', 'run-backup'];

export interface UseGlobalSearchOptions {
  query: string;
  enabled: boolean;
  onClose?: () => void;
  setDashboardRange?: (range: 'day' | 'week' | 'month' | 'cycle' | 'all') => void;
}

export function useGlobalSearch({ query, enabled, onClose, setDashboardRange }: UseGlobalSearchOptions) {
  const store = useAppStore();
  const [results, setResults] = useState<SearchResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [recentQueries, setRecentQueries] = useState<string[]>(() => loadRecentQueries());
  const [usageMap, setUsageMap] = useState<Record<string, { count: number; lastUsedAt: number }>>(() =>
    getActionUsageMap()
  );
  const reqSeqRef = useRef(0);

  const todayIso = useMemo(
    () => computeStudyDay(Date.now(), Number(store.settings.rolloverHour ?? 5)),
    [store.settings.rolloverHour]
  );

  // Load subjects cache once when active and refresh when dataVersion updates
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    api
      .get<Subject[]>('/subjects')
      .then((rows) => {
        if (!cancelled && Array.isArray(rows)) setSubjects(rows);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [enabled, store.dataVersion]);

  // Refresh action usage map when opened
  useEffect(() => {
    if (enabled) {
      setUsageMap(getActionUsageMap());
      setRecentQueries(loadRecentQueries());
    }
  }, [enabled]);

  // Debounced GET /search
  useEffect(() => {
    if (!enabled) {
      setResults(null);
      setLoading(false);
      return;
    }
    const trimmed = query.trim();
    if (!trimmed) {
      reqSeqRef.current += 1;
      setResults(null);
      setLoading(false);
      return;
    }

    const seq = ++reqSeqRef.current;
    setLoading(true);
    const timer = window.setTimeout(() => {
      api
        .get<SearchResult>(`/search?q=${encodeURIComponent(trimmed)}`)
        .then((res) => {
          if (reqSeqRef.current === seq) {
            setResults(res);
            setLoading(false);
          }
        })
        .catch(() => {
          if (reqSeqRef.current === seq) {
            setLoading(false);
          }
        });
    }, 120);

    return () => window.clearTimeout(timer);
  }, [query, enabled]);

  const rankContext = useMemo(
    () => ({
      runningTimer: store.runningTimer,
      subjects,
      todayIso,
      usageMap,
      settings: store.settings,
    }),
    [store.runningTimer, subjects, todayIso, usageMap, store.settings]
  );

  const actionResult: RankActionsResult = useMemo(() => {
    if (!query.trim()) {
      return {
        items: [],
        hasActionVerb: false,
        verbOnly: false,
        verbKind: null,
        params: { rawQuery: '' },
      };
    }
    return rankActions(query, rankContext);
  }, [query, rankContext]);

  const topQuickActions: ActionDefinition[] = useMemo(() => {
    const available = ACTIONS.filter((a) => (a.isAvailable ? a.isAvailable(rankContext) : true));
    const usedIds = Object.entries(usageMap)
      .sort((a, b) => b[1].count - a[1].count || b[1].lastUsedAt - a[1].lastUsedAt)
      .map(([id]) => id);
    const orderedIds = Array.from(new Set([...usedIds, ...DEFAULT_QUICK_ACTION_IDS]));
    const picked: ActionDefinition[] = [];
    for (const id of orderedIds) {
      const found = available.find((a) => a.id === id);
      if (found) picked.push(found);
      if (picked.length >= 6) break;
    }
    return picked;
  }, [rankContext, usageMap]);

  const staticHits: StaticSearchHit[] = useMemo(() => {
    const normQ = normalizeQuery(query);
    if (!normQ) return [];
    const tokens = normQ.split(' ').filter(Boolean);
    const matches = (...fields: Array<string | null | undefined>) => {
      const joined = normalizeQuery(fields.filter(Boolean).join(' '));
      return joined.includes(normQ) || (tokens.length > 0 && tokens.every((t) => joined.includes(t)));
    };

    const hits: StaticSearchHit[] = [];

    for (const routeMeta of ALL_APP_ROUTES_META) {
      if (matches(routeMeta.label, routeMeta.description, routeMeta.path, routeMeta.id)) {
        hits.push({
          id: `route-${routeMeta.path}`,
          kind: 'route',
          title: routeMeta.label,
          subtitle: routeMeta.description || `Página ${routeMeta.path}`,
          route: routeMeta.path,
          badge: 'Página',
        });
      }
    }

    for (const sec of SETTINGS_SECTIONS) {
      if (matches(sec.title, sec.subtitle, sec.keywords)) {
        hits.push({
          id: sec.id,
          kind: 'setting',
          title: sec.title,
          subtitle: sec.subtitle,
          route: sec.route,
          badge: 'Ajustes',
        });
      }
    }

    for (const ms of MILESTONE_DEFINITIONS) {
      if (matches(ms.title, ms.badgeName, ms.description, `${ms.hoursThreshold}h`)) {
        hits.push({
          id: `ms-${ms.id}`,
          kind: 'milestone',
          title: `${ms.title} (${ms.hoursThreshold}h)`,
          subtitle: ms.badgeName,
          route: '/marcos',
          badge: 'Marco',
        });
      }
    }

    if (store.gamificationSummary) {
      for (const ach of store.gamificationSummary.achievements) {
        if (matches(ach.title, ach.description, ach.categoryLabel)) {
          hits.push({
            id: `ach-${ach.id}`,
            kind: 'achievement',
            title: ach.title,
            subtitle: `${ach.description} (${ach.current}/${ach.target})`,
            route: '/estatisticas',
            badge: ach.unlocked ? 'Conquista ✓' : 'Conquista',
          });
        }
      }
      for (const qItem of store.gamificationSummary.quests) {
        if (matches(qItem.title, qItem.description)) {
          hits.push({
            id: `quest-${qItem.id}`,
            kind: 'quest',
            title: qItem.title,
            subtitle: `${qItem.period === 'daily' ? 'Missão diária' : 'Missão semanal'} · ${qItem.current}/${qItem.target}`,
            route: qItem.route === '/tarefas' ? '/todo' : qItem.route,
            badge: qItem.completed ? 'Missão ✓' : 'Missão',
          });
        }
      }
    }

    return hits.slice(0, 12);
  }, [query, store.gamificationSummary]);

  const pushRecent = useCallback((qText: string) => {
    const clean = qText.trim();
    if (!clean) return;
    setRecentQueries((prev) => {
      const next = [clean, ...prev.filter((x) => x.toLowerCase() !== clean.toLowerCase())].slice(0, MAX_RECENT);
      saveRecentQueries(next);
      return next;
    });
  }, []);

  const clearRecent = useCallback(() => {
    setRecentQueries([]);
    saveRecentQueries([]);
  }, []);

  const buildDeps = useCallback(
    (): ActionRunDeps => ({
      navigate: store.navigate,
      startTimer: store.startTimer,
      pauseTimer: store.pauseTimer,
      resumeTimer: store.resumeTimer,
      stopTimer: store.stopTimer,
      updateSettings: store.updateSettings,
      setTheme: store.setTheme,
      isDark: store.isDark,
      settings: store.settings,
      setFocusModeOpen: store.setFocusModeOpen,
      setDayDrawerDate: store.setDayDrawerDate,
      setDashboardRange,
      pushToast: store.pushToast,
      bumpData: store.bumpData,
      refreshBackupStatus: store.refreshBackupStatus,
      api,
      setSearchOpen: (v: boolean) => {
        store.setSearchOpen(v);
        if (!v && onClose) onClose();
      },
      subjects,
      todayIso,
    }),
    [store, setDashboardRange, onClose, subjects, todayIso]
  );

  const executeAction = useCallback(
    async (item: RankedActionItem | { action: ActionDefinition; params: ParsedActionParams }) => {
      if (query.trim()) pushRecent(query);
      await runAction(item.action, item.params, buildDeps());
      setUsageMap(getActionUsageMap());
    },
    [query, pushRecent, buildDeps]
  );

  const navigateResult = useCallback(
    (to: string) => {
      if (query.trim()) pushRecent(query);
      store.setSearchOpen(false);
      onClose?.();
      store.navigate(to);
    },
    [query, pushRecent, store, onClose]
  );

  return {
    results,
    loading,
    subjects,
    todayIso,
    actionResult,
    topQuickActions,
    staticHits,
    recentQueries,
    pushRecent,
    clearRecent,
    executeAction,
    navigateResult,
    startSubjectTimer: async (subjectId: number) => {
      if (query.trim()) pushRecent(query);
      await store.startTimer(subjectId);
      store.setSearchOpen(false);
      onClose?.();
      store.navigate('/timer');
    },
  };
}
