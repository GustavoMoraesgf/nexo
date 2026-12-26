/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useState, useTransition } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import { AppProvider, useAppStore } from './stores/useAppStore';
import { NoiseProvider } from './stores/useNoiseStore';
import { Layout } from './components/Layout';
import { LiquidSystemOverlays } from './components/LiquidSystemOverlays';
import { IOS_ROUTE_EASE, normalizeRoutePath, type NavDirection } from './components/motionConfig';
import { AuthProfilesPage } from './pages/AuthProfilesPage';
import { pageImporters, scheduleIdleRoutePreloads } from './lib/routePreloader';

const DashboardPage = React.lazy(() =>
  pageImporters.dashboard().then((m) => ({ default: m.DashboardPage }))
);
const TimerPage = React.lazy(() =>
  pageImporters.timer().then((m) => ({ default: m.TimerPage }))
);
const TodoPage = React.lazy(() =>
  pageImporters.todo().then((m) => ({ default: m.TodoPage }))
);
const CalendarPage = React.lazy(() =>
  pageImporters.calendar().then((m) => ({ default: m.CalendarPage }))
);
const EssaysPage = React.lazy(() =>
  pageImporters.essays().then((m) => ({ default: m.EssaysPage }))
);
const ExamsPage = React.lazy(() =>
  pageImporters.exams().then((m) => ({ default: m.ExamsPage }))
);
const StatisticsPage = React.lazy(() =>
  pageImporters.statistics().then((m) => ({ default: m.StatisticsPage }))
);
const YieldPage = React.lazy(() =>
  pageImporters.yield().then((m) => ({ default: m.YieldPage }))
);
const BackupPage = React.lazy(() =>
  pageImporters.backup().then((m) => ({ default: m.BackupPage }))
);
const ReadingsPage = React.lazy(() =>
  pageImporters.readings().then((m) => ({ default: m.ReadingsPage }))
);
const RepertoiresPage = React.lazy(() =>
  pageImporters.repertoires().then((m) => ({ default: m.RepertoiresPage }))
);
const MilestonesPage = React.lazy(() =>
  pageImporters.milestones().then((m) => ({ default: m.MilestonesPage }))
);
const SyllabusPage = React.lazy(() =>
  pageImporters.syllabus().then((m) => ({ default: m.SyllabusPage }))
);
const ErrorsPage = React.lazy(() =>
  pageImporters.errors().then((m) => ({ default: m.ErrorsPage }))
);
const CountdownPage = React.lazy(() =>
  pageImporters.countdown().then((m) => ({ default: m.CountdownPage }))
);
const PlannerPage = React.lazy(() =>
  pageImporters.planner().then((m) => ({ default: m.PlannerPage }))
);
const WeeklySchedulePage = React.lazy(() =>
  pageImporters.weeklySchedule().then((m) => ({ default: m.WeeklySchedulePage }))
);
const AdminUsersPage = React.lazy(() =>
  pageImporters.admin().then((m) => ({ default: m.AdminUsersPage }))
);
const RankingPage = React.lazy(() =>
  pageImporters.ranking().then((m) => ({ default: m.RankingPage }))
);
const FeedbacksPage = React.lazy(() =>
  pageImporters.feedbacks().then((m) => ({ default: m.FeedbacksPage }))
);
const ContentReviewsPage = React.lazy(() =>
  pageImporters.contentReviews().then((m) => ({ default: m.ContentReviewsPage }))
);
const FrentesPage = React.lazy(() =>
  pageImporters.frentes().then((m) => ({ default: m.FrentesPage }))
);
const HowItWorksPage = React.lazy(() =>
  pageImporters.howItWorks().then((m) => ({ default: m.HowItWorksPage }))
);
const MentorPage = React.lazy(() =>
  pageImporters.mentor().then((m) => ({ default: m.MentorPage }))
);
const QuestionStreakPage = React.lazy(() =>
  pageImporters.questionStreak().then((m) => ({ default: m.QuestionStreakPage }))
);
const TopicDetailPage = React.lazy(() =>
  pageImporters.topicDetail().then((m) => ({ default: m.TopicDetailPage }))
);
const RecapsPage = React.lazy(() =>
  pageImporters.recaps().then((m) => ({ default: m.RecapsPage }))
);
const NoisePage = React.lazy(() =>
  pageImporters.noise().then((m) => ({ default: m.NoisePage }))
);
const LibraryPage = React.lazy(() =>
  pageImporters.extras().then((m) => ({ default: m.LibraryPage }))
);
const ReviewsPage = React.lazy(() =>
  pageImporters.extras().then((m) => ({ default: m.ReviewsPage }))
);
const SettingsPage = React.lazy(() =>
  pageImporters.extras().then((m) => ({ default: m.SettingsPage }))
);
const TrashPage = React.lazy(() =>
  pageImporters.extras().then((m) => ({ default: m.TrashPage }))
);

const routeSlideVariants = {
  enter: (direction: NavDirection) => ({
    opacity: 1,
    x: direction > 0 ? 14 : -14,
  }),
  center: {
    opacity: 1,
    x: 0,
  },
  exit: (direction: NavDirection) => ({
    opacity: 1,
    x: direction > 0 ? -12 : 14,
  }),
};

function RouteFallback() {
  return (
    <div
      role="status"
      aria-live="polite"
      className="rounded-[24px] liquid-glass p-6 space-y-4 animate-pulse"
    >
      <div className="h-5 w-40 rounded-full bg-[var(--surface-2)]/80" />
      <div className="h-3 w-64 max-w-full rounded-full bg-[var(--surface-2)]/60" />
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2">
        <div className="h-24 rounded-2xl bg-[var(--surface-2)]/60" />
        <div className="h-24 rounded-2xl bg-[var(--surface-2)]/50" />
        <div className="h-24 rounded-2xl bg-[var(--surface-2)]/40" />
      </div>
    </div>
  );
}

