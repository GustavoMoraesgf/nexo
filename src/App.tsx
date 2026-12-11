/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import { AppProvider, useAppStore } from './stores/useAppStore';
import { Layout } from './components/Layout';
import { IOS_ROUTE_EASE, normalizeRoutePath, type NavDirection } from './components/motionConfig';
import { DashboardPage } from './pages/DashboardPage';
import { TimerPage } from './pages/TimerPage';
import { TodoPage } from './pages/TodoPage';
import { CalendarPage } from './pages/CalendarPage';
import { EssaysPage } from './pages/EssaysPage';
import { ExamsPage } from './pages/ExamsPage';
import { StatisticsPage } from './pages/StatisticsPage';
import { YieldPage } from './pages/YieldPage';
import { BackupPage } from './pages/BackupPage';
import { ReadingsPage } from './pages/ReadingsPage';
import { RepertoiresPage } from './pages/RepertoiresPage';
import { MilestonesPage } from './pages/MilestonesPage';
import { SyllabusPage } from './pages/SyllabusPage';
import { ErrorsPage } from './pages/ErrorsPage';
import { CountdownPage } from './pages/CountdownPage';
import { PlannerPage } from './pages/PlannerPage';
import { WeeklySchedulePage } from './pages/WeeklySchedulePage';
import { AuthProfilesPage } from './pages/AuthProfilesPage';
import { AdminUsersPage } from './pages/AdminUsersPage';
import { RankingPage } from './pages/RankingPage';
import { FeedbacksPage } from './pages/FeedbacksPage';
import { ContentReviewsPage } from './pages/ContentReviewsPage';
import { FrentesPage } from './pages/FrentesPage';
import { HowItWorksPage } from './pages/HowItWorksPage';
import { MentorPage } from './pages/MentorPage';
import { QuestionStreakPage } from './pages/QuestionStreakPage';

const TopicDetailPage = React.lazy(() =>
  import('./pages/TopicDetailPage').then((m) => ({ default: m.TopicDetailPage }))
);
import {
  LibraryPage,
  ReviewsPage,
  SettingsPage,
  TrashPage,
} from './pages/ExtrasPages';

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
    return (
      <React.Suspense
        fallback={
          <div className="rounded-[20px] liquid-glass p-8 text-center text-sm text-[var(--text-secondary)]">
            Carregando tópico...
          </div>
        }
      >
        <TopicDetailPage topicKey={decodedKey} />
      </React.Suspense>
    );
  }
  if (path.startsWith('/conteudos')) return <SyllabusPage />;
  if (path.startsWith('/erros')) return <ErrorsPage />;
  if (path.startsWith('/mentor')) return <MentorPage />;
  if (path.startsWith('/revisao-conteudos')) return <ContentReviewsPage />;
  if (path.startsWith('/revisoes')) return <ReviewsPage />;
  if (path.startsWith('/ofensiva')) return <QuestionStreakPage />;
  if (path.startsWith('/biblioteca')) return <LibraryPage />;
  if (path.startsWith('/lixeira')) return <TrashPage />;
  if (path.startsWith('/como-funciona')) return <HowItWorksPage />;
  if (path.startsWith('/ajustes')) return <SettingsPage />;
  return <DashboardPage />;
}

function RouteView() {
  const { route, navDirection, currentUser } = useAppStore();
  const path = normalizeRoutePath(route);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [path]);

  return (
    <AnimatePresence mode="wait" custom={navDirection} initial={false}>
      <motion.div
        key={path}
        custom={navDirection}
        variants={routeSlideVariants}
        initial="enter"
        animate="center"
        exit="exit"
        transition={{ duration: 0.14, ease: IOS_ROUTE_EASE }}
      >
        {renderPageForPath(path, currentUser?.role)}
      </motion.div>
    </AnimatePresence>
  );
}

function AppContent() {
  const { authStatus } = useAppStore();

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
        <AppContent />
      </AppProvider>
    </MotionConfig>
  );
}
