import { ALL_SYLLABUS_TOPICS, type SyllabusTopicItem } from './syllabusData.ts';

const PORTUGUESE_STOPWORDS = new Set([
  'a', 'ao', 'aos', 'as', 'com', 'como', 'da', 'das', 'de', 'do', 'dos', 'e', 'em', 'entre',
  'essa', 'esse', 'esta', 'este', 'foi', 'na', 'nas', 'no', 'nos', 'o', 'os', 'ou', 'para',
  'pela', 'pelas', 'pelo', 'pelos', 'por', 'qual', 'quais', 'que', 'se', 'sem', 'ser', 'sobre',
  'sua', 'suas', 'seu', 'seus', 'tem', 'uma', 'umas', 'um', 'uns', 'nao', 'mais', 'menos',
  'muito', 'pode', 'podem', 'partir', 'texto', 'questao', 'alternativa', 'correta', 'indica',
]);

// Sinônimos offline para ampliar precisão nos tópicos do ENEM sem uso de IA
const CURATED_SYNONYMS: Array<{ pattern: RegExp; boostTokens: string[] }> = [
  { pattern: /estequiometri|mol\b|massa molar|reagente limitante|rendimento/i, boostTokens: ['estequiometria', 'quimica', 'calculos'] },
  { pattern: /cinematica|velocidade media|aceleracao|mru|mruv|queda livre/i, boostTokens: ['cinematica', 'movimento', 'mecanica'] },
  { pattern: /resistor|corrente eletrica|tensao|ohm|circuito|potencia eletrica/i, boostTokens: ['eletrodinamica', 'eletricidade', 'circuitos'] },
  { pattern: /probabilidade|arranjo|combinacao|permutacao|fatorial/i, boostTokens: ['probabilidade', 'analise', 'combinatoria'] },
  { pattern: /funcao afim|funcao quadratica|parabola|vertice|exponencial|logaritmo/i, boostTokens: ['funcoes', 'funcao', 'equacoes'] },
  { pattern: /triangulo|seno|cosseno|tangente|pitagoras|poligono|circunferencia|cilindro|cone|esfera/i, boostTokens: ['geometria', 'trigonometria', 'espacial', 'plana'] },
  { pattern: /ecossistema|cadeia alimentar|trofico|bioma|eutrofizacao|efeito estufa/i, boostTokens: ['ecologia', 'ambiental', 'biomas'] },
  { pattern: /dna|rna|gene|alelo|genotipo|fenotipo|mendel|cromossomo/i, boostTokens: ['genetica', 'molecular', 'hereditariedade'] },
  { pattern: /citologia|mitocondria|ribossomo|membrana plasmatica|osmose|fotossintese/i, boostTokens: ['citologia', 'celula', 'metabolismo'] },
  { pattern: /vargas|ditadura|militar|republica|brasil colonia|escravidao|abolicionismo/i, boostTokens: ['historia', 'brasil', 'republica'] },
  { pattern: /globalizacao|urbanizacao|migracao|demografia|agraria|relevo|clima|el nino/i, boostTokens: ['geografia', 'espaco', 'demografia'] },
  { pattern: /modernismo|vanguarda|romantismo|realismo|semana de 22|figura de linguagem|metafora/i, boostTokens: ['literatura', 'linguagem', 'estilistica'] },
  { pattern: /acido|base|ph\b|poh\b|titulacao|neutralizacao|hidrolise/i, boostTokens: ['acidos', 'bases', 'equilibrio', 'quimico'] },
  { pattern: /termodinamica|calorimetria|entropia|entalpia|calor especifico|lei de hess/i, boostTokens: ['termologia', 'termoquimica', 'termodinamica'] },
  { pattern: /ondas|frequencia|comprimento de onda|efeito doppler|acustica|optica|refracao/i, boostTokens: ['ondulatoria', 'optica', 'ondas'] },
];

export function normalizeTextTokens(text: string): string[] {
  const clean = text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ');

  const tokens: string[] = [];
  for (const part of clean.split(/\s+/)) {
    if (part.length < 3) continue;
    if (PORTUGUESE_STOPWORDS.has(part)) continue;
    tokens.push(part);
  }
  return tokens;
}

interface IndexedTopic {
  topic: SyllabusTopicItem;
  titleTokens: Set<string>;
  macroTokens: Set<string>;
  bodyTokens: Set<string>;
  normalizedTitle: string;
}

let cachedEnemIndex: IndexedTopic[] | null = null;

