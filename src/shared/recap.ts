import { getDisciplinePlaybook } from './mentorPlaybooks.ts';
import type {
  MonthlyRecapPayload,
  RecapNextMonthGoal,
  RecapPersonality,
  RecapSuperlative,
  RecapTone,
} from './types.ts';

export const RECAP_TIMEZONE = 'America/Sao_Paulo';

export const MONTH_NAMES_PT = [
  'janeiro',
  'fevereiro',
  'março',
  'abril',
  'maio',
  'junho',
  'julho',
  'agosto',
  'setembro',
  'outubro',
  'novembro',
  'dezembro',
] as const;

export const WEEKDAY_NAMES_PT = [
  'Domingo',
  'Segunda-feira',
  'Terça-feira',
  'Quarta-feira',
  'Quinta-feira',
  'Sexta-feira',
  'Sábado',
] as const;

export const ERROR_REASON_LABELS_PT: Record<string, string> = {
  lacuna: 'Lacuna de conteúdo',
  desatencao: 'Desatenção / leitura apressada',
  tempo: 'Gestão de tempo',
  interpretacao: 'Interpretação',
  chute: 'Chute / dúvida',
  calculo: 'Erro de cálculo',
  conceitual: 'Dificuldade conceitual',
  pegadinha: 'Pegadinha da banca',
};

export interface SaoPauloDateParts {
  year: number;
  month: number; // 1..12
  day: number; // 1..31
  todayIso: string; // YYYY-MM-DD
  monthKey: string; // YYYY-MM
}

export function isValidMonthKey(raw: string | null | undefined): raw is string {
  if (!raw) return false;
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(raw.trim());
}

export function getSaoPauloTodayParts(nowMs: number = Date.now()): SaoPauloDateParts {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: RECAP_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const parts = fmt.formatToParts(new Date(nowMs));
  const year = Number(parts.find((p) => p.type === 'year')?.value ?? 2026);
  const month = Number(parts.find((p) => p.type === 'month')?.value ?? 1);
  const day = Number(parts.find((p) => p.type === 'day')?.value ?? 1);
  const mm = String(month).padStart(2, '0');
  const dd = String(day).padStart(2, '0');
  return {
    year,
    month,
    day,
    todayIso: `${year}-${mm}-${dd}`,
    monthKey: `${year}-${mm}`,
  };
}

export function getSaoPauloHourFromTs(tsMs: number): number {
  const fmt = new Intl.DateTimeFormat('en-GB', {
    timeZone: RECAP_TIMEZONE,
    hour: '2-digit',
    hourCycle: 'h23',
  });
  const parts = fmt.formatToParts(new Date(tsMs));
  const h = Number(parts.find((p) => p.type === 'hour')?.value ?? 0);
  return Number.isFinite(h) ? h % 24 : 0;
}

export function getPreviousMonthKey(monthKey: string): string {
  if (!isValidMonthKey(monthKey)) {
    throw new Error(`Mês inválido: ${monthKey}`);
  }
  const [yStr, mStr] = monthKey.split('-');
  let year = Number(yStr);
  let month = Number(mStr) - 1;
  if (month < 1) {
    month = 12;
    year -= 1;
  }
  return `${year}-${String(month).padStart(2, '0')}`;
}

export function getNextMonthKey(monthKey: string): string {
  if (!isValidMonthKey(monthKey)) {
    throw new Error(`Mês inválido: ${monthKey}`);
  }
  const [yStr, mStr] = monthKey.split('-');
  let year = Number(yStr);
  let month = Number(mStr) + 1;
  if (month > 12) {
    month = 1;
    year += 1;
  }
  return `${year}-${String(month).padStart(2, '0')}`;
}

export function compareMonthKeys(a: string, b: string): number {
  return a.localeCompare(b);
}

export interface MonthBoundsInfo {
  month: string;
  year: number;
  monthNumber: number;
  monthNamePt: string;
  monthNameCapPt: string;
  monthLabelPt: string;
  from: string;
  to: string;
  daysInMonth: number;
  prevMonth: string;
}

