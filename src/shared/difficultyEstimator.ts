import { difficultyFromScore } from './rules.ts';
import type { QuestionAlternative, QuestionDifficulty, QuestionDifficultySource } from './types.ts';

export interface DifficultyEstimate {
  difficulty: QuestionDifficulty;
  difficulty_score: number;
  difficulty_source: QuestionDifficultySource;
  reasons: string[];
}

const FORMULA_SYMBOL_RE = /[=^√∑∫±≤≥≠×÷ΩμΔλθπ]|(?:\b\d+\s*\/\s*\d+\b)|(?:\b\d+[.,]\d+\b)|(?:\bpH\b|\bmol\b|\bkJ\b|\bHz\b|\bm\/s)/g;
const NEGATIVE_STEM_RE = /\b(EXCETO|INCORRETO|INCORRETA|N[ÃA]O\s+SE\s+PODE|N[ÃA]O\s+[ÉE]\s+CORRETO|FALSO|FALSA|INCOMPAT[ÍI]VEL|[ÀA]\s+EXCE[ÇC][ÃA]O|DIVERGE)\b/;
const HIGH_COMPLEXITY_VERBS_RE = /\b(infere-se|pressup[õo]e|corrobora|subjaz|paradoxo|ambiguidade|inversamente\s+proporcional|exponencial|estequiom[ée]trica|derivada|termodin[âa]mica|eletromagnetismo)\b/i;

export function estimateQuestionDifficulty(input: {
  statement: string;
  supportText?: string | null;
  alternatives?: QuestionAlternative[];
  hasVisual?: boolean;
  topicPercent?: number | null;
}): DifficultyEstimate {
  let score = 40; // Base neutra
  const reasons: string[] = [];

  const fullText = `${input.supportText ?? ''} ${input.statement}`.trim();
  const words = fullText.split(/\s+/).filter(Boolean);
  const wordCount = words.length;

  if (wordCount >= 180) {
    score += 12;
    reasons.push(`Enunciado extenso (${wordCount} palavras, +12)`);
  } else if (wordCount >= 110) {
    score += 6;
    reasons.push(`Enunciado médio-longo (${wordCount} palavras, +6)`);
  } else if (wordCount > 0 && wordCount <= 45) {
    score -= 9;
    reasons.push(`Enunciado direto (${wordCount} palavras, -9)`);
  }

  const formulaMatches = fullText.match(FORMULA_SYMBOL_RE) ?? [];
  if (formulaMatches.length >= 6) {
    score += 15;
    reasons.push(`Alta densidade de cálculos/fórmulas (${formulaMatches.length} ocorrências, +15)`);
  } else if (formulaMatches.length >= 2) {
    score += 8;
    reasons.push(`Presença de fórmulas/dados numéricos (+8)`);
  }

  if (NEGATIVE_STEM_RE.test(input.statement)) {
    score += 11;
    reasons.push('Comando negativo / exceção (+11)');
  }

  if (HIGH_COMPLEXITY_VERBS_RE.test(fullText)) {
    score += 8;
    reasons.push('Vocabulário conceitual abstrato (+8)');
  }

  if (input.hasVisual) {
    score += 5;
    reasons.push('Interpretação de recurso visual/gráfico (+5)');
  }

  const alts = input.alternatives ?? [];
  if (alts.length >= 4) {
    const lengths = alts.map((a) => a.text.trim().length).filter((n) => n > 0);
    if (lengths.length >= 4) {
      const avg = lengths.reduce((s, n) => s + n, 0) / lengths.length;
      const variance = lengths.reduce((s, n) => s + Math.pow(n - avg, 2), 0) / lengths.length;
      const cv = avg > 0 ? Math.sqrt(variance) / avg : 1;
      if (cv <= 0.18 && avg >= 28) {
        score += 8;
        reasons.push('Distratores uniformes e próximos (+8)');
      } else if (cv >= 0.55) {
        score -= 4;
        reasons.push('Alternativas heterogêneas (-4)');
      }
    }
  }

  if (typeof input.topicPercent === 'number' && Number.isFinite(input.topicPercent)) {
    if (input.topicPercent >= 10) {
      score -= 8;
      reasons.push(`Tópico recorrente no edital (${input.topicPercent}%, -8)`);
    } else if (input.topicPercent <= 3) {
      score += 9;
      reasons.push(`Tópico específico/raro no edital (${input.topicPercent}%, +9)`);
    }
  }

  const clamped = Math.round(Math.max(12, Math.min(95, score)));
  if (reasons.length === 0) {
    reasons.push('Estimativa estrutural padrão (40 pts)');
  }

  return {
    difficulty: difficultyFromScore(clamped),
    difficulty_score: clamped,
    difficulty_source: 'estimada',
    reasons,
  };
}

export function recomputeAdaptiveDifficulty(input: {
  base_score: number;
  base_reasons?: string[];
  difficulty_source: QuestionDifficultySource;
  difficulty: QuestionDifficulty;
  attempts_count: number;
  wrong_count: number;
  avg_time_sec: number | null;
  perceived_difficulty: number | null;
  is_guess_count?: number;
}): DifficultyEstimate {
  if (input.difficulty_source === 'manual') {
    return {
      difficulty: input.difficulty,
      difficulty_score: Math.round(input.base_score),
      difficulty_source: 'manual',
      reasons: input.base_reasons ?? ['Definida manualmente pelo usuário'],
    };
  }

  if (input.attempts_count < 3) {
    return {
      difficulty: difficultyFromScore(input.base_score),
      difficulty_score: Math.round(input.base_score),
      difficulty_source: input.difficulty_source === 'ia' ? 'ia' : 'estimada',
      reasons:
        input.base_reasons && input.base_reasons.length > 0
          ? input.base_reasons
          : [
              input.difficulty_source === 'ia'
                ? 'Classificação inicial por IA (menos de 3 resoluções registradas)'
                : 'Estimativa inicial (menos de 3 resoluções registradas)',
            ],
    };
  }

  const errorRate = Math.max(0, Math.min(1, input.wrong_count / input.attempts_count));
  let empirical = errorRate * 85 + 10;

  if (input.avg_time_sec !== null && input.avg_time_sec > 180) {
    empirical += Math.min(15, Math.round((input.avg_time_sec - 180) / 15));
  } else if (input.avg_time_sec !== null && input.avg_time_sec < 65 && errorRate < 0.35) {
    empirical -= 8;
  }

  if (input.perceived_difficulty === 1) empirical -= 8;
  else if (input.perceived_difficulty === 3) empirical += 12;

  if (input.is_guess_count && input.is_guess_count > 0) {
    empirical += Math.min(10, input.is_guess_count * 4);
  }

  const blended = Math.round(Math.max(10, Math.min(98, input.base_score * 0.4 + empirical * 0.6)));
  const reasons = [
    ...(input.base_reasons?.slice(0, 2) ?? []),
    `Histórico próprio: ${input.wrong_count}/${input.attempts_count} erros (${Math.round(errorRate * 100)}%)`,
  ];
  if (input.avg_time_sec !== null) {
    reasons.push(`Tempo médio: ${Math.round(input.avg_time_sec)}s`);
  }

  return {
    difficulty: difficultyFromScore(blended),
    difficulty_score: blended,
    difficulty_source: 'historico',
    reasons,
  };
}
