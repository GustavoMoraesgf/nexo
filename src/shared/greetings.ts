import { COMPETENCIES, addDaysISO, computeStudyDay, parseDateISO } from './rules.ts';
import type {
  DashboardGreetingContext,
  DDay,
  GamificationSummary,
  MilestoneSummaryPayload,
  StudyStreakSummary,
} from './types.ts';

export type PeriodoDia = 'madrugada' | 'manha' | 'tarde' | 'fimTarde' | 'noite';

export type DiaSemanaKey =
  | 'domingo'
  | 'segunda'
  | 'terca'
  | 'quarta'
  | 'quinta'
  | 'sexta'
  | 'sabado';

export type CategoriaCritica =
  | 'ddayHoje'
  | 'ddayAmanha'
  | 'marcoNovo'
  | 'anoNovo'
  | 'dataEspecial'
  | 'sumido';

export type CategoriaPonderada =
  | 'horario'
  | 'diaSemana'
  | 'streakRisco'
  | 'streak'
  | 'streakTier'
  | 'proxTier'
  | 'recordeStreak'
  | 'nivelInfo'
  | 'nivelProximo'
  | 'missoesDia'
  | 'missoesCompletas'
  | 'missaoSemanal'
  | 'conquistaPerto'
  | 'conquistasTotal'
  | 'marcoProximo'
  | 'marcoEstimativa'
  | 'xpHoje'
  | 'xpSemana'
  | 'horasSemana'
  | 'metaSemanalBatida'
  | 'hojeEstudo'
  | 'tarefasHoje'
  | 'tarefasFeitas'
  | 'errosHoje'
  | 'repertoriosHoje'
  | 'redacaoFraca'
  | 'redacaoForte'
  | 'redacaoMedia'
  | 'simulados'
  | 'leitura'
  | 'leituraStreak'
  | 'horarioPico'
  | 'ddayProximo';

export type CategoriaSaudacao = CategoriaCritica | CategoriaPonderada;

export type FraseChave =
  | CategoriaCritica
  | Exclude<CategoriaPonderada, 'horario' | 'diaSemana'>
  | PeriodoDia
  | DiaSemanaKey;

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface GreetingInputContext {
  userId?: number | string | null;
  studentName?: string | null;
  todayIso?: string | null;
  ddays?: DDay[] | null;
  milestoneSummary?: MilestoneSummaryPayload | null;
  gamification?: GamificationSummary | null;
  studyStreak?: StudyStreakSummary | null;
  greetingContext?: DashboardGreetingContext | null;
  todayTasks?: Array<{ done?: number; occurrence_done?: boolean }> | null;
  kpis?: {
    week_sec?: number;
    weekly_goal_hours?: number;
    tasks_done?: number;
    tasks_total?: number;
  } | null;
  errorStats?: {
    total?: number;
    dueToday?: number;
  } | null;
  repertoireSummary?: {
    total?: number;
    dueToday?: number;
  } | null;
  readingSummary?: {
    pagesToday?: number;
    streak?: number;
    activeBooks?: Array<{
      title: string;
      current_page: number;
      total_pages: number;
    }>;
  } | null;
  consistencyStats?: {
    currentStreak?: number;
    bestStreak?: number;
  } | null;
  directValues?: Partial<Record<string, string | number | null | undefined>>;
}

export const MIN_INTERVAL_MIN = 30;

const MS_POR_DIA = 86_400_000;
const NOMES_GENERICOS = new Set(['estudante enem']);

const KEY_LAST = 'eh_greeting_last';
const KEY_LAST_VISIT = 'eh_greeting_lastVisit';
const KEY_LAST_CATEGORY = 'eh_greeting_lastCategory';
const KEY_SEEN_MILESTONES = 'eh_greeting_seenMilestones';
const PREFIX_SEEN_NEW_YEAR = 'eh_greeting_seenNewYear_';
const PREFIX_QUEUE = 'eh_greeting_queue_';
const PREFIX_KNOWN = 'eh_greeting_known_';
const PREFIX_RECENT = 'eh_greeting_recent_';

const DIAS_SEMANA: readonly DiaSemanaKey[] = [
  'domingo',
  'segunda',
  'terca',
  'quarta',
  'quinta',
  'sexta',
  'sabado',
];

export const PROBABILIDADE_SAUDACAO_HORARIO = 0.85;
const GREETING_CACHE_VERSION = 3;

export const PESOS_CATEGORIAS: Record<CategoriaPonderada, number> = {
  horario: 85,
  diaSemana: 14,
  streakRisco: 7,
  streak: 8,
  streakTier: 5,
  proxTier: 5,
  recordeStreak: 7,
  nivelInfo: 6,
  nivelProximo: 8,
  missoesDia: 6,
  missoesCompletas: 6,
  missaoSemanal: 7,
  conquistaPerto: 7,
  conquistasTotal: 4,
  marcoProximo: 6,
  marcoEstimativa: 4,
  xpHoje: 5,
  xpSemana: 4,
  horasSemana: 7,
  metaSemanalBatida: 8,
  hojeEstudo: 5,
  tarefasHoje: 7,
  tarefasFeitas: 5,
  errosHoje: 7,
  repertoriosHoje: 5,
  redacaoFraca: 4,
  redacaoForte: 4,
  redacaoMedia: 4,
  simulados: 5,
  leitura: 5,
  leituraStreak: 4,
  horarioPico: 3,
  ddayProximo: 12,
};