export function getMonthBoundsIso(monthKey: string): MonthBoundsInfo {
  if (!isValidMonthKey(monthKey)) {
    throw new Error(`Mês inválido: ${monthKey}`);
  }
  const [yStr, mStr] = monthKey.split('-');
  const year = Number(yStr);
  const monthNumber = Number(mStr);
  const daysInMonth = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  const monthNamePt = MONTH_NAMES_PT[monthNumber - 1] ?? 'mês';
  const monthNameCapPt = monthNamePt.charAt(0).toUpperCase() + monthNamePt.slice(1);
  return {
    month: monthKey,
    year,
    monthNumber,
    monthNamePt,
    monthNameCapPt,
    monthLabelPt: `${monthNameCapPt} de ${year}`,
    from: `${year}-${String(monthNumber).padStart(2, '0')}-01`,
    to: `${year}-${String(monthNumber).padStart(2, '0')}-${String(daysInMonth).padStart(2, '0')}`,
    daysInMonth,
    prevMonth: getPreviousMonthKey(monthKey),
  };
}

/**
 * Converts a YYYY-MM key to epoch ms bounds using America/Sao_Paulo (-03:00 standard; Brazil has no DST since 2019).
 */
export function getMonthTsBoundsSaoPaulo(monthKey: string): { fromTs: number; toTs: number } {
  const bounds = getMonthBoundsIso(monthKey);
  const fromTs = Date.parse(`${bounds.from}T00:00:00-03:00`);
  const toTs = Date.parse(`${bounds.to}T23:59:59.999-03:00`);
  return { fromTs, toTs };
}

/**
 * Returns the list of officially released months (strictly before the current month in America/Sao_Paulo).
 * Release rule: on the 1st of month M, month M-1 is officially released and remains available forever.
 */
export function getAvailableClosedMonths(params: {
  nowMs?: number;
  earliestMonth?: string | null;
  forceLaunchMonth?: string | null;
  maxMonths?: number;
}): {
  todaySaoPaulo: string;
  currentMonth: string;
  latestReleasedMonth: string;
  months: string[];
} {
  const sp = getSaoPauloTodayParts(params.nowMs);
  const currentMonth = sp.monthKey;
  const latestReleasedMonth = getPreviousMonthKey(currentMonth);
  const maxMonths = Math.max(1, params.maxMonths ?? 24);

  const monthsSet = new Set<string>();
  const earliest = isValidMonthKey(params.earliestMonth) ? params.earliestMonth : latestReleasedMonth;

  // Always include the latest released month so empty-month motivating recap is reachable
  monthsSet.add(latestReleasedMonth);

  // Walk backwards from latestReleasedMonth down to earliest (capped at maxMonths)
  let cursor = latestReleasedMonth;
  let count = 0;
  while (compareMonthKeys(cursor, earliest) >= 0 && count < maxMonths) {
    monthsSet.add(cursor);
    cursor = getPreviousMonthKey(cursor);
    count += 1;
  }

  // If admin force-launched a specific month (e.g., current month for testing), add it
  if (isValidMonthKey(params.forceLaunchMonth)) {
    monthsSet.add(params.forceLaunchMonth);
  }

  const months = Array.from(monthsSet).sort((a, b) => b.localeCompare(a));
  return {
    todaySaoPaulo: sp.todayIso,
    currentMonth,
    latestReleasedMonth,
    months,
  };
}

export function isMonthOfficiallyClosed(monthKey: string, nowMs: number = Date.now()): boolean {
  const sp = getSaoPauloTodayParts(nowMs);
  return compareMonthKeys(monthKey, sp.monthKey) < 0;
}

export function resolveRecapTone(params: {
  totalHours: number;
  daysStudied: number;
  daysInMonth: number;
  questionsTotal: number;
  examsCount: number;
  essaysCount: number;
}): RecapTone {
  const dayRatio = params.daysInMonth > 0 ? params.daysStudied / params.daysInMonth : 0;
  if (params.totalHours >= 45 || dayRatio >= 0.6 || params.questionsTotal >= 250 || (params.examsCount >= 2 && params.essaysCount >= 2)) {
    return 'strong';
  }
  if (params.totalHours >= 12 || params.daysStudied >= 8 || params.questionsTotal >= 60 || params.examsCount >= 1 || params.essaysCount >= 1) {
    return 'steady';
  }
  return 'gentle';
}

