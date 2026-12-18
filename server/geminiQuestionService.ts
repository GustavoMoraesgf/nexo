import { GoogleGenAI } from '@google/genai';
import { estimateQuestionDifficulty } from '../src/shared/difficultyEstimator.ts';
import { difficultyFromScore } from '../src/shared/rules.ts';
import { ALL_SYLLABUS_TOPICS } from '../src/shared/syllabusData.ts';
import { matchQuestionToTopic, type ConfirmedTopicExample } from '../src/shared/topicMatcher.ts';
import type { DbLike } from '../src/shared/backend/types.ts';
import type {
  QuestionAlternative,
  QuestionDifficulty,
  QuestionLanguage,
  VisualBbox,
} from '../src/shared/types.ts';

const TOPIC_BY_KEY = new Map(ALL_SYLLABUS_TOPICS.map((t) => [t.key, t]));

export const GEMINI_PROMPT_VERSION = 'v1-gemini-2026';
export const GEMINI_BATCH_SIZE = 8;
const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite';
const CALL_TIMEOUT_MS = 180_000;

export class GeminiConfigError extends Error {
  public readonly code = 'GEMINI_CONFIG_ERROR';
  constructor(message: string) {
    super(message);
    this.name = 'GeminiConfigError';
  }
}

export interface MediaAttachmentPart {
  mimeType: string;
  bytes: Uint8Array;
  displayName: string;
  pageNumber?: number;
  cachedFileUri?: string | null;
  cachedFileExpiresAt?: number | null;
}

export interface UploadedGeminiMedia {
  fileUri: string | null;
  expiresAt: number | null;
  contentBlocks: Array<
    | { type: 'document'; uri: string; mime_type: 'application/pdf' }
    | { type: 'image'; data: string; mime_type: string }
  >;
}

export interface AttachmentInspectionResult {
  detected_kind: 'prova' | 'gabarito_oficial' | 'resolucao_comentada' | 'misto';
  detected_day: 1 | 2 | null;
  detected_booklet_color: string | null;
  available_booklet_colors: string[];
  has_foreign_language_choice: boolean;
  total_pages: number;
  question_numbers: number[];
  warnings: string[];
}

export interface GeminiExtractedSupport {
  support_ref: string;
  title: string | null;
  text: string;
  source_label: string | null;
  page_number: number | null;
  has_visual: boolean;
  visual_description: string | null;
}

export interface GeminiExtractedQuestion {
  question_number: number | null;
  area: 'LC' | 'CH' | 'CN' | 'MT' | null;
  language: QuestionLanguage | null;
  support_ref: string | null;
  support_text: string | null;
  source_label: string | null;
  statement: string;
  alternatives: QuestionAlternative[];
  official_answer: 'A' | 'B' | 'C' | 'D' | 'E' | null;
  is_annulled: boolean;
  syllabus_key: string | null;
  difficulty: QuestionDifficulty;
  difficulty_score: number;
  difficulty_reason: string | null;
  has_visual: boolean;
  visual_description: string | null;
  visual_bbox: VisualBbox | null;
  page_number: number | null;
  confidence: number;
}

export interface GeminiBatchExtractionResult {
  supports: GeminiExtractedSupport[];
  questions: GeminiExtractedQuestion[];
}

export interface GeminiGabaritoEntry {
  question_number: number;
  official_answer: 'A' | 'B' | 'C' | 'D' | 'E' | null;
  is_annulled: boolean;
  language?: QuestionLanguage | null;
  by_language?: {
    ingles?: { official_answer: 'A' | 'B' | 'C' | 'D' | 'E' | null; is_annulled: boolean };
    espanhol?: { official_answer: 'A' | 'B' | 'C' | 'D' | 'E' | null; is_annulled: boolean };
  };
}

export interface GeminiGabaritoExtractionResult {
  detected_booklet_color: string | null;
  available_booklet_colors: string[];
  detected_day: 1 | 2 | null;
  warnings: string[];
  items: GeminiGabaritoEntry[];
}

export interface GeminiPipelineProvider {
  prepareMedia(parts: MediaAttachmentPart[]): Promise<UploadedGeminiMedia>;
  inspectAttachment(
    media: UploadedGeminiMedia,
    context: {
      selectedKind: string;
      examBoard?: string | null;
      bookletColor?: string | null;
      enemDay?: number | null;
      foreignLanguage?: string | null;
    }
  ): Promise<{ result: AttachmentInspectionResult; apiCalls: number }>;
  transcribeBatch(
    media: UploadedGeminiMedia,
    context: {
      questionNumbers: number[];
      isEnem: boolean;
      detectedDay: 1 | 2 | null;
      foreignLanguage: string | null;
      defaultArea: string | null;
      syllabusCatalogText: string;
    }
  ): Promise<{ result: GeminiBatchExtractionResult; apiCalls: number }>;
  parseGabarito(
    media: UploadedGeminiMedia,
    context: {
      bookletColor: string | null;
      foreignLanguage: string | null;
      enemDay: number | null;
    }
  ): Promise<{ result: GeminiGabaritoExtractionResult; apiCalls: number }>;
}