export const FRASES: Record<FraseChave, readonly string[]> = {
  // Faixas de horário (curtas, diretas e com o nome em destaque)
  madrugada: [
    'Oi, {nome}',
    'Boa madrugada, {nome}',
    'Ainda acordado, {nome}?',
    'Olá, {nome}. Já é tarde',
    'Oi, {nome}. Tudo bem?',
    'Madrugando hoje, {nome}?',
    '{nome}, revisão rápida e descanso',
    'Oi, {nome}. Vai com calma',
    'Boa madrugada, {nome}. Foco curto?',
    'Bem-vindo, {nome}',
    '{nome}, já passou da meia-noite',
    'Olá, {nome}. Bom te ver',
    'Oi, {nome}. Hora de descansar logo',
    'Silêncio bom para focar, {nome}',
    '{nome}, uma matéria e cama',
    'Oi, {nome}. Tudo certo?',
    'Madrugada de foco, {nome}',
    'Olá, {nome}. Beba água',
    '{nome}, faça pausas curtas',
    'Oi, {nome}. O que falta revisar?',
    'Boa madrugada, {nome}. Vamos lá',
    'Olá, {nome}. Revisão leve?',
    '{nome}, descanse bem depois',
  ],
  manha: [
    'Oi, {nome}',
    'Bom dia, {nome}',
    'Oi, {nome}. Bom dia',
    'Olá, {nome}. Bom dia',
    'Oi, {nome}. Tudo bem?',
    'Bom dia, {nome}. Bora começar?',
    '{nome}, pronto para começar?',
    'Bem-vindo, {nome}',
    'Oi, {nome}. O que estudamos hoje?',
    'Bom dia, {nome}. Tudo certo?',
    'Olá, {nome}. Bom te ver',
    'Bom dia, {nome}. Já tomou café?',
    '{nome}, começar cedo faz diferença',
    'Oi, {nome}. Dia novo, foco novo',
    'Bom dia, {nome}. Qual a prioridade?',
    'Olá, {nome}. Vamos organizar o dia?',
    'Bom dia, {nome}. Um passo de cada vez',
    'Oi, {nome}. Manhã boa para render',
    'Bom dia, {nome}. Bora focar',
    'Olá, {nome}. Retomando de ontem?',
    'Oi, {nome}. Hora do primeiro bloco',
    'Bom dia, {nome}. Vamos com constância',
    'Oi, {nome}. Metas em dia?',
    'Bom dia, {nome}. Qual matéria primeiro?',
    'Olá, {nome}. Bom começo de dia',
    'Oi, {nome}. Beba água e comece',
    'Bom dia, {nome}. Bons estudos',
  ],
  tarde: [
    'Oi, {nome}',
    'Boa tarde, {nome}',
    'Oi, {nome}. Boa tarde',
    'Olá, {nome}. Boa tarde',
    'Oi, {nome}. Tudo bem?',
    'Boa tarde, {nome}. Vamos continuar?',
    '{nome}, pronto para mais um bloco?',
    'Oi, {nome}. Como estão os estudos?',
    'Boa tarde, {nome}. Tudo certo?',
    'Bem-vindo de volta, {nome}',
    'Boa tarde, {nome}. Já almoçou?',
    'Oi, {nome}. Como está o foco?',
    'Olá, {nome}. Que tal fazer questões?',
    'Boa tarde, {nome}. Um bloco de cada vez',
    'Oi, {nome}. Vamos revisar os erros?',
    'Boa tarde, {nome}. Hora de render',
    'Olá, {nome}. Continue no seu ritmo',
    'Oi, {nome}. Qual o próximo bloco?',
    'Boa tarde, {nome}. Sem pressa, sem parar',
    'Olá, {nome}. Bom te ver',
    'Oi, {nome}. Vamos manter a constância',
    'Boa tarde, {nome}. Já bebeu água?',
    'Oi, {nome}. O que falta hoje?',
    'Boa tarde, {nome}. Bons estudos',
  ],
  fimTarde: [
    'Oi, {nome}',
    'Bom fim de tarde, {nome}',
    'Oi, {nome}. Como foi o dia?',
    'Olá, {nome}. Boa tarde',
    'Oi, {nome}. Tudo bem?',
    'Boa tarde, {nome}. Falta pouco hoje',
    'Olá, {nome}. Dá tempo de revisar',
    'Bom fim de tarde, {nome}. Bora fechar?',
    'Bem-vindo de volta, {nome}',
    'Oi, {nome}. Bateu a meta hoje?',
    '{nome}, último bloco do dia?',
    'Olá, {nome}. O que ficou pendente?',
    'Bom fim de tarde, {nome}. Vamos lá',
    'Oi, {nome}. Hora de revisar hoje',
    'Boa tarde, {nome}. Bom te ver',
    'Oi, {nome}. Já planejou amanhã?',
    'Bom fim de tarde, {nome}. Bons estudos',
  ],
  noite: [
    'Oi, {nome}',
    'Boa noite, {nome}',
    'Oi, {nome}. Boa noite',
    'Olá, {nome}. Boa noite',
    'Oi, {nome}. Tudo bem?',
    'Boa noite, {nome}. Como foi o dia?',
    'Olá, {nome}. Vamos revisar hoje?',
    'Oi, {nome}. O que falta hoje?',
    'Boa noite, {nome}. Tudo certo?',
    'Bem-vindo de volta, {nome}',
    'Boa noite, {nome}. Já jantou?',
    'Oi, {nome}. Revisão leve antes de dormir',
    'Boa noite, {nome}. Metas em dia?',
    'Olá, {nome}. Vamos planejar amanhã?',
    'Oi, {nome}. Noite boa para focar',
    'Boa noite, {nome}. Hoje rendeu?',
    'Olá, {nome}. Bom te ver',
    'Oi, {nome}. Sessão curta agora?',
    'Boa noite, {nome}. Descanse bem depois',
    'Oi, {nome}. Última revisão do dia?',
    'Boa noite, {nome}. Qual matéria fecha hoje?',
    'Olá, {nome}. Bons estudos',
  ],

  // Passo A — Críticas
  ddayHoje: [
    'Hoje é {evento}, {nome}. Boa sorte',
    '{nome}, hoje é {evento}. Confie em você',
  ],
  ddayAmanha: [
    '{evento} é amanhã, {nome}. Durma bem',
    'Falta 1 dia para "{evento}", {nome}',
  ],
  marcoNovo: [
    'Marco desbloqueado: "{marcoNovo}", {nome}',
    '{nome}, você desbloqueou "{marcoNovo}"',
  ],
  anoNovo: [
    'Feliz Ano Novo, {nome}! Novo ciclo, grandes conquistas',
    'Feliz Ano Novo, {nome}! Que seja um ano incrível',
    'Feliz Ano Novo, {nome}! Vamos com tudo neste ano',
  ],
  dataEspecial: [
    'Bom feriado, {nome}! Aproveite o dia',
    'Hoje é dia especial, {nome}. Aproveite com equilíbrio',
  ],
  streakRisco: [
    'Sequência de {streak} em risco, {nome}. Faltam {minFalta}',
    '{nome}, faltam {minFalta} para manter {streak}',
  ],
  sumido: [
    'Bom te ver de volta, {nome}',
    'Oi, {nome}. Vamos retomar o ritmo?',
    '{nome}, que tal uma revisão leve?',
  ],

  // Dias da semana
  segunda: [
    'Segunda-feira, {nome}. Boa semana',
    '{nome}, semana nova, foco novo',
  ],
  terca: [
    'Terça-feira, {nome}. Mantenha o ritmo',
    'Oi, {nome}. Seguimos firmes na terça',
  ],
  quarta: [
    'Quarta-feira, {nome}. Metade da semana',
    'Oi, {nome}. Como vai a semana?',
  ],
  quinta: [
    'Quinta-feira, {nome}. Reta final da semana',
    'Oi, {nome}. Quase sexta',
  ],
  sexta: [
    'Sexta-feira, {nome}. Revisão da semana?',
    'Sexta, {nome}. Feche as pendências',
  ],
  sabado: [
    'Sábado de foco, {nome}',
    'Oi, {nome}. Um sábado de estudos?',
  ],
  domingo: [
    'Domingo, {nome}. Organize a semana',
    'Oi, {nome}. Revisão leve hoje?',
  ],

  // Categorias personalizadas
  streak: [
    '{streak} seguidos, {nome}',
    '{nome}, {streak} de constância',
    'Sequência de {streak}, {nome}',
  ],
  ddayProximo: [
    'Faltam {diasEvento} para "{evento}", {nome}',
    '{nome}, "{evento}" em {diasEvento}',
  ],
  nivelInfo: [
    'Nível {nivel}, {nome}. {rank}',
    '{nome}, você está no nível {nivel}',
  ],
  nivelProximo: [
    'Faltam {xpFalta} para o nível {proxNivel}, {nome}',
    '{nome}, nível {nivel}: {pct} completo',
  ],
  streakTier: [
    'Sequência de {streak}, {nome}. Bônus {mult}',
    '{nome}, estágio "{tier}" ({mult})',
  ],
  proxTier: [
    'Faltam {diasTier} para "{proxTier}", {nome}',
    '{nome}, "{proxTier}" em {diasTier}',
  ],
  recordeStreak: [
    'Recorde de sequência, {nome}: {streak}',
    '{nome}, sua maior sequência: {streak}',
  ],
  missoesDia: [
    '{missoesFeitas} de {missoesTotal} missões feitas, {nome}',
    '{nome}, missão pendente: "{missao}"',
  ],
  missoesCompletas: [
    'Missões de hoje feitas, {nome}',
    '{nome}, todas as missões concluídas',
  ],
  missaoSemanal: [
    '{nome}, "{missao}": {atual} de {meta} {unidade}',
    'Missão "{missao}": {atual}/{meta} {unidade}, {nome}',
  ],
  conquistaPerto: [
    '"{conquista}" em {conqPct}, {nome}',
    '{nome}, quase lá em "{conquista}"',
  ],
  conquistasTotal: [
    '{conqFeitas} de {conqTotal} conquistas, {nome}',
    '{nome}, {conqFeitas} conquistas desbloqueadas',
  ],
  marcoProximo: [
    'Faltam {horasMarco} para "{marco}", {nome}',
    '{nome}, próximo marco: "{marco}"',
  ],
  marcoEstimativa: [
    '{nome}, "{marco}" chega em {diasMarco}',
    'No ritmo atual, "{marco}" em {diasMarco}, {nome}',
  ],
  xpHoje: [
    'Hoje você somou {xp}, {nome}',
    '{nome}, {xp} ganhos hoje',
  ],
  xpSemana: [
    '{xpSemana} acumulados na semana, {nome}',
    '{nome}, semana em {xpSemana}',
  ],
  horasSemana: [
    '{horasSemana} de {metaSemana} na semana, {nome}',
    '{nome}, faltam {faltaSemana} para a meta',
  ],
  metaSemanalBatida: [
    'Meta semanal batida, {nome}: {horasSemana}',
    '{nome}, meta da semana superada',
  ],
  hojeEstudo: [
    'Hoje: {min} de estudo, {nome}',
    '{nome}, {min} estudados hoje',
  ],
  tarefasHoje: [
    'Você tem {tarefas} para hoje, {nome}',
    '{nome}, {tarefas} pendentes hoje',
  ],
  tarefasFeitas: [
    'Tarefas de hoje concluídas, {nome}',
    '{nome}, planejamento de hoje em dia',
  ],
  errosHoje: [
    '{erros} para revisar hoje, {nome}',
    '{nome}, {erros} esperando revisão',
  ],
  repertoriosHoje: [
    '{repertorios} para revisar, {nome}',
    '{nome}, revisão de {repertorios} hoje',
  ],
  redacaoFraca: [
    'Foque na {comp} na redação, {nome}',
    '{nome}, {comp} tem espaço para crescer',
  ],
  redacaoForte: [
    'Seu ponto forte na redação é {comp}, {nome}',
    '{nome}, você manda bem na {comp}',
  ],
  redacaoMedia: [
    'Média nas redações: {mediaRedacao}, {nome}',
    '{nome}, sua média é {mediaRedacao}',
  ],
  simulados: [
    'Média nos simulados: {mediaSimulados}, {nome}',
    '{nome}, último simulado: {acertos}/{totalQuestoes}',
  ],
  leitura: [
    'Página {pagina} de "{livro}", {nome}',
    '{nome}, continue "{livro}" (pág. {pagina})',
  ],
  leituraStreak: [
    'Leitura há {streakLeitura} seguidos, {nome}',
    '{nome}, {streakLeitura} lendo todo dia',
  ],
  horarioPico: [
    'Seu pico de foco é às {horaPico}, {nome}',
    '{nome}, você rende melhor às {horaPico}',
  ],
};