export function formatHoursCompactPt(seconds: number): string {
  const hours = Math.max(0, seconds) / 3600;
  if (hours >= 10) return `${Math.round(hours)}h`;
  return `${hours.toFixed(1).replace('.', ',')}h`;
}

export function formatHMRecap(seconds: number): string {
  const safe = Math.max(0, Math.round(seconds));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  if (h === 0) return `${m}min`;
  if (m === 0) return `${h}h`;
  return `${h}h ${String(m).padStart(2, '0')}min`;
}

function pickBySeed<T>(items: T[], seedStr: string): T {
  let hash = 0;
  for (let i = 0; i < seedStr.length; i++) {
    hash = (hash * 31 + seedStr.charCodeAt(i)) >>> 0;
  }
  return items[hash % items.length];
}

export function buildCoverCopy(params: {
  month: string;
  monthNamePt: string;
  tone: RecapTone;
  hasActivity: boolean;
  displayName: string;
}): { greeting: string; headline: string; subline: string } {
  const firstName = params.displayName.trim().split(/\s+/)[0] || 'estudante';
  if (!params.hasActivity) {
    return {
      greeting: `Olá, ${firstName}`,
      headline: 'Mês de pausa. Vamos recomeçar?',
      subline: `${params.monthNamePt.charAt(0).toUpperCase() + params.monthNamePt.slice(1)} foi silencioso por aqui — e tudo bem. Um novo ciclo começa com o primeiro bloco de estudo.`,
    };
  }
  if (params.tone === 'strong') {
    return {
      greeting: `Seu ${params.monthNamePt} chegou, ${firstName}`,
      headline: pickBySeed(
        [
          'Um mês de entrega consistente.',
          'Ritmo firme do começo ao fim.',
          'Você transformou esforço em dados.',
        ],
        `${params.month}:strong`
      ),
      subline: 'Toque para revisitar suas horas, conquistas e evoluções reais.',
    };
  }
  if (params.tone === 'steady') {
    return {
      greeting: `Seu ${params.monthNamePt} chegou, ${firstName}`,
      headline: pickBySeed(
        [
          'Passos reais valem mais que perfeição.',
          'Você manteve a construção viva.',
          'Cada sessão contou na sua jornada.',
        ],
        `${params.month}:steady`
      ),
      subline: 'Veja o que você avançou e onde vale acelerar no próximo mês.',
    };
  }
  return {
    greeting: `Seu ${params.monthNamePt} chegou, ${firstName}`,
    headline: pickBySeed(
      [
        'Mesmo nos meses difíceis, você apareceu.',
        'Retomar também faz parte do plano.',
        'Um passo por vez ainda é avanço.',
      ],
      `${params.month}:gentle`
    ),
    subline: 'Confira seu resumo com calma e defina uma meta leve para seguir em frente.',
  };
}

export function buildPeriodArchetypeLabel(periodId: 'madrugada' | 'manha' | 'tarde' | 'noite' | null): string | null {
  switch (periodId) {
    case 'madrugada':
      return 'Madrugada (0h–5h)';
    case 'manha':
      return 'Manhã (6h–11h)';
    case 'tarde':
      return 'Tarde (12h–17h)';
    case 'noite':
      return 'Noite (18h–23h)';
    default:
      return null;
  }
}

