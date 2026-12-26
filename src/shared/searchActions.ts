import { addDaysISO, computeStudyDay, parseDateISO } from './rules.ts';
import type { RunningTimer, Subject } from './types.ts';
import {
  AREA_SUBJECT_HINTS,
  NOUN_SYNONYMS,
  STOP_WORDS,
  VERB_SYNONYMS,
  type ActionVerbKind,
} from './searchActions.synonyms.ts';

export type ActionGroup = 'Criar' | 'Abrir' | 'Timer' | 'Ajustes' | 'Dados' | 'Gamificação';

export type ActionIconName =
  | 'CheckSquare'
  | 'CalendarPlus'
  | 'FileText'
  | 'UserPlus'
  | 'ClipboardCheck'
  | 'BookOpen'
  | 'Highlighter'
  | 'Quote'
  | 'Layers'
  | 'BookMarked'
  | 'AlertCircle'
  | 'Target'
  | 'Flag'
  | 'Moon'
  | 'Clock'
  | 'Coffee'
  | 'FolderPlus'
  | 'RefreshCw'
  | 'Play'
  | 'Pause'
  | 'Square'
  | 'Maximize2'
  | 'Timer'
  | 'LayoutDashboard'
  | 'Calendar'
  | 'GraduationCap'
  | 'Compass'
  | 'RotateCcw'
  | 'Library'
  | 'BarChart3'
  | 'TrendingUp'
  | 'HardDrive'
  | 'Settings'
  | 'Trash2'
  | 'Trophy'
  | 'SunMoon'
  | 'Sun'
  | 'Palette'
  | 'LayoutGrid'
  | 'SlidersHorizontal'
  | 'CalendarDays'
  | 'User'
  | 'Volume2'
  | 'Smartphone'
  | 'Upload'
  | 'ShieldAlert'
  | 'HelpCircle'
  | 'Download'
  | 'Sparkles'
  | 'Flame';

export type ActionParamKey = 'title' | 'date' | 'time' | 'endTime' | 'duration' | 'subject' | 'number' | 'range';

export interface ParsedSubjectMatch {
  id: number | null;
  name: string;
  area: string;
  color?: string;
}

export interface ParsedActionParams {
  rawQuery: string;
  date?: string;
  dateLabel?: string;
  time?: string;
  endTime?: string;
  duration?: number;
  durationLabel?: string;
  subject?: ParsedSubjectMatch;
  number?: number;
  range?: 'day' | 'week' | 'month' | 'cycle' | 'all';
  title?: string;
}

export interface ActionRankContext {
  runningTimer?: RunningTimer | null;
  subjects?: Subject[];
  todayIso?: string;
  usageMap?: Record<string, { count: number; lastUsedAt: number }>;
  settings?: Record<string, unknown>;
}

export interface ActionRunDeps {
  navigate: (to: string) => void;
  startTimer: (subjectId?: number | null) => Promise<void>;
  pauseTimer: () => Promise<void>;
  resumeTimer: () => Promise<void>;
  stopTimer: () => Promise<unknown>;
  updateSettings: (patch: Record<string, unknown>) => Promise<void>;
  setTheme: (mode: 'dark' | 'light' | 'auto') => void;
  isDark?: boolean;
  settings?: Record<string, unknown>;
  setFocusModeOpen?: (v: boolean) => void;
  setDayDrawerDate?: (date: string | null) => void;
  setDashboardRange?: (range: 'day' | 'week' | 'month' | 'cycle' | 'all') => void;
  pushToast: (toast: {
    message: string;
    tone?: 'info' | 'success' | 'warning' | 'error';
    undoAction?: () => Promise<void> | void;
    actionLabel?: string;
    onAction?: () => void;
    durationMs?: number;
  }) => void;
  bumpData: () => void;
  refreshBackupStatus?: () => Promise<void>;
  api: {
    get: <T>(path: string) => Promise<T>;
    post: <T>(path: string, body?: unknown) => Promise<T>;
    del: <T>(path: string) => Promise<T>;
  };
  setSearchOpen: (v: boolean) => void;
  subjects?: Subject[];
  todayIso?: string;
}

export interface ActionDefinition {
  id: string;
  label: string;
  subtitle?: string;
  group: ActionGroup;
  icon: ActionIconName;
  verbs: readonly ActionVerbKind[];
  nouns: readonly string[];
  extraKeywords?: readonly string[];
  params?: readonly ActionParamKey[];
  quick?: boolean;
  primaryRankBoost?: number;
  isAvailable?: (ctx: ActionRankContext) => boolean;
  run: (deps: ActionRunDeps, params: ParsedActionParams) => Promise<void> | void;
}

export interface RankedActionItem {
  action: ActionDefinition;
  score: number;
  params: ParsedActionParams;
  usageCount: number;
}