export function getTodayIsoLocal(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getDailyGeminiCalls(db: DbLike): number {
  const key = `gemini_daily_calls:${getTodayIsoLocal()}`;
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value: string } | undefined;
  if (!row) return 0;
  try {
    const val = Number(JSON.parse(row.value));
    return Number.isFinite(val) ? val : 0;
  } catch {
    return 0;
  }
}

export function incrementDailyGeminiCalls(db: DbLike, delta: number): number {
  if (delta <= 0) return getDailyGeminiCalls(db);
  const key = `gemini_daily_calls:${getTodayIsoLocal()}`;
  const current = getDailyGeminiCalls(db);
  const next = current + delta;
  const now = Date.now();
  db.prepare(
    `INSERT INTO settings (key, value, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
  ).run(key, JSON.stringify(next), now);
  return next;
}

export function getConfiguredGeminiModel(): string {
  const raw = (process.env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL).trim();
  if (/gemini-(?:1\.5|2\.0)/i.test(raw)) {
    throw new GeminiConfigError(
      `Modelo Gemini legado não permitido (${raw}). Use ${DEFAULT_GEMINI_MODEL} ou superior.`
    );
  }
  return raw || DEFAULT_GEMINI_MODEL;
}

export function createGeminiClient(): GoogleGenAI {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new GeminiConfigError(
      'Chave GEMINI_API_KEY não configurada no ambiente do servidor. Configure a chave para transcrever com IA ou cadastre questões manualmente.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export function normalizeForeignLanguageValue(raw?: string | null): QuestionLanguage | null {
  if (!raw) return null;
  const clean = raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
  if (clean.includes('ing') || clean === 'en') return 'ingles';
  if (clean.includes('esp') || clean === 'es') return 'espanhol';
  return null;
}

export function normalizeBookletColor(raw?: string | null): string | null {
  if (!raw) return null;
  const clean = raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
  if (!clean) return null;
  if (clean.includes('azul')) return 'Azul';
  if (clean.includes('amarel')) return 'Amarelo';
  if (clean.includes('branc')) return 'Branco';
  if (clean.includes('ros')) return 'Rosa';
  if (clean.includes('cinz')) return 'Cinza';
  if (clean.includes('verd')) return 'Verde';
  if (clean.includes('laranj')) return 'Laranja';
  return raw.trim();
}

export function inferEnemAreaFromQuestionNumber(qNum: number | null): 'LC' | 'CH' | 'CN' | 'MT' | null {
  if (!qNum || !Number.isInteger(qNum) || qNum <= 0) return null;
  if (qNum <= 45) return 'LC';
  if (qNum <= 90) return 'CH';
  if (qNum <= 135) return 'CN';
  if (qNum <= 180) return 'MT';
  return null;
}

export function buildCompactSyllabusCatalog(areas?: string[] | null): string {
  const allowed = areas && areas.length > 0 ? new Set(areas) : new Set(['LC', 'CH', 'CN', 'MT']);
  return ALL_SYLLABUS_TOPICS.filter((t) => t.board === 'ENEM' && t.area !== 'RED' && allowed.has(String(t.area)))
    .map((t) => `${t.area}|${t.key}|${t.title}`)
    .join('\n');
}

export function clampBbox(raw: unknown): VisualBbox | null {
  if (!Array.isArray(raw) || raw.length !== 4) return null;
  const nums = raw.map((v) => Number(v));
  if (nums.some((n) => !Number.isFinite(n))) return null;
  const ymin = Math.max(0, Math.min(1000, Math.round(nums[0])));
  const xmin = Math.max(0, Math.min(1000, Math.round(nums[1])));
  const ymax = Math.max(0, Math.min(1000, Math.round(nums[2])));
  const xmax = Math.max(0, Math.min(1000, Math.round(nums[3])));
  if (ymax <= ymin || xmax <= xmin) return null;
  return [ymin, xmin, ymax, xmax];
}

export function sanitizeUnicodeText(raw: string | null | undefined): string {
  if (!raw) return '';
  return raw
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/\\leq/g, '≤')
    .replace(/\\geq/g, '≥')
    .replace(/\\neq/g, '≠')
    .replace(/\\times/g, '×')
    .replace(/\\cdot/g, '·')
    .replace(/\\pm/g, '±')
    .replace(/\\pi/g, 'π')
    .replace(/\\Delta/g, 'Δ')
    .replace(/\\alpha/g, 'α')
    .replace(/\\beta/g, 'β')
    .replace(/\\gamma/g, 'γ')
    .replace(/\\theta/g, 'θ')
    .replace(/\\lambda/g, 'λ')
    .replace(/\\omega/g, 'ω')
    .replace(/\\Omega/g, 'Ω')
    .replace(/\\rightarrow|\\to/g, '→')
    .replace(/\\sqrt\{([^}]+)\}/g, '√($1)')
    .replace(/\$\$/g, '')
    .trim();
}

export function normalizeAlternatives(raw: unknown): QuestionAlternative[] {
  if (!Array.isArray(raw)) return [];
  const byLetter = new Map<'A' | 'B' | 'C' | 'D' | 'E', string>();
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const letter = String(obj.letter ?? '')
      .trim()
      .toUpperCase()
      .replace(/[^A-E]/g, '');
    if (!['A', 'B', 'C', 'D', 'E'].includes(letter)) continue;
    const text = sanitizeUnicodeText(String(obj.text ?? ''));
    if (!byLetter.has(letter as 'A' | 'B' | 'C' | 'D' | 'E')) {
      byLetter.set(letter as 'A' | 'B' | 'C' | 'D' | 'E', text);
    }
  }
  const letters: Array<'A' | 'B' | 'C' | 'D' | 'E'> = ['A', 'B', 'C', 'D', 'E'];
  const ordered: QuestionAlternative[] = [];
  for (const l of letters) {
    const txt = byLetter.get(l);
    if (txt !== undefined) ordered.push({ letter: l, text: txt });
  }
  return ordered;
}

export function validateQuestionBatch(
  questions: GeminiExtractedQuestion[],
  expectedNumbers: number[],
  opts: { isEnem?: boolean; selectedLanguage?: QuestionLanguage | null }
): {
  valid: GeminiExtractedQuestion[];
  invalidOrMissingNumbers: number[];
  needsReviewIds: Set<number>;
} {
  const byNumber = new Map<number, GeminiExtractedQuestion>();
  const unnumbered: GeminiExtractedQuestion[] = [];
  const needsReviewIds = new Set<number>();

  for (const q of questions) {
    if (
      opts.isEnem &&
      q.question_number !== null &&
      q.question_number >= 1 &&
      q.question_number <= 5 &&
      opts.selectedLanguage &&
      q.language &&
      q.language !== opts.selectedLanguage
    ) {
      // Ignora idioma diferente do selecionado
      continue;
    }

    const cleanStmt = sanitizeUnicodeText(q.statement);
    const alts = q.alternatives;
    const hasAllFive =
      alts.length === 5 &&
      ['A', 'B', 'C', 'D', 'E'].every((l, idx) => alts[idx]?.letter === l && alts[idx].text.trim().length > 0);
    const isBroken = !cleanStmt || cleanStmt.length < 12 || !hasAllFive || q.confidence < 0.5;

    if (q.question_number !== null && q.question_number > 0) {
      const prev = byNumber.get(q.question_number);
      if (!prev || (!isBroken && prev.alternatives.length < 5)) {
        byNumber.set(q.question_number, q);
      }
      if (isBroken) needsReviewIds.add(q.question_number);
      else needsReviewIds.delete(q.question_number);
    } else {
      unnumbered.push(q);
    }
  }

  const invalidOrMissingSet = new Set<number>();
  for (const num of expectedNumbers) {
    const found = byNumber.get(num);
    if (!found) {
      invalidOrMissingSet.add(num);
      continue;
    }
    if (needsReviewIds.has(num)) {
      invalidOrMissingSet.add(num);
    }
  }

  return {
    valid: [...Array.from(byNumber.values()), ...unnumbered],
    invalidOrMissingNumbers: Array.from(invalidOrMissingSet).sort((a, b) => a - b),
    needsReviewIds,
  };
}

export function resolveSyllabusAndDifficulty(input: {
  question: GeminiExtractedQuestion;
  confirmedHistory: ConfirmedTopicExample[];
}): {
  area: 'LC' | 'CH' | 'CN' | 'MT' | null;
  syllabus_key: string | null;
  syllabus_confidence: number;
  difficulty: QuestionDifficulty;
  difficulty_score: number;
  difficulty_source: 'ia' | 'estimada';
  difficulty_reason: string;
  difficulty_reasons: string[];
} {
  const q = input.question;
  const inferredArea = q.area ?? inferEnemAreaFromQuestionNumber(q.question_number);

  let resolvedKey: string | null = null;
  let resolvedArea = inferredArea;
  let syllabusConfidence = 0;

  if (q.syllabus_key && TOPIC_BY_KEY.has(q.syllabus_key)) {
    const topic = TOPIC_BY_KEY.get(q.syllabus_key)!;
    if (topic.board === 'ENEM' && topic.area !== 'RED') {
      resolvedKey = topic.key;
      resolvedArea = (resolvedArea ?? topic.area) as 'LC' | 'CH' | 'CN' | 'MT';
      syllabusConfidence = Math.max(0.75, Math.min(0.98, q.confidence || 0.85));
    }
  }

  if (!resolvedKey) {
    const altText = q.alternatives.map((a) => `${a.letter}) ${a.text}`).join(' ');
    const matched = matchQuestionToTopic({
      statement: q.statement,
      alternativesText: altText,
      area: resolvedArea,
      confirmedHistory: input.confirmedHistory,
    });
    if (matched.syllabus_key) {
      resolvedKey = matched.syllabus_key;
      resolvedArea = (resolvedArea ?? (matched.area as 'LC' | 'CH' | 'CN' | 'MT' | null)) ?? null;
      syllabusConfidence = matched.confidence;
    }
  }

  if (Number.isFinite(q.difficulty_score) && q.difficulty_score >= 0 && q.difficulty_score <= 100) {
    const score = Math.round(q.difficulty_score);
    const diff = difficultyFromScore(score);
    const reason = (q.difficulty_reason || '').trim() || `Classificação pedagógica Gemini (${diff}, ${score}/100)`;
    return {
      area: resolvedArea,
      syllabus_key: resolvedKey,
      syllabus_confidence: syllabusConfidence,
      difficulty: diff,
      difficulty_score: score,
      difficulty_source: 'ia',
      difficulty_reason: reason,
      difficulty_reasons: [reason],
    };
  }

  const topicPct = resolvedKey ? TOPIC_BY_KEY.get(resolvedKey)?.percent ?? null : null;
  const est = estimateQuestionDifficulty({
    statement: q.statement,
    supportText: q.support_text,
    alternatives: q.alternatives,
    hasVisual: q.has_visual,
    topicPercent: topicPct,
  });
  return {
    area: resolvedArea,
    syllabus_key: resolvedKey,
    syllabus_confidence: syllabusConfidence,
    difficulty: est.difficulty,
    difficulty_score: est.difficulty_score,
    difficulty_source: 'estimada',
    difficulty_reason: est.reasons[0] ?? 'Estimativa estrutural local',
    difficulty_reasons: est.reasons,
  };
}

export function chunkNumbers(numbers: number[], batchSize = GEMINI_BATCH_SIZE): number[][] {
  if (numbers.length === 0) return [];
  const chunks: number[][] = [];
  for (let i = 0; i < numbers.length; i += batchSize) {
    chunks.push(numbers.slice(i, i + batchSize));
  }
  return chunks;
}

function isRetryableGeminiError(err: unknown): boolean {
  if (!err) return false;
  if (err instanceof GeminiConfigError) return false;
  const msg = err instanceof Error ? err.message : String(err);
  return /\b(429|500|502|503|504|rate limit|resource exhausted|timeout|aborted|ECONNRESET|ETIMEDOUT|fetch failed)\b/i.test(
    msg
  );
}

async function sleepMs(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

function formatGeminiUpstreamError(err: unknown): Error {
  if (err instanceof GeminiConfigError) return err;
  const raw = err instanceof Error ? err.message : String(err || '');
  if (/API_KEY_INVALID|PERMISSION_DENIED|\b401\b|\b403\b/i.test(raw)) {
    return new GeminiConfigError(
      'Chave GEMINI_API_KEY inválida ou sem permissão. Verifique a chave em Settings > Secrets ou cadastre questões manualmente.'
    );
  }
  if (/RESOURCE_EXHAUSTED|\b429\b/i.test(raw)) {
    return new Error(
      'Limite de cota da API do Gemini atingido no momento. Aguarde alguns instantes e tente novamente.'
    );
  }
  if (/abort|timeout|ETIMEDOUT/i.test(raw)) {
    return new Error(
      'Tempo limite excedido ao aguardar resposta do Gemini. Tente novamente ou use um arquivo menor.'
    );
  }
  return err instanceof Error ? err : new Error(raw || 'Falha na comunicação com o Gemini.');
}

async function withTimeoutAndRetry<T>(fn: (signal: AbortSignal) => Promise<T>, maxRetries = 2): Promise<T> {
  let attempt = 0;
  let lastErr: unknown;
  while (attempt <= maxRetries) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), CALL_TIMEOUT_MS);
    try {
      const res = await fn(controller.signal);
      clearTimeout(timer);
      return res;
    } catch (err) {
      clearTimeout(timer);
      lastErr = err;
      if (attempt >= maxRetries || !isRetryableGeminiError(err)) {
        throw formatGeminiUpstreamError(err);
      }
      const backoffMs = 1200 * Math.pow(2, attempt) + Math.floor(Math.random() * 400);
      await sleepMs(backoffMs);
      attempt += 1;
    }
  }
  throw formatGeminiUpstreamError(lastErr);
}

const INSPECT_RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    detected_kind: {
      type: 'string',
      enum: ['prova', 'gabarito_oficial', 'resolucao_comentada', 'misto'],
    },
    detected_day: { type: ['integer', 'null'] },
    detected_booklet_color: { type: ['string', 'null'] },
    available_booklet_colors: {
      type: 'array',
      items: { type: 'string' },
    },
    has_foreign_language_choice: { type: 'boolean' },
    total_pages: { type: 'integer' },
    question_numbers: {
      type: 'array',
      items: { type: 'integer' },
    },
    warnings: {
      type: 'array',
      items: { type: 'string' },
    },
  },
  required: [
    'detected_kind',
    'detected_day',
    'detected_booklet_color',
    'available_booklet_colors',
    'has_foreign_language_choice',
    'total_pages',
    'question_numbers',
    'warnings',
  ],
};

const BATCH_RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    supports: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          support_ref: { type: 'string' },
          title: { type: ['string', 'null'] },
          text: { type: 'string' },
          source_label: { type: ['string', 'null'] },
          page_number: { type: ['integer', 'null'] },
          has_visual: { type: 'boolean' },
          visual_description: { type: ['string', 'null'] },
        },
        required: ['support_ref', 'title', 'text', 'source_label', 'page_number', 'has_visual', 'visual_description'],
      },
    },
    questions: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          question_number: { type: ['integer', 'null'] },
          area: { type: ['string', 'null'], enum: ['LC', 'CH', 'CN', 'MT', null] },
          language: { type: ['string', 'null'], enum: ['ingles', 'espanhol', null] },
          support_ref: { type: ['string', 'null'] },
          support_text: { type: ['string', 'null'] },
          source_label: { type: ['string', 'null'] },
          statement: { type: 'string' },
          alternatives: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                letter: { type: 'string', enum: ['A', 'B', 'C', 'D', 'E'] },
                text: { type: 'string' },
              },
              required: ['letter', 'text'],
            },
          },
          official_answer: { type: ['string', 'null'], enum: ['A', 'B', 'C', 'D', 'E', null] },
          is_annulled: { type: 'boolean' },
          syllabus_key: { type: ['string', 'null'] },
          difficulty: { type: 'string', enum: ['facil', 'media', 'dificil'] },
          difficulty_score: { type: 'integer' },
          difficulty_reason: { type: ['string', 'null'] },
          has_visual: { type: 'boolean' },
          visual_description: { type: ['string', 'null'] },
          visual_bbox: {
            type: ['array', 'null'],
            items: { type: 'integer' },
          },
          page_number: { type: ['integer', 'null'] },
          confidence: { type: 'number' },
        },
        required: [
          'question_number',
          'area',
          'language',
          'support_ref',
          'support_text',
          'source_label',
          'statement',
          'alternatives',
          'official_answer',
          'is_annulled',
          'syllabus_key',
          'difficulty',
          'difficulty_score',
          'difficulty_reason',
          'has_visual',
          'visual_description',
          'visual_bbox',
          'page_number',
          'confidence',
        ],
      },
    },
  },
  required: ['supports', 'questions'],
};

const GABARITO_RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    detected_booklet_color: { type: ['string', 'null'] },
    available_booklet_colors: {
      type: 'array',
      items: { type: 'string' },
    },
    detected_day: { type: ['integer', 'null'] },
    warnings: {
      type: 'array',
      items: { type: 'string' },
    },
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          question_number: { type: 'integer' },
          official_answer: { type: ['string', 'null'], enum: ['A', 'B', 'C', 'D', 'E', null] },
          is_annulled: { type: 'boolean' },
          language: { type: ['string', 'null'], enum: ['ingles', 'espanhol', null] },
          ingles_answer: { type: ['string', 'null'], enum: ['A', 'B', 'C', 'D', 'E', null] },
          ingles_annulled: { type: ['boolean', 'null'] },
          espanhol_answer: { type: ['string', 'null'], enum: ['A', 'B', 'C', 'D', 'E', null] },
          espanhol_annulled: { type: ['boolean', 'null'] },
        },
        required: ['question_number', 'official_answer', 'is_annulled'],
      },
    },
  },
  required: ['detected_booklet_color', 'available_booklet_colors', 'detected_day', 'warnings', 'items'],
};

function buildGenerationConfig(model: string): Record<string, unknown> {
  if (/^gemini-4/i.test(model)) {
    return {
      thinking_level: 'low',
      seed: 42,
    };
  }
  return {
    thinking_level: 'low',
    temperature: 0,
    seed: 42,
  };
}

export class RealGeminiPipelineProvider implements GeminiPipelineProvider {
  public async prepareMedia(parts: MediaAttachmentPart[]): Promise<UploadedGeminiMedia> {
    if (parts.length === 0) {
      throw new Error('Nenhum arquivo enviado para processamento.');
    }

    const ai = createGeminiClient();
    const first = parts[0];

    if (parts.length === 1 && first.mimeType === 'application/pdf') {
      if (
        first.cachedFileUri &&
        first.cachedFileExpiresAt &&
        first.cachedFileExpiresAt > Date.now() + 5 * 60_000
      ) {
        return {
          fileUri: first.cachedFileUri,
          expiresAt: first.cachedFileExpiresAt,
          contentBlocks: [{ type: 'document', uri: first.cachedFileUri, mime_type: 'application/pdf' }],
        };
      }

      const uploaded = await withTimeoutAndRetry(async (signal) => {
        const blob = new Blob([Buffer.from(first.bytes)], { type: 'application/pdf' });
        return ai.files.upload({
          file: blob,
          config: {
            mimeType: 'application/pdf',
            displayName: first.displayName,
            abortSignal: signal,
          },
        });
      });

      let fileInfo = uploaded;
      const started = Date.now();
      while (fileInfo.state === 'PROCESSING' && Date.now() - started < 30_000 && fileInfo.name) {
        await sleepMs(1000);
        fileInfo = await ai.files.get({ name: fileInfo.name });
      }
      if (fileInfo.state === 'FAILED') {
        throw new Error('O arquivo PDF não pôde ser processado pela API de Arquivos do Gemini.');
      }
      const uri = fileInfo.uri;
      if (!uri) {
        throw new Error('URI do arquivo não retornada pela API do Gemini.');
      }
      const expiresAt = Date.now() + 44 * 3600_000;
      return {
        fileUri: uri,
        expiresAt,
        contentBlocks: [{ type: 'document', uri, mime_type: 'application/pdf' }],
      };
    }

    const contentBlocks: UploadedGeminiMedia['contentBlocks'] = parts.map((p) => {
      if (p.mimeType === 'application/pdf') {
        throw new Error('Múltiplos PDFs não devem ser combinados na mesma chamada.');
      }
      return {
        type: 'image' as const,
        data: Buffer.from(p.bytes).toString('base64'),
        mime_type: p.mimeType,
      };
    });

    return {
      fileUri: null,
      expiresAt: null,
      contentBlocks,
    };
  }

  private async runJsonInteraction<T>(
    systemInstruction: string,
    media: UploadedGeminiMedia,
    promptText: string,
    schema: Record<string, unknown>
  ): Promise<T> {
    const ai = createGeminiClient();
    const model = getConfiguredGeminiModel();
    const response = await withTimeoutAndRetry(async (signal) => {
      return ai.interactions.create(
        {
          model,
          system_instruction: systemInstruction,
          input: [...media.contentBlocks, { type: 'text', text: promptText }],
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema,
          },
          generation_config: buildGenerationConfig(model) as never,
          store: false,
        },
        {
          timeout_ms: CALL_TIMEOUT_MS,
          fetch_options: { signal },
        }
      );
    });

    const respAny = response as {
      output_text?: string | null;
      outputs?: Array<{ type?: string; text?: string }>;
    };
    const rawFromOutputs = Array.isArray(respAny.outputs)
      ? respAny.outputs
          .filter((o) => o && o.type === 'text' && typeof o.text === 'string')
          .map((o) => o.text)
          .join('')
      : '';
    const raw = (respAny.output_text && respAny.output_text.trim()) || rawFromOutputs.trim();
    if (!raw) {
      throw new Error('Resposta vazia ou inválida do modelo Gemini.');
    }
    return JSON.parse(raw) as T;
  }

  public async inspectAttachment(
    media: UploadedGeminiMedia,
    context: {
      selectedKind: string;
      examBoard?: string | null;
      bookletColor?: string | null;
      enemDay?: number | null;
      foreignLanguage?: string | null;
    }
  ): Promise<{ result: AttachmentInspectionResult; apiCalls: number }> {
    const systemInstruction =
      'Você é um auditor técnico de provas do ENEM e simulados brasileiros. Inspecione o documento anexo com precisão e responda estritamente no JSON especificado.';
    const prompt = [
      `Tipo informado pelo usuário: ${context.selectedKind}.`,
      context.examBoard ? `Banca esperada: ${context.examBoard}.` : '',
      context.bookletColor ? `Cor do caderno informada pelo usuário: ${context.bookletColor}.` : '',
      context.enemDay ? `Dia do ENEM informado: Dia ${context.enemDay}.` : '',
      context.foreignLanguage ? `Idioma estrangeiro escolhido: ${context.foreignLanguage}.` : '',
      'Tarefas:',
      '1) Classifique o documento real (prova, gabarito_oficial, resolucao_comentada ou misto).',
      '2) Se for ENEM, identifique o dia (1 para Linguagens/Humanas Q1..90; 2 para Natureza/Matemática Q91..180) ou null.',
      '3) Identifique a cor do caderno (Azul, Amarelo, Branco, Rosa, Cinza, Verde, etc.) se visível; em gabarito oficial com várias cores, liste todas em available_booklet_colors.',
      '4) Informe has_foreign_language_choice=true se houver versão dupla de Inglês e Espanhol para as questões iniciais (Q1..5).',
      '5) Liste TODOS os números de questões presentes em ordem crescente em question_numbers. Se for folha sem numeração explícita de prova, numere sequencialmente [1, 2, ... N] conforme a quantidade real de questões visíveis. Se for exclusivamente gabarito_oficial sem enunciados, retorne question_numbers=[] e estime total_pages.',
      '6) Em warnings, inclua avisos objetivos em português se o arquivo parecer diferente do tipo informado, de outra cor de caderno ou outro dia.',
    ]
      .filter(Boolean)
      .join('\n');

    const raw = await this.runJsonInteraction<AttachmentInspectionResult>(
      systemInstruction,
      media,
      prompt,
      INSPECT_RESPONSE_SCHEMA
    );
    const questionNumbers = Array.from(
      new Set(
        (raw.question_numbers ?? [])
          .map((n) => Number(n))
          .filter((n) => Number.isInteger(n) && n > 0 && n <= 300)
      )
    ).sort((a, b) => a - b);

    return {
      result: {
        detected_kind: raw.detected_kind || 'prova',
        detected_day: raw.detected_day === 1 || raw.detected_day === 2 ? raw.detected_day : null,
        detected_booklet_color: normalizeBookletColor(raw.detected_booklet_color),
        available_booklet_colors: Array.isArray(raw.available_booklet_colors)
          ? raw.available_booklet_colors.map((c) => normalizeBookletColor(c) || c).filter(Boolean)
          : [],
        has_foreign_language_choice: Boolean(raw.has_foreign_language_choice),
        total_pages: Math.max(1, Number(raw.total_pages) || 1),
        question_numbers: questionNumbers,
        warnings: Array.isArray(raw.warnings) ? raw.warnings.filter(Boolean) : [],
      },
      apiCalls: 1,
    };
  }

  public async transcribeBatch(
    media: UploadedGeminiMedia,
    context: {
      questionNumbers: number[];
      isEnem: boolean;
      detectedDay: 1 | 2 | null;
      foreignLanguage: string | null;
      defaultArea: string | null;
      syllabusCatalogText: string;
    }
  ): Promise<{ result: GeminiBatchExtractionResult; apiCalls: number }> {
    const langNormalized = normalizeForeignLanguageValue(context.foreignLanguage);
    const systemInstruction = [
      'Você transcreve questões de vestibulares e do ENEM com fidelidade literal absoluta.',
      'REGRAS OBRIGATÓRIAS:',
      '1) COPIE literalmente o texto original (não resuma, não parafraseie, não complete de memória e não invente questões). Se alguma palavra estiver borrada/cortada, escreva [ilegível].',
      '2) Fórmulas matemáticas, químicas e físicas DEVEM usar símbolos Unicode legíveis (x², H₂O, CO₂, ΔH, √, π, ≤, ≥, ≠, →, α, β). PROIBIDO retornar LaTeX cru (como \\frac, \\sqrt, $$).',
      '3) Tabelas devem ser convertidas para Markdown limpo (| col1 | col2 |).',
      '4) Textos-base compartilhados ("Texto para as questões X e Y"): coloque o texto inteiro UMA vez em supports[] com support_ref ("S1", "S2") e vincule via support_ref nas questões correspondentes sem duplicar dentro do enunciado.',
      '5) Quando houver imagem, gráfico, mapa, charge, esquema ou tirinha essencial à questão: marque has_visual=true, descreva o recurso visual com precisão em visual_description, preencha page_number correto e informe visual_bbox=[ymin, xmin, ymax, xmax] normalizado de 0 a 1000 na página.',
      '6) Questões de Língua Estrangeira (ex.: Q1 a Q5 do ENEM): se o idioma escolhido for informado, transcreva SOMENTE as questões daquele idioma (ingles ou espanhol) e ignore completamente o outro idioma.',
      '7) Classifique dificuldade pedagógica: Fácil (0–33), Média (34–66), Difícil (67–100), fornecendo difficulty_score (0..100) e difficulty_reason (1 frase curta).',
      '8) Selecione o syllabus_key exato do catálogo fornecido (ou null se não houver correspondência clara).',
    ].join('\n');

    const prompt = [
      `Transcreva EXATAMENTE e APENAS estas questões: [${context.questionNumbers.join(', ')}].`,
      context.isEnem ? 'Formato da prova: ENEM (5 alternativas A–E).' : 'Formato: Questões objetivas (A–E).',
      context.detectedDay ? `Dia ENEM detectado: Dia ${context.detectedDay}.` : '',
      context.defaultArea ? `Área padrão sugerida caso não explícita: ${context.defaultArea}.` : '',
      langNormalized
        ? `IDIOMA ESTRANGEIRO ESCOLHIDO PELO ALUNO: ${langNormalized === 'ingles' ? 'Inglês' : 'Espanhol'}. Para Q1..5, transcreva APENAS a versão em ${langNormalized === 'ingles' ? 'Inglês' : 'Espanhol'} com language="${langNormalized}" e ignore a outra língua.`
        : 'Se Q1..5 tiver dupla versão de idioma e nenhum idioma foi escolhido, não chute: omita Q1..5 ou só transcreva se houver um único idioma.',
      'Catálogo compacto do edital (AREA|KEY|TITULO):',
      context.syllabusCatalogText,
    ]
      .filter(Boolean)
      .join('\n');

    const raw = await this.runJsonInteraction<GeminiBatchExtractionResult>(
      systemInstruction,
      media,
      prompt,
      BATCH_RESPONSE_SCHEMA
    );

    const supports: GeminiExtractedSupport[] = Array.isArray(raw.supports)
      ? raw.supports
          .filter((s) => s && typeof s.text === 'string' && s.text.trim().length > 0)
          .map((s) => ({
            support_ref: String(s.support_ref || '').trim() || 'S1',
            title: s.title ? sanitizeUnicodeText(s.title) : null,
            text: sanitizeUnicodeText(s.text),
            source_label: s.source_label ? sanitizeUnicodeText(s.source_label) : null,
            page_number: s.page_number ? Number(s.page_number) : null,
            has_visual: Boolean(s.has_visual),
            visual_description: s.visual_description ? sanitizeUnicodeText(s.visual_description) : null,
          }))
      : [];

    const questions: GeminiExtractedQuestion[] = Array.isArray(raw.questions)
      ? raw.questions.map((q) => {
          const qNum = q.question_number !== null && q.question_number !== undefined ? Number(q.question_number) : null;
          const areaRaw = q.area && ['LC', 'CH', 'CN', 'MT'].includes(q.area) ? q.area : inferEnemAreaFromQuestionNumber(qNum);
          const off = q.official_answer && ['A', 'B', 'C', 'D', 'E'].includes(q.official_answer) ? q.official_answer : null;
          const score = Number.isFinite(Number(q.difficulty_score))
            ? Math.max(0, Math.min(100, Math.round(Number(q.difficulty_score))))
            : 50;
          return {
            question_number: qNum && Number.isInteger(qNum) && qNum > 0 ? qNum : null,
            area: areaRaw,
            language: normalizeForeignLanguageValue(q.language),
            support_ref: q.support_ref ? String(q.support_ref).trim() : null,
            support_text: q.support_text ? sanitizeUnicodeText(q.support_text) : null,
            source_label: q.source_label ? sanitizeUnicodeText(q.source_label) : null,
            statement: sanitizeUnicodeText(q.statement),
            alternatives: normalizeAlternatives(q.alternatives),
            official_answer: off,
            is_annulled: Boolean(q.is_annulled),
            syllabus_key: q.syllabus_key ? String(q.syllabus_key).trim() : null,
            difficulty: difficultyFromScore(score),
            difficulty_score: score,
            difficulty_reason: q.difficulty_reason ? sanitizeUnicodeText(q.difficulty_reason) : null,
            has_visual: Boolean(q.has_visual),
            visual_description: q.visual_description ? sanitizeUnicodeText(q.visual_description) : null,
            visual_bbox: clampBbox(q.visual_bbox),
            page_number: q.page_number ? Number(q.page_number) : null,
            confidence: Number.isFinite(Number(q.confidence)) ? Math.max(0, Math.min(1, Number(q.confidence))) : 0.8,
          };
        })
      : [];

    return {
      result: { supports, questions },
      apiCalls: 1,
    };
  }

  public async parseGabarito(
    media: UploadedGeminiMedia,
    context: {
      bookletColor: string | null;
      foreignLanguage: string | null;
      enemDay: number | null;
    }
  ): Promise<{ result: GeminiGabaritoExtractionResult; apiCalls: number }> {
    const langNorm = normalizeForeignLanguageValue(context.foreignLanguage);
    const colorNorm = normalizeBookletColor(context.bookletColor);
    const systemInstruction = [
      'Você extrai gabaritos oficiais do ENEM e de simulados com precisão absoluta.',
      'Se o gabarito tiver múltiplas colunas de cores de caderno (Azul, Amarelo, Branco, Rosa, Cinza), extraia EXCLUSIVAMENTE a coluna da cor solicitada pelo aluno.',
      'Para as questões 1 a 5 (Língua Estrangeira), quando houver duas colunas (Inglês e Espanhol), preencha ingles_answer/ingles_annulled e espanhol_answer/espanhol_annulled, e defina official_answer conforme o idioma escolhido.',
      'Questões anuladas devem ter is_annulled=true e official_answer=null.',
    ].join('\n');

    const prompt = [
      colorNorm ? `Cor de caderno do aluno: ${colorNorm}.` : 'Nenhuma cor de caderno especificada; identifique a cor predominante ou primeira coluna.',
      langNorm
        ? `Idioma estrangeiro do aluno: ${langNorm === 'ingles' ? 'Inglês' : 'Espanhol'}.`
        : 'Idioma estrangeiro ainda não especificado; extraia ambos (ingles_answer e espanhol_answer) nas questões 1..5.',
      context.enemDay ? `Dia do ENEM esperado: Dia ${context.enemDay}.` : '',
    ]
      .filter(Boolean)
      .join('\n');

    const raw = await this.runJsonInteraction<{
      detected_booklet_color: string | null;
      available_booklet_colors: string[];
      detected_day: 1 | 2 | null;
      warnings: string[];
      items: Array<{
        question_number: number;
        official_answer: string | null;
        is_annulled: boolean;
        language?: string | null;
        ingles_answer?: string | null;
        ingles_annulled?: boolean | null;
        espanhol_answer?: string | null;
        espanhol_annulled?: boolean | null;
      }>;
    }>(systemInstruction, media, prompt, GABARITO_RESPONSE_SCHEMA);

    const items: GeminiGabaritoEntry[] = [];
    for (const it of raw.items ?? []) {
      const qNum = Number(it.question_number);
      if (!Number.isInteger(qNum) || qNum <= 0 || qNum > 300) continue;
      const normalizeLetter = (v: unknown): 'A' | 'B' | 'C' | 'D' | 'E' | null => {
        if (typeof v !== 'string') return null;
        const c = v.trim().toUpperCase();
        return ['A', 'B', 'C', 'D', 'E'].includes(c) ? (c as 'A' | 'B' | 'C' | 'D' | 'E') : null;
      };
      const enAns = normalizeLetter(it.ingles_answer);
      const esAns = normalizeLetter(it.espanhol_answer);
      const enAnn = Boolean(it.ingles_annulled);
      const esAnn = Boolean(it.espanhol_annulled);
      const hasByLang = enAns !== null || esAns !== null || enAnn || esAnn;

      let chosenAns = normalizeLetter(it.official_answer);
      let chosenAnn = Boolean(it.is_annulled);
      if (hasByLang && langNorm) {
        chosenAns = langNorm === 'ingles' ? enAns : esAns;
        chosenAnn = langNorm === 'ingles' ? enAnn : esAnn;
      }

      items.push({
        question_number: qNum,
        official_answer: chosenAnn ? null : chosenAns,
        is_annulled: chosenAnn,
        language: normalizeForeignLanguageValue(it.language) ?? (hasByLang ? langNorm : null),
        ...(hasByLang
          ? {
              by_language: {
                ingles: { official_answer: enAnn ? null : enAns, is_annulled: enAnn },
                espanhol: { official_answer: esAnn ? null : esAns, is_annulled: esAnn },
              },
            }
          : {}),
      });
    }

    return {
      result: {
        detected_booklet_color: normalizeBookletColor(raw.detected_booklet_color),
        available_booklet_colors: Array.isArray(raw.available_booklet_colors)
          ? raw.available_booklet_colors.map((c) => normalizeBookletColor(c) || c).filter(Boolean)
          : [],
        detected_day: raw.detected_day === 1 || raw.detected_day === 2 ? raw.detected_day : null,
        warnings: Array.isArray(raw.warnings) ? raw.warnings.filter(Boolean) : [],
        items,
      },
      apiCalls: 1,
    };
  }
}

export const defaultGeminiProvider: GeminiPipelineProvider = new RealGeminiPipelineProvider();