export function buildSuperlatives(payload: Pick<
  MonthlyRecapPayload,
  'month' | 'studyTime' | 'consistency' | 'subjects' | 'questions' | 'exams' | 'essays' | 'reviews' | 'reading' | 'errors'
>): RecapSuperlative[] {
  const list: RecapSuperlative[] = [];

  if (payload.studyTime.longestSessionSec >= 90 * 60) {
    list.push({
      id: 'maratonista',
      title: 'Maratonista',
      subtitle: payload.studyTime.longestSessionSubject
        ? `Sessão mais longa em ${payload.studyTime.longestSessionSubject}`
        : 'Maior bloco focado sem desistir',
      value: formatHMRecap(payload.studyTime.longestSessionSec),
      accentHex: '#F97316',
      iconKey: 'flame',
    });
  }

  if (payload.consistency.bestStreakInMonth >= 5) {
    list.push({
      id: 'metodico',
      title: 'Metódico',
      subtitle: 'Maior sequência de dias seguidos no mês',
      value: `${payload.consistency.bestStreakInMonth} dias`,
      accentHex: '#10B981',
      iconKey: 'calendar',
    });
  }

  if (payload.studyTime.topPeriodId === 'noite' || payload.studyTime.topPeriodId === 'madrugada') {
    list.push({
      id: 'coruja',
      title: payload.studyTime.topPeriodId === 'madrugada' ? 'Guardião da Madrugada' : 'Coruja do Foco',
      subtitle: payload.studyTime.topPeriodId === 'madrugada'
        ? 'Seu pico aconteceu entre 0h e 5h'
        : 'A maior parte das suas horas foi à noite',
      value: `${payload.studyTime.periodDistribution.find((p) => p.id === payload.studyTime.topPeriodId)?.pct ?? 0}%`,
      accentHex: '#8B5CF6',
      iconKey: 'moon',
    });
  } else if (payload.studyTime.topPeriodId === 'manha') {
    list.push({
      id: 'madrugador',
      title: 'Madrugador',
      subtitle: 'Você rende mais nas primeiras horas do dia',
      value: `${payload.studyTime.periodDistribution.find((p) => p.id === 'manha')?.pct ?? 0}%`,
      accentHex: '#F59E0B',
      iconKey: 'sun',
    });
  }

  const topSub = payload.subjects.topSubject;
  if (topSub && topSub.seconds >= 3 * 3600) {
    const low = topSub.name.toLowerCase();
    const title = low.includes('matem')
      ? 'Matemático do mês'
      : low.includes('físic') || low.includes('fisic')
        ? 'Mente da Física'
        : low.includes('quím') || low.includes('quim')
          ? 'Especialista em Química'
          : low.includes('biolog')
            ? 'Força da Biologia'
            : `Foco em ${topSub.name}`;
    list.push({
      id: 'top-subject',
      title,
      subtitle: `${topSub.pct}% do tempo estudado foi aqui`,
      value: formatHoursCompactPt(topSub.seconds),
      accentHex: topSub.color || '#3B82F6',
      iconKey: 'target',
    });
  }

  const totalRevs = payload.reviews.contentReviewsDone + payload.reviews.flashcardReviewsDone;
  if (totalRevs >= 15) {
    list.push({
      id: 'revisao',
      title: 'Referência da revisão',
      subtitle: 'Revisões de conteúdo e flashcards concluídos',
      value: `${totalRevs} revisões`,
      accentHex: '#06B6D4',
      iconKey: 'rotate',
    });
  }

  if (payload.questions.total >= 50 && payload.questions.accuracyPct >= 75) {
    list.push({
      id: 'precisao',
      title: 'Mão calibrada',
      subtitle: `Aproveitamento sólido em ${payload.questions.total} questões`,
      value: `${payload.questions.accuracyPct}%`,
      accentHex: '#22C55E',
      iconKey: 'check',
    });
  }

  if (payload.essays.bestScore !== null && payload.essays.bestScore >= 840) {
    list.push({
      id: 'redator',
      title: 'Caneta afiada',
      subtitle: 'Sua melhor nota de redação no mês',
      value: `${payload.essays.bestScore} pts`,
      accentHex: '#EC4899',
      iconKey: 'pen',
    });
  }

  if (payload.reading.pagesRead >= 80 || payload.reading.repertoiresAdded >= 3) {
    list.push({
      id: 'leitor',
      title: 'Repertório vivo',
      subtitle: payload.reading.pagesRead >= 80 ? 'Páginas lidas no período' : 'Novos repertórios catalogados',
      value: payload.reading.pagesRead >= 80 ? `${payload.reading.pagesRead} págs` : `${payload.reading.repertoiresAdded} rep.`,
      accentHex: '#0EA5E9',
      iconKey: 'book',
    });
  }

  if (payload.errors.resolved >= 5) {
    list.push({
      id: 'resolvedor',
      title: 'Caçador de lacunas',
      subtitle: 'Erros revisados e resolvidos no caderno',
      value: `${payload.errors.resolved} resolvidos`,
      accentHex: '#EAB308',
      iconKey: 'shield',
    });
  }

  return list.slice(0, 4);
}

