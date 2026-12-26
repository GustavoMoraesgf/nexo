import { normalizeRoutePath } from '../components/motionConfig';

type Loader = () => Promise<unknown>;

export const pageImporters = {
  dashboard: () => import('../pages/DashboardPage'),
  timer: () => import('../pages/TimerPage'),
  todo: () => import('../pages/TodoPage'),
  calendar: () => import('../pages/CalendarPage'),
  essays: () => import('../pages/EssaysPage'),
  exams: () => import('../pages/ExamsPage'),
  statistics: () => import('../pages/StatisticsPage'),
  yield: () => import('../pages/YieldPage'),
  backup: () => import('../pages/BackupPage'),
  readings: () => import('../pages/ReadingsPage'),
  repertoires: () => import('../pages/RepertoiresPage'),
  milestones: () => import('../pages/MilestonesPage'),
  syllabus: () => import('../pages/SyllabusPage'),
  errors: () => import('../pages/ErrorsPage'),
  countdown: () => import('../pages/CountdownPage'),
  planner: () => import('../pages/PlannerPage'),
  weeklySchedule: () => import('../pages/WeeklySchedulePage'),
  admin: () => import('../pages/AdminUsersPage'),
  ranking: () => import('../pages/RankingPage'),
  feedbacks: () => import('../pages/FeedbacksPage'),
  contentReviews: () => import('../pages/ContentReviewsPage'),
  frentes: () => import('../pages/FrentesPage'),
  howItWorks: () => import('../pages/HowItWorksPage'),
  mentor: () => import('../pages/MentorPage'),
  questionStreak: () => import('../pages/QuestionStreakPage'),
  topicDetail: () => import('../pages/TopicDetailPage'),
  recaps: () => import('../pages/RecapsPage'),
  noise: () => import('../pages/NoisePage'),
  extras: () => import('../pages/ExtrasPages'),
} satisfies Record<string, Loader>;

const startedKeys = new Set<string>();

function resolveLoaderKey(rawPath: string): keyof typeof pageImporters | null {
  const path = normalizeRoutePath(rawPath);
  if (path === '/' || path === '') return 'dashboard';
  if (path.startsWith('/admin')) return 'admin';
  if (path.startsWith('/ranking')) return 'ranking';
  if (path.startsWith('/feedbacks')) return 'feedbacks';
  if (path.startsWith('/plano')) return 'planner';
  if (path.startsWith('/estatisticas')) return 'statistics';
  if (path.startsWith('/rendimento')) return 'yield';
  if (path.startsWith('/timer')) return 'timer';
  if (path.startsWith('/contagem')) return 'countdown';
  if (path.startsWith('/marcos')) return 'milestones';
  if (path.startsWith('/retrospectivas')) return 'recaps';
  if (path.startsWith('/todo')) return 'todo';
  if (path.startsWith('/calendario')) return 'calendar';
  if (path.startsWith('/cronograma')) return 'weeklySchedule';
  if (path.startsWith('/frentes')) return 'frentes';
  if (path.startsWith('/redacoes')) return 'essays';
  if (path.startsWith('/simulados') || path.startsWith('/enem')) return 'exams';
  if (path.startsWith('/leituras')) return 'readings';
  if (path.startsWith('/repertorios')) return 'repertoires';
  if (path.startsWith('/backup')) return 'backup';
  if (path.startsWith('/conteudos/') && path.length > '/conteudos/'.length) return 'topicDetail';
  if (path.startsWith('/conteudos')) return 'syllabus';
  if (path.startsWith('/erros')) return 'errors';
  if (path.startsWith('/mentor')) return 'mentor';
  if (path.startsWith('/revisao-conteudos')) return 'contentReviews';
  if (path.startsWith('/revisoes') || path.startsWith('/biblioteca') || path.startsWith('/lixeira') || path.startsWith('/ajustes')) {
    return 'extras';
  }
  if (path.startsWith('/ofensiva')) return 'questionStreak';
  if (path.startsWith('/ruidos')) return 'noise';
  if (path.startsWith('/como-funciona')) return 'howItWorks';
  return 'dashboard';
}

export function preloadRoute(rawPath: string): void {
  const key = resolveLoaderKey(rawPath);
  if (!key || startedKeys.has(key)) return;
  startedKeys.add(key);
  void pageImporters[key]().catch(() => {
    startedKeys.delete(key);
  });
}

/**
 * Gently warms the most-used online routes during browser idle time.
 * Never imports offline-only browserRouter / sql.js / wasm assets.
 */
export function scheduleIdleRoutePreloads(): () => void {
  if (typeof window === 'undefined') return () => {};
  const priorityRoutes = ['/timer', '/todo', '/cronograma', '/erros', '/estatisticas', '/simulados'];
  let cancelled = false;
  let timerId: number | null = null;
  let idleId: number | null = null;

  const scheduleNext = (idx: number) => {
    if (cancelled || idx >= priorityRoutes.length) return;
    const run = () => {
      if (cancelled) return;
      preloadRoute(priorityRoutes[idx]);
      timerId = window.setTimeout(() => scheduleNext(idx + 1), 900);
    };
    if (typeof window.requestIdleCallback === 'function') {
      idleId = window.requestIdleCallback(run, { timeout: 2500 });
    } else {
      timerId = window.setTimeout(run, 1200);
    }
  };

  timerId = window.setTimeout(() => scheduleNext(0), 1800);

  return () => {
    cancelled = true;
    if (timerId !== null) window.clearTimeout(timerId);
    if (idleId !== null && typeof window.cancelIdleCallback === 'function') {
      window.cancelIdleCallback(idleId);
    }
  };
}