export interface RankActionsResult {
  items: RankedActionItem[];
  hasActionVerb: boolean;
  verbOnly: boolean;
  verbKind: ActionVerbKind | null;
  params: ParsedActionParams;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

const USAGE_KEY = 'eh_action_usage';

export function stripAccents(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

export function normalizeQuery(q: string): string {
  return stripAccents(String(q || ''))
    .toLowerCase()
    .replace(/[ª]/g, 'a')
    .replace(/[º]/g, 'o')
    .replace(/\bd-day\b/g, 'dday')
    .replace(/\bcheck-in\b/g, 'checkin')
    .replace(/\bto-do\b/g, 'todo')
    .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
    .replace(/[-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function tokenize(q: string): string[] {
  const norm = normalizeQuery(q);
  if (!norm) return [];
  const raw = norm.split(' ').filter(Boolean);
  const out: string[] = [];
  for (let i = 0; i < raw.length; i++) {
    const t = raw[i];
    if (t === 'para') {
      const next = raw[i + 1];
      const isStopPara = raw.length > 1 && !['timer', 'cronometro', 'pomodoro', 'foco', 'estudo', 'tudo'].includes(next || '');
      if (isStopPara) continue;
      out.push(t);
      continue;
    }
    if (STOP_WORDS.has(t)) continue;
    out.push(t);
  }
  return out;
}

function phoneticFold(word: string): string {
  return stripAccents(word)
    .toLowerCase()
    .replace(/ss/g, 's')
    .replace(/sc(?=[ei])/g, 's')
    .replace(/xc(?=[ei])/g, 's')
    .replace(/c(?=[ei])/g, 's')
    .replace(/ch/g, 'x')
    .replace(/qu(?=[ei])/g, 'k')
    .replace(/y/g, 'i')
    .replace(/z$/g, 's');
}

export function damerauLevenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let val = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        val = Math.min(val, dp[i - 2][j - 2] + 1);
      }
      dp[i][j] = val;
    }
  }
  return dp[m][n];
}

function matchSingleToken(
  token: string,
  targetWord: string,
  minPrefixLen: number
): 'exact' | 'prefix' | 'fuzzy' | null {
  if (!token || !targetWord) return null;
  if (token === targetWord) return 'exact';
  if (token.length >= minPrefixLen && targetWord.startsWith(token)) return 'prefix';

  const pt = phoneticFold(token);
  const pw = phoneticFold(targetWord);
  if (pt === pw && pt.length >= 3) return 'fuzzy';

  const maxLen = Math.max(token.length, targetWord.length);
  const maxDist = maxLen >= 7 ? 2 : maxLen >= 4 ? 1 : 0;
  if (maxDist > 0) {
    if (damerauLevenshtein(token, targetWord) <= maxDist) return 'fuzzy';
    if (damerauLevenshtein(pt, pw) <= maxDist) return 'fuzzy';
  }
  return null;
}

function buildVerbLookup(): Map<string, ActionVerbKind[]> {
  const map = new Map<string, ActionVerbKind[]>();
  for (const [kind, list] of Object.entries(VERB_SYNONYMS) as Array<[ActionVerbKind, readonly string[]]>) {
    for (const v of list) {
      const key = normalizeQuery(v);
      const arr = map.get(key) ?? [];
      if (!arr.includes(kind)) arr.push(kind);
      map.set(key, arr);
    }
  }
  return map;
}

const VERB_LOOKUP = buildVerbLookup();

export function detectTokenVerbs(token: string): ActionVerbKind[] {
  const direct = VERB_LOOKUP.get(token);
  if (direct) return direct;
  if (token.length < 3) return [];

  const matched = new Set<ActionVerbKind>();
  for (const [verbWord, kinds] of VERB_LOOKUP.entries()) {
    const m = matchSingleToken(token, verbWord, 3);
    if (m) {
      for (const k of kinds) matched.add(k);
    }
  }
  return Array.from(matched);
}

export function detectQueryVerbs(q: string): Set<ActionVerbKind> {
  const tokens = tokenize(q);
  const out = new Set<ActionVerbKind>();
  for (const tok of tokens) {
    for (const k of detectTokenVerbs(tok)) {
      out.add(k);
    }
  }
  return out;
}

function formatClock(hour: number, minute = 0): string {
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

function nextWeekdayIso(todayIso: string, targetDow: number): string {
  const base = parseDateISO(todayIso);
  const currentDow = base.getDay();
  const delta = (targetDow - currentDow + 7) % 7 || 7;
  return addDaysISO(todayIso, delta);
}

function capitalizeSentence(text: string): string {
  const trimmed = text.trim();
  if (!trimmed) return '';
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
}

const WB_L = '(?<![A-Za-z0-9\\u00C0-\\u024F])';
const WB_R = '(?![A-Za-z0-9\\u00C0-\\u024F])';

const WEEKDAY_PATTERNS: Array<{ regex: RegExp; dow: number; label: string }> = [
  { regex: new RegExp(`${WB_L}segunda(?:-feira)?${WB_R}`, 'gi'), dow: 1, label: 'segunda' },
  { regex: new RegExp(`${WB_L}ter[cç]a(?:-feira)?${WB_R}`, 'gi'), dow: 2, label: 'terça' },
  { regex: new RegExp(`${WB_L}quarta(?:-feira)?${WB_R}`, 'gi'), dow: 3, label: 'quarta' },
  { regex: new RegExp(`${WB_L}quinta(?:-feira)?${WB_R}`, 'gi'), dow: 4, label: 'quinta' },
  { regex: new RegExp(`${WB_L}sexta(?:-feira)?${WB_R}`, 'gi'), dow: 5, label: 'sexta' },
  { regex: new RegExp(`${WB_L}s[aá]bado${WB_R}`, 'gi'), dow: 6, label: 'sábado' },
  { regex: new RegExp(`${WB_L}domingo${WB_R}`, 'gi'), dow: 0, label: 'domingo' },
];

function extractParamsAndRemainder(q: string, ctx: ActionRankContext = {}): { params: ParsedActionParams; remainder: string } {
  const rawQuery = String(q || '').trim();
  const todayIso = ctx.todayIso || computeStudyDay(Date.now(), 5);
  const params: ParsedActionParams = { rawQuery };

  let remainder = rawQuery;

  // 1. Time interval first (e.g. "de 14h às 16h", "10h às 11h30", "10:00 as 11:30")
  const intervalRegex = new RegExp(
    `(?:${WB_L}d[ea]s?\\s+)?(\\d{1,2})(?:[:h](\\d{2})|h)\\s*(?:[àa]s?|at[eé]|-)\\s*(\\d{1,2})(?:[:h](\\d{2})|h)${WB_R}`,
    'i'
  );
  const intervalMatch = intervalRegex.exec(remainder);
  if (intervalMatch) {
    const h1 = Number(intervalMatch[1]);
    const m1 = intervalMatch[2] ? Number(intervalMatch[2]) : 0;
    const h2 = Number(intervalMatch[3]);
    const m2 = intervalMatch[4] ? Number(intervalMatch[4]) : 0;
    if (h1 >= 0 && h1 <= 23 && m1 >= 0 && m1 <= 59 && h2 >= 0 && h2 <= 23 && m2 >= 0 && m2 <= 59) {
      params.time = formatClock(h1, m1);
      params.endTime = formatClock(h2, m2);
      remainder = remainder.replace(intervalMatch[0], ' ');
    }
  }

  // 2. Duration (e.g. "por 2 horas", "45 min", "2h")
  const explicitDurationRegex = new RegExp(
    `${WB_L}por\\s+(\\d{1,3})\\s*(min(?:utos?)?|horas?|h)${WB_R}|${WB_L}(\\d{1,3})\\s*(min(?:utos?)?|horas?)${WB_R}`,
    'i'
  );
  const durMatch = explicitDurationRegex.exec(remainder);
  if (durMatch) {
    const amount = Number(durMatch[1] || durMatch[3]);
    const unit = (durMatch[2] || durMatch[4] || '').toLowerCase();
    if (Number.isFinite(amount) && amount > 0) {
      const mins = unit.startsWith('h') ? amount * 60 : amount;
      params.duration = mins;
      params.durationLabel = mins >= 60 && mins % 60 === 0 ? `${mins / 60}h` : `${mins} min`;
      remainder = remainder.replace(durMatch[0], ' ');
    }
  }

  // 3. Single clock time (e.g. "às 14h", "14h30", "20:00")
  if (!params.time) {
    const singleTimeRegex = new RegExp(
      `(?:${WB_L}[àa]s?\\s+)?${WB_L}(\\d{1,2})(?:[:h](\\d{2})|h)${WB_R}`,
      'i'
    );
    const tMatch = singleTimeRegex.exec(remainder);
    if (tMatch) {
      const h = Number(tMatch[1]);
      const m = tMatch[2] ? Number(tMatch[2]) : 0;
      if (h >= 0 && h <= 23 && m >= 0 && m <= 59) {
        params.time = formatClock(h, m);
        remainder = remainder.replace(tMatch[0], ' ');
      }
    }
  }

  // 4. Date expressions
  const depAmanha = new RegExp(`${WB_L}depois\\s+de\\s+amanh[aã]${WB_R}`, 'i');
  const amanha = new RegExp(`${WB_L}amanh[aã]${WB_R}`, 'i');
  const hoje = new RegExp(`${WB_L}hoje${WB_R}`, 'i');
  const semanaQueVem = new RegExp(`${WB_L}semana\\s+que\\s+vem${WB_R}`, 'i');
  const emNDias = new RegExp(`${WB_L}em\\s+(\\d{1,3})\\s+dias?${WB_R}`, 'i');
  const fullSlashDate = /\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/;
  const shortSlashDate = /\b(\d{1,2})\/(\d{1,2})\b/;
  const diaN = new RegExp(`${WB_L}dia\\s+(\\d{1,2})${WB_R}`, 'i');

  if (depAmanha.test(remainder)) {
    params.date = addDaysISO(todayIso, 2);
    params.dateLabel = 'depois de amanhã';
    remainder = remainder.replace(depAmanha, ' ');
  } else if (amanha.test(remainder)) {
    params.date = addDaysISO(todayIso, 1);
    params.dateLabel = 'amanhã';
    remainder = remainder.replace(amanha, ' ');
  } else if (hoje.test(remainder)) {
    params.date = todayIso;
    params.dateLabel = 'hoje';
    remainder = remainder.replace(hoje, ' ');
  } else if (semanaQueVem.test(remainder)) {
    params.date = addDaysISO(todayIso, 7);
    params.dateLabel = 'semana que vem';
    remainder = remainder.replace(semanaQueVem, ' ');
  } else if (emNDias.test(remainder)) {
    const m = emNDias.exec(remainder)!;
    const n = Number(m[1]);
    params.date = addDaysISO(todayIso, n);
    params.dateLabel = `em ${n} ${n === 1 ? 'dia' : 'dias'}`;
    remainder = remainder.replace(emNDias, ' ');
  } else if (fullSlashDate.test(remainder)) {
    const m = fullSlashDate.exec(remainder)!;
    const dd = Math.min(31, Math.max(1, Number(m[1])));
    const mm = Math.min(12, Math.max(1, Number(m[2])));
    const yyyy = Number(m[3]);
    params.date = `${yyyy}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
    params.dateLabel = m[0];
    remainder = remainder.replace(fullSlashDate, ' ');
  } else if (shortSlashDate.test(remainder)) {
    const m = shortSlashDate.exec(remainder)!;
    const dd = Math.min(31, Math.max(1, Number(m[1])));
    const mm = Math.min(12, Math.max(1, Number(m[2])));
    const yyyy = Number(todayIso.slice(0, 4));
    const candidate = `${yyyy}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
    params.date = candidate < todayIso ? `${yyyy + 1}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}` : candidate;
    params.dateLabel = m[0];
    remainder = remainder.replace(shortSlashDate, ' ');
  } else if (diaN.test(remainder)) {
    const m = diaN.exec(remainder)!;
    const dayNum = Math.min(31, Math.max(1, Number(m[1])));
    const dt = parseDateISO(todayIso);
    let year = dt.getFullYear();
    let month = dt.getMonth() + 1;
    if (dayNum < dt.getDate()) {
      month += 1;
      if (month > 12) {
        month = 1;
        year += 1;
      }
    }
    params.date = `${year}-${String(month).padStart(2, '0')}-${String(dayNum).padStart(2, '0')}`;
    params.dateLabel = `dia ${dayNum}`;
    remainder = remainder.replace(diaN, ' ');
  } else {
    for (const wp of WEEKDAY_PATTERNS) {
      if (wp.regex.test(remainder)) {
        params.date = nextWeekdayIso(todayIso, wp.dow);
        params.dateLabel = wp.label;
        remainder = remainder.replace(wp.regex, ' ');
        break;
      }
    }
  }

  // 5. Dashboard range detection
  const normRaw = normalizeQuery(rawQuery);
  if (/\bhoje\b/.test(normRaw)) params.range = 'day';
  else if (/\bsemana\b/.test(normRaw)) params.range = 'week';
  else if (/\bmes\b/.test(normRaw)) params.range = 'month';
  else if (/\bciclo\b/.test(normRaw)) params.range = 'cycle';
  else if (/\btudo\b/.test(normRaw)) params.range = 'all';

  return { params, remainder };
}

export function parseParams(q: string, ctx: ActionRankContext = {}): ParsedActionParams {
  const { params, remainder } = extractParamsAndRemainder(q, ctx);
  const rawQuery = params.rawQuery;

  // 6. Subject / Area match (without stripping "estudar química" from task title later)
  const activeSubjects = (ctx.subjects || []).filter((s) => !s.deleted_at && !s.archived);
  const normRemWords = normalizeQuery(remainder).split(' ').filter(Boolean);

  let matchedSubText: string | null = null;
  for (const sub of activeSubjects) {
    const normSub = normalizeQuery(sub.name);
    if (!normSub) continue;
    const subWords = normSub.split(' ');
    if (normalizeQuery(rawQuery).includes(normSub)) {
      params.subject = { id: sub.id, name: sub.name, area: sub.area, color: sub.color };
      matchedSubText = normSub;
      break;
    }
    if (subWords.length === 1) {
      const hit = normRemWords.find((w) => w.length >= 3 && normSub.startsWith(w));
      if (hit) {
        params.subject = { id: sub.id, name: sub.name, area: sub.area, color: sub.color };
        matchedSubText = hit;
        break;
      }
    }
  }

  if (!params.subject) {
    for (const hint of AREA_SUBJECT_HINTS) {
      for (const kw of hint.keywords) {
        if (normRemWords.includes(kw) || (kw.length >= 4 && normRemWords.some((w) => w.length >= 4 && kw.startsWith(w)))) {
          params.subject = { id: null, name: hint.defaultName, area: hint.area };
          matchedSubText = kw;
          break;
        }
      }
      if (params.subject) break;
    }
  }

  // 7. Extract generic title (computed for a default set or action-refined later)
  params.title = computeRemainderTitle(remainder, [], matchedSubText);
  return params;
}

function computeRemainderTitle(
  remainderRaw: string,
  actionWordSet: readonly string[],
  matchedSubText: string | null
): string | undefined {
  const tokensRaw = remainderRaw.trim().split(/\s+/).filter(Boolean);
  if (tokensRaw.length === 0) return undefined;

  const actionSet = new Set(actionWordSet.map((w) => normalizeQuery(w)));
  const subNorm = matchedSubText ? normalizeQuery(matchedSubText) : '';
  const kept: string[] = [];

  for (let i = 0; i < tokensRaw.length; i++) {
    const rawWord = tokensRaw[i];
    const clean = normalizeQuery(rawWord);
    if (!clean) continue;

    // Leading polite filler or stop words when nothing kept yet
    if (kept.length === 0 && (STOP_WORDS.has(clean) || clean === 'para')) {
      continue;
    }

    // Remove action verb tokens only if at the beginning or known command verb of the action
    const isVerb = detectTokenVerbs(clean).length > 0;
    if (kept.length === 0 && isVerb && !['estudar', 'revisar', 'ler', 'fazer', 'escrever', 'resolver'].includes(clean)) {
      continue;
    }
    // Wait: what about "estudar matemática" vs "estudar química" in "nova tarefa estudar química"?
    // When preceded by tarefa/lembrete, "nova" and "tarefa" are skipped, then "estudar" IS NOT skipped because it's part of title!
    if (kept.length === 0 && (clean === 'estudar' || clean === 'fazer' || clean === 'escrever') && actionSet.has(clean)) {
      continue;
    }

    // Remove action noun/keyword words when at leading edge
    if (kept.length === 0 && actionSet.has(clean)) {
      continue;
    }
    // Also remove trailing noun keywords if e.g. "redacao nova"
    if (actionSet.has(clean) && !['estudar', 'revisar', 'ler'].includes(clean)) {
      continue;
    }

    // If preceded by "de"/"em"/"na" AND matches subject ("erro de matemática", "timer de física"), drop subject phrase
    const prevRaw = i > 0 ? normalizeQuery(tokensRaw[i - 1]) : '';
    if (subNorm && (clean === subNorm || subNorm.startsWith(clean)) && ['de', 'em', 'na', 'no', 'sobre'].includes(prevRaw)) {
      // Also pop the trailing preposition we kept
      if (kept.length > 0 && ['de', 'em', 'na', 'no', 'sobre'].includes(normalizeQuery(kept[kept.length - 1]))) {
        kept.pop();
      }
      continue;
    }

    kept.push(rawWord);
  }

  // Trim trailing stop-prepositions
  while (kept.length > 0 && STOP_WORDS.has(normalizeQuery(kept[kept.length - 1]))) {
    kept.pop();
  }

  const joined = kept.join(' ').trim();
  return joined ? capitalizeSentence(joined) : undefined;
}

function getDefaultSubjectId(deps: ActionRunDeps, parsedSubject?: ParsedSubjectMatch): Promise<number | null> {
  if (parsedSubject?.id) return Promise.resolve(parsedSubject.id);
  const existing = (deps.subjects || []).filter((s) => !s.deleted_at && !s.archived);
  if (existing.length > 0) {
    if (parsedSubject) {
      const byArea = existing.find((s) => s.area === parsedSubject.area);
      if (byArea) return Promise.resolve(byArea.id);
    }
    return Promise.resolve(existing[0].id);
  }
  return deps.api
    .get<Subject[]>('/subjects')
    .then((list) => {
      const active = list.filter((s) => !s.deleted_at && !s.archived);
      if (parsedSubject) {
        const byName = active.find((s) => normalizeQuery(s.name) === normalizeQuery(parsedSubject.name));
        if (byName) return byName.id;
        const byArea = active.find((s) => s.area === parsedSubject.area);
        if (byArea) return byArea.id;
      }
      return active[0]?.id ?? null;
    })
    .catch(() => null);
}

function dispatchAfterNav(navigate: (to: string) => void, route: string, eventName: string, prefill?: unknown) {
  navigate(route);
  if (typeof window !== 'undefined') {
    window.setTimeout(() => {
      window.dispatchEvent(new CustomEvent(eventName, { detail: { prefill } }));
    }, 60);
  }
}

export const ACTIONS: ActionDefinition[] = [
  // ============ CRIAR ============
  {
    id: 'new-task',
    label: 'Nova tarefa',
    subtitle: 'Adicionar ao To-Do ou criar direto com Enter',
    group: 'Criar',
    icon: 'CheckSquare',
    verbs: ['create'],
    nouns: NOUN_SYNONYMS.tarefa,
    params: ['title', 'date', 'time', 'duration', 'subject'],
    quick: true,
    primaryRankBoost: 8,
    run: async (deps, params) => {
      const todayIso = deps.todayIso || computeStudyDay(Date.now(), 5);
      if (params.title) {
        const subjectId = await getDefaultSubjectId(deps, params.subject);
        if (subjectId) {
          const created = await deps.api.post<{ id: number; title: string }>('/tasks', {
            subject_id: subjectId,
            title: params.title,
            date: params.date || todayIso,
            start_time: params.time ?? null,
            duration_min: params.duration ?? null,
            priority: 'medium',
          });
          deps.bumpData();
          deps.pushToast({
            message: 'Tarefa criada',
            tone: 'success',
            durationMs: 5000,
            undoAction: async () => {
              await deps.api.del(`/tasks/${created.id}`);
              deps.bumpData();
            },
          });
          return;
        }
      }
      dispatchAfterNav(deps.navigate, '/todo', 'enemhub:new-task', params);
    },
  },
  {
    id: 'new-event',
    label: 'Novo evento',
    subtitle: 'Agendar no Calendário (ou criar direto com data)',
    group: 'Criar',
    icon: 'CalendarPlus',
    verbs: ['create'],
    nouns: NOUN_SYNONYMS.evento,
    params: ['title', 'date', 'time', 'endTime'],
    quick: true,
    primaryRankBoost: 8,
    run: async (deps, params) => {
      if (params.title && params.date) {
        const created = await deps.api.post<{ id: number; title: string }>('/events', {
          title: params.title,
          start_date: params.date,
          end_date: params.date,
          all_day: !params.time,
          start_time: params.time ?? null,
          end_time: params.endTime ?? null,
          category: 'pessoal',
        });
        deps.bumpData();
        deps.pushToast({
          message: 'Evento criado',
          tone: 'success',
          durationMs: 5000,
          undoAction: async () => {
            await deps.api.del(`/events/${created.id}`);
            deps.bumpData();
          },
        });
        return;
      }
      dispatchAfterNav(deps.navigate, '/calendario', 'enemhub:new-event', params);
    },
  },
  {
    id: 'new-schedule-block',
    label: 'Novo bloco no cronograma semanal',
    subtitle: 'Adicionar matéria, simulado, correção ou redação na semana',
    group: 'Criar',
    icon: 'CalendarDays',
    verbs: ['create'],
    nouns: [...NOUN_SYNONYMS.cronogramaSemanal, 'bloco semanal', 'bloco de estudo'],
    params: ['title', 'subject'],
    primaryRankBoost: 11,
    run: (deps, params) => {
      dispatchAfterNav(deps.navigate, '/cronograma', 'enemhub:new-schedule-block', params);
    },
  },
  {
    id: 'new-essay',
    label: 'Nova redação',
    subtitle: 'Cadastrar tema, banca ou folha da redação',
    group: 'Criar',
    icon: 'FileText',
    verbs: ['create'],
    nouns: NOUN_SYNONYMS.redacao,
    params: ['title'],
    primaryRankBoost: 8,
    run: (deps, params) => {
      dispatchAfterNav(deps.navigate, '/redacoes', 'enemhub:new-essay', params);
    },
  },
  {
    id: 'new-essay-fuvest',
    label: 'Nova redação FUVEST',
    subtitle: 'Cadastrar redação com os 4 critérios ponderados da FUVEST (0–50)',
    group: 'Criar',
    icon: 'FileText',
    verbs: ['create'],
    nouns: ['redacao fuvest', 'redacao usp', 'proposta fuvest'],
    extraKeywords: ['adicionar redacao fuvest', 'nova redacao fuvest', 'criar redacao fuvest'],
    params: ['title'],
    primaryRankBoost: 6,
    run: (deps, params) => {
      dispatchAfterNav(deps.navigate, '/redacoes', 'enemhub:new-essay', {
        ...params,
        board: 'FUVEST',
        origin: 'fuvest_past',
      });
    },
  },
  {
    id: 'new-grader',
    label: 'Novo corretor',
    subtitle: 'Cadastrar professor, plataforma ou corretor',
    group: 'Criar',
    icon: 'UserPlus',
    verbs: ['create'],
    nouns: NOUN_SYNONYMS.corretor,
    params: ['title'],
    primaryRankBoost: 8,
    run: (deps, params) => {
      dispatchAfterNav(deps.navigate, '/redacoes', 'enemhub:new-grader', params);
    },
  },
  {
    id: 'new-exam',
    label: 'Novo simulado',
    subtitle: 'Registrar resultado de simulado ou prova',
    group: 'Criar',
    icon: 'ClipboardCheck',
    verbs: ['create', 'start'],
    nouns: NOUN_SYNONYMS.simulado,
    extraKeywords: ['fazer simulado', 'registrar prova', 'lancar prova'],
    params: ['title', 'date'],
    primaryRankBoost: 8,
    run: (deps, params) => {
      dispatchAfterNav(deps.navigate, '/simulados', 'enemhub:new-exam', params);
    },
  },
  {
    id: 'new-exam-fuvest',
    label: 'Registrar prova ou simulado FUVEST',
    subtitle: 'Abrir cadastro FUVEST (1ª fase, 2ª fase D1/D2 ou simulado)',
    group: 'Criar',
    icon: 'GraduationCap',
    verbs: ['create', 'start'],
    nouns: ['prova fuvest', 'simulado fuvest', 'primeira fase fuvest', 'segunda fase fuvest'],
    extraKeywords: ['registrar prova fuvest', 'lancar prova fuvest', 'novo simulado fuvest', 'fazer simulado fuvest'],
    params: ['title', 'date'],
    primaryRankBoost: 6,
    run: (deps, params) => {
      dispatchAfterNav(deps.navigate, '/simulados', 'enemhub:new-exam', {
        ...params,
        board: 'FUVEST',
      });
    },
  },
  {
    id: 'new-custom-exam-template',
    label: 'Criar modelo personalizado de prova',
    subtitle: 'Montar prova ou simulado com seções, pesos, cortes e redação própria',
    group: 'Criar',
    icon: 'Sparkles',
    verbs: ['create', 'start'],
    nouns: ['modelo personalizado', 'prova personalizada', 'simulado personalizado', 'concurso', 'vestibular personalizado', 'certificacao'],
    extraKeywords: ['criar modelo', 'novo modelo', 'montar prova', 'custom exam', 'cebraspe', 'fgv', 'fcc'],
    params: ['title'],
    primaryRankBoost: 7,
    run: (deps) => {
      dispatchAfterNav(deps.navigate, '/simulados', 'enemhub:custom-exam-create', {});
    },
  },
  {
    id: 'new-book',
    label: 'Novo livro',
    subtitle: 'Adicionar obra ao acervo de leituras',
    group: 'Criar',
    icon: 'BookOpen',
    verbs: ['create'],
    nouns: NOUN_SYNONYMS.livro,
    params: ['title'],
    primaryRankBoost: 8,
    run: (deps, params) => {
      dispatchAfterNav(deps.navigate, '/leituras', 'enemhub:new-book', params);
    },
  },
  {
    id: 'new-highlight',
    label: 'Novo destaque',
    subtitle: 'Registrar citação ou fichamento de livro',
    group: 'Criar',
    icon: 'Highlighter',
    verbs: ['create'],
    nouns: NOUN_SYNONYMS.destaque,
    params: ['title'],
    primaryRankBoost: 6,
    run: (deps, params) => {
      dispatchAfterNav(deps.navigate, '/leituras', 'enemhub:new-highlight', params);
    },
  },
  {
    id: 'new-repertoire',
    label: 'Novo repertório',
    subtitle: 'Salvar referência sociocultural para redações',
    group: 'Criar',
    icon: 'Quote',
    verbs: ['create'],
    nouns: NOUN_SYNONYMS.repertorio,
    params: ['title'],
    primaryRankBoost: 6,
    run: (deps, params) => {
      dispatchAfterNav(deps.navigate, '/repertorios', 'enemhub:new-repertoire', params);
    },
  },
  {
    id: 'new-axis',
    label: 'Novo eixo temático',
    subtitle: 'Criar eixo para agrupar repertórios e temas',
    group: 'Criar',
    icon: 'Layers',
    verbs: ['create'],
    nouns: NOUN_SYNONYMS.eixo,
    params: ['title'],
    primaryRankBoost: 6,
    run: (deps, params) => {
      dispatchAfterNav(deps.navigate, '/repertorios', 'enemhub:new-axis', params);
    },
  },
  {
    id: 'new-subject',
    label: 'Nova matéria',
    subtitle: 'Criar disciplina no Timer e Planejamento',
    group: 'Criar',
    icon: 'BookMarked',
    verbs: ['create'],
    nouns: NOUN_SYNONYMS.materia,
    params: ['title'],
    primaryRankBoost: 6,
    run: (deps, params) => {
      dispatchAfterNav(deps.navigate, '/timer', 'enemhub:new-subject', params);
    },
  },
  {
    id: 'new-error',
    label: 'Novo erro',
    subtitle: 'Registrar questão no Caderno de Erros',
    group: 'Criar',
    icon: 'AlertCircle',
    verbs: ['create'],
    nouns: NOUN_SYNONYMS.erro,
    params: ['title', 'subject', 'date'],
    primaryRankBoost: 10,
    run: (deps, params) => {
      dispatchAfterNav(deps.navigate, '/erros', 'enemhub:new-error', params);
    },
  },
  {
    id: 'open-quick-mentor-error',
    label: 'Errei uma questão agora (Mentor)',
    subtitle: 'Diagnóstico guiado + plano de ação imediato para questão isolada',
    group: 'Criar',
    icon: 'Sparkles',
    verbs: ['create', 'open'],
    nouns: ['diagnostico mentor', 'mentor erro', 'ajuda mentor questao', 'o que fazer quando errar'],
    extraKeywords: ['errei agora mentor', 'mentor errei', 'reteste questao', 'corrigir questao no mentor'],
    params: ['title', 'subject'],
    primaryRankBoost: 5,
    run: (deps, params) => {
      dispatchAfterNav(deps.navigate, '/mentor', 'nexo:open-quick-mentor-error', params);
    },
  },
  {
    id: 'new-content-review',
    label: 'Nova revisão de conteúdo',
    subtitle: 'Registrar lista de questões e agendar revisão espaçada',
    group: 'Criar',
    icon: 'RotateCcw',
    verbs: ['create'],
    nouns: NOUN_SYNONYMS.revisaoConteudos,
    params: ['title', 'subject'],
    primaryRankBoost: 5,
    run: (deps, params) => {
      dispatchAfterNav(deps.navigate, '/revisao-conteudos', 'enemhub:new-content-review', params);
    },
  },
  {
    id: 'log-question-streak',
    label: 'Registrar questões de hoje',
    subtitle: 'Atualizar quantidade feita na Ofensiva de Questões',
    group: 'Criar',
    icon: 'Flame',
    verbs: ['create'],
    nouns: NOUN_SYNONYMS.ofensivaQuestoes,
    extraKeywords: ['questões', 'meta diária', 'ofensiva', 'planilha questões'],
    params: [],
    primaryRankBoost: 8,
    run: (deps) => {
      deps.navigate('/ofensiva?logToday=1');
    },
  },
  {
    id: 'new-dday',
    label: 'Novo D-day',
    subtitle: 'Criar contagem regressiva para prova importante',
    group: 'Criar',
    icon: 'Flag',
    verbs: ['create'],
    nouns: NOUN_SYNONYMS.dday,
    extraKeywords: ['data da prova', 'contagem regressiva'],
    params: ['title', 'date'],
    primaryRankBoost: 12,
    run: (deps, params) => {
      dispatchAfterNav(deps.navigate, '/contagem', 'enemhub:new-dday', params);
    },
  },
  {
    id: 'new-checkin',
    label: 'Novo check-in',
    subtitle: 'Registrar sono, energia e disposição de hoje',
    group: 'Criar',
    icon: 'Moon',
    verbs: ['create', 'open'],
    nouns: NOUN_SYNONYMS.checkin,
    extraKeywords: ['como dormi', 'registrar sono'],
    params: ['date'],
    primaryRankBoost: 10,
    run: (deps, params) => {
      dispatchAfterNav(deps.navigate, '/rendimento', 'enemhub:new-checkin', params);
    },
  },
  {
    id: 'new-manual-session',
    label: 'Registrar sessão de estudo manual',
    subtitle: 'Lançar tempo estudado fora do cronômetro',
    group: 'Criar',
    icon: 'Clock',
    verbs: ['create'],
    nouns: NOUN_SYNONYMS.sessaoEstudo,
    params: ['subject', 'duration', 'date'],
    primaryRankBoost: 5,
    run: (deps, params) => {
      dispatchAfterNav(deps.navigate, '/timer', 'enemhub:new-manual-session', params);
    },
  },
  {
    id: 'new-practice-log',
    label: 'Registrar questões avulsas',
    subtitle: 'Anotar acertos e erros de listas, livros ou plataformas fora de simulados',
    group: 'Criar',
    icon: 'CheckSquare',
    verbs: ['create'],
    nouns: ['questoes', 'questao', 'pratica', 'lista', 'exercicios', 'acertos'],
    extraKeywords: ['registrar questoes', 'fazer questoes', 'pratica diaria', 'bateria de questoes'],
    primaryRankBoost: 9,
    run: () => {
      window.dispatchEvent(new CustomEvent('nexo:open-practice-log'));
    },
  },
  {
    id: 'open-dayoff',
    label: 'Marcar dia de folga',
    subtitle: 'Proteger sequência marcando dia livre',
    group: 'Criar',
    icon: 'Coffee',
    verbs: ['create'],
    nouns: NOUN_SYNONYMS.folga,
    extraKeywords: ['marcar dia livre', 'dia livre', 'folga'],
    params: ['date'],
    primaryRankBoost: 12,
    run: (deps, params) => {
      const targetDate = params.date || deps.todayIso || computeStudyDay(Date.now(), 5);
      if (deps.setDayDrawerDate) {
        deps.setDayDrawerDate(targetDate);
      } else {
        dispatchAfterNav(deps.navigate, '/timer', 'enemhub:open-dayoff', { date: targetDate });
      }
    },
  },
  {
    id: 'new-library-item',
    label: 'Novo item na biblioteca',
    subtitle: 'Salvar resumo, link, PDF ou nota rápida',
    group: 'Criar',
    icon: 'FolderPlus',
    verbs: ['create'],
    nouns: NOUN_SYNONYMS.biblioteca,
    params: ['title'],
    primaryRankBoost: 4,
    run: (deps, params) => {
      dispatchAfterNav(deps.navigate, '/biblioteca', 'enemhub:new-library-item', params);
    },
  },
  {
    id: 'new-cycle',
    label: 'Novo ciclo ENEM',
    subtitle: 'Configurar ciclo ou datas do próximo ENEM',
    group: 'Criar',
    icon: 'RefreshCw',
    verbs: ['create', 'config'],
    nouns: NOUN_SYNONYMS.ciclo,
    params: ['title'],
    primaryRankBoost: 5,
    run: (deps) => {
      deps.navigate('/ajustes?section=ciclo');
    },
  },

  // ============ TIMER ============
  {
    id: 'start-timer',
    label: 'Iniciar timer',
    subtitle: 'Começar sessão de estudo no cronômetro',
    group: 'Timer',
    icon: 'Play',
    verbs: ['start'],
    nouns: NOUN_SYNONYMS.timer,
    extraKeywords: ['estudar', 'comecar estudar'],
    params: ['subject'],
    primaryRankBoost: 10,
    isAvailable: (ctx) => !ctx.runningTimer,
    run: async (deps, params) => {
      const subjectId = await getDefaultSubjectId(deps, params.subject);
      if (subjectId) {
        await deps.startTimer(subjectId);
        deps.navigate('/timer');
        return;
      }
      deps.navigate('/timer');
    },
  },
  {
    id: 'pause-timer',
    label: 'Pausar timer',
    subtitle: 'Pausar o cronômetro em andamento',
    group: 'Timer',
    icon: 'Pause',
    verbs: ['pause'],
    nouns: ['pausa', 'timer', 'cronometro', 'pomodoro'],
    primaryRankBoost: 12,
    isAvailable: (ctx) => Boolean(ctx.runningTimer && !ctx.runningTimer.paused_at),
    run: async (deps) => {
      await deps.pauseTimer();
    },
  },
  {
    id: 'resume-timer',
    label: 'Retomar timer',
    subtitle: 'Continuar sessão pausada',
    group: 'Timer',
    icon: 'Play',
    verbs: ['resume'],
    nouns: ['timer', 'cronometro', 'retomada'],
    primaryRankBoost: 12,
    isAvailable: (ctx) => Boolean(ctx.runningTimer && ctx.runningTimer.paused_at),
    run: async (deps) => {
      await deps.resumeTimer();
    },
  },
  {
    id: 'stop-timer',
    label: 'Parar e salvar timer',
    subtitle: 'Encerrar cronômetro e registrar bloco',
    group: 'Timer',
    icon: 'Square',
    verbs: ['stop'],
    nouns: ['timer', 'cronometro', 'sessao'],
    primaryRankBoost: 10,
    isAvailable: (ctx) => Boolean(ctx.runningTimer),
    run: async (deps) => {
      await deps.stopTimer();
    },
  },
  {
    id: 'open-focus-mode',
    label: 'Abrir Modo Foco',
    subtitle: 'Tela cheia sem distrações com Studicon',
    group: 'Timer',
    icon: 'Maximize2',
    verbs: ['open', 'start'],
    nouns: NOUN_SYNONYMS.modoFoco,
    primaryRankBoost: 6,
    run: (deps) => {
      if (deps.setFocusModeOpen) {
        deps.setFocusModeOpen(true);
      } else {
        deps.navigate('/timer');
      }
    },
  },
  {
    id: 'config-pomodoro',
    label: 'Configurar Pomodoro',
    subtitle: 'Ajustar duração dos blocos e pausas',
    group: 'Timer',
    icon: 'Timer',
    verbs: ['config', 'open'],
    nouns: ['pomodoro', 'blocos pomodoro', 'pausa pomodoro'],
    run: (deps) => {
      deps.navigate('/ajustes?section=pomodoro');
    },
  },

  // ============ ABRIR ============
  {
    id: 'open-home',
    label: 'Abrir Início',
    group: 'Abrir',
    icon: 'LayoutDashboard',
    verbs: ['open'],
    nouns: NOUN_SYNONYMS.inicio,
    run: (deps) => deps.navigate('/'),
  },
  {
    id: 'open-timer',
    label: 'Abrir Timer',
    group: 'Abrir',
    icon: 'Timer',
    verbs: ['open'],
    nouns: NOUN_SYNONYMS.timer,
    run: (deps) => deps.navigate('/timer'),
  },
  {
    id: 'open-todo',
    label: 'Abrir To-Do',
    group: 'Abrir',
    icon: 'CheckSquare',
    verbs: ['open'],
    nouns: NOUN_SYNONYMS.tarefa,
    run: (deps) => deps.navigate('/todo'),
  },
  {
    id: 'open-calendar',
    label: 'Abrir Calendário',
    group: 'Abrir',
    icon: 'Calendar',
    verbs: ['open'],
    nouns: ['calendario', 'agenda'],
    run: (deps) => deps.navigate('/calendario'),
  },
  {
    id: 'open-weekly-schedule',
    label: 'Abrir Cronograma Semanal',
    subtitle: 'Tabela semanal fixa, feedback, remanejamento e PDF',
    group: 'Abrir',
    icon: 'CalendarDays',
    verbs: ['open', 'config', 'create'],
    nouns: NOUN_SYNONYMS.cronogramaSemanal,
    primaryRankBoost: 12,
    run: (deps) => deps.navigate('/cronograma'),
  },
  {
    id: 'open-exams',
    label: 'Abrir Simulados',
    group: 'Abrir',
    icon: 'ClipboardCheck',
    verbs: ['open'],
    nouns: NOUN_SYNONYMS.simulado,
    run: (deps) => deps.navigate('/simulados'),
  },
  {
    id: 'open-past-exams',
    label: 'Abrir Provas Anteriores (ENEM / UniRV / UFG / FUVEST)',
    group: 'Abrir',
    icon: 'GraduationCap',
    verbs: ['open'],
    nouns: NOUN_SYNONYMS.provaAnterior,
    run: (deps) => deps.navigate('/enem'),
  },
  {
    id: 'open-fuvest-past',
    label: 'Abrir FUVEST (USP) — Provas, Fases & Nota Final',
    subtitle: '1ª Fase, 2ª Fase discursiva, calculadora em 1000 pontos e edições FUVEST',
    group: 'Abrir',
    icon: 'GraduationCap',
    verbs: ['open'],
    nouns: ['fuvest', 'usp', 'primeira fase', 'segunda fase', '2a fase', '2 fase', 'nota final fuvest'],
    extraKeywords: ['vestibular fuvest', 'provas fuvest', 'calculadora fuvest', 'calculadora nota final fuvest'],
    primaryRankBoost: 11,
    run: (deps) => deps.navigate('/enem?board=fuvest'),
  },
  {
    id: 'open-essays',
    label: 'Abrir Redações',
    group: 'Abrir',
    icon: 'FileText',
    verbs: ['open'],
    nouns: NOUN_SYNONYMS.redacao,
    run: (deps) => deps.navigate('/redacoes'),
  },
  {
    id: 'open-readings',
    label: 'Abrir Leituras',
    group: 'Abrir',
    icon: 'BookOpen',
    verbs: ['open'],
    nouns: NOUN_SYNONYMS.livro,
    run: (deps) => deps.navigate('/leituras'),
  },
  {
    id: 'open-repertoires',
    label: 'Abrir Repertórios e Eixos',
    group: 'Abrir',
    icon: 'Quote',
    verbs: ['open'],
    nouns: [...NOUN_SYNONYMS.repertorio, ...NOUN_SYNONYMS.eixo],
    run: (deps) => deps.navigate('/repertorios'),
  },
  {
    id: 'open-errors',
    label: 'Abrir Caderno de Erros',
    group: 'Abrir',
    icon: 'AlertCircle',
    verbs: ['open'],
    nouns: NOUN_SYNONYMS.erro,
    run: (deps) => deps.navigate('/erros'),
  },
  {
    id: 'open-mentor',
    label: 'Abrir Mentor de Correção',
    subtitle: 'Correção guiada de simulados, diagnóstico, retestes D+3/D+10/D+30 e regras de prova',
    group: 'Abrir',
    icon: 'Sparkles',
    verbs: ['open', 'start'],
    nouns: NOUN_SYNONYMS.mentor,
    extraKeywords: ['como corrigir simulado', 'mentor estudos', 'checklist prova'],
    primaryRankBoost: 9,
    run: (deps) => deps.navigate('/mentor'),
  },
  {
    id: 'open-syllabus',
    label: 'Abrir Conteúdos e Raio-X',
    group: 'Abrir',
    icon: 'Compass',
    verbs: ['open'],
    nouns: NOUN_SYNONYMS.conteudos,
    run: (deps) => deps.navigate('/conteudos'),
  },
  {
    id: 'open-planner',
    label: 'Abrir Plano Adaptativo e Nota de Corte',
    subtitle: 'O que estudar hoje, agenda semanal e projeção de desempenho',
    group: 'Abrir',
    icon: 'Compass',
    verbs: ['open', 'create'],
    nouns: NOUN_SYNONYMS.planoAdaptativo,
    primaryRankBoost: 10,
    run: (deps) => deps.navigate('/plano'),
  },
  {
    id: 'open-reviews',
    label: 'Abrir Flashcards',
    subtitle: 'Baralhos, erros pendentes e repertórios em SM-2',
    group: 'Abrir',
    icon: 'RotateCcw',
    verbs: ['open'],
    nouns: NOUN_SYNONYMS.revisoes,
    run: (deps) => deps.navigate('/revisoes'),
  },
  {
    id: 'open-content-reviews',
    label: 'Abrir Revisão de Conteúdos',
    subtitle: 'Lembretes espaçados por acertos em listas e cronograma',
    group: 'Abrir',
    icon: 'CalendarDays',
    verbs: ['open'],
    nouns: NOUN_SYNONYMS.revisaoConteudos,
    primaryRankBoost: 10,
    run: (deps) => deps.navigate('/revisao-conteudos'),
  },
  {
    id: 'open-frentes',
    label: 'Abrir Frentes de Estudo',
    subtitle: 'Organize matérias em Frente A, Frente B, Frente C ligadas ao edital',
    group: 'Abrir',
    icon: 'Layers',
    verbs: ['open', 'create'],
    nouns: ['frente', 'frentes', 'frente a', 'frente b', 'frente c', 'divisao materias'],
    primaryRankBoost: 10,
    run: (deps) => deps.navigate('/frentes'),
  },
  {
    id: 'open-question-streak',
    label: 'Abrir Ofensiva de Questões',
    subtitle: 'Meta diária mensal e grade de questões 1–31',
    group: 'Abrir',
    icon: 'Flame',
    verbs: ['open'],
    nouns: NOUN_SYNONYMS.ofensivaQuestoes,
    primaryRankBoost: 9,
    run: (deps) => deps.navigate('/ofensiva'),
  },
  {
    id: 'open-library',
    label: 'Abrir Biblioteca',
    group: 'Abrir',
    icon: 'Library',
    verbs: ['open'],
    nouns: NOUN_SYNONYMS.biblioteca,
    run: (deps) => deps.navigate('/biblioteca'),
  },
  {
    id: 'open-statistics',
    label: 'Abrir Estatísticas',
    subtitle: 'Gráficos de evolução, horas e simulados',
    group: 'Abrir',
    icon: 'BarChart3',
    verbs: ['open'],
    nouns: NOUN_SYNONYMS.estatisticas,
    primaryRankBoost: 10,
    run: (deps) => deps.navigate('/estatisticas'),
  },
  {
    id: 'open-yield',
    label: 'Abrir Sono e Rendimento',
    group: 'Abrir',
    icon: 'TrendingUp',
    verbs: ['open'],
    nouns: ['rendimento', 'sono rendimento', 'fadiga', 'carga pre prova'],
    run: (deps) => deps.navigate('/rendimento'),
  },
  {
    id: 'open-backup',
    label: 'Abrir Backup',
    group: 'Abrir',
    icon: 'HardDrive',
    verbs: ['open'],
    nouns: ['tela backup', 'historico backup'],
    run: (deps) => deps.navigate('/backup'),
  },
  {
    id: 'open-settings',
    label: 'Abrir Ajustes',
    group: 'Abrir',
    icon: 'Settings',
    verbs: ['open', 'config'],
    nouns: NOUN_SYNONYMS.ajustes,
    run: (deps) => deps.navigate('/ajustes'),
  },
  {
    id: 'open-trash',
    label: 'Abrir Lixeira',
    group: 'Abrir',
    icon: 'Trash2',
    verbs: ['open'],
    nouns: NOUN_SYNONYMS.lixeira,
    run: (deps) => deps.navigate('/lixeira'),
  },
  {
    id: 'open-how-it-works',
    label: 'Abrir Como Funciona',
    subtitle: 'Guia completo dos módulos, algoritmos e cronogramas',
    group: 'Abrir',
    icon: 'HelpCircle',
    verbs: ['open'],
    nouns: ['como funciona', 'guia do sistema', 'manual', 'ajuda', 'tutorial', 'explicacao', 'onboarding'],
    extraKeywords: ['como funciona cada parte', 'cronograma por tempo', 'guia nexo'],
    primaryRankBoost: 9,
    run: (deps) => deps.navigate('/como-funciona'),
  },
  {
    id: 'open-noise',
    label: 'Abrir Ruídos',
    subtitle: 'Sons ambientes, cores de ruído, binaurais e mixer offline',
    group: 'Abrir',
    icon: 'Volume2',
    verbs: ['open'],
    nouns: ['ruidos', 'ruido', 'som', 'sons', 'ambiente', 'chuva', 'marrom', 'branco', 'rosa', 'foco', 'ondas', 'mixer'],
    extraKeywords: ['barulho', 'som ambiente', 'ruido marrom', 'ruido branco', 'som de chuva', 'ilha do nexo'],
    primaryRankBoost: 10,
    run: (deps) => deps.navigate('/ruidos'),
  },
  {
    id: 'play-noise-rain',
    label: 'Tocar chuva leve',
    subtitle: 'Inicia o som de chuva leve em segundo plano',
    group: 'Abrir',
    icon: 'Volume2',
    verbs: ['start'],
    nouns: ['chuva', 'som de chuva', 'chuva leve', 'ruido chuva'],
    extraKeywords: ['tocar chuva', 'colocar chuva', 'ouvir chuva'],
    primaryRankBoost: 12,
    run: () => {
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('nexo:noise-action', { detail: { action: 'play', soundId: 'chuva_leve' } }));
      }
    },
  },
  {
    id: 'play-noise-brown',
    label: 'Tocar ruído marrom',
    subtitle: 'Inicia o ruído marrom contínuo em segundo plano',
    group: 'Abrir',
    icon: 'Volume2',
    verbs: ['start'],
    nouns: ['ruido marrom', 'marrom', 'brown noise'],
    extraKeywords: ['tocar marrom', 'tocar ruido marrom', 'ouvir marrom'],
    primaryRankBoost: 11,
    run: () => {
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('nexo:noise-action', { detail: { action: 'play', soundId: 'marrom' } }));
      }
    },
  },
  {
    id: 'pause-noise',
    label: 'Pausar ruídos',
    subtitle: 'Silencia imediatamente os sons ambientes em execução',
    group: 'Abrir',
    icon: 'Pause',
    verbs: ['stop', 'pause'],
    nouns: ['ruidos', 'ruido', 'som', 'sons', 'chuva', 'ambiente'],
    extraKeywords: ['parar som', 'pausar chuva', 'silenciar ruidos'],
    primaryRankBoost: 11,
    run: () => {
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('nexo:noise-action', { detail: { action: 'pause' } }));
      }
    },
  },

  // ============ GAMIFICAÇÃO ============
  {
    id: 'open-milestones',
    label: 'Marcos e Gamificação',
    subtitle: 'Missões do dia, conquistas, marcos e nível',
    group: 'Gamificação',
    icon: 'Trophy',
    verbs: ['open'],
    nouns: NOUN_SYNONYMS.gamificacao,
    primaryRankBoost: 10,
    run: (deps) => deps.navigate('/marcos'),
  },

  // ============ AJUSTES ============
  {
    id: 'toggle-theme',
    label: 'Alternar tema (claro / escuro)',
    group: 'Ajustes',
    icon: 'SunMoon',
    verbs: ['toggle', 'config'],
    nouns: NOUN_SYNONYMS.tema,
    extraKeywords: ['alternar tema', 'mudar tema', 'trocar tema'],
    primaryRankBoost: 8,
    run: (deps) => {
      const next = deps.isDark ? 'light' : 'dark';
      deps.setTheme(next);
      deps.pushToast({ message: next === 'dark' ? 'Tema escuro ativado' : 'Tema claro ativado', tone: 'info' });
    },
  },
  {
    id: 'set-theme-dark',
    label: 'Ativar tema escuro',
    group: 'Ajustes',
    icon: 'Moon',
    verbs: ['config', 'toggle', 'open'],
    nouns: NOUN_SYNONYMS.temaEscuro,
    extraKeywords: ['modo escuro', 'tema escuro', 'dark'],
    primaryRankBoost: 12,
    run: (deps) => {
      deps.setTheme('dark');
      deps.pushToast({ message: 'Tema escuro ativado', tone: 'info' });
    },
  },
  {
    id: 'set-theme-light',
    label: 'Ativar tema claro',
    group: 'Ajustes',
    icon: 'Sun',
    verbs: ['config', 'toggle', 'open'],
    nouns: NOUN_SYNONYMS.temaClaro,
    extraKeywords: ['modo claro', 'tema claro', 'light'],
    primaryRankBoost: 12,
    run: (deps) => {
      deps.setTheme('light');
      deps.pushToast({ message: 'Tema claro ativado', tone: 'info' });
    },
  },
  {
    id: 'config-accent',
    label: 'Mudar cor de destaque',
    group: 'Ajustes',
    icon: 'Palette',
    verbs: ['config', 'open'],
    nouns: NOUN_SYNONYMS.corDestaque,
    run: (deps) => deps.navigate('/ajustes?section=aparencia'),
  },
  {
    id: 'edit-widgets',
    label: 'Editar widgets do Dashboard',
    subtitle: 'Organizar, redimensionar ou ocultar cartões',
    group: 'Ajustes',
    icon: 'LayoutGrid',
    verbs: ['config', 'open'],
    nouns: NOUN_SYNONYMS.widgets,
    extraKeywords: ['editar widgets', 'personalizar dashboard'],
    primaryRankBoost: 10,
    run: (deps) => {
      dispatchAfterNav(deps.navigate, '/', 'enemhub:open-widgets-editor');
    },
  },
  {
    id: 'reset-widgets',
    label: 'Restaurar layout padrão do Dashboard',
    group: 'Ajustes',
    icon: 'RotateCcw',
    verbs: ['config'],
    nouns: NOUN_SYNONYMS.layoutPadrao,
    run: (deps) => {
      dispatchAfterNav(deps.navigate, '/', 'enemhub:reset-dashboard-layout');
    },
  },
  {
    id: 'set-dashboard-range',
    label: 'Mudar período do Dashboard',
    subtitle: 'Alternar filtro entre Hoje, Semana, Mês, Ciclo ou Tudo',
    group: 'Ajustes',
    icon: 'SlidersHorizontal',
    verbs: ['config'],
    nouns: ['periodo dashboard', 'filtro dashboard', 'mudar periodo'],
    params: ['range'],
    run: (deps, params) => {
      const targetRange = params.range || 'week';
      if (deps.setDashboardRange) {
        deps.setDashboardRange(targetRange);
      } else {
        dispatchAfterNav(deps.navigate, '/', 'enemhub:set-dashboard-range', { range: targetRange });
      }
      const names: Record<string, string> = { day: 'Hoje', week: 'Semana', month: 'Mês', cycle: 'Ciclo', all: 'Tudo' };
      deps.pushToast({ message: `Período do Dashboard: ${names[targetRange] || targetRange}`, tone: 'info' });
    },
  },
  {
    id: 'config-date-format',
    label: 'Ajustes > Data da Saudação',
    subtitle: 'Alterar formato, caixa e estilo da data no topo',
    group: 'Ajustes',
    icon: 'CalendarDays',
    verbs: ['config', 'open'],
    nouns: NOUN_SYNONYMS.formatoData,
    extraKeywords: ['mudar formato da data', 'data da saudacao'],
    primaryRankBoost: 12,
    run: (deps) => deps.navigate('/ajustes?section=data-saudacao'),
  },
  {
    id: 'config-student-name',
    label: 'Mudar nome do estudante',
    group: 'Ajustes',
    icon: 'User',
    verbs: ['config', 'open'],
    nouns: NOUN_SYNONYMS.nomeEstudante,
    run: (deps) => deps.navigate('/ajustes?section=perfil'),
  },
  {
    id: 'config-goals-hours',
    label: 'Ajustar meta diária e semanal',
    group: 'Ajustes',
    icon: 'Target',
    verbs: ['config', 'open'],
    nouns: NOUN_SYNONYMS.metaHoras,
    run: (deps) => deps.navigate('/ajustes?section=metas-horas'),
  },
  {
    id: 'config-exam-timers',
    label: 'Configurar cronômetros de simulados',
    subtitle: 'Duração padrão de ENEM, UniRV, UFG, FUVEST e sessões próprias',
    group: 'Ajustes',
    icon: 'Timer',
    verbs: ['config', 'open'],
    nouns: NOUN_SYNONYMS.cronometroProva,
    primaryRankBoost: 9,
    run: (deps) => deps.navigate('/ajustes?section=cronometros-provas'),
  },
  {
    id: 'toggle-timer-sound',
    label: 'Ligar / desligar som do timer',
    group: 'Ajustes',
    icon: 'Volume2',
    verbs: ['toggle', 'config'],
    nouns: NOUN_SYNONYMS.somTimer,
    run: async (deps) => {
      const current = deps.settings?.timerSoundEnabled !== false;
      const next = !current;
      await deps.updateSettings({ timerSoundEnabled: next });
      deps.pushToast({ message: next ? 'Som do timer ativado' : 'Som do timer desativado', tone: 'info' });
    },
  },
  {
    id: 'install-pwa',
    label: 'Instalar aplicativo (PWA)',
    group: 'Ajustes',
    icon: 'Smartphone',
    verbs: ['open', 'config', 'create'],
    nouns: NOUN_SYNONYMS.pwa,
    run: () => {
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('enemhub:open-pwa-modal'));
      }
    },
  },

  // ============ DADOS ============
  {
    id: 'run-backup',
    label: 'Fazer backup agora',
    subtitle: 'Gerar cópia de segurança preventiva imediata',
    group: 'Dados',
    icon: 'Download',
    verbs: ['create', 'start', 'open'],
    nouns: NOUN_SYNONYMS.backup,
    extraKeywords: ['fazer backup agora', 'salvar dados', 'backup'],
    primaryRankBoost: 12,
    run: async (deps) => {
      try {
        await deps.api.post('/backups', { kind: 'manual' });
        await deps.refreshBackupStatus?.();
        deps.bumpData();
        deps.pushToast({
          message: 'Backup preventivo criado agora',
          tone: 'success',
          actionLabel: 'Abrir Backup',
          onAction: () => deps.navigate('/backup'),
        });
      } catch {
        deps.navigate('/backup');
      }
    },
  },
  {
    id: 'restore-backup',
    label: 'Restaurar backup',
    subtitle: 'Abrir tela de backups para escolher ponto de restauração',
    group: 'Dados',
    icon: 'HardDrive',
    verbs: ['open', 'config'],
    nouns: NOUN_SYNONYMS.restaurarBackup,
    run: (deps) => deps.navigate('/backup'),
  },
  {
    id: 'open-danger-zone',
    label: 'Zona de Perigo (Ajustes)',
    subtitle: 'Abrir seção de limpeza/reset em Ajustes com confirmação segura',
    group: 'Dados',
    icon: 'ShieldAlert',
    verbs: ['open', 'config'],
    nouns: NOUN_SYNONYMS.perigo,
    extraKeywords: ['apagar tudo', 'limpar dados', 'resetar dados'],
    primaryRankBoost: 12,
    run: (deps) => deps.navigate('/ajustes?section=zona-perigo'),
  },
];