export function selectRecapPersonality(payload: Pick<
  MonthlyRecapPayload,
  'hasActivity' | 'studyTime' | 'consistency' | 'subjects' | 'questions' | 'exams' | 'essays' | 'reviews' | 'reading'
>): RecapPersonality {
  if (!payload.hasActivity) {
    return {
      id: 'pausa',
      title: 'O Recomeço',
      subtitle: 'Energia guardada para o próximo ciclo',
      description: 'Todo plano sério tem pausas. Um único bloco de 30 minutos já coloca o ritmo em movimento de novo.',
      accentHex: '#64748B',
    };
  }

  const totalHours = payload.studyTime.totalSec / 3600;
  const totalRevs = payload.reviews.contentReviewsDone + payload.reviews.flashcardReviewsDone;
  const dayRatio = payload.consistency.daysInMonth > 0
    ? payload.consistency.daysStudied / payload.consistency.daysInMonth
    : 0;

  if (totalHours >= 65 && payload.studyTime.longestSessionSec >= 2 * 3600) {
    return {
      id: 'maratonista',
      title: 'O Maratonista',
      subtitle: 'Volume alto e fôlego de longo prazo',
      description: 'Você sustentou sessões extensas e construiu uma base densa de horas líquidas ao longo de todo o mês.',
      accentHex: '#F97316',
    };
  }

  if (dayRatio >= 0.65 && payload.consistency.bestStreakInMonth >= 7) {
    return {
      id: 'consistente',
      title: 'O Consistente',
      subtitle: 'Disciplina diária acima da pressa',
      description: 'Sua maior força foi aparecer quase todos os dias. Constância transforma minutos em domínio duradouro.',
      accentHex: '#10B981',
    };
  }

  if (totalRevs >= 30 || (payload.reviews.recallRatePct !== null && payload.reviews.recallRatePct >= 82 && totalRevs >= 12)) {
    return {
      id: 'estrategista',
      title: 'O Estrategista da Memória',
      subtitle: 'Estudo orientado por revisão ativa',
      description: 'Você não apenas viu o conteúdo: voltou no momento certo para fixar o que realmente cai na prova.',
      accentHex: '#06B6D4',
    };
  }

  if (payload.questions.total >= 150 || payload.exams.count >= 2) {
    return {
      id: 'praticante',
      title: 'O Resolvedor',
      subtitle: 'Aprendizado testado em campo',
      description: 'Você priorizou prática real, questões e simulados — o caminho mais direto para calibrar ritmo de prova.',
      accentHex: '#8B5CF6',
    };
  }

  if (payload.essays.count >= 3 || payload.reading.pagesRead >= 120) {
    return {
      id: 'argumentador',
      title: 'O Argumentador',
      subtitle: 'Repertório e escrita em destaque',
      description: 'Leitura e escrita puxaram o seu mês, fortalecendo clareza, vocabulário e repertório sociocultural.',
      accentHex: '#EC4899',
    };
  }

  if (payload.subjects.totalActiveSubjects >= 6) {
    return {
      id: 'equilibrista',
      title: 'O Equilibrista',
      subtitle: 'Visão ampla entre frentes e áreas',
      description: 'Você distribuiu bem a atenção entre várias matérias, evitando deixar pontos cegos no edital.',
      accentHex: '#3B82F6',
    };
  }

  return {
    id: 'resiliente',
    title: 'O Resiliente',
    subtitle: 'Progresso contínuo no seu próprio ritmo',
    description: 'Cada sessão registrada manteve sua preparação ativa. Com pequenos ajustes de constância, o salto vem.',
    accentHex: '#F59E0B',
  };
}