function normalizarDataLocal(valor: Date | string | number): Date | null {
  if (valor instanceof Date) {
    if (Number.isNaN(valor.getTime())) return null;
    const d = new Date(valor.getTime());
    d.setHours(0, 0, 0, 0);
    return d;
  }

  if (typeof valor === 'string') {
    const trimmed = valor.trim();
    if (!trimmed) return null;
    const isoSomenteData = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
    if (isoSomenteData) {
      const ano = Number(isoSomenteData[1]);
      const mes = Number(isoSomenteData[2]) - 1;
      const dia = Number(isoSomenteData[3]);
      const d = new Date(ano, mes, dia, 0, 0, 0, 0);
      return Number.isNaN(d.getTime()) ? null : d;
    }
    const parsed = new Date(trimmed);
    if (Number.isNaN(parsed.getTime())) return null;
    parsed.setHours(0, 0, 0, 0);
    return parsed;
  }

  if (typeof valor === 'number' && Number.isFinite(valor)) {
    const d = new Date(valor);
    if (Number.isNaN(d.getTime())) return null;
    d.setHours(0, 0, 0, 0);
    return d;
  }

  return null;
}

export function periodo(hora: number): PeriodoDia {
  const h = Number.isFinite(hora) ? ((Math.floor(hora) % 24) + 24) % 24 : 12;
  if (h >= 0 && h <= 4) return 'madrugada';
  if (h >= 5 && h <= 11) return 'manha';
  if (h >= 12 && h <= 16) return 'tarde';
  if (h >= 17 && h <= 18) return 'fimTarde';
  return 'noite';
}

export function embaralhar<T>(lista: readonly T[], random: () => number = Math.random): T[] {
  const copia = [...lista];
  for (let i = copia.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    const tmp = copia[i];
    copia[i] = copia[j];
    copia[j] = tmp;
  }
  return copia;
}

export function diasEntre(dataA: Date | string | number, dataB: Date | string | number): number {
  const a = normalizarDataLocal(dataA);
  const b = normalizarDataLocal(dataB);
  if (!a || !b) return Number.NaN;
  return Math.round((b.getTime() - a.getTime()) / MS_POR_DIA);
}

export function plural(n: number, singular: string, pluralForm: string): string {
  return Math.abs(n) === 1 ? singular : pluralForm;
}

function obterStoragePadrao(storage?: StorageLike | null): StorageLike | null {
  if (storage !== undefined) return storage;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

function safeGet(storage: StorageLike | null, key: string): string | null {
  if (!storage) return null;
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
}

function safeSet(storage: StorageLike | null, key: string, value: string): void {
  if (!storage) return;
  try {
    storage.setItem(key, value);
  } catch {
    // ignore quota / privacy mode errors
  }
}

export function normalizarNomeUsuario(nome: string | null | undefined): string {
  if (typeof nome !== 'string') return '';
  const limpo = nome.trim();
  if (!limpo) return '';
  if (NOMES_GENERICOS.has(limpo.toLowerCase())) return '';
  return limpo;
}

function aplicarNome(template: string, nome: string): string {
  if (nome) {
    return template.replace(/\{nome\}/g, nome);
  }

  let resultado = template
    .replace(/,\s*\{nome\}(?=\s*[.?!,:;—–-]|\s|$)/g, '')
    .replace(/\{nome\},\s*/g, '')
    .replace(/\s*\{nome\}/g, '')
    .replace(/\s+([.?!,:;])/g, '$1')
    .replace(/:\s*([.?!]|$)/g, '$1')
    .replace(/\s{2,}/g, ' ')
    .trim();

  if (resultado.length > 0 && /^[a-záéíóúâêôãõç]/i.test(resultado)) {
    resultado = resultado.charAt(0).toUpperCase() + resultado.slice(1);
  }
  return resultado;
}

function resolverTodayIso(ctx: GreetingInputContext, agora: Date): string {
  if (ctx.todayIso && /^\d{4}-\d{2}-\d{2}$/.test(ctx.todayIso.trim())) {
    return ctx.todayIso.trim();
  }
  return computeStudyDay(agora.getTime(), 5);
}

function diaSemanaParaIso(todayIso: string, agora: Date): DiaSemanaKey {
  const parsed = parseDateISO(todayIso);
  const idx = Number.isNaN(parsed.getTime()) ? agora.getDay() : parsed.getDay();
  return DIAS_SEMANA[idx] ?? 'segunda';
}

function obterPinnedDdaysValidos(ctx: GreetingInputContext, todayIso: string) {
  const list = Array.isArray(ctx.ddays) ? ctx.ddays : [];
  return list
    .filter((d) => d && Number(d.pinned) === 1 && !d.archived && !d.deleted_at && Boolean(d.date))
    .map((d) => ({
      dday: d,
      dias: diasEntre(todayIso, d.date),
    }))
    .filter((x) => Number.isFinite(x.dias) && x.dias >= 0)
    .sort((a, b) => a.dias - b.dias);
}

function obterNovoMarcoNaoVisto(
  ctx: GreetingInputContext,
  storage: StorageLike | null
): { id: string; title: string } | null {
  const ms = ctx.milestoneSummary;
  if (!ms || !Array.isArray(ms.newlyUnlockedIds) || ms.newlyUnlockedIds.length === 0) return null;

  let seen: string[] = [];
  const raw = safeGet(storage, KEY_SEEN_MILESTONES);
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) seen = parsed.filter((v): v is string => typeof v === 'string');
    } catch {
      seen = [];
    }
  }
  const seenSet = new Set(seen);
  const nextId = ms.newlyUnlockedIds.find((id) => !seenSet.has(id));
  if (!nextId) return null;

  const def = ms.milestones?.find((m) => m.id === nextId);
  return {
    id: nextId,
    title: def?.title ?? def?.badgeName ?? nextId,
  };
}

