import { ALL_SYLLABUS_TOPICS, type SyllabusTopicItem } from './syllabusData.ts';
import type {
  ExamBoard,
  StudyFrontSuggestionDraft,
  StudyFrontSuggestionGroup,
  StudyFrontSuggestionTopic,
  StudyFrontTopicStatus,
} from './types.ts';

export const FRONT_COLOR_SWATCHES: string[] = [
  '#8B5CF6',
  '#EA6A12',
  '#2563EB',
  '#16A34A',
  '#0D9488',
  '#DC2626',
  '#D97706',
  '#EC4899',
  '#0EA5E9',
  '#4F46E5',
];

export const FRONT_TOPIC_STATUS_META: Record<
  StudyFrontTopicStatus,
  { label: string; next: StudyFrontTopicStatus; textClass: string }
> = {
  pendente: {
    label: 'Pendente',
    next: 'estudando',
    textClass: 'text-[var(--text-secondary)]',
  },
  estudando: {
    label: 'Estudando',
    next: 'revisao',
    textClass: 'text-[#F59E0B]',
  },
  revisao: {
    label: 'Em revisão',
    next: 'dominado',
    textClass: 'text-[#38BDF8]',
  },
  dominado: {
    label: 'Dominado',
    next: 'pendente',
    textClass: 'text-[#22C55E]',
  },
};