function getStorageSafe(storage?: StorageLike | null): StorageLike | null {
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

export function getActionUsageMap(storage?: StorageLike | null): Record<string, { count: number; lastUsedAt: number }> {
  const s = getStorageSafe(storage);
  if (!s) return {};
  try {
    const raw = s.getItem(USAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, { count?: number; lastUsedAt?: number }>;
    if (!parsed || typeof parsed !== 'object') return {};
    const clean: Record<string, { count: number; lastUsedAt: number }> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (v && typeof v.count === 'number') {
        clean[k] = { count: v.count, lastUsedAt: Number(v.lastUsedAt || 0) };
      }
    }
    return clean;
  } catch {
    return {};
  }
}

export function recordActionUsage(id: string, storage?: StorageLike | null, now = Date.now()): void {
  const s = getStorageSafe(storage);
  if (!s) return;
  try {
    const map = getActionUsageMap(s);
    const prev = map[id];
    map[id] = {
      count: (prev?.count ?? 0) + 1,
      lastUsedAt: now,
    };
    s.setItem(USAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore storage errors
  }
}

function getAllNounWordsForAction(action: ActionDefinition): string[] {
  const words = new Set<string>();
  for (const phrase of [...action.nouns, ...(action.extraKeywords ?? [])]) {
    const norm = normalizeQuery(phrase);
    if (norm) {
      for (const w of norm.split(' ')) {
        if (w && !STOP_WORDS.has(w)) words.add(w);
      }
    }
  }
  for (const w of normalizeQuery(action.label).split(' ')) {
    if (w && !STOP_WORDS.has(w)) words.add(w);
  }
  return Array.from(words);
}

function scoreAction(
  action: ActionDefinition,
  normQuery: string,
  tokens: string[],
  queryVerbs: Set<ActionVerbKind>,
  baseParams: ParsedActionParams,
  usageCount: number
): number {
  const normLabel = normalizeQuery(action.label);
  if (normQuery === normLabel) {
    return 150 + Math.min(10, usageCount) + (action.primaryRankBoost ?? 0);
  }

  let score = 0;

  // Phrase-level exact match on multi-word nouns / extraKeywords (boosts specificity like "data da prova", "modo escuro", "dia livre")
  const normQueryStopFree = tokens.join(' ');
  const phrases = [...action.nouns, ...(action.extraKeywords ?? [])];
  let bestMultiPhraseBonus = 0;
  let bestNounPoints = 0;

  for (const rawPhrase of phrases) {
    const normPhrase = normalizeQuery(rawPhrase);
    if (!normPhrase) continue;
    const phraseTokens = normPhrase.split(' ').filter((w) => w && !STOP_WORDS.has(w));

    if (phraseTokens.length >= 2) {
      const cleanPhrase = phraseTokens.join(' ');
      if (normQuery.includes(normPhrase) || normQueryStopFree.includes(cleanPhrase)) {
        bestNounPoints = Math.max(bestNounPoints, 50);
        bestMultiPhraseBonus = Math.max(bestMultiPhraseBonus, 25);
        continue;
      }
      if (phraseTokens.every((pw) => tokens.some((qt) => matchSingleToken(qt, pw, 2) !== null))) {
        bestNounPoints = Math.max(bestNounPoints, 50);
        bestMultiPhraseBonus = Math.max(bestMultiPhraseBonus, 18);
        continue;
      }
    } else if (phraseTokens.length === 1) {
      const target = phraseTokens[0];
      for (const qt of tokens) {
        const m = matchSingleToken(qt, target, 2);
        if (m === 'exact') {
          bestNounPoints = Math.max(bestNounPoints, 50);
        } else if (m === 'prefix' || m === 'fuzzy') {
          bestNounPoints = Math.max(bestNounPoints, 35);
        }
      }
    }
  }

  score += bestNounPoints + bestMultiPhraseBonus;

  // Compatible verb (+30)
  const hasCompatibleVerb = action.verbs.some((v) => queryVerbs.has(v));
  if (hasCompatibleVerb) {
    score += 30;
  }

  // Label word matches (+10 each)
  const labelWords = normLabel.split(' ').filter((w) => w && !STOP_WORDS.has(w));
  for (const lw of labelWords) {
    if (tokens.some((qt) => matchSingleToken(qt, lw, 3) !== null)) {
      score += 10;
    }
  }

  // Extracted subject bonus for actions that accept subject param (e.g. "estudar matemática", "errei de física")
  if (action.params?.includes('subject') && baseParams.subject && hasCompatibleVerb) {
    score += 15;
  }

  if (score > 0) {
    score += Math.min(10, usageCount);
    // Slight preference boost when action accepts params found in query or has higher priority
    score += action.primaryRankBoost ?? 0;
  }

  return score;
}

export function rankActions(q: string, ctx: ActionRankContext = {}): RankActionsResult {
  const normQuery = normalizeQuery(q);
  const tokens = tokenize(q);
  const baseParams = parseParams(q, ctx);
  const usageMap = ctx.usageMap ?? {};
  const availableActions = ACTIONS.filter((a) => (a.isAvailable ? a.isAvailable(ctx) : true));

  if (!normQuery || tokens.length === 0) {
    return {
      items: [],
      hasActionVerb: false,
      verbOnly: false,
      verbKind: null,
      params: baseParams,
    };
  }

  const queryVerbs = detectQueryVerbs(q);
  const hasActionVerb = queryVerbs.size > 0;

  // Detect verb-only mode (e.g. "adicionar", "criar", "novo", "abrir")
  const nonVerbTokens = tokens.filter((tok) => detectTokenVerbs(tok).length === 0);
  const verbOnly = hasActionVerb && nonVerbTokens.length === 0;
  const primaryVerbKind: ActionVerbKind | null = queryVerbs.has('create')
    ? 'create'
    : (Array.from(queryVerbs)[0] ?? null);

  if (verbOnly && primaryVerbKind === 'create') {
    const createActions = availableActions
      .filter((a) => a.verbs.includes('create'))
      .map((action) => ({
        action,
        score: 40 + Math.min(10, usageMap[action.id]?.count ?? 0) + (action.primaryRankBoost ?? 0),
        params: baseParams,
        usageCount: usageMap[action.id]?.count ?? 0,
      }))
      .sort((a, b) => b.score - a.score || b.usageCount - a.usageCount)
      .slice(0, 8);

    return {
      items: createActions,
      hasActionVerb: true,
      verbOnly: true,
      verbKind: 'create',
      params: baseParams,
    };
  }

  const { remainder: cleanRemainder } = extractParamsAndRemainder(q, ctx);
  const scored: RankedActionItem[] = [];
  for (const action of availableActions) {
    const usageCount = usageMap[action.id]?.count ?? 0;
    const score = scoreAction(action, normQuery, tokens, queryVerbs, baseParams, usageCount);
    if (score >= 40) {
      const actionWords = getAllNounWordsForAction(action);
      const refinedTitle = computeRemainderTitle(
        cleanRemainder,
        actionWords,
        baseParams.subject ? baseParams.subject.name : null
      );

      scored.push({
        action,
        score,
        params: {
          ...baseParams,
          title: action.params?.includes('title') ? refinedTitle : undefined,
        },
        usageCount,
      });
    }
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (b.usageCount !== a.usageCount) return b.usageCount - a.usageCount;
    return a.action.label.localeCompare(b.action.label);
  });

  return {
    items: scored.slice(0, 5),
    hasActionVerb,
    verbOnly: false,
    verbKind: primaryVerbKind,
    params: baseParams,
  };
}

export async function runAction(
  action: ActionDefinition,
  params: ParsedActionParams,
  deps: ActionRunDeps,
  storage?: StorageLike | null
): Promise<void> {
  await action.run(deps, params);
  recordActionUsage(action.id, storage);
  deps.setSearchOpen(false);
}