function getEnemTopicIndex(): IndexedTopic[] {
  if (cachedEnemIndex) return cachedEnemIndex;
  const enemTopics = ALL_SYLLABUS_TOPICS.filter((t) => t.board === 'ENEM' && t.area !== 'RED');
  cachedEnemIndex = enemTopics.map((topic) => {
    const titleTokens = new Set(normalizeTextTokens(topic.title));
    const macroTokens = new Set(normalizeTextTokens(`${topic.discipline} ${topic.macroTopic}`));
    const bodyTokens = new Set(
      normalizeTextTokens(`${topic.description ?? ''} ${topic.questionHint ?? ''}`)
    );
    return {
      topic,
      titleTokens,
      macroTokens,
      bodyTokens,
      normalizedTitle: topic.title
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase(),
    };
  });
  return cachedEnemIndex;
}

export interface ConfirmedTopicExample {
  tokens: string[];
  syllabus_key: string;
  isManual?: boolean;
}

export interface TopicMatchResult {
  syllabus_key: string | null;
  title: string | null;
  area: string | null;
  confidence: number;
  topicPercent: number | null;
}

export function matchQuestionToTopic(input: {
  statement: string;
  alternativesText?: string;
  area?: string | null;
  confirmedHistory?: ConfirmedTopicExample[];
}): TopicMatchResult {
  const fullText = `${input.statement} ${input.alternativesText ?? ''}`.trim();
  if (!fullText) {
    return { syllabus_key: null, title: null, area: input.area ?? null, confidence: 0, topicPercent: null };
  }

  const rawTokens = normalizeTextTokens(fullText);
  const tokenFreq = new Map<string, number>();
  for (const tok of rawTokens) {
    tokenFreq.set(tok, (tokenFreq.get(tok) ?? 0) + 1);
  }
  for (const rule of CURATED_SYNONYMS) {
    if (rule.pattern.test(fullText)) {
      for (const bt of rule.boostTokens) {
        tokenFreq.set(bt, (tokenFreq.get(bt) ?? 0) + 2);
      }
    }
  }

  const normalizedFull = fullText
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

  // Histórico de confirmações manuais do usuário melhora o ranqueamento local
  const historyBoostByKey = new Map<string, number>();
  if (input.confirmedHistory && input.confirmedHistory.length > 0) {
    for (const ex of input.confirmedHistory) {
      let overlap = 0;
      for (const t of ex.tokens) {
        if (tokenFreq.has(t)) overlap += 1;
      }
      if (overlap >= 2) {
        const manualBonus = ex.isManual ? 3 : 0;
        const boost = Math.min(11, overlap * 1.4 + manualBonus);
        historyBoostByKey.set(
          ex.syllabus_key,
          Math.max(historyBoostByKey.get(ex.syllabus_key) ?? 0, boost)
        );
      }
    }
  }

  const index = getEnemTopicIndex();
  let best: IndexedTopic | null = null;
  let bestScore = 0;

  for (const item of index) {
    const sameArea = !input.area || item.topic.area === input.area;
    if (input.area && ['LC', 'CH', 'CN', 'MT'].includes(input.area) && !sameArea) {
      continue;
    }

    let score = 0;
    if (item.normalizedTitle.length >= 6 && normalizedFull.includes(item.normalizedTitle)) {
      score += 12;
    }

    for (const tok of item.titleTokens) {
      const freq = tokenFreq.get(tok);
      if (freq) score += Math.min(3, freq) * 3.2;
    }
    for (const tok of item.macroTokens) {
      const freq = tokenFreq.get(tok);
      if (freq) score += Math.min(2, freq) * 1.8;
    }
    for (const tok of item.bodyTokens) {
      const freq = tokenFreq.get(tok);
      if (freq) score += Math.min(2, freq) * 1.1;
    }

    // Prefix stem match para flexões verbais/nominais em português
    for (const tok of item.titleTokens) {
      if (tok.length < 5) continue;
      const stem = tok.slice(0, 5);
      for (const [qTok] of tokenFreq) {
        if (qTok !== tok && qTok.startsWith(stem)) {
          score += 1.2;
          break;
        }
      }
    }

    score += historyBoostByKey.get(item.topic.key) ?? 0;

    if (score > bestScore) {
      bestScore = score;
      best = item;
    }
  }

  if (!best || bestScore < 2.2) {
    return {
      syllabus_key: null,
      title: null,
      area: input.area ?? null,
      confidence: 0,
      topicPercent: null,
    };
  }

  const confidence = Number(Math.min(0.98, Math.max(0.25, bestScore / 18)).toFixed(2));
  return {
    syllabus_key: best.topic.key,
    title: best.topic.title,
    area: String(best.topic.area),
    confidence,
    topicPercent: best.topic.percent ?? null,
  };
}
