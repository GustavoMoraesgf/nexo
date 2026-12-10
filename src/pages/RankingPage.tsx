import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Award,
  BookOpenCheck,
  Calendar,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  FileText,
  Flame,
  GraduationCap,
  Medal,
  RefreshCw,
  Search,
  Sparkles,
  TrendingDown,
  TrendingUp,
  Trophy,
  Users,
  X,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { api, ApiError } from '../lib/api';
import { SegmentedPills, SpringModal } from '../components/MotionPrimitives';
import { UserAvatar } from '../components/UserAvatar';
import { useAppStore } from '../stores/useAppStore';
import { formatDateBR, formatEssayScore, formatHM } from '../shared/rules';
import type {
  ExamBoard,
  RankingEssayScoreEntry,
  RankingPeriod,
  UserRankingEntry,
  UsersRankingPayload,
} from '../shared/types';

type RankingSortMode = 'period_study' | 'xp' | 'essays_count' | 'essay_score' | 'total_study' | 'consistency';
type BoardFilter = 'ALL' | ExamBoard;

const PERIOD_OPTIONS: Array<{ value: RankingPeriod; label: string }> = [
  { value: 'today', label: 'Hoje' },
  { value: 'week', label: 'Semanal' },
  { value: 'month', label: 'Mensal' },
  { value: '30d', label: '30 dias' },
  { value: 'year', label: 'Anual' },
  { value: 'all', label: 'Todo o período' },
];

const PERIOD_META: Record<
  RankingPeriod,
  {
    nounShort: string;
    studyHeader: string;
    studyKpiTitle: string;
    essaysKpiTitle: string;
    scoreKpiTitle: string;
    seriesTitle: string;
    chartSubtitleHours: string;
    navigable: boolean;
  }
> = {
  today: {
    nounShort: 'hoje',
    studyHeader: 'Horas no dia',
    studyKpiTitle: 'Mais estudou no dia',
    essaysKpiTitle: 'Mais redações no dia',
    scoreKpiTitle: 'Melhor média no dia',
    seriesTitle: 'Distribuição por faixa de horário',
    chartSubtitleHours: 'Horas no dia selecionado vs dia anterior',
    navigable: true,
  },
  week: {
    nounShort: 'na semana',
    studyHeader: 'Horas na semana',
    studyKpiTitle: 'Mais estudou na semana',
    essaysKpiTitle: 'Mais redações na semana',
    scoreKpiTitle: 'Melhor média na semana',
    seriesTitle: 'Ritmo diário da semana (Seg a Dom)',
    chartSubtitleHours: 'Horas na semana selecionada vs semana anterior',
    navigable: true,
  },
  month: {
    nounShort: 'no mês',
    studyHeader: 'Horas no mês',
    studyKpiTitle: 'Mais estudou no mês',
    essaysKpiTitle: 'Mais redações no mês',
    scoreKpiTitle: 'Melhor média no mês',
    seriesTitle: 'Evolução semanal no mês',
    chartSubtitleHours: 'Horas no mês selecionado vs mês anterior',
    navigable: true,
  },
  '30d': {
    nounShort: 'nos 30 dias',
    studyHeader: 'Horas (30 dias)',
    studyKpiTitle: 'Mais estudou em 30 dias',
    essaysKpiTitle: 'Mais redações em 30 dias',
    scoreKpiTitle: 'Melhor média em 30 dias',
    seriesTitle: 'Blocos de 6 dias na janela',
    chartSubtitleHours: 'Últimos 30 dias vs 30 dias anteriores',
    navigable: true,
  },
  year: {
    nounShort: 'no ano',
    studyHeader: 'Horas no ano',
    studyKpiTitle: 'Mais estudou no ano',
    essaysKpiTitle: 'Mais redações no ano',
    scoreKpiTitle: 'Melhor média no ano',
    seriesTitle: 'Evolução mês a mês no ano (Jan a Dez)',
    chartSubtitleHours: 'Horas no ano selecionado vs ano anterior',
    navigable: true,
  },
  all: {
    nounShort: 'no total',
    studyHeader: 'Total acumulado',
    studyKpiTitle: 'Mais estudou no total',
    essaysKpiTitle: 'Mais redações no total',
    scoreKpiTitle: 'Melhor média geral',
    seriesTitle: 'Histórico ao longo do tempo',
    chartSubtitleHours: 'Total de horas acumuladas por perfil',
    navigable: false,
  },
};

const ESSAY_ORIGIN_LABELS: Record<string, string> = {
  free: 'Avulsa',
  exam: 'Simulado',
  enem_past: 'ENEM Anterior',
  unirv_past: 'UniRV Anterior',
  ufg_past: 'UFG Anterior',
  fuvest_past: 'FUVEST Anterior',
  course: 'Cursinho',
};

const TOOLTIP_STYLE = {
  backgroundColor: 'var(--surface-1)',
  border: '1px solid var(--border-hairline)',
  borderRadius: 12,
  fontSize: 12,
  color: 'var(--text-primary)',
};

function getPeriodBoardEssayMetrics(
  user: UserRankingEntry,
  boardFilter: BoardFilter
): {
  totalCount: number;
  gradedCount: number;
  avgLabel: string;
  bestLabel: string;
  avgPct: number | null;
  bestPct: number | null;
  latestScore: RankingEssayScoreEntry | null;
  scores: RankingEssayScoreEntry[];
} {
  const filteredScores =
    boardFilter === 'ALL'
      ? user.period_essay_scores
      : user.period_essay_scores.filter((s) => s.exam_board === boardFilter);

  if (boardFilter === 'ALL') {
    const avgLabel =
      user.period_essay_avg_enem_score !== null
        ? `${user.period_essay_avg_enem_score} pts`
        : user.period_essay_avg_pct !== null
          ? `${user.period_essay_avg_pct}%`
          : '—';
    const bestLabel =
      user.period_essay_best_enem_score !== null
        ? `${user.period_essay_best_enem_score} pts`
        : user.period_essay_best_pct !== null
          ? `${user.period_essay_best_pct}%`
          : '—';

    return {
      totalCount: user.period_essays_total,
      gradedCount: user.period_essays_graded_count,
      avgLabel,
      bestLabel,
      avgPct: user.period_essay_avg_pct,
      bestPct: user.period_essay_best_pct,
      latestScore: user.period_essay_latest_score,
      scores: filteredScores,
    };
  }

  const boardSummary = user.period_essays_by_board.find((b) => b.board === boardFilter);
  const maxForBoard = boardFilter === 'UNIRV' ? 8 : boardFilter === 'UFG' ? 24 : boardFilter === 'FUVEST' ? 50 : 1000;
  const gradedInBoard = filteredScores.filter((e) => (e.status === 'graded' || e.status === 'zero') && e.total !== null);
  return {
    totalCount: boardSummary?.total_count ?? 0,
    gradedCount: boardSummary?.graded_count ?? 0,
    avgLabel:
      boardSummary?.avg_native !== null && boardSummary?.avg_native !== undefined
        ? formatEssayScore(boardSummary.avg_native, maxForBoard, boardFilter)
        : '—',
    bestLabel:
      boardSummary?.best_native !== null && boardSummary?.best_native !== undefined
        ? formatEssayScore(boardSummary.best_native, maxForBoard, boardFilter)
        : '—',
    avgPct: boardSummary?.avg_pct ?? null,
    bestPct: boardSummary?.best_pct ?? null,
    latestScore: gradedInBoard[0] ?? filteredScores[0] ?? null,
    scores: filteredScores,
  };
}

function formatEssayStatusLabel(entry: RankingEssayScoreEntry): string {
  if (entry.status === 'zero') return 'Zerada';
  if (entry.status === 'graded') return 'Corrigida';
  if (entry.status === 'waiting') return 'Aguardando';
  return 'Rascunho';
}

function getRankMedalColor(positionIndex: number): string {
  if (positionIndex === 0) return 'text-[#F59E0B]';
  if (positionIndex === 1) return 'text-[#94A3B8]';
  if (positionIndex === 2) return 'text-[#D97706]';
  return 'text-[var(--text-tertiary)]';
}

