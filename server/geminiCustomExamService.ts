import {
  createGeminiClient,
  GeminiConfigError,
  getConfiguredGeminiModel,
} from './geminiQuestionService.ts';
import type { CustomEssaySlot } from '../src/shared/customExam.ts';

export interface EditalSourceCitation {
  field: string;
  excerpt: string;
}

export interface EditalExtractionResult {
  name: string | null;
  board_name: string | null;
  institution: string | null;
  role_or_course: string | null;
  primary_date: string | null;
  days_count: number | null;
  total_duration_min: number | null;
  phases: Array<{
    name: string;
    day_index: number;
    date: string | null;
    duration_min: number | null;
    cutoff_score: number | null;
  }>;
  sections: Array<{
    group_name: string;
    phase_index: number;
    name: string;
    question_type: 'mc4' | 'mc5' | 'ce' | 'vf' | 'sum' | 'numeric' | 'discursive' | null;
    question_count: number | null;
    weight: number | null;
    points_per_correct: number | null;
    penalty_per_wrong: number | null;
    min_score: number | null;
  }>;
  scoring: {
    points_per_correct: number | null;
    penalty_per_wrong: number | null;
    points_blank: number | null;
    annulled_rule: 'grant_all' | 'redistribute' | 'discard' | null;
    overall_cutoff_score: number | null;
    overall_cutoff_percent: number | null;
    tie_breakers: string[];
  };
  essay_slots: Array<{
    title: string;
    genre: string | null;
    min_lines: number | null;
    max_lines: number | null;
    max_score: number | null;
    min_score: number | null;
    criteria: Array<{ name: string; description: string; max_points: number }>;
    penalties: Array<{ label: string; points: number }>;
    zero_reasons: string[];
  }>;
  syllabus_items: Array<{
    section_name: string;
    title: string;
  }>;
  sources: EditalSourceCitation[];
  missing_fields: string[];
  warnings: string[];
}

export interface AiEssayGradeResult {
  is_ai_estimate: true;
  total: number;
  max_score: number;
  zero_reason: string | null;
  criteria_scores: Record<string, { score: number; comment: string }>;
  penalties_applied: string[];
  summary_comment: string;
  warnings: string[];
}

function extractTextFromInteraction(response: unknown): string {
  const respAny = response as {
    output_text?: string | null;
    outputs?: Array<{ type?: string; text?: string }>;
  };
  if (respAny?.output_text && respAny.output_text.trim()) {
    return respAny.output_text.trim();
  }
  if (Array.isArray(respAny?.outputs)) {
    const joined = respAny.outputs
      .filter((o) => o && o.type === 'text' && typeof o.text === 'string')
      .map((o) => o.text)
      .join('')
      .trim();
    if (joined) return joined;
  }
  throw new Error('Resposta vazia do serviço de IA.');
}

const EDITAL_JSON_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    name: { type: ['string', 'null'] },
    board_name: { type: ['string', 'null'] },
    institution: { type: ['string', 'null'] },
    role_or_course: { type: ['string', 'null'] },
    primary_date: { type: ['string', 'null'], description: 'YYYY-MM-DD ou null' },
    days_count: { type: ['integer', 'null'] },
    total_duration_min: { type: ['integer', 'null'] },
    phases: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          day_index: { type: 'integer' },
          date: { type: ['string', 'null'] },
          duration_min: { type: ['integer', 'null'] },
          cutoff_score: { type: ['number', 'null'] },
        },
        required: ['name', 'day_index', 'date', 'duration_min', 'cutoff_score'],
      },
    },
    sections: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          group_name: { type: 'string' },
          phase_index: { type: 'integer' },
          name: { type: 'string' },
          question_type: {
            type: ['string', 'null'],
            enum: ['mc4', 'mc5', 'ce', 'vf', 'sum', 'numeric', 'discursive', null],
          },
          question_count: { type: ['integer', 'null'] },
          weight: { type: ['number', 'null'] },
          points_per_correct: { type: ['number', 'null'] },
          penalty_per_wrong: { type: ['number', 'null'] },
          min_score: { type: ['number', 'null'] },
        },
        required: [
          'group_name',
          'phase_index',
          'name',
          'question_type',
          'question_count',
          'weight',
          'points_per_correct',
          'penalty_per_wrong',
          'min_score',
        ],
      },
    },
    scoring: {
      type: 'object',
      properties: {
        points_per_correct: { type: ['number', 'null'] },
        penalty_per_wrong: { type: ['number', 'null'] },
        points_blank: { type: ['number', 'null'] },
        annulled_rule: {
          type: ['string', 'null'],
          enum: ['grant_all', 'redistribute', 'discard', null],
        },
        overall_cutoff_score: { type: ['number', 'null'] },
        overall_cutoff_percent: { type: ['number', 'null'] },
        tie_breakers: { type: 'array', items: { type: 'string' } },
      },
      required: [
        'points_per_correct',
        'penalty_per_wrong',
        'points_blank',
        'annulled_rule',
        'overall_cutoff_score',
        'overall_cutoff_percent',
        'tie_breakers',
      ],
    },
    essay_slots: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          genre: { type: ['string', 'null'] },
          min_lines: { type: ['integer', 'null'] },
          max_lines: { type: ['integer', 'null'] },
          max_score: { type: ['number', 'null'] },
          min_score: { type: ['number', 'null'] },
          criteria: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                name: { type: 'string' },
                description: { type: 'string' },
                max_points: { type: 'number' },
              },
              required: ['name', 'description', 'max_points'],
            },
          },
          penalties: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                label: { type: 'string' },
                points: { type: 'number' },
              },
              required: ['label', 'points'],
            },
          },
          zero_reasons: { type: 'array', items: { type: 'string' } },
        },
        required: ['title', 'genre', 'min_lines', 'max_lines', 'max_score', 'min_score', 'criteria', 'penalties', 'zero_reasons'],
      },
    },
    syllabus_items: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          section_name: { type: 'string' },
          title: { type: 'string' },
        },
        required: ['section_name', 'title'],
      },
    },
    sources: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          field: { type: 'string' },
          excerpt: { type: 'string' },
        },
        required: ['field', 'excerpt'],
      },
    },
    missing_fields: { type: 'array', items: { type: 'string' } },
    warnings: { type: 'array', items: { type: 'string' } },
  },
  required: [
    'name',
    'board_name',
    'institution',
    'role_or_course',
    'primary_date',
    'days_count',
    'total_duration_min',
    'phases',
    'sections',
    'scoring',
    'essay_slots',
    'syllabus_items',
    'sources',
    'missing_fields',
    'warnings',
  ],
};