export function normalizeTextFold(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function getFrontCodeLabel(index: number): string {
  const letters = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
  if (index >= 0 && index < letters.length) {
    return `Frente ${letters[index]}`;
  }
  return `Frente ${index + 1}`;
}

export function nextFrontCode(existingCodes: string[]): string {
  const normalized = new Set(existingCodes.map((c) => normalizeTextFold(c)));
  for (let i = 0; i < 8; i += 1) {
    const candidate = getFrontCodeLabel(i);
    if (!normalized.has(normalizeTextFold(candidate))) {
      return candidate;
    }
  }
  return `Frente ${existingCodes.length + 1}`;
}

const DISCIPLINE_SYNONYMS: Array<{ canonical: string; aliases: string[] }> = [
  { canonical: 'matematica', aliases: ['matematica', 'mat'] },
  { canonical: 'biologia', aliases: ['biologia', 'bio'] },
  { canonical: 'fisica', aliases: ['fisica', 'fis'] },
  { canonical: 'quimica', aliases: ['quimica', 'qui'] },
  { canonical: 'historia', aliases: ['historia', 'hist', 'historia do brasil', 'historia geral'] },
  { canonical: 'geografia', aliases: ['geografia', 'geo'] },
  { canonical: 'filosofia', aliases: ['filosofia', 'filo'] },
  { canonical: 'sociologia', aliases: ['sociologia', 'socio'] },
  {
    canonical: 'linguagens',
    aliases: ['portugues', 'lingua portuguesa', 'linguagens', 'gramatica', 'interpretacao', 'linguagens & redacao'],
  },
  { canonical: 'literatura', aliases: ['literatura', 'literatura brasileira'] },
  { canonical: 'ingles', aliases: ['ingles', 'lingua inglesa', 'lingua estrangeira'] },
  { canonical: 'espanhol', aliases: ['espanhol', 'lingua espanhola'] },
  { canonical: 'redacao', aliases: ['redacao', 'redacao enem', 'redacao unirv'] },
];

export function resolveCanonicalDisciplineKey(subjectName: string): string {
  const norm = normalizeTextFold(subjectName);
  for (const entry of DISCIPLINE_SYNONYMS) {
    if (entry.aliases.some((a) => norm === a || norm.includes(a) || a.includes(norm))) {
      return entry.canonical;
    }
  }
  return norm;
}

export function matchSyllabusTopicsForSubject(
  subjectName: string,
  board: ExamBoard | 'ALL' = 'ENEM',
  areaHint?: string | null
): SyllabusTopicItem[] {
  const canonical = resolveCanonicalDisciplineKey(subjectName);
  const candidates = ALL_SYLLABUS_TOPICS.filter((t) => (board === 'ALL' ? true : t.board === board));

  const exactByDiscipline = candidates.filter((t) => {
    const tNorm = normalizeTextFold(t.discipline);
    const tCanon = resolveCanonicalDisciplineKey(t.discipline);

    if (canonical === 'linguagens' && (tNorm.includes('linguagens') || tNorm.includes('portuguesa'))) {
      return true;
    }
    if (canonical === 'literatura' && tNorm.includes('literatura')) {
      return true;
    }
    if (canonical === 'redacao' && (tNorm.includes('redacao') || t.area === 'RED')) {
      return true;
    }
    if (canonical === 'historia' && (tNorm.includes('historia') || t.macroTopic.toLowerCase().includes('histór'))) {
      return true;
    }
    if (canonical === 'geografia' && (tNorm.includes('geografia') || t.macroTopic.toLowerCase().includes('geogr'))) {
      return true;
    }
    if (canonical === 'filosofia' && (tNorm.includes('filosofia') || t.macroTopic.toLowerCase().includes('filosof'))) {
      return true;
    }
    if (canonical === 'sociologia' && (tNorm.includes('sociologia') || t.macroTopic.toLowerCase().includes('sociol'))) {
      return true;
    }
    return tCanon === canonical || tNorm.includes(canonical) || canonical.includes(tNorm);
  });

  if (exactByDiscipline.length > 0) {
    return [...exactByDiscipline].sort((a, b) => a.recommendedOrder - b.recommendedOrder);
  }

  // Fallback by area if subject name is non-standard
  if (areaHint) {
    const areaNorm = areaHint.toUpperCase();
    const byArea = candidates.filter((t) => String(t.area).toUpperCase().includes(areaNorm));
    if (byArea.length > 0) {
      return [...byArea].sort((a, b) => a.recommendedOrder - b.recommendedOrder);
    }
  }

  return [];
}

interface CuratedFrontRule {
  code: string;
  name: string;
  description: string;
  keywords: string[];
}

const CURATED_THREE_FRONT_TEMPLATES: Record<string, CuratedFrontRule[]> = {
  biologia: [
    {
      code: 'Frente A',
      name: 'Bioquímica, Citologia e Genética',
      description: 'Base molecular, organelas, divisão celular, síntese proteica, biotecnologia e hereditariedade.',
      keywords: ['citologia', 'bioquimica', 'metabolismo', 'energetico', 'genetica', 'biotecnologia', 'molecular', 'celula', 'hereditariedade', 'nucleo'],
    },
    {
      code: 'Frente B',
      name: 'Fisiologia Humana, Microbiologia e Saúde',
      description: 'Sistemas humanos, imunologia, doenças brasileiras, vírus, bactérias e parasitologia.',
      keywords: ['fisiologia', 'microbiologia', 'imunologia', 'saude', 'histologia', 'embriologia', 'doenca', 'imun', 'sangu', 'endocrin', 'nervos', 'circulat'],
    },
    {
      code: 'Frente C',
      name: 'Ecologia, Evolução, Botânica e Zoologia',
      description: 'Fluxo de energia, biomas, impactos ambientais, adaptação evolutiva e fisiologia vegetal/animal.',
      keywords: ['ecologia', 'botanica', 'zoologia', 'evolucao', 'bioma', 'ambiental', 'sistematica', 'taxonomia', 'vegetal'],
    },
  ],
  matematica: [
    {
      code: 'Frente A',
      name: 'Matemática Básica, Álgebra e Funções',
      description: 'Razão, proporção, porcentagem, equações, funções afim/quadrática/exponencial/logarítmica e PA/PG.',
      keywords: ['basica', 'algebra', 'func', 'razao', 'proporc', 'porcent', 'equac', 'log', 'exponencial', 'sequenc', 'matriz', 'sistema', 'numerico'],
    },
    {
      code: 'Frente B',
      name: 'Geometria Plana, Espacial e Analítica',
      description: 'Áreas, semelhança, trigonometria, prismas, cilindros, cones, esferas, retas e circunferências.',
      keywords: ['geometria', 'trigonometria', 'plana', 'espacial', 'analitica', 'area', 'volume', 'triangulo', 'circunfer'],
    },
    {
      code: 'Frente C',
      name: 'Estatística, Probabilidade e Combinatória',
      description: 'Gráficos, medidas de tendência central e dispersão, contagem, arranjos, combinações e probabilidade.',
      keywords: ['estatistica', 'probabilidade', 'combinatoria', 'contagem', 'grafico', 'media', 'desvio', 'variancia', 'financeira'],
    },
  ],
  fisica: [
    {
      code: 'Frente A',
      name: 'Mecânica, Dinâmica e Gravitação',
      description: 'Cinemática, leis de Newton, trabalho, energia, impulso, estática, hidrostática e gravitação.',
      keywords: ['cinematica', 'dinamica', 'mecanica', 'energia', 'trabalho', 'hidrostatica', 'gravitacao', 'impulso', 'vetor', 'estatica', 'rotacao'],
    },
    {
      code: 'Frente B',
      name: 'Termologia, Óptica e Ondulatória',
      description: 'Calorimetria, gases, leis da termodinâmica, espelhos, lentes, fenômenos ondulatórios e acústica.',
      keywords: ['termologia', 'termodinamica', 'optica', 'ondulatoria', 'calor', 'onda', 'som', 'luz', 'lente', 'espelho', 'gas'],
    },
    {
      code: 'Frente C',
      name: 'Eletricidade, Magnetismo e Física Moderna',
      description: 'Eletrostática, eletrodinâmica, circuitos elétricos, eletromagnetismo, indução e noções modernas.',
      keywords: ['eletricidade', 'eletrodinamica', 'eletrostatica', 'magnetismo', 'eletromagnetismo', 'circuito', 'capacitor', 'moderna', 'faraday', 'resistor'],
    },
  ],
  quimica: [
    {
      code: 'Frente A',
      name: 'Química Geral, Inorgânica e Estequiometria',
      description: 'Atomística, tabela periódica, ligações, interações intermoleculares, funções inorgânicas e cálculos estequiométricos.',
      keywords: ['geral', 'inorganica', 'estequiometria', 'ligac', 'intermolecular', 'atom', 'tabela', 'acido', 'base', 'sal', 'oxido', 'mol', 'transformac'],
    },
    {
      code: 'Frente B',
      name: 'Físico-Química e Transformações Energéticas',
      description: 'Soluções, termoquímica, cinética química, equilíbrio químico/iônico, pH e eletroquímica.',
      keywords: ['fisico', 'soluc', 'termoquimica', 'cinetica', 'equilibrio', 'eletroquimica', 'ph', 'pilha', 'eletr', 'radioatividade', 'gases'],
    },
    {
      code: 'Frente C',
      name: 'Química Orgânica, Polímeros e Meio Ambiente',
      description: 'Funções orgânicas, isomeria, reações orgânicas, biomoléculas, polímeros e química ambiental.',
      keywords: ['organica', 'carbono', 'isomeria', 'polimero', 'ambiental', 'petroleo', 'energia', 'reacoes', 'hidrocarboneto'],
    },
  ],
  historia: [
    {
      code: 'Frente A',
      name: 'História do Brasil (Colônia, Império e República)',
      description: 'Formação territorial, escravidão, período imperial, Era Vargas, ditadura militar e redemocratização.',
      keywords: ['brasil', 'colonia', 'imperio', 'republica', 'vargas', 'ditadura', 'escrav', 'indigena', 'constituic'],
    },
    {
      code: 'Frente B',
      name: 'História Geral (Antiga, Medieval e Moderna)',
      description: 'Antiguidade clássica, feudalismo, Renascimento, absolutismo, expansionismo e revoluções burguesas.',
      keywords: ['antiga', 'medieval', 'moderna', 'feudal', 'renascimento', 'burgues', 'iluminismo', 'absolut', 'navegac'],
    },
    {
      code: 'Frente C',
      name: 'História Contemporânea e Geopolítica do Século XX',
      description: 'Revoluções industriais, guerras mundiais, totalitarismos, Guerra Fria e América Latina contemporânea.',
      keywords: ['contemporanea', 'guerra fria', 'totalitar', 'revolucao', 'xx', 'america latina', 'descoloniz', 'imperialismo'],
    },
  ],
  geografia: [
    {
      code: 'Frente A',
      name: 'Geografia Física, Cartografia e Meio Ambiente',
      description: 'Clima, relevo, hidrografia, solos, domínios morfoclimáticos brasileiros e questões ambientais.',
      keywords: ['fisica', 'clima', 'relevo', 'hidrografia', 'cartografia', 'bioma', 'ambiental', 'solo', 'natureza'],
    },
    {
      code: 'Frente B',
      name: 'Geografia Humana, Urbana e Agrária',
      description: 'Demografia, urbanização, migrações, espaço agrário brasileiro, indústria e matrizes energéticas.',
      keywords: ['humana', 'urbana', 'agraria', 'demografia', 'populacao', 'industria', 'energia', 'agricultura', 'migrac'],
    },
    {
      code: 'Frente C',
      name: 'Geopolítica, Globalização e Economia Mundial',
      description: 'Blocos econômicos, nova ordem mundial, comércio internacional, conflitos e fluxos globais.',
      keywords: ['geopolitica', 'globalizacao', 'economia', 'bloco', 'comercio', 'ordem mundial', 'territorio', 'rede'],
    },
  ],
};

function toSuggestionTopic(t: SyllabusTopicItem): StudyFrontSuggestionTopic {
  return {
    syllabus_key: t.key,
    title: t.title,
    board: t.board,
    discipline: t.discipline,
    macro_topic: t.macroTopic,
    incidence_label: t.incidenceLabel,
    percent: t.percent,
  };
}

function summarizeFrontTitleFromTopics(topics: SyllabusTopicItem[], fallbackName: string): string {
  if (topics.length === 0) return fallbackName;
  const macroWeights = new Map<string, number>();
  for (const t of topics) {
    const label = t.macroTopic.replace(/^\d+[\.\)]\s*/, '').trim();
    macroWeights.set(label, (macroWeights.get(label) ?? 0) + (t.percent ?? 5) + 1);
  }
  const topMacros = Array.from(macroWeights.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 2)
    .map(([label]) => label);
  return topMacros.length > 0 ? topMacros.join(' e ') : fallbackName;
}