export function RankingSection({ embedded = false }: { embedded?: boolean }) {
  const { currentUser, dataVersion, pushToast, navigate } = useAppStore();
  const [period, setPeriod] = useState<RankingPeriod>('week');
  const [periodOffset, setPeriodOffset] = useState<number>(0);
  const [payload, setPayload] = useState<UsersRankingPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [sortMode, setSortMode] = useState<RankingSortMode>('period_study');
  const [boardFilter, setBoardFilter] = useState<BoardFilter>('ALL');
  const [chartMetric, setChartMetric] = useState<'period_hours' | 'essay_pct' | 'gamification'>('period_hours');
  const [search, setSearch] = useState('');
  const [showAllRankingRows, setShowAllRankingRows] = useState(false);
  const [selectedUserId, setSelectedUserId] = useState<number | null>(null);
  const [profileModalUser, setProfileModalUser] = useState<UserRankingEntry | null>(null);

  const loadRanking = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const qs = new URLSearchParams({
        period,
        offset: String(period === 'all' ? 0 : periodOffset),
      });
      const res = await api.get<UsersRankingPayload>(`/auth/ranking?${qs.toString()}`);
      setPayload(res);
      setSelectedUserId((prev) => {
        if (prev && res.users.some((u) => u.id === prev)) return prev;
        return res.users[0]?.id ?? currentUser?.id ?? null;
      });
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Não foi possível carregar o ranking dos usuários.';
      setErrorMsg(msg);
      pushToast({ message: msg, tone: 'error' });
    } finally {
      setLoading(false);
    }
  }, [currentUser?.id, period, periodOffset, pushToast]);

  useEffect(() => {
    void loadRanking();
  }, [loadRanking, dataVersion]);

  const handleSelectPeriod = (next: string) => {
    setPeriod(next as RankingPeriod);
    setPeriodOffset(0);
  };

  const activePeriod = payload?.period ?? period;
  const pMeta = PERIOD_META[activePeriod];

  const sortedAndFilteredUsers = useMemo(() => {
    if (!payload) return [];
    const q = search.trim().toLowerCase();
    const list = payload.users.filter((u) => {
      if (!q) return true;
      return `${u.display_name} ${u.username} ${u.bio || ''}`.toLowerCase().includes(q);
    });

    return [...list].sort((a, b) => {
      if (sortMode === 'period_study') {
        if (b.period_study_sec !== a.period_study_sec) return b.period_study_sec - a.period_study_sec;
        return b.total_study_sec - a.total_study_sec;
      }
      if (sortMode === 'xp') {
        if ((b.gamification_total_xp ?? 0) !== (a.gamification_total_xp ?? 0)) {
          return (b.gamification_total_xp ?? 0) - (a.gamification_total_xp ?? 0);
        }
        if ((b.gamification_achievements_unlocked ?? 0) !== (a.gamification_achievements_unlocked ?? 0)) {
          return (b.gamification_achievements_unlocked ?? 0) - (a.gamification_achievements_unlocked ?? 0);
        }
        return b.total_study_sec - a.total_study_sec;
      }
      if (sortMode === 'essays_count') {
        const am = getPeriodBoardEssayMetrics(a, boardFilter);
        const bm = getPeriodBoardEssayMetrics(b, boardFilter);
        if (bm.totalCount !== am.totalCount) return bm.totalCount - am.totalCount;
        if (b.essays_total !== a.essays_total) return b.essays_total - a.essays_total;
        return (bm.avgPct ?? -1) - (am.avgPct ?? -1);
      }
      if (sortMode === 'essay_score') {
        const am = getPeriodBoardEssayMetrics(a, boardFilter);
        const bm = getPeriodBoardEssayMetrics(b, boardFilter);
        const aAvg = am.avgPct ?? -1;
        const bAvg = bm.avgPct ?? -1;
        if (bAvg !== aAvg) return bAvg - aAvg;
        const aBest = am.bestPct ?? -1;
        const bBest = bm.bestPct ?? -1;
        if (bBest !== aBest) return bBest - aBest;
        return bm.gradedCount - am.gradedCount;
      }
      if (sortMode === 'total_study') {
        if (b.total_study_sec !== a.total_study_sec) return b.total_study_sec - a.total_study_sec;
        return b.period_study_sec - a.period_study_sec;
      }
      // consistency
      if (b.current_streak_days !== a.current_streak_days) return b.current_streak_days - a.current_streak_days;
      if ((b.period_exams_avg_pct ?? -1) !== (a.period_exams_avg_pct ?? -1)) {
        return (b.period_exams_avg_pct ?? -1) - (a.period_exams_avg_pct ?? -1);
      }
      return b.period_study_sec - a.period_study_sec;
    });
  }, [payload, search, sortMode, boardFilter]);

  const selectedUser = useMemo(() => {
    if (!payload || payload.users.length === 0) return null;
    return (
      payload.users.find((u) => u.id === selectedUserId) ||
      sortedAndFilteredUsers[0] ||
      payload.users[0]
    );
  }, [payload, selectedUserId, sortedAndFilteredUsers]);

  const periodStudyLeader = useMemo(() => {
    if (!payload) return null;
    return payload.users.find((u) => u.id === payload.leaders.periodStudyUserId) || null;
  }, [payload]);

  const periodEssaysCountLeader = useMemo(() => {
    if (!payload) return null;
    return payload.users.find((u) => u.id === payload.leaders.periodEssaysCountUserId) || null;
  }, [payload]);

  const periodEssayScoreLeader = useMemo(() => {
    if (!payload) return null;
    return payload.users.find((u) => u.id === payload.leaders.periodEssayScoreUserId) || null;
  }, [payload]);

  const streakLeader = useMemo(() => {
    if (!payload) return null;
    return payload.users.find((u) => u.id === payload.leaders.streakUserId) || null;
  }, [payload]);

  const xpLeader = useMemo(() => {
    if (!payload) return null;
    return payload.users.find((u) => u.id === payload.leaders.xpUserId) || null;
  }, [payload]);

  const comparisonChartData = useMemo(() => {
    if (!payload) return [];
    return sortedAndFilteredUsers.slice(0, 10).map((u) => {
      const bm = getPeriodBoardEssayMetrics(u, boardFilter);
      return {
        name: u.display_name.split(/\s+/)[0] || u.username,
        fullName: u.display_name,
        periodHours: Number((u.period_study_sec / 3600).toFixed(2)),
        prevPeriodHours: Number((u.prev_period_study_sec / 3600).toFixed(2)),
        essayAvgPct: bm.avgPct ?? 0,
        essayBestPct: bm.bestPct ?? 0,
        essaysCount: bm.totalCount,
        totalXp: u.gamification_total_xp ?? 0,
        level: u.gamification_level ?? 1,
        achievementsUnlocked: u.gamification_achievements_unlocked ?? 0,
      };
    });
  }, [payload, sortedAndFilteredUsers, boardFilter]);

  if (loading && !payload) {
    return (
      <div className="space-y-4">
        <div className="h-28 rounded-[22px] liquid-glass animate-pulse" />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-28 rounded-[20px] liquid-glass animate-pulse" />
          ))}
        </div>
        <div className="h-72 rounded-[22px] liquid-glass animate-pulse" />
      </div>
    );
  }

  if (errorMsg && !payload) {
    return (
      <div className="rounded-[22px] liquid-glass p-8 text-center space-y-3">
        <Trophy className="w-8 h-8 text-[var(--semantic-error)] mx-auto" />
        <div className="text-sm font-semibold">{errorMsg}</div>
        <button
          type="button"
          onClick={() => void loadRanking()}
          className="px-4 py-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold inline-flex items-center gap-1.5"
        >
          <RefreshCw className="w-3.5 h-3.5" /> Tentar novamente
        </button>
      </div>
    );
  }

  if (!payload) return null;

  const selectedUserBoardStats = selectedUser ? getPeriodBoardEssayMetrics(selectedUser, boardFilter) : null;
  const maxSeriesSecForSelected = selectedUser
    ? Math.max(3600, ...selectedUser.period_series.map((b) => b.sec))
    : 3600;
  const totalGroupPeriodSec = Math.max(1, payload.totals.totalPeriodStudySec);
  const isFilteringRanking = search.trim().length > 0;
  const visibleRankingUsers =
    isFilteringRanking || showAllRankingRows
      ? sortedAndFilteredUsers
      : sortedAndFilteredUsers.slice(0, 5);
  const hasMoreThanTop5 = !isFilteringRanking && sortedAndFilteredUsers.length > 5;
  const currentUserRankIndex = sortedAndFilteredUsers.findIndex((u) => u.is_current_user);

  return (
    <div className="space-y-6">
      {/* Header Strip with Temporal Window & Filters */}
      <section className="rounded-[22px] liquid-glass p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2.5">
              <Trophy className="w-5 h-5 text-[var(--accent)]" />
              {embedded ? (
                <h3 className="text-lg font-display font-bold tracking-tight">Ranking dos Usuários</h3>
              ) : (
                <h1 className="text-xl font-display font-bold tracking-tight">Ranking dos Usuários</h1>
              )}
            </div>
            <p className="text-xs text-[var(--text-secondary)]">
              Comparativo entre perfis ativos em{' '}
              <span className="font-semibold text-[var(--text-primary)]">{payload.period_label}</span>
              {' · '}
              {payload.totals.usersCount} perfil(is)
              {' · '}
              <span className="font-mono-tabular font-semibold text-[var(--text-primary)]">
                {formatHM(payload.totals.totalPeriodStudySec)}
              </span>{' '}
              somadas no período
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {currentUser?.role === 'admin' && !embedded && (
              <button
                type="button"
                onClick={() => navigate('/admin')}
                className="px-3.5 py-2 rounded-full bg-[var(--surface-2)] border border-[var(--border-hairline)] hover:border-[var(--accent)] text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
              >
                <Users className="w-3.5 h-3.5 text-[var(--accent)]" /> Gerenciar perfis
              </button>
            )}
            <button
              type="button"
              onClick={() => void loadRanking()}
              disabled={loading}
              className="px-3.5 py-2 rounded-full bg-[var(--surface-2)] border border-[var(--border-hairline)] hover:border-[var(--accent)] text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Atualizar
            </button>
          </div>
        </div>

        {/* Period Window Selector + Navigation */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[var(--border-hairline)]/60">
          <div className="overflow-x-auto no-scrollbar max-w-full">
            <SegmentedPills
              groupId={`ranking-period-${embedded ? 'emb' : 'page'}`}
              variant="soft"
              value={period}
              onChange={handleSelectPeriod}
              options={PERIOD_OPTIONS}
            />
          </div>

          {pMeta.navigable && (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setPeriodOffset((o) => Math.max(-120, o - 1))}
                title="Período anterior"
                className="p-1.5 rounded-full bg-[var(--surface-2)] border border-[var(--border-hairline)] hover:border-[var(--accent)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <div className="px-2.5 py-1 rounded-full bg-[var(--surface-2)]/60 border border-[var(--border-hairline)]/70 text-[11px] font-mono-tabular font-medium inline-flex items-center gap-1.5">
                <Calendar className="w-3 h-3 text-[var(--accent)]" />
                <span>{payload.period_label}</span>
              </div>
              <button
                type="button"
                disabled={periodOffset >= 0}
                onClick={() => setPeriodOffset((o) => Math.min(0, o + 1))}
                title="Próximo período"
                className="p-1.5 rounded-full bg-[var(--surface-2)] border border-[var(--border-hairline)] hover:border-[var(--accent)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-40 disabled:pointer-events-none transition-colors"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
              {periodOffset < 0 && (
                <button
                  type="button"
                  onClick={() => setPeriodOffset(0)}
                  className="px-2.5 py-1 rounded-full text-[11px] font-semibold text-[var(--accent)] hover:bg-[var(--accent-soft)] transition-colors"
                >
                  Atual
                </button>
              )}
            </div>
          )}
        </div>

        {/* Sort & Board Filters */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[var(--border-hairline)]/40">
          <div className="overflow-x-auto no-scrollbar max-w-full">
            <SegmentedPills
              groupId={`ranking-sort-${embedded ? 'emb' : 'page'}`}
              variant="soft"
              value={sortMode}
              onChange={(v) => setSortMode(v as RankingSortMode)}
              options={[
                { value: 'period_study', label: 'Mais estudou' },
                { value: 'xp', label: 'Nível & XP' },
                { value: 'essays_count', label: 'Mais redações' },
                { value: 'essay_score', label: 'Notas na redação' },
                { value: 'total_study', label: 'Acumulado geral' },
                { value: 'consistency', label: 'Sequência & simulados' },
              ]}
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <SegmentedPills
              groupId={`ranking-board-${embedded ? 'emb' : 'page'}`}
              variant="soft"
              tone="soft"
              value={boardFilter}
              onChange={(v) => setBoardFilter(v as BoardFilter)}
              options={[
                { value: 'ALL', label: 'Todas as bancas' },
                { value: 'ENEM', label: 'ENEM' },
                { value: 'UNIRV', label: 'UniRV' },
                { value: 'UFG', label: 'UFG' },
                { value: 'FUVEST', label: 'FUVEST' },
              ]}
            />

            {payload.users.length > 3 && (
              <div className="relative">
                <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-tertiary)]" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Filtrar perfil..."
                  className="pl-8 pr-3 py-1.5 rounded-full bg-[var(--surface-2)]/70 border border-[var(--border-hairline)] text-xs focus:outline-none focus:ring-2 focus:ring-[var(--accent)] w-40"
                />
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Leaders Summary Cards (1-level crisp layout) */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-4">
        <div
          className="rounded-[20px] liquid-glass p-4 space-y-2.5 cursor-pointer hover:border-[var(--accent)]/40 transition-colors"
          onClick={() => {
            setSortMode('period_study');
            if (periodStudyLeader) setSelectedUserId(periodStudyLeader.id);
          }}
        >
          <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
            <span className="font-medium">{pMeta.studyKpiTitle}</span>
            <Clock className="w-4 h-4 text-[var(--accent)]" />
          </div>
          {periodStudyLeader ? (
            <>
              <div className="flex items-center gap-2.5">
                <UserAvatar
                  displayName={periodStudyLeader.display_name}
                  color={periodStudyLeader.avatar_color}
                  avatarUrl={periodStudyLeader.avatar_url}
                  size="sm"
                />
                <div className="min-w-0">
                  <div className="text-sm font-bold truncate">
                    {periodStudyLeader.display_name}
                    {periodStudyLeader.is_current_user && (
                      <span className="text-[11px] font-medium text-[var(--accent)]"> · Você</span>
                    )}
                  </div>
                  <div className="text-lg font-mono-tabular font-bold text-[var(--accent)] leading-tight">
                    {formatHM(periodStudyLeader.period_study_sec)}
                  </div>
                </div>
              </div>
              <div className="text-[11px] text-[var(--text-tertiary)] font-mono-tabular">
                {periodStudyLeader.period_active_days} dia(s) ativo(s) · {periodStudyLeader.period_sessions_count} sessões
              </div>
            </>
          ) : (
            <div className="text-xs text-[var(--text-tertiary)] py-2">
              Nenhuma sessão registrada {pMeta.nounShort}.
            </div>
          )}
        </div>

        <div
          className="rounded-[20px] liquid-glass p-4 space-y-2.5 cursor-pointer hover:border-[var(--accent)]/40 transition-colors"
          onClick={() => {
            setSortMode('essays_count');
            if (periodEssaysCountLeader) setSelectedUserId(periodEssaysCountLeader.id);
          }}
        >
          <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
            <span className="font-medium">{pMeta.essaysKpiTitle}</span>
            <FileText className="w-4 h-4 text-[var(--accent)]" />
          </div>
          {periodEssaysCountLeader ? (
            <>
              <div className="flex items-center gap-2.5">
                <UserAvatar
                  displayName={periodEssaysCountLeader.display_name}
                  color={periodEssaysCountLeader.avatar_color}
                  avatarUrl={periodEssaysCountLeader.avatar_url}
                  size="sm"
                />
                <div className="min-w-0">
                  <div className="text-sm font-bold truncate">
                    {periodEssaysCountLeader.display_name}
                    {periodEssaysCountLeader.is_current_user && (
                      <span className="text-[11px] font-medium text-[var(--accent)]"> · Você</span>
                    )}
                  </div>
                  <div className="text-lg font-mono-tabular font-bold leading-tight">
                    {periodEssaysCountLeader.period_essays_total} redações
                  </div>
                </div>
              </div>
              <div className="text-[11px] text-[var(--text-tertiary)] font-mono-tabular">
                {periodEssaysCountLeader.period_essays_graded_count} corrigida(s)
                {activePeriod !== 'all' ? ` · ${periodEssaysCountLeader.essays_total} no total` : ''}
              </div>
            </>
          ) : (
            <div className="text-xs text-[var(--text-tertiary)] py-2">
              Nenhuma redação registrada {pMeta.nounShort}.
            </div>
          )}
        </div>

        <div
          className="rounded-[20px] liquid-glass p-4 space-y-2.5 cursor-pointer hover:border-[var(--accent)]/40 transition-colors"
          onClick={() => {
            setSortMode('essay_score');
            if (periodEssayScoreLeader) setSelectedUserId(periodEssayScoreLeader.id);
          }}
        >
          <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
            <span className="font-medium">{pMeta.scoreKpiTitle}</span>
            <Award className="w-4 h-4 text-[var(--accent)]" />
          </div>
          {periodEssayScoreLeader ? (
            <>
              <div className="flex items-center gap-2.5">
                <UserAvatar
                  displayName={periodEssayScoreLeader.display_name}
                  color={periodEssayScoreLeader.avatar_color}
                  avatarUrl={periodEssayScoreLeader.avatar_url}
                  size="sm"
                />
                <div className="min-w-0">
                  <div className="text-sm font-bold truncate">
                    {periodEssayScoreLeader.display_name}
                    {periodEssayScoreLeader.is_current_user && (
                      <span className="text-[11px] font-medium text-[var(--accent)]"> · Você</span>
                    )}
                  </div>
                  <div className="text-lg font-mono-tabular font-bold leading-tight">
                    {periodEssayScoreLeader.period_essay_avg_enem_score !== null
                      ? `${periodEssayScoreLeader.period_essay_avg_enem_score} pts`
                      : periodEssayScoreLeader.period_essay_avg_pct !== null
                        ? `${periodEssayScoreLeader.period_essay_avg_pct}%`
                        : '—'}
                  </div>
                </div>
              </div>
              <div className="text-[11px] text-[var(--text-tertiary)] font-mono-tabular">
                Maior nota:{' '}
                {periodEssayScoreLeader.period_essay_best_enem_score !== null
                  ? `${periodEssayScoreLeader.period_essay_best_enem_score} pts`
                  : periodEssayScoreLeader.period_essay_best_pct !== null
                    ? `${periodEssayScoreLeader.period_essay_best_pct}%`
                    : '—'}
                {periodEssayScoreLeader.period_essay_avg_pct !== null
                  ? ` · ${periodEssayScoreLeader.period_essay_avg_pct}% média`
                  : ''}
              </div>
            </>
          ) : (
            <div className="text-xs text-[var(--text-tertiary)] py-2">
              Nenhuma redação corrigida {pMeta.nounShort}.
            </div>
          )}
        </div>

        <div
          className="rounded-[20px] liquid-glass p-4 space-y-2.5 cursor-pointer hover:border-[var(--accent)]/40 transition-colors"
          onClick={() => {
            setSortMode('consistency');
            if (streakLeader) setSelectedUserId(streakLeader.id);
          }}
        >
          <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
            <span className="font-medium">Maior sequência ativa</span>
            <Flame className="w-4 h-4 text-[var(--accent)]" />
          </div>
          {streakLeader ? (
            <>
              <div className="flex items-center gap-2.5">
                <UserAvatar
                  displayName={streakLeader.display_name}
                  color={streakLeader.avatar_color}
                  avatarUrl={streakLeader.avatar_url}
                  size="sm"
                />
                <div className="min-w-0">
                  <div className="text-sm font-bold truncate">
                    {streakLeader.display_name}
                    {streakLeader.is_current_user && (
                      <span className="text-[11px] font-medium text-[var(--accent)]"> · Você</span>
                    )}
                  </div>
                  <div className="text-lg font-mono-tabular font-bold leading-tight">
                    {streakLeader.current_streak_days} dia(s)
                  </div>
                </div>
              </div>
              <div className="text-[11px] text-[var(--text-tertiary)] font-mono-tabular">
                Recorde {streakLeader.best_streak_days}d · Acumulado {formatHM(streakLeader.total_study_sec)}
              </div>
            </>
          ) : (
            <div className="text-xs text-[var(--text-tertiary)] py-2">
              Acumulado global: {formatHM(payload.totals.totalAllTimeStudySec)}
            </div>
          )}
        </div>

        <div
          className="rounded-[20px] liquid-glass p-4 space-y-2.5 cursor-pointer hover:border-[var(--accent)]/40 transition-colors"
          onClick={() => {
            setSortMode('xp');
            if (xpLeader) setSelectedUserId(xpLeader.id);
          }}
        >
          <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
            <span className="font-medium">Maior Nível & XP</span>
            <Sparkles className="w-4 h-4 text-[var(--accent)]" />
          </div>
          {xpLeader ? (
            <>
              <div className="flex items-center gap-2.5">
                <UserAvatar
                  displayName={xpLeader.display_name}
                  color={xpLeader.avatar_color}
                  avatarUrl={xpLeader.avatar_url}
                  size="sm"
                />
                <div className="min-w-0">
                  <div className="text-sm font-bold truncate">
                    {xpLeader.display_name}
                    {xpLeader.is_current_user && (
                      <span className="text-[11px] font-medium text-[var(--accent)]"> · Você</span>
                    )}
                  </div>
                  <div className="text-lg font-mono-tabular font-bold leading-tight">
                    Nv. {xpLeader.gamification_level ?? 1} · {(xpLeader.gamification_total_xp ?? 0).toLocaleString('pt-BR')} XP
                  </div>
                </div>
              </div>
              <div className="text-[11px] text-[var(--text-tertiary)] font-mono-tabular truncate">
                {xpLeader.gamification_rank_title || 'Iniciante'} · {xpLeader.gamification_achievements_unlocked ?? 0}/
                {xpLeader.gamification_achievements_total ?? 20} conq.
              </div>
            </>
          ) : (
            <div className="text-xs text-[var(--text-tertiary)] py-2">
              Estude e complete missões para somar XP.
            </div>
          )}
        </div>
      </section>

      {/* Main Comparative Leaderboard Table */}
      <section className="rounded-[22px] liquid-glass overflow-hidden">
        <div className="px-5 py-4 border-b border-[var(--border-hairline)]/70 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-display font-bold">
              Classificação Geral — {payload.period_label}
            </h2>
            <p className="text-[11px] text-[var(--text-tertiary)]">
              Exibindo {isFilteringRanking ? 'todos os perfis filtrados' : showAllRankingRows ? 'todos os perfis' : 'o Top 5'} · Clique em um perfil para inspecionar XP, pilares e notas.
            </p>
          </div>
          <div className="flex items-center gap-3 text-[11px] text-[var(--text-secondary)] font-mono-tabular">
            {currentUserRankIndex >= 5 && !showAllRankingRows && !isFilteringRanking && (
              <span className="text-[var(--accent)] font-semibold">
                Sua posição: {currentUserRankIndex + 1}º
              </span>
            )}
            <span>
              {visibleRankingUsers.length} de {sortedAndFilteredUsers.length} usuário(s)
            </span>
          </div>
        </div>

        {sortedAndFilteredUsers.length === 0 ? (
          <div className="p-8 text-center text-xs text-[var(--text-secondary)]">
            Nenhum usuário encontrado com esse filtro.
          </div>
        ) : (
          <>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[840px]">
              <thead>
                <tr className="border-b border-[var(--border-hairline)]/70 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-tertiary)]">
                  <th className="py-3 pl-5 pr-2 w-12">#</th>
                  <th className="py-3 px-3">Perfil</th>
                  <th className="py-3 px-3 text-right">{pMeta.studyHeader}</th>
                  <th className="py-3 px-3 text-right">
                    {activePeriod === 'all' ? 'Participação' : 'Meta / Ritmo'}
                  </th>
                  <th className="py-3 px-3 text-right">Redações</th>
                  <th className="py-3 px-3 text-right">
                    Média {boardFilter === 'ALL' ? '(Redação)' : boardFilter}
                  </th>
                  <th className="py-3 px-3 text-right">Melhor nota</th>
                  <th className="py-3 pl-3 pr-5 text-right">Acumulado & Seq.</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-hairline)]/50 text-xs">
                {visibleRankingUsers.map((u, idx) => {
                  const isSelected = selectedUser?.id === u.id;
                  const bStats = getPeriodBoardEssayMetrics(u, boardFilter);
                  const deltaHrs = (u.period_delta_sec / 3600).toFixed(1);
                  const deltaPositive = activePeriod !== 'all' && u.period_delta_sec > 0;
                  const deltaNegative = activePeriod !== 'all' && u.period_delta_sec < 0;
                  const sharePct =
                    payload.totals.totalPeriodStudySec > 0
                      ? Math.round((u.period_study_sec / totalGroupPeriodSec) * 100)
                      : 0;
                  const goalOrSharePct =
                    activePeriod === 'all' || u.period_goal_pct === null ? sharePct : u.period_goal_pct;

                  return (
                    <tr
                      key={u.id}
                      onClick={() => {
                        setSelectedUserId(u.id);
                        setProfileModalUser(u);
                      }}
                      className={`cursor-pointer transition-colors ${
                        isSelected
                          ? 'bg-[var(--accent-soft)]/55'
                          : 'hover:bg-[var(--surface-2)]/55'
                      }`}
                    >
                      <td className="py-3.5 pl-5 pr-2 font-mono-tabular font-bold align-middle">
                        <span className={`inline-flex items-center gap-1 ${getRankMedalColor(idx)}`}>
                          {idx < 3 ? <Medal className="w-3.5 h-3.5 shrink-0" /> : null}
                          {idx + 1}º
                        </span>
                      </td>

                      <td className="py-3.5 px-3 align-middle">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <UserAvatar
                            displayName={u.display_name}
                            color={u.avatar_color}
                            avatarUrl={u.avatar_url}
                            size="sm"
                          />
                          <div className="min-w-0">
                            <div className="font-semibold text-[var(--text-primary)] truncate">
                              {u.display_name}
                              {u.is_current_user && (
                                <span className="text-[var(--accent)] font-semibold"> · Você</span>
                              )}
                            </div>
                            <div className="text-[11px] font-mono text-[var(--text-tertiary)] truncate">
                              @{u.username} · Nv. {u.gamification_level ?? 1} ({u.gamification_rank_title || 'Iniciante'}) ·{' '}
                              {(u.gamification_total_xp ?? 0).toLocaleString('pt-BR')} XP ·{' '}
                              {u.gamification_achievements_unlocked ?? 0}/{u.gamification_achievements_total ?? 20} conq.
                            </div>
                          </div>
                        </div>
                      </td>

                      <td className="py-3.5 px-3 text-right align-middle font-mono-tabular">
                        <div className="font-bold text-[var(--text-primary)]">{formatHM(u.period_study_sec)}</div>
                        <div className="text-[11px] flex items-center justify-end gap-1 text-[var(--text-tertiary)]">
                          {deltaPositive && (
                            <span className="text-[var(--semantic-success)] inline-flex items-center gap-0.5">
                              <TrendingUp className="w-3 h-3" /> +{deltaHrs}h
                            </span>
                          )}
                          {deltaNegative && (
                            <span className="text-[var(--semantic-error)] inline-flex items-center gap-0.5">
                              <TrendingDown className="w-3 h-3" /> {deltaHrs}h
                            </span>
                          )}
                          {!deltaPositive && !deltaNegative && <span>{u.period_sessions_count} sessões</span>}
                        </div>
                      </td>

                      <td className="py-3.5 px-3 text-right align-middle font-mono-tabular">
                        <div className="inline-flex flex-col items-end gap-1 w-28">
                          <div className="text-[11px] text-[var(--text-secondary)]">
                            {activePeriod === 'all' || u.period_goal_hours === null
                              ? `${sharePct}% do grupo`
                              : `${Math.min(999, goalOrSharePct)}% de ${u.period_goal_hours}h`}
                          </div>
                          <div className="w-full h-1.5 rounded-full bg-[var(--surface-3)] overflow-hidden">
                            <div
                              className="h-full rounded-full transition-all"
                              style={{
                                width: `${Math.min(100, goalOrSharePct)}%`,
                                backgroundColor: u.avatar_color || 'var(--accent)',
                              }}
                            />
                          </div>
                        </div>
                      </td>

                      <td className="py-3.5 px-3 text-right align-middle font-mono-tabular">
                        <div className="font-bold">{bStats.totalCount}</div>
                        <div className="text-[11px] text-[var(--text-tertiary)]">
                          {bStats.gradedCount} corr.
                          {activePeriod !== 'all' && boardFilter === 'ALL' && u.essays_total > bStats.totalCount
                            ? ` · ${u.essays_total} tot.`
                            : ''}
                        </div>
                      </td>

                      <td className="py-3.5 px-3 text-right align-middle font-mono-tabular">
                        <div className="font-bold text-[var(--text-primary)]">{bStats.avgLabel}</div>
                        <div className="text-[11px] text-[var(--text-tertiary)]">
                          {bStats.avgPct !== null ? `${bStats.avgPct}%` : 'Sem nota'}
                        </div>
                      </td>

                      <td className="py-3.5 px-3 text-right align-middle font-mono-tabular">
                        <div className="font-semibold text-[var(--accent)]">{bStats.bestLabel}</div>
                        <div className="text-[11px] text-[var(--text-tertiary)]">
                          {bStats.latestScore && bStats.latestScore.total !== null
                            ? `Últ.: ${formatEssayScore(
                                bStats.latestScore.total,
                                bStats.latestScore.max_score,
                                bStats.latestScore.exam_board
                              )}`
                            : '—'}
                        </div>
                      </td>

                      <td className="py-3.5 pl-3 pr-5 text-right align-middle font-mono-tabular">
                        <div className="font-semibold">{formatHM(u.total_study_sec)}</div>
                        <div className="text-[11px] text-[var(--text-tertiary)]">
                          {u.current_streak_days}d seq.
                          {u.period_exams_done_count > 0
                            ? ` · ${u.period_exams_done_count} sim. (${u.period_exams_avg_pct ?? 0}%)`
                            : u.exams_done_count > 0
                              ? ` · ${u.exams_done_count} sim. total`
                              : ''}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {hasMoreThanTop5 && (
            <div className="px-5 py-3 border-t border-[var(--border-hairline)]/60 flex items-center justify-between gap-2 bg-[var(--surface-2)]/25">
              <span className="text-[11px] text-[var(--text-tertiary)]">
                {showAllRankingRows
                  ? `Mostrando todos os ${sortedAndFilteredUsers.length} perfis`
                  : `Mostrando Top 5 de ${sortedAndFilteredUsers.length} perfis`}
              </span>
              <button
                type="button"
                onClick={() => setShowAllRankingRows((v) => !v)}
                className="px-3.5 py-1.5 rounded-full bg-[var(--surface-2)] border border-[var(--border-hairline)] hover:border-[var(--accent)] text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
              >
                {showAllRankingRows ? (
                  <>
                    <ChevronUp className="w-3.5 h-3.5 text-[var(--accent)]" />
                    <span>Recolher para Top 5</span>
                  </>
                ) : (
                  <>
                    <ChevronDown className="w-3.5 h-3.5 text-[var(--accent)]" />
                    <span>Ver todos ({sortedAndFilteredUsers.length})</span>
                  </>
                )}
              </button>
            </div>
          )}
          </>
        )}
      </section>

      {/* Bottom Analytical Grid: Full-width Top 10 Comparative Chart + Selected User Deep Breakdown */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Comparative Visual Chart (Top 10 full width for clean spacing) */}
        <div className="lg:col-span-12 rounded-[22px] liquid-glass p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-display font-bold">Comparativo Visual (Top 10 perfis)</h2>
              <p className="text-[11px] text-[var(--text-tertiary)]">
                {chartMetric === 'period_hours'
                  ? `${pMeta.chartSubtitleHours} (até 10 perfis)`
                  : chartMetric === 'essay_pct'
                    ? `Média e melhor nota em redações (${payload.period_label} · até 10 perfis)`
                    : 'Nível, XP acumulado e conquistas desbloqueadas (até 10 perfis)'}
              </p>
            </div>
            <SegmentedPills
              groupId={`ranking-chart-${embedded ? 'emb' : 'page'}`}
              variant="soft"
              tone="soft"
              value={chartMetric}
              onChange={(v) => setChartMetric(v as 'period_hours' | 'essay_pct' | 'gamification')}
              options={[
                { value: 'period_hours', label: 'Horas' },
                { value: 'essay_pct', label: 'Notas %' },
                { value: 'gamification', label: 'Nível & XP' },
              ]}
            />
          </div>

          {comparisonChartData.length === 0 ? (
            <div className="h-64 flex items-center justify-center text-xs text-[var(--text-tertiary)]">
              Sem dados suficientes para exibir o gráfico.
            </div>
          ) : (
            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                {chartMetric === 'period_hours' ? (
                  <BarChart data={comparisonChartData} margin={{ top: 8, right: 12, left: -12, bottom: 4 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border-hairline)" opacity={0.45} />
                    <XAxis
                      dataKey="name"
                      interval={0}
                      tick={{ fontSize: 11, fill: 'var(--text-secondary)' }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      tick={{ fontSize: 11, fill: 'var(--text-tertiary)' }}
                      axisLine={false}
                      tickLine={false}
                      unit="h"
                    />
                    <Tooltip
                      contentStyle={TOOLTIP_STYLE}
                      formatter={(val: unknown, name?: string | number) => [
                        `${Number(val || 0).toFixed(1)}h`,
                        name === 'periodHours'
                          ? payload.period_label
                          : payload.prev_period_label || 'Período anterior',
                      ]}
                      labelFormatter={(_label, items) => items?.[0]?.payload?.fullName || ''}
                    />
                    <Bar dataKey="periodHours" name="periodHours" fill="var(--accent)" radius={[6, 6, 0, 0]} maxBarSize={44} />
                    {activePeriod !== 'all' && (
                      <Bar
                        dataKey="prevPeriodHours"
                        name="prevPeriodHours"
                        fill="var(--text-tertiary)"
                        fillOpacity={0.35}
                        radius={[6, 6, 0, 0]}
                        maxBarSize={44}
                      />
                    )}
                  </BarChart>
                ) : chartMetric === 'essay_pct' ? (
                  <BarChart data={comparisonChartData} margin={{ top: 8, right: 12, left: -12, bottom: 4 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border-hairline)" opacity={0.45} />
                    <XAxis
                      dataKey="name"
                      interval={0}
                      tick={{ fontSize: 11, fill: 'var(--text-secondary)' }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      domain={[0, 100]}
                      tick={{ fontSize: 11, fill: 'var(--text-tertiary)' }}
                      axisLine={false}
                      tickLine={false}
                      unit="%"
                    />
                    <Tooltip
                      contentStyle={TOOLTIP_STYLE}
                      formatter={(val: unknown, name?: string | number) => [
                        `${Number(val || 0).toFixed(1)}%`,
                        name === 'essayAvgPct' ? 'Média obtida' : 'Maior nota',
                      ]}
                      labelFormatter={(_label, items) => items?.[0]?.payload?.fullName || ''}
                    />
                    <Bar dataKey="essayAvgPct" name="essayAvgPct" fill="var(--accent)" radius={[6, 6, 0, 0]} maxBarSize={44} />
                    <Bar
                      dataKey="essayBestPct"
                      name="essayBestPct"
                      fill="#10B981"
                      fillOpacity={0.75}
                      radius={[6, 6, 0, 0]}
                      maxBarSize={44}
                    />
                  </BarChart>
                ) : (
                  <BarChart data={comparisonChartData} margin={{ top: 8, right: 12, left: 0, bottom: 4 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border-hairline)" opacity={0.45} />
                    <XAxis
                      dataKey="name"
                      interval={0}
                      tick={{ fontSize: 11, fill: 'var(--text-secondary)' }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      tick={{ fontSize: 11, fill: 'var(--text-tertiary)' }}
                      axisLine={false}
                      tickLine={false}
                      tickFormatter={(val) => `${Number(val || 0).toLocaleString('pt-BR')}`}
                    />
                    <Tooltip
                      contentStyle={TOOLTIP_STYLE}
                      formatter={(_val: unknown, _name: unknown, item: { payload?: { totalXp?: number; level?: number; achievementsUnlocked?: number } }) => [
                        `${Number(item?.payload?.totalXp || 0).toLocaleString('pt-BR')} XP · Nv. ${item?.payload?.level || 1} · ${item?.payload?.achievementsUnlocked || 0} conq.`,
                        'Gamificação',
                      ]}
                      labelFormatter={(_label, items) => items?.[0]?.payload?.fullName || ''}
                    />
                    <Bar dataKey="totalXp" name="totalXp" fill="var(--accent)" radius={[6, 6, 0, 0]} maxBarSize={48} />
                  </BarChart>
                )}
              </ResponsiveContainer>
            </div>
          )}

          <div className="pt-2 border-t border-[var(--border-hairline)]/60 grid grid-cols-3 gap-3 text-center text-xs">
            <div>
              <div className="text-[11px] text-[var(--text-tertiary)]">Horas {pMeta.nounShort}</div>
              <div className="font-mono-tabular font-bold text-sm mt-0.5">
                {formatHM(payload.totals.totalPeriodStudySec)}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-[var(--text-tertiary)]">Redações</div>
              <div className="font-mono-tabular font-bold text-sm mt-0.5">
                {payload.totals.totalPeriodEssaysCount}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-[var(--text-tertiary)]">Corrigidas</div>
              <div className="font-mono-tabular font-bold text-sm mt-0.5">
                {payload.totals.totalPeriodGradedEssaysCount}
              </div>
            </div>
          </div>
        </div>

        {/* Selected User Detailed Stats & Essay Scores History */}
        <div className="lg:col-span-12 rounded-[22px] liquid-glass p-5 space-y-5">
          {selectedUser && selectedUserBoardStats ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[var(--border-hairline)]/60">
                <button
                  type="button"
                  onClick={() => setProfileModalUser(selectedUser)}
                  className="flex items-center gap-3 min-w-0 text-left hover:opacity-90 transition-opacity"
                >
                  <UserAvatar
                    displayName={selectedUser.display_name}
                    color={selectedUser.avatar_color}
                    avatarUrl={selectedUser.avatar_url}
                    size="lg"
                  />
                  <div className="min-w-0">
                    <div className="text-base font-display font-bold truncate">
                      {selectedUser.display_name}
                      {selectedUser.is_current_user && (
                        <span className="text-xs font-semibold text-[var(--accent)]"> · Seu perfil</span>
                      )}
                    </div>
                    <div className="text-xs text-[var(--text-secondary)] truncate">
                      @{selectedUser.username}
                      {selectedUser.bio ? ` · ${selectedUser.bio}` : ''}
                    </div>
                  </div>
                </button>

                <div className="text-right font-mono-tabular text-xs">
                  <div className="text-[var(--text-tertiary)]">
                    {activePeriod === 'month' ? 'No ano atual' : 'Acumulado total'}
                  </div>
                  <div className="font-bold text-sm text-[var(--text-primary)]">
                    {formatHM(activePeriod === 'month' ? selectedUser.year_study_sec : selectedUser.total_study_sec)}
                  </div>
                </div>
              </div>

              {/* Quick Metrics Strip for Selected User */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="rounded-xl bg-[var(--surface-2)]/45 px-3.5 py-2.5">
                  <div className="text-[11px] text-[var(--text-tertiary)] truncate">{payload.period_label}</div>
                  <div className="text-base font-mono-tabular font-bold text-[var(--accent)] mt-0.5">
                    {formatHM(selectedUser.period_study_sec)}
                  </div>
                  <div className="text-[10.5px] text-[var(--text-secondary)] font-mono-tabular truncate">
                    {activePeriod === 'all'
                      ? `${selectedUser.total_sessions_count} sessões`
                      : `Ant.: ${formatHM(selectedUser.prev_period_study_sec)}`}
                  </div>
                </div>

                <div className="rounded-xl bg-[var(--surface-2)]/45 px-3.5 py-2.5">
                  <div className="text-[11px] text-[var(--text-tertiary)]">Redações {pMeta.nounShort}</div>
                  <div className="text-base font-mono-tabular font-bold mt-0.5">
                    {selectedUserBoardStats.totalCount}
                  </div>
                  <div className="text-[10.5px] text-[var(--text-secondary)] font-mono-tabular">
                    {selectedUserBoardStats.gradedCount} corrigida(s)
                    {activePeriod !== 'all' ? ` · ${selectedUser.essays_total} tot.` : ''}
                  </div>
                </div>

                <div className="rounded-xl bg-[var(--surface-2)]/45 px-3.5 py-2.5">
                  <div className="text-[11px] text-[var(--text-tertiary)]">Média / Melhor nota</div>
                  <div className="text-base font-mono-tabular font-bold mt-0.5">
                    {selectedUserBoardStats.avgLabel}
                  </div>
                  <div className="text-[10.5px] text-[var(--text-secondary)] font-mono-tabular">
                    Máx.: {selectedUserBoardStats.bestLabel}
                  </div>
                </div>

                <div className="rounded-xl bg-[var(--surface-2)]/45 px-3.5 py-2.5">
                  <div className="text-[11px] text-[var(--text-tertiary)]">Simulados & Tarefas</div>
                  <div className="text-base font-mono-tabular font-bold mt-0.5">
                    {selectedUser.period_exams_avg_pct !== null ? `${selectedUser.period_exams_avg_pct}%` : '—'}
                  </div>
                  <div className="text-[10.5px] text-[var(--text-secondary)] font-mono-tabular">
                    {selectedUser.period_exams_done_count} sim. · {selectedUser.period_tasks_done_count}/
                    {selectedUser.period_tasks_total_count} tarefas
                  </div>
                </div>
              </div>

              {/* Gamification & 6 Pillars for Selected User */}
              <div className="rounded-2xl bg-[var(--surface-2)]/45 border border-[var(--border-hairline)]/70 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-semibold">
                    <Sparkles className="w-4 h-4 text-[var(--accent)]" />
                    <span>
                      Gamificação · Nível {selectedUser.gamification_level ?? 1} ({selectedUser.gamification_rank_title || 'Iniciante'})
                    </span>
                  </div>
                  <div className="text-[11px] font-mono-tabular text-[var(--text-secondary)]">
                    {(selectedUser.gamification_total_xp ?? 0).toLocaleString('pt-BR')} XP ·{' '}
                    {selectedUser.gamification_achievements_unlocked ?? 0}/{selectedUser.gamification_achievements_total ?? 20} conquistas ·{' '}
                    {selectedUser.gamification_quests_completed ?? 0}/{selectedUser.gamification_quests_total ?? 0} missões ·{' '}
                    {(selectedUser.gamification_streak_multiplier ?? 1).toFixed(2)}x ({selectedUser.gamification_streak_tier_label || 'Base'})
                  </div>
                </div>

                <div className="w-full h-1.5 rounded-full bg-[var(--surface-3)] overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all"
                    style={{
                      width: `${Math.min(100, Math.max(0, selectedUser.gamification_level_progress_pct ?? 0))}%`,
                      backgroundColor: selectedUser.avatar_color || 'var(--accent)',
                    }}
                  />
                </div>

                {Array.isArray(selectedUser.gamification_pillars) && selectedUser.gamification_pillars.length > 0 && (
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 pt-1">
                    {selectedUser.gamification_pillars.map((pillar) => (
                      <div key={pillar.category} className="rounded-xl bg-[var(--surface-1)]/60 border border-[var(--border-hairline)]/60 p-2.5 space-y-1.5">
                        <div className="flex items-center justify-between gap-1 text-[11px]">
                          <span className="font-semibold truncate">{pillar.label}</span>
                          <span className="font-mono-tabular text-[var(--accent)] font-bold">{pillar.masteryScore}%</span>
                        </div>
                        <div className="w-full h-1 rounded-full bg-[var(--surface-3)] overflow-hidden">
                          <div
                            className="h-full rounded-full bg-[var(--accent)]"
                            style={{ width: `${Math.min(100, Math.max(0, pillar.masteryScore))}%` }}
                          />
                        </div>
                        <div className="text-[10px] font-mono-tabular text-[var(--text-tertiary)]">
                          {pillar.xpEarned.toLocaleString('pt-BR')} XP
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Dynamic Period Breakdown Mini Bar Chart */}
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-[var(--text-primary)]">{pMeta.seriesTitle}</span>
                  <span className="text-[11px] text-[var(--text-tertiary)] font-mono-tabular">
                    {selectedUser.period_active_days} dia(s) ativo(s)
                    {selectedUser.period_goal_hours !== null
                      ? ` · Meta ref. ${selectedUser.period_goal_hours}h`
                      : ` · ${selectedUser.total_sessions_count} sessões totais`}
                  </span>
                </div>
                <div
                  className="grid gap-1.5 items-end h-24 pt-2"
                  style={{
                    gridTemplateColumns: `repeat(${Math.max(1, selectedUser.period_series.length)}, minmax(0, 1fr))`,
                  }}
                >
                  {selectedUser.period_series.map((bucket) => {
                    const heightPct =
                      bucket.sec > 0 ? Math.max(12, Math.round((bucket.sec / maxSeriesSecForSelected) * 100)) : 4;
                    return (
                      <div key={bucket.label} className="flex flex-col items-center gap-1 h-full justify-end min-w-0">
                        <div className="text-[9.5px] font-mono-tabular text-[var(--text-tertiary)] truncate max-w-full">
                          {bucket.sec > 0 ? `${(bucket.sec / 3600).toFixed(1)}h` : '—'}
                        </div>
                        <div className="w-full flex-1 flex items-end">
                          <div
                            className="w-full rounded-t-md transition-all"
                            title={`${bucket.label}: ${formatHM(bucket.sec)}${bucket.essays_count > 0 ? ` · ${bucket.essays_count} redação(ões)` : ''}`}
                            style={{
                              height: `${heightPct}%`,
                              backgroundColor:
                                bucket.sec > 0
                                  ? selectedUser.avatar_color || 'var(--accent)'
                                  : 'var(--surface-3)',
                              opacity: bucket.sec > 0 ? 0.9 : 0.45,
                            }}
                          />
                        </div>
                        <div className="text-[10px] font-medium text-[var(--text-secondary)] truncate max-w-full">
                          {bucket.label}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Multi-board breakdown if user has essays in this period */}
              {selectedUser.period_essays_by_board.some((b) => b.total_count > 0) && (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                  {selectedUser.period_essays_by_board
                    .filter((b) => b.total_count > 0)
                    .map((b) => {
                      const maxS = b.board === 'UNIRV' ? 8 : b.board === 'UFG' ? 24 : b.board === 'FUVEST' ? 50 : 1000;
                      return (
                        <div
                          key={b.board}
                          className="rounded-xl border border-[var(--border-hairline)]/70 px-3 py-2.5 flex items-center justify-between text-xs"
                        >
                          <div>
                            <div className="font-semibold flex items-center gap-1.5">
                              <GraduationCap className="w-3.5 h-3.5 text-[var(--accent)]" />
                              <span>{b.board}</span>
                            </div>
                            <div className="text-[11px] text-[var(--text-tertiary)] font-mono-tabular mt-0.5">
                              {b.total_count} red. · {b.graded_count} corr.
                            </div>
                          </div>
                          <div className="text-right font-mono-tabular">
                            <div className="font-bold">
                              {b.avg_native !== null ? formatEssayScore(b.avg_native, maxS, b.board) : '—'}
                            </div>
                            <div className="text-[10.5px] text-[var(--text-tertiary)]">
                              {b.best_native !== null
                                ? `Máx ${formatEssayScore(b.best_native, maxS, b.board)}`
                                : 'Sem nota'}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                </div>
              )}

              {/* Essay Scores History Table (Period Scoped) */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-xs font-semibold">
                    <BookOpenCheck className="w-4 h-4 text-[var(--accent)]" />
                    <span>Notas obtidas nas redações ({payload.period_label})</span>
                  </div>
                  <span className="text-[11px] text-[var(--text-tertiary)] font-mono-tabular">
                    {selectedUserBoardStats.scores.length} registro(s)
                  </span>
                </div>

                {selectedUserBoardStats.scores.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-[var(--border-hairline)] p-6 text-center text-xs text-[var(--text-secondary)]">
                    Nenhuma redação registrada por {selectedUser.display_name} neste período
                    {boardFilter !== 'ALL' ? ` na banca ${boardFilter}` : ''}.
                  </div>
                ) : (
                  <div className="max-h-72 overflow-y-auto rounded-xl border border-[var(--border-hairline)]/70">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead className="sticky top-0 bg-[var(--surface-1)]/95 backdrop-blur-sm border-b border-[var(--border-hairline)]/70 text-[10.5px] uppercase tracking-wider text-[var(--text-tertiary)]">
                        <tr>
                          <th className="py-2.5 pl-3.5 pr-2">Data</th>
                          <th className="py-2.5 px-2">Banca · Origem</th>
                          <th className="py-2.5 px-2">Competências / Status</th>
                          <th className="py-2.5 pl-2 pr-3.5 text-right">Nota obtida</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border-hairline)]/50">
                        {selectedUserBoardStats.scores.map((es) => {
                          const hasCompetencies =
                            es.exam_board === 'ENEM' &&
                            (es.c1 !== null ||
                              es.c2 !== null ||
                              es.c3 !== null ||
                              es.c4 !== null ||
                              es.c5 !== null);
                          const isGraded = es.status === 'graded' || es.status === 'zero';
                          return (
                            <tr key={es.id} className="hover:bg-[var(--surface-2)]/40">
                              <td className="py-2.5 pl-3.5 pr-2 font-mono-tabular whitespace-nowrap text-[var(--text-secondary)]">
                                {formatDateBR(es.done_date)}
                              </td>
                              <td className="py-2.5 px-2 whitespace-nowrap">
                                <span className="font-semibold">{es.exam_board}</span>
                                <span className="text-[var(--text-tertiary)]">
                                  {' · '}
                                  {ESSAY_ORIGIN_LABELS[es.origin] || es.origin}
                                </span>
                              </td>
                              <td className="py-2.5 px-2 font-mono-tabular text-[11px] text-[var(--text-secondary)]">
                                {hasCompetencies
                                  ? [es.c1, es.c2, es.c3, es.c4, es.c5]
                                      .map((v, cIdx) => `C${cIdx + 1}:${v ?? '—'}`)
                                      .join(' · ')
                                  : formatEssayStatusLabel(es)}
                              </td>
                              <td className="py-2.5 pl-2 pr-3.5 text-right font-mono-tabular whitespace-nowrap">
                                {isGraded && es.total !== null ? (
                                  <div>
                                    <span
                                      className={`font-bold ${
                                        es.status === 'zero'
                                          ? 'text-[var(--semantic-error)]'
                                          : 'text-[var(--text-primary)]'
                                      }`}
                                    >
                                      {formatEssayScore(es.total, es.max_score, es.exam_board)}
                                    </span>
                                    {es.normalized_pct !== null && (
                                      <span className="text-[10.5px] text-[var(--text-tertiary)]">
                                        {' · '}
                                        {es.normalized_pct}%
                                      </span>
                                    )}
                                  </div>
                                ) : (
                                  <span className="text-[var(--text-tertiary)]">
                                    {formatEssayStatusLabel(es)}
                                  </span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </>
          ) : (
            <div className="p-8 text-center text-xs text-[var(--text-tertiary)]">
              Selecione um perfil na tabela ao lado para ver detalhes e notas de redação.
            </div>
          )}
        </div>
      </section>

      {/* User Public Summary Profile Modal */}
      <SpringModal
        open={Boolean(profileModalUser)}
        onClose={() => setProfileModalUser(null)}
        ariaLabel="Resumo do perfil no ranking"
        panelClassName="w-full max-w-xl rounded-[26px] liquid-modal p-5 sm:p-6 space-y-5 max-h-[90vh] overflow-y-auto"
      >
        {profileModalUser && (
          <>
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3.5 min-w-0">
                <UserAvatar
                  displayName={profileModalUser.display_name}
                  color={profileModalUser.avatar_color}
                  avatarUrl={profileModalUser.avatar_url}
                  size="xl"
                  rounded="2xl"
                  className="w-16 h-16 text-lg"
                />
                <div className="min-w-0 space-y-0.5">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h2 className="text-lg font-display font-bold truncate">
                      {profileModalUser.display_name}
                    </h2>
                    {profileModalUser.is_current_user && (
                      <span className="text-xs font-semibold text-[var(--accent)]">· Você</span>
                    )}
                  </div>
                  <div className="text-xs font-mono text-[var(--text-tertiary)] truncate">
                    @{profileModalUser.username}
                  </div>
                  {profileModalUser.bio && (
                    <p className="text-xs text-[var(--text-secondary)] pt-0.5">{profileModalUser.bio}</p>
                  )}
                </div>
              </div>
              <button
                type="button"
                aria-label="Fechar perfil"
                onClick={() => setProfileModalUser(null)}
                className="p-2 rounded-full hover:bg-[var(--surface-2)] shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-2xl bg-[var(--surface-2)]/70 border border-[var(--border-hairline)] p-3.5 space-y-1">
                <div className="text-[11px] text-[var(--text-secondary)]">Simulados feitos</div>
                <div className="text-xl font-display font-bold font-mono-tabular">
                  {profileModalUser.exams_done_count}
                </div>
                <div className="text-[11px] text-[var(--text-tertiary)] font-mono-tabular">
                  Média geral: {profileModalUser.exams_avg_pct !== null ? `${profileModalUser.exams_avg_pct}%` : '—'}
                </div>
              </div>

              <div className="rounded-2xl bg-[var(--surface-2)]/70 border border-[var(--border-hairline)] p-3.5 space-y-1">
                <div className="text-[11px] text-[var(--text-secondary)]">Redações feitas</div>
                <div className="text-xl font-display font-bold font-mono-tabular">
                  {profileModalUser.essays_total}
                </div>
                <div className="text-[11px] text-[var(--text-tertiary)] font-mono-tabular">
                  Média:{' '}
                  {profileModalUser.essay_avg_enem_score !== null
                    ? `${profileModalUser.essay_avg_enem_score} pts`
                    : profileModalUser.essay_avg_pct !== null
                      ? `${profileModalUser.essay_avg_pct}%`
                      : '—'}
                  {' · '}Máx:{' '}
                  {profileModalUser.essay_best_enem_score !== null
                    ? `${profileModalUser.essay_best_enem_score} pts`
                    : profileModalUser.essay_best_pct !== null
                      ? `${profileModalUser.essay_best_pct}%`
                      : '—'}
                </div>
              </div>

              <div className="rounded-2xl bg-[var(--surface-2)]/70 border border-[var(--border-hairline)] p-3.5 space-y-1">
                <div className="text-[11px] text-[var(--text-secondary)]">Horas estudadas</div>
                <div className="text-xl font-display font-bold font-mono-tabular text-[var(--accent)]">
                  {formatHM(profileModalUser.total_study_sec)}
                </div>
                <div className="text-[11px] text-[var(--text-tertiary)] font-mono-tabular">
                  Na semana: {formatHM(profileModalUser.week_study_sec)}
                </div>
              </div>

              <div className="rounded-2xl bg-[var(--surface-2)]/70 border border-[var(--border-hairline)] p-3.5 space-y-1">
                <div className="text-[11px] text-[var(--text-secondary)]">Sequência e ritmo</div>
                <div className="text-xl font-display font-bold font-mono-tabular">
                  {profileModalUser.current_streak_days} dia(s)
                </div>
                <div className="text-[11px] text-[var(--text-tertiary)] font-mono-tabular">
                  Recorde: {profileModalUser.best_streak_days}d · {profileModalUser.total_sessions_count} sessões
                </div>
              </div>
            </div>

            {profileModalUser.essays_by_board.some((b) => b.total_count > 0) && (
              <div className="space-y-2">
                <div className="text-xs font-semibold text-[var(--text-secondary)]">
                  Resumo geral por banca
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {profileModalUser.essays_by_board
                    .filter((b) => b.total_count > 0)
                    .map((b) => {
                      const maxS = b.board === 'UNIRV' ? 8 : b.board === 'UFG' ? 24 : b.board === 'FUVEST' ? 50 : 1000;
                      return (
                        <div
                          key={b.board}
                          className="rounded-xl bg-[var(--surface-2)]/55 border border-[var(--border-hairline)] px-3 py-2 text-xs flex items-center justify-between"
                        >
                          <div>
                            <div className="font-semibold">{b.board}</div>
                            <div className="text-[10.5px] text-[var(--text-tertiary)] font-mono-tabular">
                              {b.total_count} red.
                            </div>
                          </div>
                          <div className="font-mono-tabular font-bold">
                            {b.avg_native !== null ? formatEssayScore(b.avg_native, maxS, b.board) : '—'}
                          </div>
                        </div>
                      );
                    })}
                </div>
              </div>
            )}

            <div className="rounded-2xl bg-[var(--surface-2)]/55 border border-[var(--border-hairline)] p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-semibold inline-flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-[var(--accent)]" />
                  Nível {profileModalUser.gamification_level ?? 1} · {profileModalUser.gamification_rank_title || 'Iniciante'}
                </span>
                <span className="font-mono-tabular text-[var(--accent)] font-bold">
                  {(profileModalUser.gamification_total_xp ?? 0).toLocaleString('pt-BR')} XP
                </span>
              </div>
              <div className="text-[11px] font-mono-tabular text-[var(--text-tertiary)]">
                {profileModalUser.gamification_achievements_unlocked ?? 0}/{profileModalUser.gamification_achievements_total ?? 20} conquistas ·{' '}
                {profileModalUser.gamification_quests_completed ?? 0}/{profileModalUser.gamification_quests_total ?? 0} missões ·{' '}
                {(profileModalUser.gamification_streak_multiplier ?? 1).toFixed(2)}x ({profileModalUser.gamification_streak_tier_label || 'Base'})
              </div>
              {Array.isArray(profileModalUser.gamification_pillars) && profileModalUser.gamification_pillars.length > 0 && (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 pt-1">
                  {profileModalUser.gamification_pillars.map((pillar) => (
                    <div key={pillar.category} className="rounded-xl bg-[var(--surface-1)]/60 border border-[var(--border-hairline)]/60 px-2.5 py-2 space-y-1">
                      <div className="flex items-center justify-between text-[10.5px]">
                        <span className="font-medium truncate">{pillar.label}</span>
                        <span className="font-mono-tabular font-bold text-[var(--accent)]">{pillar.masteryScore}%</span>
                      </div>
                      <div className="w-full h-1 rounded-full bg-[var(--surface-3)] overflow-hidden">
                        <div
                          className="h-full rounded-full bg-[var(--accent)]"
                          style={{ width: `${Math.min(100, Math.max(0, pillar.masteryScore))}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="flex justify-end pt-1">
              <button
                type="button"
                onClick={() => setProfileModalUser(null)}
                className="px-4 py-2 rounded-full bg-[var(--surface-2)] text-xs font-semibold hover:bg-[var(--surface-3)] transition-colors"
              >
                Fechar
              </button>
            </div>
          </>
        )}
      </SpringModal>
    </div>
  );
}

export function RankingPage() {
  return <RankingSection />;
}
