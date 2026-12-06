import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Award,
  BookOpen,
  Brain,
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Flame,
  GraduationCap,
  PenTool,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Target,
  Timer as TimerIcon,
  Trophy,
  Zap,
} from 'lucide-react';
import {
  PolarAngleAxis,
  PolarGrid,
  Radar,
  RadarChart,
  ResponsiveContainer,
  Tooltip,
} from 'recharts';
import { api } from '../lib/api';
import { formatDateBR, formatHM, getStudiconForSeconds } from '../shared/rules';
import type {
  AchievementRarity,
  GamificationCategory,
  GamificationSummary,
  MilestoneStatus,
  MilestoneSummaryPayload,
  StreakMultiplierTier,
  StudyStreakSummary,
} from '../shared/types';
import { useAppStore } from '../stores/useAppStore';
import { MilestoneBadgeArt, getMilestoneVisualAuraStyle } from '../components/MilestoneBadgeArt';
import { SegmentedPills } from '../components/MotionPrimitives';
import { StudiconDisplay } from '../components/StudiconDisplay';

type HubTab = 'missions' | 'milestones' | 'achievements';
type HeroSideView = 'pillars' | 'subjects';
type MilestoneFilter = 'all' | 'unlocked' | 'locked';
type AchievementDomainFilter = 'all' | GamificationCategory;
type AchievementStatusFilter = 'all' | 'unlocked' | 'locked';

type MilestonesApiResponse = MilestoneSummaryPayload & {
  gamification?: GamificationSummary;
  studyStreak?: StudyStreakSummary;
};

const CATEGORY_META: Record<
  GamificationCategory,
  { label: string; color: string; Icon: React.ComponentType<{ className?: string }> }
> = {
  study: { label: 'Estudo', color: '#FF7A1F', Icon: Clock },
  reading: { label: 'Leituras', color: '#10B981', Icon: BookOpen },
  essays: { label: 'Redações', color: '#8B5CF6', Icon: PenTool },
  exams: { label: 'Provas', color: '#38BDF8', Icon: GraduationCap },
  memory: { label: 'Memória', color: '#F59E0B', Icon: Brain },
  discipline: { label: 'Disciplina', color: '#EC4899', Icon: ShieldCheck },
};

const RARITY_META: Record<AchievementRarity, { label: string; color: string }> = {
  comum: { label: 'Comum', color: '#94A3B8' },
  raro: { label: 'Raro', color: '#38BDF8' },
  epico: { label: 'Épico', color: '#A855F7' },
  lendario: { label: 'Lendário', color: '#F59E0B' },
};