function buildSmartCuratedSplit(
  canonicalDiscipline: string,
  topics: SyllabusTopicItem[],
  frontCount: number,
  board: ExamBoard,
  baseColor: string
): StudyFrontSuggestionDraft[] | null {
  const templates = CURATED_THREE_FRONT_TEMPLATES[canonicalDiscipline];
  if (!templates || frontCount !== 3 || topics.length < 3) return null;

  const buckets: SyllabusTopicItem[][] = [[], [], []];
  for (const topic of topics) {
    const hay = normalizeTextFold(`${topic.macroTopic} ${topic.title} ${topic.description}`);
    let bestIdx = -1;
    let bestScore = 0;
    templates.forEach((tpl, idx) => {
      let score = 0;
      for (const kw of tpl.keywords) {
        if (hay.includes(kw)) score += 1;
      }
      if (score > bestScore) {
        bestScore = score;
        bestIdx = idx;
      }
    });
    if (bestIdx === -1) {
      // Balance into whichever bucket currently has fewest items
      bestIdx = buckets
        .map((b, idx) => ({ len: b.length, idx }))
        .sort((a, b) => a.len - b.len)[0].idx;
    }
    buckets[bestIdx].push(topic);
  }

  // Ensure every bucket gets at least 1 topic if total >= 3
  for (let i = 0; i < 3; i += 1) {
    if (buckets[i].length === 0) {
      const donor = buckets
        .map((b, idx) => ({ len: b.length, idx }))
        .sort((a, b) => b.len - a.len)[0];
      if (donor && donor.len > 1) {
        const moved = buckets[donor.idx].pop();
        if (moved) buckets[i].push(moved);
      }
    }
  }

  return templates.map((tpl, idx) => ({
    tempId: `${canonicalDiscipline}-${board}-f${idx + 1}`,
    code: tpl.code,
    name: tpl.name,
    description: tpl.description,
    color: idx === 0 ? baseColor : FRONT_COLOR_SWATCHES[(idx + 1) % FRONT_COLOR_SWATCHES.length],
    board,
    weekly_goal_minutes: 120,
    topics: buckets[idx].map(toSuggestionTopic),
  }));
}

