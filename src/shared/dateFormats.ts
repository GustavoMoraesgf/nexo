export type DateHeaderCase = 'title' | 'upper' | 'lower';

export interface DateHeaderSettings {
  dateHeaderFormat?: string | null;
  dateHeaderCustom?: string | null;
  dateHeaderCase?: DateHeaderCase | string | null;
  dateHeaderAbbrDot?: boolean | null;
}

export interface DateFormatPreset {
  id: string;
  label: string;
  pattern: string;
  forcedCase?: DateHeaderCase;
  forcedAbbrDot?: boolean;
  isCustom?: boolean;
}

export const DATE_TOKENS = [
  { token: '{dddd}', label: 'Dia extenso', example: 'sexta-feira' },
  { token: '{ddd}', label: 'Dia curto', example: 'sex' },
  { token: '{D}', label: 'Dia', example: '28' },
  { token: '{DD}', label: 'Dia 2 dígitos', example: '28' },
  { token: '{MMMM}', label: 'Mês extenso', example: 'novembro' },
  { token: '{MMM}', label: 'Mês curto', example: 'nov' },
  { token: '{MM}', label: 'Mês 2 dígitos', example: '11' },
  { token: '{M}', label: 'Mês', example: '11' },
  { token: '{YYYY}', label: 'Ano 4 dígitos', example: '2026' },
  { token: '{YY}', label: 'Ano 2 dígitos', example: '26' },
  { token: '{W}', label: 'Semana ISO', example: '48' },
  { token: '{DOY}', label: 'Dia do ano', example: '332' },
] as const;

const VALID_TOKEN_NAMES = new Set<string>(DATE_TOKENS.map((t) => t.token.slice(1, -1)));

const WEEKDAYS_FULL = [
  'domingo',
  'segunda-feira',
  'terça-feira',
  'quarta-feira',
  'quinta-feira',
  'sexta-feira',
  'sábado',
] as const;

const WEEKDAYS_SHORT = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'] as const;

const MONTHS_FULL = [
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

const MONTHS_SHORT = [
  'jan',
  'fev',
  'mar',
  'abr',
  'mai',
  'jun',
  'jul',
  'ago',
  'set',
  'out',
  'nov',
  'dez',
] as const;

export const DEFAULT_DATE_HEADER_FORMAT = 'sex-nov-28';

export const DATE_FORMAT_PRESETS: readonly DateFormatPreset[] = [
  { id: 'sex-nov-28', label: 'Compacto clássico', pattern: '{ddd} {MMM} {D}' },
  { id: 'sex-virgula-28-nov', label: 'Curto com vírgula', pattern: '{ddd}, {D} {MMM}' },
  { id: 'sexta-extenso-nov-28', label: 'Dia extenso e mês', pattern: '{dddd}, {MMMM} {D}' },
  { id: 'sexta-extenso-28-de', label: 'Extenso brasileiro', pattern: '{dddd}, {D} de {MMMM}' },
  { id: 'sexta-completo-ano', label: 'Completo com ano', pattern: '{dddd}, {D} de {MMMM} de {YYYY}' },
  { id: 'abreviado-ano', label: 'Abreviado com ano', pattern: '{ddd}, {D} {MMM} {YYYY}' },
  { id: 'sexta-curto', label: 'Extenso + mês curto', pattern: '{dddd}, {D} {MMM}' },
  { id: 'padrao-antigo', label: 'Padrão clássico com ponto', pattern: '{ddd}, {D} de {MMM} de {YYYY}', forcedAbbrDot: true },
  { id: 'dia-mes-extenso', label: 'Data por extenso', pattern: '{D} de {MMMM} de {YYYY}' },
  { id: 'dia-mes-so', label: 'Dia e mês extenso', pattern: '{D} de {MMMM}' },
  { id: 'mes-dia-ano', label: 'Mês na frente', pattern: '{MMMM} {D}, {YYYY}' },
  { id: 'numerica-completa', label: 'Numérica completa', pattern: '{DD}/{MM}/{YYYY}' },
  { id: 'numerica-curta', label: 'Numérica curta', pattern: '{DD}/{MM}' },
  { id: 'sex-numerica', label: 'Dia + numérica', pattern: '{ddd} {DD}/{MM}' },
  { id: 'sexta-numerica-ano', label: 'Extenso · numérica', pattern: '{dddd} · {DD}/{MM}/{YYYY}' },
  { id: 'editorial', label: 'Editorial invertido', pattern: '{D} · {MMMM} · {dddd}' },
  { id: 'caixa-alta-ponto', label: 'Caixa alta compacto', pattern: '{D} {MMM} · {ddd}', forcedCase: 'upper' },
  { id: 'mes-dia-sem', label: 'Mês/Dia caixa alta', pattern: '{MMM} {D} · {ddd}', forcedCase: 'upper' },
  { id: 'iso', label: 'ISO 8601', pattern: '{YYYY}-{MM}-{DD}' },
  { id: 'pontos-curto', label: 'Pontos europeu', pattern: '{dddd}, {DD}.{MM}.{YY}' },
  { id: 'com-semana', label: 'Curto + semana', pattern: '{ddd}, {D} {MMM} · Semana {W}' },
  { id: 'extenso-semana', label: 'Extenso + semana', pattern: '{dddd}, {D} de {MMMM} · Semana {W}' },
  { id: 'dia-do-ano', label: 'Extenso + dia do ano', pattern: '{dddd}, {D} {MMM} · Dia {DOY}' },
  { id: 'so-dia-semana', label: 'Somente dia da semana', pattern: '{dddd}' },
  { id: 'personalizado', label: 'Personalizado', pattern: '', isCustom: true },
];

export function parseLocalDateNoon(isoOrDate: string | Date): Date {
  if (isoOrDate instanceof Date) {
    if (Number.isNaN(isoOrDate.getTime())) return new Date();
    return new Date(isoOrDate.getFullYear(), isoOrDate.getMonth(), isoOrDate.getDate(), 12, 0, 0, 0);
  }
  const trimmed = String(isoOrDate || '').trim();
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (m) {
    return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0, 0);
  }
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return new Date();
  return new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate(), 12, 0, 0, 0);
}