export function MilestonesPage() {
  const { navigate, dataVersion, pushToast, refreshMilestones } = useAppStore();
  const [summary, setSummary] = useState<MilestoneSummaryPayload | null>(null);
  const [gamification, setGamification] = useState<GamificationSummary | null>(null);
  const [studyStreak, setStudyStreak] = useState<StudyStreakSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [equippingId, setEquippingId] = useState<string | null>(null);
  const [previewTierId, setPreviewTierId] = useState<string | null>(null);
  const [previewStudiconLevel, setPreviewStudiconLevel] = useState<number | null>(null);

  const [activeTab, setActiveTab] = useState<HubTab>('missions');
  const [heroSideView, setHeroSideView] = useState<HeroSideView>('pillars');
  const [milestoneFilter, setMilestoneFilter] = useState<MilestoneFilter>('all');
  const [achDomain, setAchDomain] = useState<AchievementDomainFilter>('all');
  const [achStatus, setAchStatus] = useState<AchievementStatusFilter>('all');

  const loadData = async () => {
    try {
      const res = await api.get<MilestonesApiResponse>('/milestones');
      setSummary(res);
      if (res.gamification) setGamification(res.gamification);
      if (res.studyStreak) setStudyStreak(res.studyStreak);
      if (!res.gamification || !res.studyStreak) {
        const g = await api.get<{
          gamification: GamificationSummary;
          studyStreak?: StudyStreakSummary;
        }>('/gamification');
        if (!res.gamification) setGamification(g.gamification);
        if (!res.studyStreak && g.studyStreak) setStudyStreak(g.studyStreak);
      }
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [dataVersion]);

  const handleEquip = async (milestone: MilestoneStatus) => {
    if (!milestone.unlocked) return;
    const nextId = milestone.equipped ? null : milestone.id;
    setEquippingId(milestone.id);
    try {
      const updated = await api.post<MilestonesApiResponse>('/milestones/equip', {
        milestoneId: nextId,
      });
      setSummary(updated);
      if (updated.gamification) setGamification(updated.gamification);
      if (updated.studyStreak) setStudyStreak(updated.studyStreak);
      await refreshMilestones();
      pushToast({
        message: nextId
          ? `Visual "${milestone.badgeName}" equipado no Painel, Timer e Modo Foco!`
          : 'Visual de marco desativado.',
        tone: 'success',
      });
    } catch {
      pushToast({ message: 'Não foi possível atualizar o visual equipado.', tone: 'error' });
    } finally {
      setEquippingId(null);
    }
  };

  const handleMarkSeen = async () => {
    if (!summary || summary.newlyUnlockedIds.length === 0) return;
    try {
      await api.post('/milestones/seen', { ids: summary.newlyUnlockedIds });
      await loadData();
      await refreshMilestones();
    } catch {
      // ignore
    }
  };

  const filteredMilestones = useMemo(() => {
    const list = summary?.milestones ?? [];
    if (milestoneFilter === 'unlocked') return list.filter((m) => m.unlocked);
    if (milestoneFilter === 'locked') return list.filter((m) => !m.unlocked);
    return list;
  }, [summary, milestoneFilter]);

  const dailyQuests = useMemo(
    () => (gamification?.quests ?? []).filter((q) => q.period === 'daily'),
    [gamification]
  );

  const weeklyQuests = useMemo(
    () => (gamification?.quests ?? []).filter((q) => q.period === 'weekly'),
    [gamification]
  );

  const filteredAchievements = useMemo(() => {
    const list = gamification?.achievements ?? [];
    return list.filter((a) => {
      if (achDomain !== 'all' && a.category !== achDomain) return false;
      if (achStatus === 'unlocked' && !a.unlocked) return false;
      if (achStatus === 'locked' && a.unlocked) return false;
      return true;
    });
  }, [gamification, achDomain, achStatus]);

  const radarData = useMemo(
    () =>
      (gamification?.pillars ?? []).map((p) => ({
        subject: CATEGORY_META[p.category]?.label ?? p.label,
        score: p.masteryScore,
        fullMark: 100,
      })),
    [gamification]
  );

  if (loading || !summary) {
    return (
      <div className="space-y-4">
        <div className="h-44 rounded-3xl liquid-glass" />
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="h-32 rounded-3xl liquid-glass" />
          <div className="h-32 rounded-3xl liquid-glass" />
        </div>
      </div>
    );
  }

  const heroBadge = summary.equippedMilestone ?? summary.highestUnlocked ?? summary.nextMilestone;
  const newlyUnlockedList = summary.milestones.filter((m) => summary.newlyUnlockedIds.includes(m.id));
  const displayedTier: StreakMultiplierTier | null = studyStreak
    ? studyStreak.tiers.find((t) => t.id === previewTierId) ?? studyStreak.currentTier
    : null;
  const isPreviewingTier = Boolean(
    studyStreak && previewTierId && displayedTier && displayedTier.id !== studyStreak.currentTier.id
  );
  const baseStudiconLevel = studyStreak ? getStudiconForSeconds(studyStreak.todayStudySec).level : 1;
  const effectiveStudiconLevel = previewStudiconLevel ?? baseStudiconLevel;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-display font-semibold tracking-tight">
            Marcos, Conquistas & Gamificação
          </h1>
          <p className="text-xs text-[var(--text-secondary)]">
            Estudo, leituras, redações, simulados, revisões e metas geram XP, evoluem seu nível e desbloqueiam insígnias visuais.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {gamification && (
            <div className="hidden sm:flex items-center gap-3 pr-3 text-xs font-mono-tabular text-[var(--text-secondary)]">
              <span className="inline-flex items-center gap-1 text-[var(--text-primary)] font-semibold">
                <Flame className="w-3.5 h-3.5 text-[var(--accent)]" />
                {gamification.streakDays}d foco
                {gamification.streakMultiplier > 1
                  ? ` (${gamification.streakMultiplier.toFixed(2).replace('.', ',')}x)`
                  : ''}
              </span>
              <span>·</span>
              <span className="text-[var(--accent)] font-semibold">+{gamification.todayXp} XP hoje</span>
            </div>
          )}
          <button
            type="button"
            onClick={() => navigate('/timer')}
            className="px-4 py-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold flex items-center gap-1.5 hover:opacity-95"
          >
            <TimerIcon className="w-3.5 h-3.5" />
            Estudar agora
          </button>
        </div>
      </div>

      {/* Newly unlocked highlight */}
      {newlyUnlockedList.length > 0 && (
        <div className="rounded-3xl liquid-glass border border-[var(--semantic-success)]/40 p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-9 h-9 rounded-2xl bg-[var(--semantic-success)]/15 text-[var(--semantic-success)] flex items-center justify-center shrink-0">
              <Sparkles className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <div className="text-sm font-semibold">
                {newlyUnlockedList.length === 1
                  ? `Novo marco alcançado: ${newlyUnlockedList[0].title}!`
                  : `${newlyUnlockedList.length} novos marcos alcançados!`}
              </div>
              <p className="text-xs text-[var(--text-secondary)] truncate">
                {newlyUnlockedList.map((m) => `${m.badgeName} (${m.hoursThreshold}h)`).join(' · ')}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleMarkSeen}
            className="px-3.5 py-1.5 rounded-full bg-[var(--surface-2)] hover:bg-[var(--surface-3)] text-xs font-semibold shrink-0"
          >
            Confirmar leitura
          </button>
        </div>
      )}

      {/* Hero Progress + Cross-Module Mastery */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <section
          style={getMilestoneVisualAuraStyle(summary.equippedMilestone)}
          className="lg:col-span-7 rounded-3xl liquid-glass p-5 sm:p-6 flex flex-col justify-between gap-5 transition-shadow"
        >
          <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4">
            {heroBadge && (
              <MilestoneBadgeArt
                tier={heroBadge.tier}
                unlocked={Boolean(summary.equippedMilestone || summary.highestUnlocked)}
                equipped={Boolean(summary.equippedMilestone)}
                size={88}
                idSuffix="hero"
              />
            )}
            <div className="min-w-0 flex-1 space-y-1.5">
              <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono-tabular">
                <span className="font-semibold uppercase tracking-wider text-[var(--accent)]">
                  {gamification
                    ? `Nível ${gamification.level} · ${gamification.rankTitle}`
                    : summary.equippedMilestone
                      ? `Visual equipado · ${summary.equippedMilestone.badgeName}`
                      : 'Jornada inicial'}
                </span>
                <span className="text-[var(--text-tertiary)]">·</span>
                <span className="text-[var(--text-secondary)]">
                  {summary.unlockedCount}/{summary.totalCount} marcos
                </span>
                {gamification && (
                  <>
                    <span className="text-[var(--text-tertiary)]">·</span>
                    <span className="text-[var(--text-secondary)]">
                      {gamification.unlockedAchievementsCount}/{gamification.totalAchievementsCount} conquistas
                    </span>
                  </>
                )}
              </div>

              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="text-xl sm:text-2xl font-display font-semibold tabular-nums">
                  {gamification
                    ? `${gamification.totalXp.toLocaleString('pt-BR')} XP acumulados`
                    : `${summary.totalStudyHours.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}h acumuladas`}
                </h2>
                {gamification && (
                  <span className="text-xs font-mono-tabular text-[var(--text-secondary)]">
                    +{gamification.weekXp.toLocaleString('pt-BR')} XP na semana
                  </span>
                )}
              </div>

              <p className="text-xs text-[var(--text-secondary)]">
                Total líquido de foco:{' '}
                <strong className="text-[var(--text-primary)] font-mono-tabular">
                  {summary.totalStudyHours.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}h
                </strong>{' '}
                ({formatHM(summary.totalStudySec)}) em{' '}
                <strong className="text-[var(--text-primary)]">{summary.subjectsTrackedCount}</strong>{' '}
                {summary.subjectsTrackedCount === 1 ? 'matéria' : 'matérias'}
                {summary.equippedMilestone ? ` · Visual: ${summary.equippedMilestone.badgeName}` : ''}.
              </p>
            </div>
          </div>

          <div className="pt-4 border-t border-[var(--border-hairline)] space-y-4">
            {/* Level XP bar */}
            {gamification && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-semibold flex items-center gap-1.5">
                    <Zap className="w-3.5 h-3.5 text-[var(--accent)]" />
                    Nível {gamification.level} → Nível {gamification.level + 1}
                  </span>
                  <span className="font-mono-tabular text-[var(--text-secondary)]">
                    <strong className="text-[var(--accent)]">{gamification.xpIntoLevel.toLocaleString('pt-BR')}</strong> /{' '}
                    {gamification.xpNeededForLevel.toLocaleString('pt-BR')} XP ({gamification.levelProgressPct}%)
                  </span>
                </div>
                <div className="h-2 rounded-full bg-[var(--surface-2)] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[var(--accent)] transition-all duration-500"
                    style={{ width: `${gamification.levelProgressPct}%` }}
                  />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-tertiary)] font-mono-tabular">
                  <span>
                    Base: {gamification.actionXp.toLocaleString('pt-BR')} XP atividades ·{' '}
                    {gamification.achievementXp.toLocaleString('pt-BR')} XP conquistas ·{' '}
                    {gamification.questXp.toLocaleString('pt-BR')} XP missões
                  </span>
                </div>
              </div>
            )}

            {/* Hour milestone bar */}
            {summary.nextMilestone ? (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-semibold flex items-center gap-1.5">
                    <Award className="w-3.5 h-3.5" style={{ color: summary.nextMilestone.colorHex }} />
                    Marco {summary.nextMilestone.title} ({summary.nextMilestone.hoursThreshold}h)
                  </span>
                  <span className="font-mono-tabular font-semibold" style={{ color: summary.nextMilestone.colorHex }}>
                    {summary.progressToNextPct}%
                  </span>
                </div>
                <div className="h-2 rounded-full bg-[var(--surface-2)] overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all duration-500"
                    style={{
                      width: `${summary.progressToNextPct}%`,
                      backgroundColor: summary.nextMilestone.colorHex,
                    }}
                  />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-secondary)]">
                  <span>
                    Faltam <strong className="text-[var(--text-primary)]">{formatHM(summary.remainingSecToNext)}</strong> · Desbloqueia:{' '}
                    <strong className="text-[var(--text-primary)]">{summary.nextMilestone.unlockTitle}</strong>
                  </span>
                  {summary.estimatedDaysToNext !== null && (
                    <span className="flex items-center gap-1 font-mono-tabular">
                      <Clock className="w-3 h-3" /> ~{summary.estimatedDaysToNext}{' '}
                      {summary.estimatedDaysToNext === 1 ? 'dia' : 'dias'}
                    </span>
                  )}
                </div>
              </div>
            ) : (
              <div className="text-xs font-medium text-[var(--accent)] flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                Todos os marcos até 1.000h foram conquistados! Insígnia Suprema Sol Invictus desbloqueada.
              </div>
            )}
          </div>
        </section>

        {/* Right Hero Card: 6 Pillars Mastery Radar OR Subject Distribution */}
        <section className="lg:col-span-5 rounded-3xl liquid-glass p-5 sm:p-6 flex flex-col justify-between gap-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold">
                {heroSideView === 'pillars' ? 'Maestria nos 6 pilares' : 'Horas por matéria'}
              </h3>
              <p className="text-[11px] text-[var(--text-secondary)]">
                {heroSideView === 'pillars'
                  ? 'Pontuação calculada em todo o ecossistema.'
                  : 'Contribuição direta para seus marcos.'}
              </p>
            </div>
            <SegmentedPills
              groupId="hero-side-view"
              value={heroSideView}
              onChange={setHeroSideView}
              buttonClassName="px-2.5 py-1 text-[11px]"
              options={[
                { value: 'pillars', label: 'Pilares' },
                { value: 'subjects', label: 'Matérias' },
              ]}
            />
          </div>

          {heroSideView === 'pillars' && gamification ? (
            <div className="space-y-3">
              <div className="h-44 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <RadarChart data={radarData} cx="50%" cy="52%" outerRadius="72%">
                    <PolarGrid stroke="var(--border-hairline)" />
                    <PolarAngleAxis
                      dataKey="subject"
                      tick={{ fill: 'var(--text-secondary)', fontSize: 10 }}
                    />
                    <Radar
                      name="Maestria"
                      dataKey="score"
                      stroke="var(--accent)"
                      fill="var(--accent)"
                      fillOpacity={0.22}
                      strokeWidth={2}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: 'var(--surface-1)',
                        border: '1px solid var(--border-hairline)',
                        borderRadius: '12px',
                        fontSize: '11px',
                      }}
                      formatter={(val) => [`${val ?? 0}/100`, 'Maestria']}
                    />
                  </RadarChart>
                </ResponsiveContainer>
              </div>

              <div className="grid grid-cols-2 gap-x-4 gap-y-2 pt-2 border-t border-[var(--border-hairline)]">
                {gamification.pillars.map((p) => {
                  const meta = CATEGORY_META[p.category];
                  return (
                    <button
                      key={p.category}
                      type="button"
                      onClick={() => navigate(p.route)}
                      className="text-left group py-1 hover:opacity-85 transition-opacity"
                    >
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-semibold flex items-center gap-1.5 truncate">
                          <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ backgroundColor: meta.color }} />
                          <span className="truncate group-hover:underline">{p.label}</span>
                        </span>
                        <span className="font-mono-tabular text-[var(--text-secondary)] shrink-0">
                          {p.masteryScore}%
                        </span>
                      </div>
                      <div className="text-[10px] text-[var(--text-tertiary)] truncate font-mono-tabular pl-3">
                        {p.xpEarned.toLocaleString('pt-BR')} XP · {p.highlightMetric}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : summary.subjectContributions.length === 0 ? (
            <div className="p-5 text-center space-y-2 my-auto">
              <p className="text-xs text-[var(--text-secondary)]">
                Registre sua primeira sessão no Timer para começar a acumular horas rumo à Fagulha de Bronze (1h).
              </p>
            </div>
          ) : (
            <div className="space-y-3 my-auto">
              <div className="h-3 w-full rounded-full overflow-hidden flex bg-[var(--surface-2)]">
                {summary.subjectContributions.map((sub) => (
                  <div
                    key={sub.subjectId}
                    title={`${sub.name}: ${formatHM(sub.seconds)} (${sub.sharePct}%)`}
                    style={{
                      width: `${Math.max(1.5, sub.sharePct)}%`,
                      backgroundColor: sub.color,
                    }}
                    className="h-full transition-all"
                  />
                ))}
              </div>

              <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                {summary.subjectContributions.map((sub) => (
                  <div key={sub.subjectId} className="flex items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: sub.color }} />
                      <span className="truncate font-medium">{sub.name}</span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0 font-mono-tabular text-[var(--text-secondary)]">
                      <span className="text-[var(--text-primary)] font-semibold">{formatHM(sub.seconds)}</span>
                      <span className="w-11 text-right">{sub.sharePct}%</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      </div>

      {/* Study Streak Tracker & Studicon Visual Multipliers */}
      {studyStreak && displayedTier && (
        <section
          data-streak-tracker="true"
          className="rounded-3xl liquid-glass p-5 sm:p-6 space-y-5"
        >
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
            {/* Interactive Studicon Showcase Stage */}
            <div className="lg:col-span-4 flex flex-col items-center text-center space-y-3 pb-5 lg:pb-0 border-b lg:border-b-0 lg:border-r border-[var(--border-hairline)] lg:pr-6">
              <StudiconDisplay
                continuousSec={studyStreak.todayStudySec}
                variant="showcase"
                isRunning={true}
                streakDays={studyStreak.currentStreak}
                multiplierTierOverride={displayedTier}
                studiconLevelOverride={effectiveStudiconLevel}
              />

              <div className="space-y-1">
                <div className="flex items-center justify-center gap-2 font-mono-tabular">
                  <span
                    className="text-lg font-display font-semibold"
                    style={{ color: displayedTier.colorHex }}
                  >
                    {displayedTier.multiplierLabel}
                  </span>
                  <span className="text-[var(--text-tertiary)]">·</span>
                  <span className="text-sm font-semibold">{displayedTier.label}</span>
                </div>
                <p className="text-xs text-[var(--text-secondary)] max-w-xs">
                  Efeito Studicon:{' '}
                  <strong className="text-[var(--text-primary)]">{displayedTier.studiconEffectName}</strong>
                </p>
              </div>

              <div className="flex flex-wrap items-center justify-center gap-2 text-[11px]">
                <div className="inline-flex items-center gap-1 rounded-full border border-[var(--border-hairline)] px-2 py-0.5">
                  <button
                    type="button"
                    aria-label="Estágio anterior do Studicon"
                    onClick={() =>
                      setPreviewStudiconLevel((prev) => {
                        const cur = prev ?? baseStudiconLevel;
                        return cur <= 1 ? 10 : cur - 1;
                      })
                    }
                    className="p-0.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                  </button>
                  <span className="font-mono-tabular text-[var(--text-secondary)] px-1">
                    Studicon Nv.{effectiveStudiconLevel}/10
                  </span>
                  <button
                    type="button"
                    aria-label="Próximo estágio do Studicon"
                    onClick={() =>
                      setPreviewStudiconLevel((prev) => {
                        const cur = prev ?? baseStudiconLevel;
                        return cur >= 10 ? 1 : cur + 1;
                      })
                    }
                    className="p-0.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  >
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>

                {(isPreviewingTier || previewStudiconLevel !== null) && (
                  <button
                    type="button"
                    onClick={() => {
                      setPreviewTierId(null);
                      setPreviewStudiconLevel(null);
                    }}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--accent)] hover:underline"
                  >
                    <RotateCcw className="w-3 h-3" />
                    Voltar ao atual
                  </button>
                )}
              </div>
            </div>

            {/* Streak Stats, Daily Goal, 14-day Strip & Multiplier Tiers */}
            <div className="lg:col-span-8 space-y-5">
              {/* Top Stats & Today Qualification */}
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                    <Flame className="w-4 h-4 text-[var(--accent)]" />
                    <span>Sequência de Estudos</span>
                  </div>
                  <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                    <h2 className="text-2xl sm:text-3xl font-display font-semibold tabular-nums">
                      {studyStreak.currentStreak}{' '}
                      {studyStreak.currentStreak === 1 ? 'dia seguido' : 'dias seguidos'}
                    </h2>
                    <span
                      className="text-sm font-mono-tabular font-semibold"
                      style={{ color: studyStreak.currentTier.colorHex }}
                    >
                      {studyStreak.currentTier.multiplierLabel} ativo
                    </span>
                  </div>
                  <p className="text-xs text-[var(--text-secondary)] font-mono-tabular">
                    Recorde: <strong className="text-[var(--text-primary)]">{studyStreak.bestStreak}d</strong> · Últimos 14 dias:{' '}
                    <strong className="text-[var(--text-primary)]">{studyStreak.activeDaysLast14}/14</strong> · Mínimo diário:{' '}
                    <strong className="text-[var(--text-primary)]">{studyStreak.minStreakMinutes} min</strong>
                  </p>
                </div>

                <div className="flex flex-col items-start sm:items-end gap-1.5">
                  {studyStreak.todayQualified ? (
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--semantic-success)]">
                      <CheckCircle2 className="w-4 h-4" />
                      Sequência garantida hoje ({studyStreak.todayStudyMinutes} min)
                    </span>
                  ) : studyStreak.todayIsDayOff ? (
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-sky-400">
                      <Calendar className="w-4 h-4" />
                      Dia protegido por Day Off
                    </span>
                  ) : (
                    <div className="flex items-center gap-3">
                      <span
                        className={`text-xs font-medium ${
                          studyStreak.streakAtRisk ? 'text-amber-400' : 'text-[var(--text-secondary)]'
                        }`}
                      >
                        {studyStreak.streakAtRisk
                          ? `Faltam ${studyStreak.remainingMinutesToday} min hoje para manter`
                          : `Faltam ${studyStreak.remainingMinutesToday} min para iniciar`}
                      </span>
                      <button
                        type="button"
                        onClick={() => navigate('/timer')}
                        className="px-3 py-1 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold hover:opacity-95 shrink-0"
                      >
                        Focar
                      </button>
                    </div>
                  )}
                  <div className="w-48 h-1.5 rounded-full bg-[var(--surface-2)] overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all duration-500"
                      style={{
                        width: `${Math.min(
                          100,
                          Math.round(
                            (studyStreak.todayStudySec / Math.max(1, studyStreak.minStreakMinutes * 60)) * 100
                          )
                        )}%`,
                        backgroundColor: studyStreak.todayQualified
                          ? 'var(--semantic-success)'
                          : studyStreak.currentTier.colorHex,
                      }}
                    />
                  </div>
                </div>
              </div>

              {/* 14-Day Streak History Strip */}
              <div className="space-y-2 pt-4 border-t border-[var(--border-hairline)]">
                <div className="flex items-center justify-between text-[11px] text-[var(--text-secondary)]">
                  <span>Últimos 14 dias de consistência</span>
                  {studyStreak.nextTier ? (
                    <span className="font-mono-tabular">
                      Faltam{' '}
                      <strong className="text-[var(--text-primary)]">
                        {studyStreak.daysToNextTier} {studyStreak.daysToNextTier === 1 ? 'dia' : 'dias'}
                      </strong>{' '}
                      para {studyStreak.nextTier.multiplierLabel} ({studyStreak.nextTier.label})
                    </span>
                  ) : (
                    <span className="font-mono-tabular font-semibold" style={{ color: studyStreak.currentTier.colorHex }}>
                      Multiplicador máximo 2,00x desbloqueado
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-7 sm:grid-cols-[repeat(14,minmax(0,1fr))] gap-1.5">
                  {studyStreak.recentDays.map((day) => {
                    const bgStyle = day.qualified
                      ? { backgroundColor: studyStreak.currentTier.colorHex }
                      : day.isDayOff
                        ? { backgroundColor: 'rgba(56, 189, 248, 0.28)' }
                        : undefined;
                    return (
                      <div
                        key={day.date}
                        title={`${formatDateBR(day.date)} · ${day.studyMinutes} min${
                          day.qualified ? ' (Meta cumprida)' : day.isDayOff ? ' (Day Off)' : ''
                        }`}
                        className={`flex flex-col items-center gap-1 py-1.5 rounded-xl border transition-colors ${
                          day.isToday
                            ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                            : 'border-[var(--border-hairline)]'
                        }`}
                      >
                        <span className="text-[10px] text-[var(--text-tertiary)]">{day.weekdayShort}</span>
                        <span
                          className={`w-6 h-6 rounded-lg flex items-center justify-center text-[11px] font-mono-tabular font-semibold ${
                            day.qualified
                              ? 'text-slate-950'
                              : day.isDayOff
                                ? 'text-sky-300'
                                : 'bg-[var(--surface-2)] text-[var(--text-tertiary)]'
                          }`}
                          style={bgStyle}
                        >
                          {day.dayNumber}
                        </span>
                        <span className="text-[9px] font-mono-tabular text-[var(--text-tertiary)]">
                          {day.studyMinutes > 0 ? `${day.studyMinutes}m` : day.isDayOff ? 'Off' : '—'}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Interactive Visual Multiplier Tiers */}
              <div className="space-y-2 pt-4 border-t border-[var(--border-hairline)]">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-secondary)]">
                  <span>Escala de multiplicadores visuais (clique para pré-visualizar no Studicon)</span>
                  {gamification && gamification.streakBonusXp > 0 && (
                    <span className="font-mono-tabular font-semibold text-[var(--accent)]">
                      +{gamification.streakBonusXp.toLocaleString('pt-BR')} XP bônus de sequência
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
                  {studyStreak.tiers.map((tier) => {
                    const isSelected = displayedTier.id === tier.id;
                    return (
                      <button
                        key={tier.id}
                        type="button"
                        data-streak-tier-btn={tier.id}
                        onClick={() => setPreviewTierId(tier.id)}
                        style={
                          isSelected
                            ? {
                                borderColor: tier.colorHex,
                                backgroundColor: `${tier.colorHex}18`,
                              }
                            : undefined
                        }
                        className={`text-left rounded-2xl border p-2.5 transition-all space-y-1 ${
                          isSelected
                            ? 'shadow-sm'
                            : tier.unlocked
                              ? 'border-[var(--border-hairline)] hover:border-[var(--text-tertiary)]'
                              : 'border-[var(--border-hairline)] opacity-70 hover:opacity-100'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1 font-mono-tabular">
                          <span className="text-xs font-semibold" style={{ color: tier.colorHex }}>
                            {tier.multiplierLabel}
                          </span>
                          <span className="text-[10px] text-[var(--text-tertiary)]">
                            {tier.minDays === 0 ? '0d' : `${tier.minDays}d+`}
                          </span>
                        </div>
                        <div className="text-xs font-semibold truncate">{tier.label}</div>
                        <div className="text-[10px] text-[var(--text-secondary)] truncate">
                          {tier.studiconEffectName}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Main Segmented Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SegmentedPills
          groupId="gamification-hub-tabs"
          value={activeTab}
          onChange={setActiveTab}
          buttonClassName="px-3.5 py-1.5 text-xs font-medium"
          options={[
            {
              value: 'missions',
              label: `Missões & XP${gamification ? ` (${gamification.completedDailyQuestsCount + gamification.completedWeeklyQuestsCount}/${gamification.quests.length})` : ''}`,
            },
            {
              value: 'milestones',
              label: `Marcos de Horas (${summary.unlockedCount}/${summary.totalCount})`,
            },
            {
              value: 'achievements',
              label: `Conquistas${gamification ? ` (${gamification.unlockedAchievementsCount}/${gamification.totalAchievementsCount})` : ''}`,
            },
          ]}
        />

        {activeTab === 'milestones' && (
          <SegmentedPills
            groupId="milestones-filter"
            value={milestoneFilter}
            onChange={setMilestoneFilter}
            buttonClassName="px-3 py-1 text-xs"
            options={[
              { value: 'all', label: `Todos (${summary.totalCount})` },
              { value: 'unlocked', label: `Desbloqueados (${summary.unlockedCount})` },
              { value: 'locked', label: `A conquistar (${summary.totalCount - summary.unlockedCount})` },
            ]}
          />
        )}
      </div>

      {/* TAB 1: MISSIONS & CROSS-MODULE XP */}
      {activeTab === 'missions' && gamification && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Daily Quests */}
            <section className="rounded-3xl liquid-glass p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Target className="w-4 h-4 text-[var(--accent)]" />
                  <h2 className="text-base font-display font-semibold">Missões do Dia</h2>
                </div>
                <span className="text-xs font-mono-tabular text-[var(--text-secondary)]">
                  {gamification.completedDailyQuestsCount}/{gamification.totalDailyQuestsCount} concluídas
                </span>
              </div>

              <div className="divide-y divide-[var(--border-hairline)]">
                {dailyQuests.map((q) => {
                  const meta = CATEGORY_META[q.category];
                  const Icon = meta.Icon;
                  return (
                    <div key={q.id} className="py-3.5 first:pt-0 last:pb-0 space-y-2">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-start gap-2.5 min-w-0">
                          <span
                            className="w-7 h-7 rounded-xl flex items-center justify-center shrink-0 mt-0.5"
                            style={{ backgroundColor: `${meta.color}1F`, color: meta.color }}
                          >
                            <Icon className="w-3.5 h-3.5" />
                          </span>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="text-sm font-semibold truncate">{q.title}</span>
                              {q.completed && (
                                <CheckCircle2 className="w-3.5 h-3.5 text-[var(--semantic-success)] shrink-0" />
                              )}
                            </div>
                            <p className="text-xs text-[var(--text-secondary)]">{q.description}</p>
                          </div>
                        </div>

                        <div className="text-right shrink-0 space-y-1">
                          <div className="text-xs font-mono-tabular font-semibold text-[var(--accent)]">
                            +{q.xpReward} XP
                          </div>
                          {!q.completed && (
                            <button
                              type="button"
                              onClick={() => navigate(q.route)}
                              className="text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--accent)] inline-flex items-center gap-0.5"
                            >
                              Ir <ArrowRight className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="space-y-1 pl-9">
                        <div className="h-1.5 rounded-full bg-[var(--surface-2)] overflow-hidden">
                          <div
                            className="h-full rounded-full transition-all duration-300"
                            style={{
                              width: `${q.progressPct}%`,
                              backgroundColor: q.completed ? 'var(--semantic-success)' : meta.color,
                            }}
                          />
                        </div>
                        <div className="flex items-center justify-between text-[11px] text-[var(--text-tertiary)] font-mono-tabular">
                          <span>
                            {q.current} / {q.target} {q.unitLabel}
                          </span>
                          <span>{q.progressPct}%</span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>

            {/* Weekly Quests */}
            <section className="rounded-3xl liquid-glass p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Trophy className="w-4 h-4 text-[var(--accent)]" />
                  <h2 className="text-base font-display font-semibold">Desafios da Semana</h2>
                </div>
                <span className="text-xs font-mono-tabular text-[var(--text-secondary)]">
                  {gamification.completedWeeklyQuestsCount}/{gamification.totalWeeklyQuestsCount} concluídos
                </span>
              </div>

              <div className="divide-y divide-[var(--border-hairline)]">
                {weeklyQuests.map((q) => {
                  const meta = CATEGORY_META[q.category];
                  const Icon = meta.Icon;
                  return (
                    <div key={q.id} className="py-3.5 first:pt-0 last:pb-0 space-y-2">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-start gap-2.5 min-w-0">
                          <span
                            className="w-7 h-7 rounded-xl flex items-center justify-center shrink-0 mt-0.5"
                            style={{ backgroundColor: `${meta.color}1F`, color: meta.color }}
                          >
                            <Icon className="w-3.5 h-3.5" />
                          </span>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="text-sm font-semibold truncate">{q.title}</span>
                              {q.completed && (
                                <CheckCircle2 className="w-3.5 h-3.5 text-[var(--semantic-success)] shrink-0" />
                              )}
                            </div>
                            <p className="text-xs text-[var(--text-secondary)]">{q.description}</p>
                          </div>
                        </div>

                        <div className="text-right shrink-0 space-y-1">
                          <div className="text-xs font-mono-tabular font-semibold text-[var(--accent)]">
                            +{q.xpReward} XP
                          </div>
                          {!q.completed && (
                            <button
                              type="button"
                              onClick={() => navigate(q.route)}
                              className="text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--accent)] inline-flex items-center gap-0.5"
                            >
                              Ir <ArrowRight className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="space-y-1 pl-9">
                        <div className="h-1.5 rounded-full bg-[var(--surface-2)] overflow-hidden">
                          <div
                            className="h-full rounded-full transition-all duration-300"
                            style={{
                              width: `${q.progressPct}%`,
                              backgroundColor: q.completed ? 'var(--semantic-success)' : meta.color,
                            }}
                          />
                        </div>
                        <div className="flex items-center justify-between text-[11px] text-[var(--text-tertiary)] font-mono-tabular">
                          <span>
                            {q.current} / {q.target} {q.unitLabel}
                          </span>
                          <span>{q.progressPct}%</span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          </div>

          {/* Ecosystem XP Sources Overview */}
          <section className="rounded-3xl liquid-glass p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold">Fontes de XP integradas no sistema</h3>
                <p className="text-xs text-[var(--text-secondary)]">
                  Clique em qualquer área para ir direto ao módulo e continuar evoluindo.
                </p>
              </div>
              <span className="text-xs font-mono-tabular text-[var(--accent)] font-semibold">
                Total: {gamification.actionXp.toLocaleString('pt-BR')} XP de atividades
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {gamification.pillars.map((pillar) => {
                const meta = CATEGORY_META[pillar.category];
                const Icon = meta.Icon;
                return (
                  <button
                    key={pillar.category}
                    type="button"
                    onClick={() => navigate(pillar.route)}
                    className="text-left p-3.5 rounded-2xl border border-[var(--border-hairline)] hover:border-[var(--accent)]/60 transition-colors space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold flex items-center gap-1.5">
                        <span style={{ color: meta.color }} className="inline-flex">
                          <Icon className="w-3.5 h-3.5" />
                        </span>
                        {pillar.label}
                      </span>
                      <span className="text-xs font-mono-tabular font-semibold" style={{ color: meta.color }}>
                        {pillar.xpEarned.toLocaleString('pt-BR')} XP
                      </span>
                    </div>
                    <div className="h-1.5 rounded-full bg-[var(--surface-2)] overflow-hidden">
                      <div
                        className="h-full rounded-full"
                        style={{ width: `${pillar.masteryScore}%`, backgroundColor: meta.color }}
                      />
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-[var(--text-secondary)] font-mono-tabular">
                      <span className="truncate">{pillar.highlightMetric}</span>
                      <span>{pillar.masteryScore}/100</span>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>
        </div>
      )}

      {/* TAB 2: HOUR MILESTONES (1h–1000h + VISUAL UNLOCKS) */}
      {activeTab === 'milestones' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filteredMilestones.map((m) => (
            <article
              key={m.id}
              data-milestone-id={m.id}
              data-milestone-unlocked={m.unlocked ? 'true' : 'false'}
              style={m.equipped ? getMilestoneVisualAuraStyle(m) : undefined}
              className={`rounded-3xl liquid-glass p-5 flex flex-col justify-between gap-4 transition-all ${
                m.unlocked ? '' : 'opacity-85'
              }`}
            >
              <div className="flex items-start gap-4">
                <MilestoneBadgeArt
                  tier={m.tier}
                  unlocked={m.unlocked}
                  equipped={m.equipped}
                  size={68}
                  idSuffix={`card-${m.id}`}
                />

                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span
                      className="text-[11px] font-mono-tabular font-semibold"
                      style={{ color: m.unlocked ? m.colorHex : 'var(--text-secondary)' }}
                    >
                      {m.hoursThreshold}h acumuladas
                    </span>
                    <span className="text-[11px] text-[var(--text-tertiary)] font-mono-tabular">
                      {m.unlocked ? 'Conquistado' : `${m.progressPct}%`}
                    </span>
                  </div>

                  <h3 className="text-base font-semibold leading-snug">
                    {m.title} · <span style={{ color: m.unlocked ? m.colorHex : undefined }}>{m.badgeName}</span>
                  </h3>
                  <p className="text-xs text-[var(--text-secondary)]">{m.description}</p>
                </div>
              </div>

              <div className="pt-3 border-t border-[var(--border-hairline)] flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
                    Desbloqueio visual: <span className="text-[var(--text-primary)]">{m.unlockTitle}</span>
                  </div>
                  <p className="text-[11px] text-[var(--text-tertiary)] mt-0.5">{m.unlockDescription}</p>
                </div>

                {m.unlocked && (
                  <button
                    type="button"
                    disabled={equippingId === m.id}
                    onClick={() => handleEquip(m)}
                    className={`px-3 py-1.5 rounded-full text-xs font-semibold shrink-0 transition-colors ${
                      m.equipped
                        ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                        : 'bg-[var(--surface-2)] hover:bg-[var(--accent-soft)] hover:text-[var(--accent)]'
                    }`}
                  >
                    {equippingId === m.id ? '...' : m.equipped ? 'Equipado' : 'Equipar visual'}
                  </button>
                )}
              </div>

              {!m.unlocked && (
                <div className="space-y-1">
                  <div className="h-1.5 rounded-full bg-[var(--surface-2)] overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all duration-300"
                      style={{ width: `${m.progressPct}%`, backgroundColor: m.colorHex }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-[var(--text-tertiary)] font-mono-tabular">
                    <span>Progresso: {m.progressPct}%</span>
                    <span>Restam {formatHM(m.remainingSec)}</span>
                  </div>
                </div>
              )}
            </article>
          ))}
        </div>
      )}

      {/* TAB 3: CROSS-MODULE ACHIEVEMENTS (20 BADGES) */}
      {activeTab === 'achievements' && gamification && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'all', label: 'Todas' },
                  { id: 'study', label: 'Estudo' },
                  { id: 'reading', label: 'Leituras' },
                  { id: 'essays', label: 'Redações' },
                  { id: 'exams', label: 'Provas' },
                  { id: 'memory', label: 'Memória' },
                  { id: 'discipline', label: 'Disciplina' },
                ] as Array<{ id: AchievementDomainFilter; label: string }>
              ).map((item) => {
                const active = achDomain === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setAchDomain(item.id)}
                    className={`px-3 py-1.5 rounded-full text-xs font-medium transition-colors border ${
                      active
                        ? 'bg-[var(--accent)] text-[var(--accent-fg)] border-transparent'
                        : 'border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>

            <SegmentedPills
              groupId="achievements-status-filter"
              value={achStatus}
              onChange={setAchStatus}
              buttonClassName="px-3 py-1 text-xs"
              options={[
                { value: 'all', label: `Todas (${gamification.totalAchievementsCount})` },
                { value: 'unlocked', label: `Conquistadas (${gamification.unlockedAchievementsCount})` },
                {
                  value: 'locked',
                  label: `Pendentes (${gamification.totalAchievementsCount - gamification.unlockedAchievementsCount})`,
                },
              ]}
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {filteredAchievements.map((ach) => {
              const cat = CATEGORY_META[ach.category];
              const rar = RARITY_META[ach.rarity];
              const Icon = cat.Icon;
              return (
                <article
                  key={ach.id}
                  style={
                    ach.unlocked
                      ? {
                          borderColor: `${rar.color}55`,
                          boxShadow: `0 0 20px -10px ${rar.color}66`,
                        }
                      : undefined
                  }
                  className={`rounded-3xl liquid-glass p-5 flex flex-col justify-between gap-3 transition-all ${
                    ach.unlocked ? '' : 'opacity-85'
                  }`}
                >
                  <div className="flex items-start gap-3.5">
                    <span
                      className="w-11 h-11 rounded-2xl flex items-center justify-center shrink-0"
                      style={{
                        backgroundColor: ach.unlocked ? `${rar.color}22` : 'var(--surface-2)',
                        color: ach.unlocked ? rar.color : 'var(--text-tertiary)',
                      }}
                    >
                      <Icon className="w-5 h-5" />
                    </span>

                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono-tabular">
                        <span className="flex items-center gap-1.5">
                          <span className="font-semibold" style={{ color: rar.color }}>
                            {rar.label}
                          </span>
                          <span className="text-[var(--text-tertiary)]">·</span>
                          <span className="text-[var(--text-secondary)]">{ach.categoryLabel}</span>
                        </span>
                        <span className="font-semibold text-[var(--accent)]">+{ach.xpReward} XP</span>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <h3 className="text-sm font-semibold truncate">{ach.title}</h3>
                        {ach.unlocked && (
                          <CheckCircle2 className="w-3.5 h-3.5 text-[var(--semantic-success)] shrink-0" />
                        )}
                      </div>
                      <p className="text-xs text-[var(--text-secondary)]">{ach.description}</p>
                    </div>
                  </div>

                  <div className="space-y-1 pt-2 border-t border-[var(--border-hairline)]">
                    <div className="h-1.5 rounded-full bg-[var(--surface-2)] overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all duration-300"
                        style={{
                          width: `${ach.progressPct}%`,
                          backgroundColor: ach.unlocked ? 'var(--semantic-success)' : rar.color,
                        }}
                      />
                    </div>
                    <div className="flex items-center justify-between text-[11px] font-mono-tabular text-[var(--text-tertiary)]">
                      <span>
                        {ach.current} / {ach.target} {ach.unitLabel}
                      </span>
                      <span className={ach.unlocked ? 'text-[var(--semantic-success)] font-semibold' : ''}>
                        {ach.unlocked ? 'Conquistada' : `${ach.progressPct}%`}
                      </span>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