export function suggestFrontsForSubject(params: {
  subjectId: number | null;
  subjectName: string;
  subjectColor?: string | null;
  areaHint?: string | null;
  board: ExamBoard;
  frontCount: number;
}): StudyFrontSuggestionGroup {
  const safeCount = Math.max(1, Math.min(6, Math.round(params.frontCount || 3)));
  const baseColor = params.subjectColor || '#8B5CF6';
  const canonical = resolveCanonicalDisciplineKey(params.subjectName);

  // Prefer selected board; if empty for custom discipline, search across all boards
  let topics = matchSyllabusTopicsForSubject(params.subjectName, params.board, params.areaHint);
  if (topics.length === 0) {
    topics = matchSyllabusTopicsForSubject(params.subjectName, 'ALL', params.areaHint);
  }

  const effectiveCount = topics.length > 0 ? Math.min(safeCount, topics.length) : safeCount;

  const curated = buildSmartCuratedSplit(canonical, topics, effectiveCount, params.board, baseColor);
  if (curated) {
    return {
      subject_id: params.subjectId,
      subject_name: params.subjectName,
      subject_color: baseColor,
      board: params.board,
      front_count: curated.length,
      fronts: curated,
    };
  }

  // Group by macroTopic cleanly and balance into effectiveCount fronts
  const macroGroupsMap = new Map<string, SyllabusTopicItem[]>();
  for (const t of topics) {
    const key = t.macroTopic || t.discipline;
    const list = macroGroupsMap.get(key) ?? [];
    list.push(t);
    macroGroupsMap.set(key, list);
  }
  const macroGroups = Array.from(macroGroupsMap.values());

  const buckets: SyllabusTopicItem[][] = Array.from({ length: effectiveCount }, () => []);

  if (macroGroups.length >= effectiveCount) {
    // Greedy load-balanced assignment keeping macroTopics intact
    const sortedMacros = [...macroGroups].sort((a, b) => b.length - a.length);
    for (const group of sortedMacros) {
      const lightestIdx = buckets
        .map((b, idx) => ({ len: b.length, idx }))
        .sort((a, b) => a.len - b.len)[0].idx;
      buckets[lightestIdx].push(...group);
    }
  } else if (topics.length > 0) {
    // Even slice across ordered topics
    const chunkSize = Math.ceil(topics.length / effectiveCount);
    for (let i = 0; i < effectiveCount; i += 1) {
      buckets[i] = topics.slice(i * chunkSize, (i + 1) * chunkSize);
    }
  }

  const drafts: StudyFrontSuggestionDraft[] = buckets.map((bucketTopics, idx) => {
    const code = getFrontCodeLabel(idx);
    const defaultTitle =
      effectiveCount === 1
        ? `Edital completo de ${params.subjectName}`
        : `${params.subjectName} — Núcleo ${idx + 1}`;
    const derivedName = summarizeFrontTitleFromTopics(bucketTopics, defaultTitle);
    const orderedTopics = [...bucketTopics].sort((a, b) => a.recommendedOrder - b.recommendedOrder);
    return {
      tempId: `${canonical}-${params.board}-f${idx + 1}`,
      code,
      name: derivedName,
      description:
        orderedTopics.length > 0
          ? `${orderedTopics.length} assunto(s) do edital ${params.board} selecionados automaticamente.`
          : `Frente personalizada para organizar os módulos de ${params.subjectName}.`,
      color: idx === 0 ? baseColor : FRONT_COLOR_SWATCHES[(idx + 2) % FRONT_COLOR_SWATCHES.length],
      board: params.board,
      weekly_goal_minutes: Math.max(60, Math.round(360 / effectiveCount / 30) * 30),
      topics: orderedTopics.map(toSuggestionTopic),
    };
  });

  return {
    subject_id: params.subjectId,
    subject_name: params.subjectName,
    subject_color: baseColor,
    board: params.board,
    front_count: drafts.length,
    fronts: drafts,
  };
}

export function suggestFrontsBatch(params: {
  board: ExamBoard;
  requests: Array<{
    subjectId: number | null;
    subjectName: string;
    subjectColor?: string | null;
    areaHint?: string | null;
    frontCount: number;
  }>;
}): StudyFrontSuggestionGroup[] {
  return params.requests.map((req) =>
    suggestFrontsForSubject({
      subjectId: req.subjectId,
      subjectName: req.subjectName,
      subjectColor: req.subjectColor,
      areaHint: req.areaHint,
      board: params.board,
      frontCount: req.frontCount,
    })
  );
}