function marcarMarcoVisto(id: string, storage: StorageLike | null): void {
  let seen: string[] = [];
  const raw = safeGet(storage, KEY_SEEN_MILESTONES);
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) seen = parsed.filter((v): v is string => typeof v === 'string');
    } catch {
      seen = [];
    }
  }
  if (!seen.includes(id)) {
    seen.push(id);
    safeSet(storage, KEY_SEEN_MILESTONES, JSON.stringify(seen));
  }
}

export interface EventoCalendarioBrasileiro {
  id: string;
  label: string;
  frases: readonly string[];
  oncePerUser?: boolean;
}

/** Calcula a data da Páscoa gregoriana (algoritmo de Meeus/Jones/Butcher). */
function calcularPascoa(ano: number): Date {
  const a = ano % 19;
  const b = Math.floor(ano / 100);
  const c = ano % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mes = Math.floor((h + l - 7 * m + 114) / 31);
  const dia = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(ano, mes - 1, dia, 0, 0, 0, 0);
}

function isoMesDia(d: Date): string {
  return `${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function nEsimoDomingoDoMes(ano: number, mesIndex0: number, ordem: number): number {
  const primeiroDia = new Date(ano, mesIndex0, 1).getDay();
  const primeiroDomingo = 1 + ((7 - primeiroDia) % 7);
  return primeiroDomingo + (ordem - 1) * 7;
}

function chaveAnoNovoVisto(ano: number, userId?: number | string | null): string {
  const escopo = userId !== null && userId !== undefined && String(userId).trim() !== '' ? String(userId) : 'anon';
  return `${PREFIX_SEEN_NEW_YEAR}${ano}_${escopo}`;
}

export function obterEventoCalendarioBrasileiro(
  todayIso: string,
  storage: StorageLike | null,
  userId?: number | string | null
): EventoCalendarioBrasileiro | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(todayIso.trim());
  if (!match) return null;
  const ano = Number(match[1]);
  const mes = Number(match[2]);
  const dia = Number(match[3]);
  const mmdd = `${match[2]}-${match[3]}`;

  // Ano Novo (1º a 15 de janeiro): exibe uma única vez por usuário (mesmo se entrar só dia 8 ou 13).
  if (mes === 1 && dia >= 1 && dia <= 15) {
    const key = chaveAnoNovoVisto(ano, userId);
    if (!safeGet(storage, key)) {
      return {
        id: `ano_novo_${ano}`,
        label: `Ano Novo ${ano}`,
        oncePerUser: true,
        frases: [
          `Feliz Ano Novo, {nome}! Que ${ano} seja o seu ano`,
          `Feliz ${ano}, {nome}! Novo ciclo, foco renovado`,
          `Feliz Ano Novo, {nome}! Grandes conquistas vêm aí`,
        ],
      };
    }
  }

  // Datas do ENEM e SiSU
  if (mmdd === '01-18') {
    return {
      id: 'enem_notas',
      label: 'Notas do ENEM',
      frases: [
        'As notas do ENEM saem hoje, {nome}. Respire fundo',
        'Chegou o dia! Notas do ENEM liberadas hoje, {nome}',
        'Hoje saem as notas do ENEM, {nome}. Confie no seu caminho',
      ],
    };
  }
  if (mmdd === '01-19') {
    return {
      id: 'sisu_parciais',
      label: 'SiSU',
      frases: [
        'Primeiras parciais e inscrições do SiSU hoje, {nome}',
        'Dia de SiSU, {nome}! Acompanhe as primeiras parciais',
        'Inscrições do SiSU abertas hoje, {nome}. Boa estratégia',
      ],
    };
  }

  // Feriados móveis baseados na Páscoa
  const pascoa = calcularPascoa(ano);
  const carnavalDom = new Date(pascoa.getTime() - 49 * MS_POR_DIA);
  const carnavalSeg = new Date(pascoa.getTime() - 48 * MS_POR_DIA);
  const carnavalTer = new Date(pascoa.getTime() - 47 * MS_POR_DIA);
  const sextaSanta = new Date(pascoa.getTime() - 2 * MS_POR_DIA);
  const corpusChristi = new Date(pascoa.getTime() + 60 * MS_POR_DIA);

  if (mmdd === isoMesDia(carnavalDom) || mmdd === isoMesDia(carnavalSeg) || mmdd === isoMesDia(carnavalTer)) {
    return {
      id: 'carnaval',
      label: 'Carnaval',
      frases: [
        'Bom Carnaval, {nome}! Descanse e aproveite com equilíbrio',
        'Clima de Carnaval, {nome}. Recarregue as energias',
      ],
    };
  }
  if (mmdd === isoMesDia(sextaSanta)) {
    return {
      id: 'sexta_santa',
      label: 'Sexta-feira Santa',
      frases: [
        'Uma Sexta-feira Santa de paz, {nome}',
        'Bom feriado de Sexta-feira Santa, {nome}',
      ],
    };
  }
  if (mmdd === isoMesDia(pascoa)) {
    return {
      id: 'pascoa',
      label: 'Páscoa',
      frases: [
        'Feliz Páscoa, {nome}! Dia de renovação e paz',
        'Feliz Páscoa, {nome}! Aproveite o domingo',
      ],
    };
  }
  if (mmdd === isoMesDia(corpusChristi)) {
    return {
      id: 'corpus_christi',
      label: 'Corpus Christi',
      frases: [
        'Bom feriado de Corpus Christi, {nome}',
        'Feriado de Corpus Christi, {nome}. Aproveite o descanso',
      ],
    };
  }

  // Dia das Mães (2º domingo de maio) e Dia dos Pais (2º domingo de agosto)
  if (mes === 5 && dia === nEsimoDomingoDoMes(ano, 4, 2)) {
    return {
      id: 'dia_das_maes',
      label: 'Dia das Mães',
      frases: [
        'Feliz Dia das Mães, {nome}! Aproveite quem você ama',
        'Domingo de Dia das Mães, {nome}. Bom descanso',
      ],
    };
  }
  if (mes === 8 && dia === nEsimoDomingoDoMes(ano, 7, 2)) {
    return {
      id: 'dia_dos_pais',
      label: 'Dia dos Pais',
      frases: [
        'Feliz Dia dos Pais, {nome}! Aproveite o domingo',
        'Domingo de Dia dos Pais, {nome}. Bom feriado',
      ],
    };
  }

  // Feriados fixos e datas comemorativas brasileiras
  const fixos: Record<string, EventoCalendarioBrasileiro> = {
    '04-21': {
      id: 'tiradentes',
      label: 'Tiradentes',
      frases: ['Bom feriado de Tiradentes, {nome}'],
    },
    '05-01': {
      id: 'dia_do_trabalho',
      label: 'Dia do Trabalho',
      frases: ['Feliz Dia do Trabalho, {nome}! Todo esforço conta'],
    },
    '06-12': {
      id: 'dia_dos_namorados',
      label: 'Dia dos Namorados',
      frases: ['Feliz Dia dos Namorados, {nome}!'],
    },
    '06-24': {
      id: 'sao_joao',
      label: 'São João',
      frases: ['Feliz São João, {nome}! Viva a festa junina'],
    },
    '08-11': {
      id: 'dia_do_estudante',
      label: 'Dia do Estudante',
      frases: ['Feliz Dia do Estudante, {nome}! Sua dedicação vale ouro'],
    },
    '09-07': {
      id: 'independencia',
      label: 'Independência',
      frases: ['Bom feriado de 7 de Setembro, {nome}'],
    },
    '10-12': {
      id: 'dia_das_criancas',
      label: 'Dia das Crianças',
      frases: ['Feliz Dia das Crianças e bom feriado, {nome}'],
    },
    '10-15': {
      id: 'dia_do_professor',
      label: 'Dia do Professor',
      frases: ['Feliz Dia do Professor! Gratidão a quem ensina, {nome}'],
    },
    '10-31': {
      id: 'halloween',
      label: 'Halloween',
      frases: [
        'Feliz Halloween, {nome}! Noite de bruxas e foco',
        'Noite de Halloween, {nome}! Sem sustos nos estudos',
      ],
    },
    '11-02': {
      id: 'finados',
      label: 'Finados',
      frases: ['Um feriado sereno de Finados, {nome}'],
    },
    '11-15': {
      id: 'proclamacao_republica',
      label: 'Proclamação da República',
      frases: ['Bom feriado de 15 de Novembro, {nome}'],
    },
    '11-20': {
      id: 'consciencia_negra',
      label: 'Consciência Negra',
      frases: ['Dia da Consciência Negra, {nome}. Respeito e reflexão'],
    },
    '12-24': {
      id: 'vespera_natal',
      label: 'Véspera de Natal',
      frases: [
        'Feliz véspera de Natal, {nome}! Descanse com quem você ama',
        'Clima de Natal chegando, {nome}. Boa véspera',
      ],
    },
    '12-25': {
      id: 'natal',
      label: 'Natal',
      frases: [
        'Feliz Natal, {nome}! Que seja um dia de paz e alegria',
        'Feliz Natal, {nome}! Aproveite cada momento hoje',
      ],
    },
    '12-31': {
      id: 'reveillon',
      label: 'Réveillon',
      frases: [
        'Boa virada de ano, {nome}! Que venha um novo ciclo incrível',
        'Feliz Réveillon, {nome}! Tudo pronto para o próximo ano?',
      ],
    },
  };

  return fixos[mmdd] ?? null;
}

function marcarAnoNovoVisto(ano: number, storage: StorageLike | null, userId?: number | string | null): void {
  safeSet(storage, chaveAnoNovoVisto(ano, userId), new Date().toISOString());
}

function formatCompetencyLabel(comp: { code: string; avg: number } | null | undefined): string | null {
  if (!comp || !comp.code) return null;
  const normalized = comp.code.toUpperCase();
  const meta = COMPETENCIES.find((c) => c.code === normalized);
  return meta ? `${meta.code}, ${meta.short}` : normalized;
}

function formatOneDecimalNumber(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1).replace('.', ',');
}

function formatHoursWithUnit(hours: number): string {
  return `${formatOneDecimalNumber(Math.max(0, hours))} h`;
}

function getTasksCounts(ctx: GreetingInputContext): { total: number; pending: number } {
  if (Array.isArray(ctx.todayTasks)) {
    const total = ctx.todayTasks.length;
    const done = ctx.todayTasks.filter((t) => Number(t.done ?? 0) === 1 || Boolean(t.occurrence_done)).length;
    return { total, pending: Math.max(0, total - done) };
  }
  const total = ctx.kpis?.tasks_total ?? 0;
  const done = ctx.kpis?.tasks_done ?? 0;
  return { total, pending: Math.max(0, total - done) };
}

function resolverMapaPlaceholders(
  ctx: GreetingInputContext,
  categoriaHint?: CategoriaSaudacao,
  agora: Date = new Date(),
  storage: StorageLike | null = null
): Record<string, string | null> {
  const todayIso = resolverTodayIso(ctx, agora);
  const pinnedDdays = obterPinnedDdaysValidos(ctx, todayIso);
  const nearestDday = pinnedDdays[0] ?? null;
  const ddayProximoItem = pinnedDdays.find((d) => d.dias >= 2 && d.dias <= 30) ?? nearestDday;

  const streakDays = ctx.studyStreak?.currentStreak ?? ctx.consistencyStats?.currentStreak ?? 0;
  const minFaltaRaw = ctx.greetingContext?.remainingMinutesToday ?? ctx.studyStreak?.remainingMinutesToday ?? null;
  const todayMinRaw = ctx.greetingContext?.todayStudyMinutes ?? ctx.studyStreak?.todayStudyMinutes ?? null;
  const nextTierLabel = ctx.greetingContext?.nextTierLabel ?? ctx.studyStreak?.nextTier?.label ?? null;
  const daysToNextTier = ctx.greetingContext?.daysToNextTier ?? ctx.studyStreak?.daysToNextTier ?? null;

  const weekSec = ctx.kpis?.week_sec ?? 0;
  const metaSemana = ctx.kpis?.weekly_goal_hours ?? 0;
  const horasSemanaNum = weekSec / 3600;
  const faltaSemanaNum = Math.max(0, metaSemana - horasSemanaNum);

  const gam = ctx.gamification ?? null;
  const quests = gam?.quests ?? [];
  const totalDailyQuests = gam ? (gam.totalDailyQuestsCount || quests.filter((q) => q.period === 'daily').length) : 0;
  const completedDailyQuests = gam
    ? (gam.completedDailyQuestsCount ?? quests.filter((q) => q.period === 'daily' && q.completed).length)
    : 0;
  const pendingDailyQuest = quests.find((q) => q.period === 'daily' && !q.completed) ?? null;
  const weeklyQuestQuase =
    quests
      .filter((q) => q.period === 'weekly' && !q.completed && q.progressPct >= 50)
      .sort((a, b) => b.progressPct - a.progressPct)[0] ?? null;

  const achievementQuase =
    (gam?.achievements ?? [])
      .filter((a) => !a.unlocked && a.progressPct >= 60)
      .sort((a, b) => b.progressPct - a.progressPct)[0] ?? null;

  const conqTotal = gam?.totalAchievementsCount ?? 0;
  const conqFeitas = gam?.unlockedAchievementsCount ?? 0;

  const ms = ctx.milestoneSummary ?? null;
  const nextMilestone = ms?.nextMilestone ?? null;
  const remainingMilestoneHours =
    ms?.remainingSecToNext != null ? Math.max(0.1, ms.remainingSecToNext / 3600) : null;

  const { total: tasksTotal, pending: tasksPending } = getTasksCounts(ctx);
  const errosDue = ctx.errorStats?.dueToday ?? 0;
  const repDue = ctx.repertoireSummary?.dueToday ?? 0;
  const activeBook = ctx.readingSummary?.activeBooks?.[0] ?? null;
  const readingStreak = ctx.readingSummary?.streak ?? gam?.readingStreakDays ?? null;

  const useStrongComp = categoriaHint === 'redacaoForte';
  const chosenComp = useStrongComp
    ? ctx.greetingContext?.strongestCompetency
    : ctx.greetingContext?.weakestCompetency ?? ctx.greetingContext?.strongestCompetency;

  const novoMarco = obterNovoMarcoNaoVisto(ctx, storage);

  const activeDday =
    categoriaHint === 'ddayHoje'
      ? pinnedDdays.find((d) => d.dias === 0) ?? nearestDday
      : categoriaHint === 'ddayAmanha'
        ? pinnedDdays.find((d) => d.dias === 1) ?? nearestDday
        : ddayProximoItem;

  const map: Record<string, string | null> = {
    dias: activeDday ? `${activeDday.dias} ${plural(activeDday.dias, 'dia', 'dias')}` : null,
    evento: activeDday?.dday.title ?? null,
    diasEvento: activeDday ? `${activeDday.dias} ${plural(activeDday.dias, 'dia', 'dias')}` : null,
    marcoNovo: novoMarco?.title ?? null,
    streak: `${streakDays} ${plural(streakDays, 'dia', 'dias')}`,
    mult:
      ctx.studyStreak?.currentTier?.multiplierLabel ??
      (gam ? `${gam.streakMultiplier.toFixed(2).replace('.', ',')}x` : null),
    tier: ctx.studyStreak?.currentTier?.label ?? gam?.streakTierLabel ?? null,
    proxTier: nextTierLabel,
    diasTier:
      daysToNextTier !== null ? `${daysToNextTier} ${plural(daysToNextTier, 'dia', 'dias')}` : null,
    min:
      todayMinRaw !== null
        ? `${todayMinRaw} ${plural(todayMinRaw, 'minuto', 'minutos')}`
        : null,
    minFalta:
      minFaltaRaw !== null
        ? `${minFaltaRaw} ${plural(minFaltaRaw, 'minuto', 'minutos')}`
        : null,
    horasSemana: metaSemana > 0 ? formatHoursWithUnit(horasSemanaNum) : null,
    metaSemana: metaSemana > 0 ? formatHoursWithUnit(metaSemana) : null,
    faltaSemana: metaSemana > 0 ? formatHoursWithUnit(faltaSemanaNum) : null,
    nivel: gam ? String(gam.level) : null,
    proxNivel: gam ? String(gam.level + 1) : null,
    rank: gam?.rankTitle ?? null,
    pct: gam ? `${gam.levelProgressPct}%` : null,
    xpFalta: gam ? `${Math.max(1, gam.xpNeededForLevel - gam.xpIntoLevel)} XP` : null,
    xp: gam ? `${gam.todayXp} XP` : null,
    xpSemana: gam ? `${gam.weekXp} XP` : null,
    conqFeitas: gam ? String(conqFeitas) : null,
    conqTotal: gam ? String(conqTotal) : null,
    conqPct: achievementQuase ? `${achievementQuase.progressPct}%` : null,
    missoesFeitas: gam ? String(completedDailyQuests) : null,
    missoesTotal: gam ? String(totalDailyQuests) : null,
    missao:
      categoriaHint === 'missaoSemanal'
        ? weeklyQuestQuase?.title ?? null
        : pendingDailyQuest?.title ?? weeklyQuestQuase?.title ?? null,
    conquista: achievementQuase?.title ?? null,
    atual: weeklyQuestQuase ? String(weeklyQuestQuase.current) : null,
    meta: weeklyQuestQuase ? String(weeklyQuestQuase.target) : null,
    unidade: weeklyQuestQuase?.unitLabel ?? null,
    marco: nextMilestone?.title ?? null,
    horasMarco: remainingMilestoneHours !== null ? formatHoursWithUnit(remainingMilestoneHours) : null,
    diasMarco:
      ms?.estimatedDaysToNext != null
        ? `${ms.estimatedDaysToNext} ${plural(ms.estimatedDaysToNext, 'dia', 'dias')}`
        : null,
    tarefas:
      tasksPending > 0 ? `${tasksPending} ${plural(tasksPending, 'tarefa', 'tarefas')}` : tasksTotal > 0 ? '0 tarefas' : null,
    erros: errosDue > 0 ? `${errosDue} ${plural(errosDue, 'erro', 'erros')}` : null,
    repertorios: repDue > 0 ? `${repDue} ${plural(repDue, 'repertório', 'repertórios')}` : null,
    mediaRedacao: ctx.greetingContext?.essaysAvgFormatted ?? null,
    comp: formatCompetencyLabel(chosenComp),
    mediaSimulados:
      ctx.greetingContext?.examsAvgPct !== null && ctx.greetingContext?.examsAvgPct !== undefined
        ? `${ctx.greetingContext.examsAvgPct}%`
        : null,
    acertos: ctx.greetingContext?.lastExam ? String(ctx.greetingContext.lastExam.correct) : null,
    totalQuestoes: ctx.greetingContext?.lastExam ? String(ctx.greetingContext.lastExam.total) : null,
    livro: activeBook?.title ?? null,
    pagina: activeBook ? String(activeBook.current_page) : null,
    streakLeitura:
      readingStreak !== null
        ? `${readingStreak} ${plural(readingStreak, 'dia', 'dias')}`
        : null,
    horaPico:
      ctx.greetingContext?.peakHour !== null && ctx.greetingContext?.peakHour !== undefined
        ? `${String(ctx.greetingContext.peakHour).padStart(2, '0')}h`
        : null,
  };

  if (ctx.directValues) {
    for (const [k, v] of Object.entries(ctx.directValues)) {
      if (v === null || v === undefined || v === '') {
        map[k] = null;
      } else {
        map[k] = String(v);
      }
    }
  }

  return map;
}

function aplicarConcordanciaNumerica(texto: string): string {
  return texto
    .replace(/\b(F|f)altam\s+1\s+(dia|minuto|hora|XP|repertório|erro|tarefa|h)\b/g, (_m, f, u) => `${f === 'F' ? 'Falta' : 'falta'} 1 ${u}`)
    .replace(/\b(R|r)estam\s+1\s+(dia|minuto|hora|repertório|erro|tarefa)\b/g, (_m, r, u) => `${r === 'R' ? 'Resta' : 'resta'} 1 ${u}`)
    .replace(/\b1\s+questões\b/g, '1 questão')
    .replace(/\b1\s+seguidos\b/g, '1 dia seguido');
}

export function formatarPlaceholders(
  frase: string,
  ctx: GreetingInputContext,
  categoriaHint?: CategoriaSaudacao,
  agora: Date = new Date(),
  storage: StorageLike | null = null
): string | null {
  const nome = normalizarNomeUsuario(ctx.studentName);
  const mapa = resolverMapaPlaceholders(ctx, categoriaHint, agora, storage);

  const tokens = Array.from(frase.matchAll(/\{([a-zA-Z0-9_]+)\}/g)).map((m) => m[1]);
  for (const key of tokens) {
    if (key === 'nome') continue;
    const val = mapa[key];
    if (val === null || val === undefined || val === '') {
      return null;
    }
  }

  let resultado = aplicarNome(frase, nome);
  resultado = resultado.replace(/\{([a-zA-Z0-9_]+)\}/g, (_match, key: string) => {
    const val = mapa[key];
    return val ?? `{${key}}`;
  });

  if (/\{[^}]+\}/.test(resultado)) {
    return null;
  }

  return aplicarConcordanciaNumerica(resultado);
}

function frasesParaCategoria(
  categoria: CategoriaSaudacao,
  ctx: GreetingInputContext,
  agora: Date,
  storage: StorageLike | null = null
): {
  chaveFila: string;
  lista: readonly string[];
} {
  if (categoria === 'horario') {
    const p = periodo(agora.getHours());
    return { chaveFila: p, lista: FRASES[p] };
  }
  if (categoria === 'diaSemana') {
    const todayIso = resolverTodayIso(ctx, agora);
    const dia = diaSemanaParaIso(todayIso, agora);
    return { chaveFila: dia, lista: FRASES[dia] };
  }
  if (categoria === 'anoNovo' || categoria === 'dataEspecial') {
    const todayIso = resolverTodayIso(ctx, agora);
    const ev = obterEventoCalendarioBrasileiro(todayIso, storage, ctx.userId);
    if (ev && ev.frases.length > 0) {
      return { chaveFila: `evento_${ev.id}`, lista: ev.frases };
    }
  }
  return { chaveFila: categoria, lista: FRASES[categoria] };
}

function categoriaTemFraseResolvivel(
  categoria: CategoriaSaudacao,
  ctx: GreetingInputContext,
  agora: Date,
  storage: StorageLike | null
): boolean {
  const { lista } = frasesParaCategoria(categoria, ctx, agora, storage);
  return lista.some((frase) => formatarPlaceholders(frase, ctx, categoria, agora, storage) !== null);
}

export function categoriasElegiveis(
  ctx: GreetingInputContext,
  agora: Date = new Date(),
  storage?: StorageLike | null
): Array<{ categoria: CategoriaPonderada; peso: number }> {
  const resolvedStorage = obterStoragePadrao(storage);
  const todayIso = resolverTodayIso(ctx, agora);
  const pinnedDdays = obterPinnedDdaysValidos(ctx, todayIso);
  const hasDdayProximo = pinnedDdays.some((d) => d.dias >= 2 && d.dias <= 30);

  const streakDays = ctx.studyStreak?.currentStreak ?? ctx.consistencyStats?.currentStreak ?? 0;
  const bestStreak = ctx.studyStreak?.bestStreak ?? ctx.consistencyStats?.bestStreak ?? 0;
  const nextTierLabel = ctx.greetingContext?.nextTierLabel ?? ctx.studyStreak?.nextTier?.label ?? null;
  const daysToNextTier = ctx.greetingContext?.daysToNextTier ?? ctx.studyStreak?.daysToNextTier ?? 0;
  const todayMin = ctx.greetingContext?.todayStudyMinutes ?? ctx.studyStreak?.todayStudyMinutes ?? 0;

  const weekSec = ctx.kpis?.week_sec ?? 0;
  const metaSemana = ctx.kpis?.weekly_goal_hours ?? 0;
  const horasSemana = weekSec / 3600;

  const gam = ctx.gamification ?? null;
  const quests = gam?.quests ?? [];
  const dailyQuests = quests.filter((q) => q.period === 'daily');
  const totalDailyQuests = gam ? (gam.totalDailyQuestsCount || dailyQuests.length) : 0;
  const completedDailyQuests = gam
    ? (gam.completedDailyQuestsCount ?? dailyQuests.filter((q) => q.completed).length)
    : 0;
  const hasMissaoSemanal = quests.some((q) => q.period === 'weekly' && !q.completed && q.progressPct >= 50);
  const hasConquistaPerto = (gam?.achievements ?? []).some((a) => !a.unlocked && a.progressPct >= 60);

  const ms = ctx.milestoneSummary ?? null;
  const { total: tasksTotal, pending: tasksPending } = getTasksCounts(ctx);
  const essaysCount = ctx.greetingContext?.essaysGradedCount ?? 0;
  const readingStreak = ctx.readingSummary?.streak ?? gam?.readingStreakDays ?? 0;

  const streakAtRisk = ctx.greetingContext?.streakAtRisk ?? ctx.studyStreak?.streakAtRisk ?? false;

  const checks: Record<CategoriaPonderada, boolean> = {
    horario: true,
    diaSemana: true,
    streakRisco: Boolean(streakAtRisk && streakDays >= 3 && agora.getHours() >= 17),
    streak: streakDays >= 3,
    streakTier: streakDays >= 3 && Boolean(ctx.studyStreak?.currentTier?.label ?? gam?.streakTierLabel),
    proxTier: Boolean(nextTierLabel && daysToNextTier >= 1),
    recordeStreak: streakDays >= 3 && bestStreak >= 3 && streakDays >= bestStreak,
    nivelInfo: Boolean(gam && gam.level >= 1 && gam.rankTitle),
    nivelProximo: Boolean(gam && gam.levelProgressPct >= 80 && gam.level < 99),
    missoesDia: Boolean(gam && totalDailyQuests > 0 && completedDailyQuests < totalDailyQuests),
    missoesCompletas: Boolean(gam && totalDailyQuests > 0 && completedDailyQuests >= totalDailyQuests),
    missaoSemanal: hasMissaoSemanal,
    conquistaPerto: hasConquistaPerto,
    conquistasTotal: Boolean(gam && gam.totalAchievementsCount > 0 && gam.unlockedAchievementsCount > 0),
    marcoProximo: Boolean(ms?.nextMilestone && ms.remainingSecToNext > 0),
    marcoEstimativa: Boolean(ms?.nextMilestone && ms.estimatedDaysToNext != null && ms.estimatedDaysToNext > 0),
    xpHoje: Boolean(gam && gam.todayXp > 0),
    xpSemana: Boolean(gam && gam.weekXp > 0),
    horasSemana: metaSemana > 0 && horasSemana > 0 && horasSemana < metaSemana,
    metaSemanalBatida: metaSemana > 0 && horasSemana >= metaSemana,
    hojeEstudo: todayMin > 0,
    tarefasHoje: tasksPending > 0,
    tarefasFeitas: tasksTotal > 0 && tasksPending === 0,
    errosHoje: (ctx.errorStats?.dueToday ?? 0) > 0,
    repertoriosHoje: (ctx.repertoireSummary?.dueToday ?? 0) > 0,
    redacaoFraca: essaysCount >= 2 && Boolean(ctx.greetingContext?.weakestCompetency),
    redacaoForte: essaysCount >= 2 && Boolean(ctx.greetingContext?.strongestCompetency),
    redacaoMedia: essaysCount >= 2 && Boolean(ctx.greetingContext?.essaysAvgFormatted),
    simulados: Boolean(
      (ctx.greetingContext?.examsAvgPct !== null && ctx.greetingContext?.examsAvgPct !== undefined) ||
        (ctx.greetingContext?.lastExam && ctx.greetingContext.lastExam.total > 0)
    ),
    leitura: Boolean(ctx.readingSummary?.activeBooks?.[0]),
    leituraStreak: readingStreak >= 3,
    horarioPico: ctx.greetingContext?.peakHour !== null && ctx.greetingContext?.peakHour !== undefined,
    ddayProximo: hasDdayProximo,
  };

  const result: Array<{ categoria: CategoriaPonderada; peso: number }> = [];
  for (const [cat, ok] of Object.entries(checks) as Array<[CategoriaPonderada, boolean]>) {
    if (!ok) continue;
    if (categoriaTemFraseResolvivel(cat, ctx, agora, resolvedStorage)) {
      result.push({ categoria: cat, peso: PESOS_CATEGORIAS[cat] });
    }
  }
  return result;
}

export function escolherCategoria(
  ctx: GreetingInputContext,
  agora: Date = new Date(),
  random: () => number = Math.random,
  storage?: StorageLike | null
): CategoriaSaudacao {
  const resolvedStorage = obterStoragePadrao(storage);
  const todayIso = resolverTodayIso(ctx, agora);
  const pinnedDdays = obterPinnedDdaysValidos(ctx, todayIso);

  // Passo A: Categorias críticas (a primeira verdadeira vence)
  const ddayHoje = pinnedDdays.find((d) => d.dias === 0);
  if (ddayHoje && categoriaTemFraseResolvivel('ddayHoje', ctx, agora, resolvedStorage)) {
    return 'ddayHoje';
  }

  const ddayAmanha = pinnedDdays.find((d) => d.dias === 1);
  if (ddayAmanha && categoriaTemFraseResolvivel('ddayAmanha', ctx, agora, resolvedStorage)) {
    return 'ddayAmanha';
  }

  const novoMarco = obterNovoMarcoNaoVisto(ctx, resolvedStorage);
  if (novoMarco && categoriaTemFraseResolvivel('marcoNovo', ctx, agora, resolvedStorage)) {
    return 'marcoNovo';
  }

  const eventoCalendario = obterEventoCalendarioBrasileiro(todayIso, resolvedStorage, ctx.userId);
  if (eventoCalendario) {
    if (eventoCalendario.oncePerUser) {
      return 'anoNovo';
    }
    return 'dataEspecial';
  }

  const lastVisit = safeGet(resolvedStorage, KEY_LAST_VISIT);
  if (lastVisit) {
    const diasSemEntrar = diasEntre(lastVisit, todayIso);
    if (
      Number.isFinite(diasSemEntrar) &&
      diasSemEntrar >= 3 &&
      categoriaTemFraseResolvivel('sumido', ctx, agora, resolvedStorage)
    ) {
      return 'sumido';
    }
  }

  // Passo B: Prioriza fortemente as saudações por faixa de horário (85% das vezes, podendo repetir em sequência sem repetir frase),
  // deixando as categorias personalizadas/contextuais para aparecerem raramente (15% restantes, sem repetir a mesma duas vezes seguidas).
  const elegiveis = categoriasElegiveis(ctx, agora, resolvedStorage);
  const temHorario = elegiveis.some((c) => c.categoria === 'horario');
  const outras = elegiveis.filter((c) => c.categoria !== 'horario');

  if (outras.length === 0) {
    return 'horario';
  }

  const roll = random();
  if (temHorario && roll < PROBABILIDADE_SAUDACAO_HORARIO) {
    return 'horario';
  }

  const ultimaCategoria = safeGet(resolvedStorage, KEY_LAST_CATEGORY);
  const pool =
    ultimaCategoria && ultimaCategoria !== 'horario' && outras.length > 1
      ? outras.filter((c) => c.categoria !== ultimaCategoria)
      : outras;

  const pesoTotal = pool.reduce((acc, item) => acc + item.peso, 0);
  if (pesoTotal <= 0) return 'horario';

  const normalizedRoll = temHorario
    ? Math.min(0.999999, Math.max(0, (roll - PROBABILIDADE_SAUDACAO_HORARIO) / (1 - PROBABILIDADE_SAUDACAO_HORARIO)))
    : roll;
  let alvo = normalizedRoll * pesoTotal;
  for (const item of pool) {
    alvo -= item.peso;
    if (alvo <= 0) {
      return item.categoria;
    }
  }

  return pool[pool.length - 1]?.categoria ?? 'horario';
}

function carregarListaJson(storage: StorageLike | null, key: string): string[] | null {
  const raw = safeGet(storage, key);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.filter((v): v is string => typeof v === 'string');
    }
  } catch {
    return null;
  }
  return null;
}

export function proximaFrase(
  categoria: string,
  lista: readonly string[],
  storage?: StorageLike | null,
  random: () => number = Math.random
): string {
  if (!Array.isArray(lista) || lista.length === 0) return '';
  const resolvedStorage = obterStoragePadrao(storage);

  const queueKey = `${PREFIX_QUEUE}${categoria}`;
  const knownKey = `${PREFIX_KNOWN}${categoria}`;
  const recentKey = `${PREFIX_RECENT}${categoria}`;

  const validSet = new Set(lista);
  const storedQueue = carregarListaJson(resolvedStorage, queueKey);
  const storedKnown = carregarListaJson(resolvedStorage, knownKey);
  let recent = (carregarListaJson(resolvedStorage, recentKey) ?? []).filter((p) => validSet.has(p));

  let fila: string[];
  if (storedQueue === null) {
    fila = embaralhar(lista, random);
  } else {
    fila = storedQueue.filter((p) => validSet.has(p));
    const knownSet = new Set(storedKnown ?? fila);
    const novas = lista.filter((p) => !knownSet.has(p) && !fila.includes(p));
    for (const nova of novas) {
      const idx = Math.floor(random() * (fila.length + 1));
      fila.splice(idx, 0, nova);
    }
  }

  if (fila.length === 0) {
    const recenteSet = new Set(recent);
    const embaralhada = embaralhar(lista, random);
    const foraRecentes = embaralhada.filter((p) => !recenteSet.has(p));
    const dentroRecentes = embaralhada.filter((p) => recenteSet.has(p));
    const ultimaMostrada = recent[recent.length - 1];
    if (
      foraRecentes.length === 0 &&
      dentroRecentes.length > 1 &&
      ultimaMostrada &&
      dentroRecentes[0] === ultimaMostrada
    ) {
      const idxSwap = dentroRecentes.findIndex((p) => p !== ultimaMostrada);
      if (idxSwap > 0) {
        [dentroRecentes[0], dentroRecentes[idxSwap]] = [dentroRecentes[idxSwap], dentroRecentes[0]];
      }
    }
    fila = [...foraRecentes, ...dentroRecentes];
  }

  const escolhida = fila.shift() ?? lista[0];
  const maxRecent = Math.min(15, Math.floor(lista.length / 2));
  if (maxRecent > 0) {
    recent = [...recent.filter((p) => p !== escolhida), escolhida].slice(-maxRecent);
  } else {
    recent = [];
  }

  safeSet(resolvedStorage, queueKey, JSON.stringify(fila));
  safeSet(resolvedStorage, knownKey, JSON.stringify([...lista]));
  safeSet(resolvedStorage, recentKey, JSON.stringify(recent));

  return escolhida;
}

function tentarFraseDaCategoria(
  categoria: CategoriaSaudacao,
  ctx: GreetingInputContext,
  agora: Date,
  storage: StorageLike | null,
  random: () => number
): string | null {
  const { chaveFila, lista } = frasesParaCategoria(categoria, ctx, agora, storage);
  if (!lista || lista.length === 0) return null;

  const maxTentativas = lista.length * 2;
  for (let i = 0; i < maxTentativas; i++) {
    const template = proximaFrase(chaveFila, lista, storage, random);
    const formatada = formatarPlaceholders(template, ctx, categoria, agora, storage);
    if (formatada !== null) {
      return formatada;
    }
  }
  return null;
}

export function saudacao(
  ctx: GreetingInputContext = {},
  opcoes?: {
    agora?: Date;
    random?: () => number;
    storage?: StorageLike | null;
    minIntervalMin?: number;
    atualizarUltimoAcesso?: boolean;
  }
): string {
  const agora = opcoes?.agora ?? new Date();
  const random = opcoes?.random ?? Math.random;
  const storage = obterStoragePadrao(opcoes?.storage);
  const minIntervalMin = opcoes?.minIntervalMin ?? MIN_INTERVAL_MIN;
  const todayIso = resolverTodayIso(ctx, agora);

  if (minIntervalMin > 0) {
    const rawLast = safeGet(storage, KEY_LAST);
    if (rawLast) {
      try {
        const parsed = JSON.parse(rawLast) as {
          texto?: string;
          categoria?: string;
          timestamp?: number;
          v?: number;
        };
        if (
          parsed.v === GREETING_CACHE_VERSION &&
          typeof parsed.texto === 'string' &&
          parsed.texto.trim().length > 0 &&
          typeof parsed.timestamp === 'number' &&
          agora.getTime() - parsed.timestamp < minIntervalMin * 60_000
        ) {
          if (opcoes?.atualizarUltimoAcesso !== false) {
            safeSet(storage, KEY_LAST_VISIT, todayIso);
          }
          return parsed.texto;
        }
      } catch {
        // ignore invalid stored payload
      }
    }
  }

  let categoria = escolherCategoria(ctx, agora, random, storage);
  let texto = tentarFraseDaCategoria(categoria, ctx, agora, storage, random);

  if (texto === null && categoria !== 'horario') {
    categoria = 'horario';
    texto = tentarFraseDaCategoria('horario', ctx, agora, storage, random);
  }

  if (texto === null) {
    texto = formatarPlaceholders('Bem-vindo, {nome}', ctx, 'horario', agora, storage) ?? 'Bem-vindo';
  }

  if (categoria === 'marcoNovo') {
    const marco = obterNovoMarcoNaoVisto(ctx, storage);
    if (marco) {
      marcarMarcoVisto(marco.id, storage);
    }
  }

  if (categoria === 'anoNovo') {
    const anoNum = Number(todayIso.slice(0, 4));
    if (Number.isFinite(anoNum) && anoNum > 0) {
      marcarAnoNovoVisto(anoNum, storage, ctx.userId);
    }
  }

  safeSet(storage, KEY_LAST_CATEGORY, categoria);
  safeSet(
    storage,
    KEY_LAST,
    JSON.stringify({
      texto,
      categoria,
      timestamp: agora.getTime(),
      v: GREETING_CACHE_VERSION,
    })
  );

  if (opcoes?.atualizarUltimoAcesso !== false) {
    safeSet(storage, KEY_LAST_VISIT, todayIso);
  }

  return texto;
}

export { addDaysISO };