function renderPageForPath(path: string, role?: string) {
  if (path === '/' || path === '') return <DashboardPage />;
  if (path.startsWith('/admin')) {
    if (role === 'admin') return <AdminUsersPage />;
    return <AdminUsersPage />;
  }
  if (path.startsWith('/ranking')) return <RankingPage />;
  if (path.startsWith('/feedbacks')) return <FeedbacksPage />;
  if (path.startsWith('/plano')) return <PlannerPage />;
  if (path.startsWith('/estatisticas')) return <StatisticsPage />;
  if (path.startsWith('/rendimento')) return <YieldPage />;
  if (path.startsWith('/timer')) return <TimerPage />;
  if (path.startsWith('/contagem')) return <CountdownPage />;
  if (path.startsWith('/marcos')) return <MilestonesPage />;
  if (path.startsWith('/retrospectivas')) return <RecapsPage />;
  if (path.startsWith('/todo')) return <TodoPage />;
  if (path.startsWith('/calendario')) return <CalendarPage />;
  if (path.startsWith('/cronograma')) return <WeeklySchedulePage />;
  if (path.startsWith('/frentes')) return <FrentesPage />;
  if (path.startsWith('/redacoes')) return <EssaysPage />;
  if (path.startsWith('/simulados')) return <ExamsPage mode="simulados" />;
  if (path.startsWith('/enem')) return <ExamsPage mode="enem" />;
  if (path.startsWith('/leituras')) return <ReadingsPage />;
  if (path.startsWith('/repertorios')) return <RepertoiresPage />;
  if (path.startsWith('/backup')) return <BackupPage />;
  if (path.startsWith('/conteudos/') && path.length > '/conteudos/'.length) {
    const rawKey = path.slice('/conteudos/'.length);
    const decodedKey = (() => {
      try {
        return decodeURIComponent(rawKey);
      } catch {
        return rawKey;
      }
    })();
    return <TopicDetailPage topicKey={decodedKey} />;
  }
  if (path.startsWith('/conteudos')) return <SyllabusPage />;
  if (path.startsWith('/erros')) return <ErrorsPage />;
  if (path.startsWith('/mentor')) return <MentorPage />;
  if (path.startsWith('/revisao-conteudos')) return <ContentReviewsPage />;
  if (path.startsWith('/revisoes')) return <ReviewsPage />;
  if (path.startsWith('/ofensiva')) return <QuestionStreakPage />;
  if (path.startsWith('/ruidos')) return <NoisePage />;
  if (path.startsWith('/biblioteca')) return <LibraryPage />;
  if (path.startsWith('/lixeira')) return <TrashPage />;
  if (path.startsWith('/como-funciona')) return <HowItWorksPage />;
  if (path.startsWith('/ajustes')) return <SettingsPage />;
  return <DashboardPage />;
}

function RouteView() {
  const { route, navDirection, currentUser } = useAppStore();
  const targetPath = normalizeRoutePath(route);
  const [shownPath, setShownPath] = useState(targetPath);
  const [isPending, startTransition] = useTransition();

  useEffect(() => {
    if (targetPath === shownPath) return;
    startTransition(() => {
      setShownPath(targetPath);
    });
  }, [targetPath, shownPath]);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [shownPath]);

  return (
    <>
      {isPending && (
        <div
          aria-hidden="true"
          className="fixed top-0 left-0 right-0 h-[2px] z-[9990] pointer-events-none bg-gradient-to-r from-transparent via-[var(--accent)] to-transparent animate-pulse"
        />
      )}
      <AnimatePresence mode="wait" custom={navDirection} initial={false}>
        <motion.div
          key={shownPath}
          custom={navDirection}
          variants={routeSlideVariants}
          initial="enter"
          animate="center"
          exit="exit"
          transition={{ duration: 0.14, ease: IOS_ROUTE_EASE }}
        >
          <React.Suspense fallback={<RouteFallback />}>
            {renderPageForPath(shownPath, currentUser?.role)}
          </React.Suspense>
        </motion.div>
      </AnimatePresence>
    </>
  );
}

function AppContent() {
  const { authStatus } = useAppStore();

  useEffect(() => {
    if (authStatus !== 'authenticated') return;
    return scheduleIdleRoutePreloads();
  }, [authStatus]);

  if (authStatus === 'loading') {
    return (
      <div className="min-h-screen flex items-center justify-center p-6 text-[var(--text-primary)]">
        <div className="rounded-[24px] liquid-glass px-7 py-6 flex flex-col items-center gap-3 text-center">
          <div className="w-11 h-11 rounded-2xl bg-[var(--accent)] text-[var(--accent-fg)] flex items-center justify-center font-display font-bold text-lg shadow">
            N
          </div>
          <div className="text-sm font-semibold">Carregando perfis do Nexo...</div>
          <div className="text-xs text-[var(--text-tertiary)]">Verificando sessão deste dispositivo</div>
        </div>
      </div>
    );
  }

  if (authStatus === 'unauthenticated') {
    return <AuthProfilesPage />;
  }

  return (
    <Layout>
      <RouteView />
    </Layout>
  );
}

export default function App() {
  return (
    <MotionConfig reducedMotion="user">
      <AppProvider>
        <NoiseProvider>
          <AppContent />
        </NoiseProvider>
      </AppProvider>
      <LiquidSystemOverlays />
    </MotionConfig>
  );
}