export async function extractEditalBlueprint(input: {
  text?: string;
  pdfBytes?: Uint8Array;
  pdfMime?: string;
}): Promise<EditalExtractionResult> {
  const ai = createGeminiClient();
  const model = getConfiguredGeminiModel();

  const systemInstruction = `Você extrai estrutura de editais brasileiros (concursos, vestibulares, certificações, provas escolares) em JSON estrito.
REGRAS INEGOCIÁVEIS:
1. NUNCA invente ou estime valores que não apareçam explicitamente no edital. Se não estiver escrito, retorne null (ou lista vazia []) e liste o nome do campo em missing_fields.
2. Para cada campo extraído com valor, inclua em sources um item { field, excerpt } copiando um trecho CURTO e literal do edital que comprova aquele dado.
3. Datas no formato YYYY-MM-DD apenas quando dia, mês e ano aparecerem claramente; caso contrário null.
4. Duração sempre em minutos inteiros.
5. Tipos de questão permitidos: mc4 (A-D), mc5 (A-E), ce (Certo/Errado), vf (Verdadeiro/Falso), sum (Somatória), numeric (Numérica), discursive (Discursiva).
6. Em penalty_per_wrong, informe sempre valor POSITIVO (ex.: se cada errada anula 1 certa ou desconta 0,5, coloque 1 ou 0.5).`;

  const blocks: Array<
    | { type: 'text'; text: string }
    | { type: 'document'; uri: string; mime_type: 'application/pdf' }
  > = [];

  if (input.pdfBytes && input.pdfBytes.byteLength > 0) {
    const blob = new Blob([Buffer.from(input.pdfBytes)], { type: 'application/pdf' });
    let fileInfo = await ai.files.upload({
      file: blob,
      config: { mimeType: 'application/pdf', displayName: 'edital-nexo.pdf' },
    });
    const started = Date.now();
    while (fileInfo.state === 'PROCESSING' && Date.now() - started < 30_000 && fileInfo.name) {
      await new Promise((r) => setTimeout(r, 1000));
      fileInfo = await ai.files.get({ name: fileInfo.name });
    }
    if (fileInfo.state === 'FAILED' || !fileInfo.uri) {
      throw new Error('Não foi possível processar o PDF do edital. Tente colar o texto.');
    }
    blocks.push({
      type: 'document',
      uri: fileInfo.uri,
      mime_type: 'application/pdf',
    });
  }
  const promptText = input.text?.trim()
    ? `Extraia a estrutura do edital abaixo com trechos literais de comprovação.\n\n--- EDITAL ---\n${input.text.slice(0, 80_000)}`
    : 'Extraia a estrutura deste edital em PDF com trechos literais de comprovação.';
  blocks.push({ type: 'text', text: promptText });

  const response = await ai.interactions.create({
    model,
    system_instruction: systemInstruction,
    input: blocks as never,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: EDITAL_JSON_SCHEMA,
    },
    store: false,
  });

  const raw = extractTextFromInteraction(response);
  return JSON.parse(raw) as EditalExtractionResult;
}