export function buildNextMonthGoal(payload: Pick<
  MonthlyRecapPayload,
  'hasActivity' | 'month' | 'studyTime' | 'questions' | 'subjects' | 'errors'
>): RecapNextMonthGoal {
  const nextBounds = getMonthBoundsIso(getNextMonthKey(payload.month));
  const currentHours = payload.studyTime.totalSec / 3600;
  const focusSubject = payload.subjects.forgottenSubject?.name
    ?? (payload.subjects.ranking.length > 1
      ? payload.subjects.ranking[payload.subjects.ranking.length - 1]?.name
      : payload.subjects.topSubject?.name ?? null);
  const focusArea = payload.subjects.ranking.length > 1
    ? payload.subjects.ranking[payload.subjects.ranking.length - 1]?.area ?? null
    : payload.subjects.topSubject?.area ?? null;

  const playbook = getDisciplinePlaybook(focusArea ?? undefined);
  const actionTip =
    playbook.activeReviewIdeas?.[0] ||
    playbook.howToCorrect ||
    'Separe blocos curtos com revisão ativa de questões logo após a teoria.';

  if (!payload.hasActivity) {
    return {
      headline: `Recomeço leve em ${nextBounds.monthNamePt}`,
      targetHours: 12,
      targetQuestions: 60,
      focusSubjectName: focusSubject,
      focusArea,
      actionTip,
      reason: 'Meta inicial gentil para retomar o hábito com 3h por semana e 15 questões semanais.',
    };
  }

  const targetHours = Math.max(8, Math.round(currentHours <= 10 ? currentHours + 6 : currentHours * 1.15));
  const baseQ = payload.questions.total > 0 ? Math.round(payload.questions.total * 1.15) : 80;
  const targetQuestions = Math.max(60, Math.round(baseQ / 10) * 10);

  return {
    headline: `Meta sugerida para ${nextBounds.monthNamePt}`,
    targetHours,
    targetQuestions,
    focusSubjectName: focusSubject,
    focusArea,
    actionTip,
    reason: payload.subjects.forgottenSubject
      ? `${payload.subjects.forgottenSubject.name} ficou mais tempo sem contato e merece retomada gradual.`
      : `Avanço sustentável de ~15% sobre suas ${Math.round(currentHours)}h e ${payload.questions.total} questões recentes.`,
  };
}

export function computeAvailableSlideIds(payload: MonthlyRecapPayload): string[] {
  if (!payload.hasActivity) {
    return ['cover', 'next-goal', 'summary'];
  }
  const ids: string[] = ['cover'];
  if (payload.studyTime.totalSec > 0) ids.push('study-time');
  if (payload.consistency.daysStudied > 0) ids.push('consistency');
  if (payload.subjects.ranking.length > 0) ids.push('subjects');
  if (payload.questions.total > 0) ids.push('questions');
  if (payload.exams.count > 0) ids.push('exams');
  if (payload.essays.count > 0) ids.push('essays');
  if (payload.reviews.contentReviewsDone > 0 || payload.reviews.flashcardReviewsDone > 0) ids.push('reviews');
  if (payload.errors.registered > 0 || payload.errors.resolved > 0) ids.push('errors');
  if (payload.reading.pagesRead > 0 || payload.reading.repertoiresAdded > 0 || payload.reading.booksFinished > 0 || payload.reading.highlightsAdded > 0) {
    ids.push('reading');
  }
  if (
    payload.gamification.milestonesUnlocked.length > 0 ||
    payload.gamification.monthXpEstimated > 0 ||
    payload.gamification.rankingPosition !== null
  ) {
    ids.push('gamification');
  }
  if (payload.planning.tasksTotal > 0 || payload.planning.scheduleEntriesTotal > 0 || payload.planning.goalsCompleted > 0) {
    ids.push('planning');
  }
  if (payload.superlatives.length > 0) ids.push('superlatives');
  ids.push('personality');
  ids.push('next-goal');
  ids.push('summary');
  return ids;
}