export function getIsoWeekNumber(date: Date): number {
  const utc = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const dayNum = utc.getUTCDay() || 7;
  utc.setUTCDate(utc.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(utc.getUTCFullYear(), 0, 1));
  return Math.ceil(((utc.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
}

export function getDayOfYear(date: Date): number {
  const start = Date.UTC(date.getFullYear(), 0, 0);
  const current = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
  return Math.floor((current - start) / 86_400_000);
}

export function findUnknownDateTokens(pattern: string): string[] {
  if (!pattern) return [];
  const unknown: string[] = [];
  const braceMatches = pattern.matchAll(/\{([^}]*)\}/g);
  for (const match of braceMatches) {
    const tokenName = match[1];
    if (!VALID_TOKEN_NAMES.has(tokenName)) {
      unknown.push(match[0]);
    }
  }
  const stripped = pattern.replace(/\{[^}]*\}/g, '');
  if (stripped.includes('{') || stripped.includes('}')) {
    unknown.push('{...}');
  }
  return Array.from(new Set(unknown));
}

export function isValidCustomDatePattern(pattern: string | null | undefined): boolean {
  if (typeof pattern !== 'string') return false;
  const trimmed = pattern.trim();
  if (!trimmed) return false;
  if (findUnknownDateTokens(trimmed).length > 0) return false;
  return true;
}

function capitalizeWord(word: string): string {
  if (!word) return word;
  return word.charAt(0).toUpperCase() + word.slice(1);
}

export function formatHeaderDate(
  iso: string | Date,
  settings: DateHeaderSettings = {}
): string {
  const dt = parseLocalDateNoon(iso);
  const requestedId = String(settings.dateHeaderFormat || DEFAULT_DATE_HEADER_FORMAT);
  let preset = DATE_FORMAT_PRESETS.find((p) => p.id === requestedId) ?? DATE_FORMAT_PRESETS[0];

  let pattern = preset.pattern;
  if (preset.id === 'personalizado') {
    const custom = typeof settings.dateHeaderCustom === 'string' ? settings.dateHeaderCustom.trim() : '';
    if (isValidCustomDatePattern(custom)) {
      pattern = custom;
    } else {
      preset = DATE_FORMAT_PRESETS[0];
      pattern = preset.pattern;
    }
  }

  const rawCase = settings.dateHeaderCase;
  const resolvedCase: DateHeaderCase =
    preset.forcedCase ??
    (rawCase === 'upper' || rawCase === 'lower' || rawCase === 'title' ? rawCase : 'title');

  const abbrDot = preset.forcedAbbrDot ?? Boolean(settings.dateHeaderAbbrDot);

  const day = dt.getDate();
  const monthIdx = dt.getMonth();
  const month = monthIdx + 1;
  const year = dt.getFullYear();
  const weekdayIdx = dt.getDay();

  const tokenValues: Record<string, { value: string; isTextWordToken?: boolean }> = {
    dddd: { value: WEEKDAYS_FULL[weekdayIdx], isTextWordToken: true },
    ddd: { value: `${WEEKDAYS_SHORT[weekdayIdx]}${abbrDot ? '.' : ''}`, isTextWordToken: true },
    D: { value: String(day) },
    DD: { value: String(day).padStart(2, '0') },
    MMMM: { value: MONTHS_FULL[monthIdx], isTextWordToken: true },
    MMM: { value: `${MONTHS_SHORT[monthIdx]}${abbrDot ? '.' : ''}`, isTextWordToken: true },
    MM: { value: String(month).padStart(2, '0') },
    M: { value: String(month) },
    YYYY: { value: String(year) },
    YY: { value: String(year).slice(-2) },
    W: { value: String(getIsoWeekNumber(dt)) },
    DOY: { value: String(getDayOfYear(dt)) },
  };

  let out = pattern.replace(/\{(dddd|ddd|DD|D|MMMM|MMM|MM|M|YYYY|YY|W|DOY)\}/g, (_m, key: string) => {
    const entry = tokenValues[key];
    if (!entry) return '';
    if (resolvedCase === 'title' && entry.isTextWordToken) {
      return capitalizeWord(entry.value);
    }
    return entry.value;
  });

  if (resolvedCase === 'upper') {
    out = out.toLocaleUpperCase('pt-BR');
  } else if (resolvedCase === 'lower') {
    out = out.toLocaleLowerCase('pt-BR');
  }

  return out;
}