export async function estimateCustomEssayWithAi(params: {
  slot: CustomEssaySlot;
  theme: string;
  essayText: string;
  lineCount?: number | null;
}): Promise<AiEssayGradeResult> {
  const ai = createGeminiClient();
  const model = getConfiguredGeminiModel();

  const { slot, theme, essayText, lineCount } = params;
  const criteriaSummary = slot.criteria.map((c) => ({
    id: c.id,
    name: c.name,
    description: c.description,
    max_points: c.max_points,
    levels: c.levels,
  }));
  const penaltiesSummary = slot.penalties.map((p) => ({
    id: p.id,
    label: p.label,
    points: p.points,
  }));

  const schema: Record<string, unknown> = {
    type: 'object',
    properties: {
      zero_reason: { type: ['string', 'null'] },
      criteria: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            score: { type: 'number' },
            comment: { type: 'string' },
          },
          required: ['id', 'score', 'comment'],
        },
      },
      penalties_applied: { type: 'array', items: { type: 'string' } },
      total: { type: 'number' },
      summary_comment: { type: 'string' },
      warnings: { type: 'array', items: { type: 'string' } },
    },
    required: ['zero_reason', 'criteria', 'penalties_applied', 'total', 'summary_comment', 'warnings'],
  };

  const systemInstruction = `Você avalia uma redação brasileira como ESTIMATIVA PEDAGÓGICA seguindo ESTRITAMENTE os critérios, limites, níveis, penalidades e motivos de zero definidos pelo usuário.
Regras:
- Nunca invente critérios novos.
- Use exatamente os IDs de critério e penalidade fornecidos.
- Se um critério tiver "levels", escolha preferencialmente um dos níveis permitidos; nunca ultrapasse max_points.
- Se o texto atender a um motivo de zero listado, informe-o em zero_reason e atribua total 0.
- Seja objetivo, claro e construtivo nos comentários em português brasileiro.`;

  const prompt = JSON.stringify(
    {
      rubric: {
        title: slot.title,
        genre: slot.genre,
        min_lines: slot.min_lines,
        max_lines: slot.max_lines,
        max_score: slot.max_score,
        criteria: criteriaSummary,
        penalties: penaltiesSummary,
        zero_reasons: slot.zero_reasons,
      },
      submission: {
        theme: theme || slot.title,
        line_count: lineCount ?? null,
        text: essayText.slice(0, 30_000),
      },
    },
    null,
    2
  );

  const response = await ai.interactions.create({
    model,
    system_instruction: systemInstruction,
    input: [{ type: 'text', text: prompt }],
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema,
    },
    store: false,
  });

  const parsed = JSON.parse(extractTextFromInteraction(response)) as {
    zero_reason: string | null;
    criteria: Array<{ id: string; score: number; comment: string }>;
    penalties_applied: string[];
    total: number;
    summary_comment: string;
    warnings: string[];
  };

  const criteriaScores: Record<string, { score: number; comment: string }> = {};
  const validCritMap = new Map(slot.criteria.map((c) => [c.id, c]));
  let recomputed = 0;

  for (const item of parsed.criteria || []) {
    const def = validCritMap.get(item.id);
    if (!def) continue;
    const clamped = Math.max(0, Math.min(def.max_points, Number(item.score) || 0));
    criteriaScores[item.id] = { score: Math.round(clamped * 100) / 100, comment: String(item.comment || '') };
    recomputed += clamped;
  }

  const validPenalties = new Map(slot.penalties.map((p) => [p.id, p]));
  const appliedPenalties = (parsed.penalties_applied || []).filter((pid) => validPenalties.has(pid));
  for (const pid of appliedPenalties) {
    recomputed = Math.max(0, recomputed - (validPenalties.get(pid)?.points ?? 0));
  }

  let finalTotal = slot.criteria.length > 0 ? recomputed : Math.max(0, Math.min(slot.max_score, Number(parsed.total) || 0));
  if (parsed.zero_reason) finalTotal = 0;
  finalTotal = Math.round(Math.max(0, Math.min(slot.max_score, finalTotal)) * 100) / 100;

  return {
    is_ai_estimate: true,
    total: finalTotal,
    max_score: slot.max_score,
    zero_reason: parsed.zero_reason || null,
    criteria_scores: criteriaScores,
    penalties_applied: appliedPenalties,
    summary_comment: String(parsed.summary_comment || ''),
    warnings: Array.isArray(parsed.warnings) ? parsed.warnings.map(String) : [],
  };
}

export { GeminiConfigError };
