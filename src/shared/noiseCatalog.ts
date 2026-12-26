export type NoiseCategory = 'cores' | 'ambientes' | 'experimental';

export type NoiseId =
  | 'branco'
  | 'rosa'
  | 'marrom'
  | 'azul'
  | 'violeta'
  | 'cinza'
  | 'verde'
  | 'chuva_leve'
  | 'chuva_forte'
  | 'trovoada'
  | 'ondas'
  | 'vento'
  | 'riacho'
  | 'fogueira'
  | 'ventilador'
  | 'ar_condicionado'
  | 'aviao'
  | 'trem'
  | 'cafeteria'
  | 'binaural_alfa'
  | 'binaural_beta';

export type NoiseCoverMotif =
  | 'particles'
  | 'rain-light'
  | 'rain-heavy'
  | 'thunder'
  | 'waves'
  | 'wind'
  | 'stream'
  | 'fire'
  | 'fan'
  | 'ac'
  | 'plane'
  | 'train'
  | 'cafe'
  | 'binaural-alpha'
  | 'binaural-beta';

export interface NoiseDefinition {
  id: NoiseId;
  name: string;
  shortName: string;
  category: NoiseCategory;
  description: string;
  whenHelps: string;
  whenAvoid: string;
  disclaimer: string;
  requiresHeadphones?: boolean;
  defaultVolume: number;
  motif: NoiseCoverMotif;
  gradientFrom: string;
  gradientVia: string;
  gradientTo: string;
  accent: string;
  synonyms: string[];
  syntheticNote?: string;
}

export interface NoiseMixTrack {
  id: NoiseId;
  volume: number; // 0..1
}

export interface NoiseMix {
  id: string;
  name: string;
  description?: string;
  tracks: NoiseMixTrack[];
  isPreset?: boolean;
  createdAt?: number;
}

export interface IslandNoiseSettings {
  islandEnabled: boolean;
  islandTimer: boolean;
  islandNoise: boolean;
  islandUploads: boolean;
  islandSchedule: boolean;
  islandReviews: boolean;
  islandDailyGoal: boolean;
  islandAnimations: boolean;
  animatedCovers: boolean;
  playWithTimer: boolean;
  pomodoroFocusSoundId: NoiseId | 'none';
  pomodoroBreakSoundId: NoiseId | 'none';
  realExamMode: boolean;
}

export const DEFAULT_ISLAND_NOISE_SETTINGS: IslandNoiseSettings = {
  islandEnabled: true,
  islandTimer: true,
  islandNoise: true,
  islandUploads: true,
  islandSchedule: true,
  islandReviews: true,
  islandDailyGoal: true,
  islandAnimations: true,
  animatedCovers: true,
  playWithTimer: false,
  pomodoroFocusSoundId: 'chuva_leve',
  pomodoroBreakSoundId: 'none',
  realExamMode: true,
};

export const MAX_MIX_TRACKS = 4;

export const NOISE_CATEGORY_META: Record<NoiseCategory, { label: string; subtitle: string }> = {
  cores: {
    label: 'Cores',
    subtitle: 'Espectros contínuos gerados matematicamente. O efeito varia de pessoa para pessoa.',
  },
  ambientes: {
    label: 'Ambientes',
    subtitle: 'Paisagens sonoras sintetizadas em tempo real, sem arquivos de áudio nem emendas audíveis.',
  },
  experimental: {
    label: 'Experimental',
    subtitle: 'Tons binaurais que exigem fones estéreo. Evidência científica ainda é limitada e o efeito varia.',
  },
};

export const NOISE_CATALOG: NoiseDefinition[] = [
  // ---------- CORES ----------
  {
    id: 'branco',
    name: 'Ruído Branco',
    shortName: 'Branco',
    category: 'cores',
    description: 'Chiado uniforme em todas as frequências, parecido com um rádio fora de estação suavizado.',
    whenHelps: 'Bom para abafar conversas e ruídos repentinos da casa ou rua.',
    whenAvoid: 'Evite se achar agudos cansativos ou em volume elevado por longos períodos.',
    disclaimer: 'Efeito variável entre pessoas; evidência científica limitada.',
    defaultVolume: 0.45,
    motif: 'particles',
    gradientFrom: '#1f2937',
    gradientVia: '#334155',
    gradientTo: '#64748b',
    accent: '#e2e8f0',
    synonyms: ['branco', 'white', 'chiado', 'estatica', 'estática', 'mascarar'],
  },
  {
    id: 'rosa',
    name: 'Ruído Rosa',
    shortName: 'Rosa',
    category: 'cores',
    description: 'Mais grave e macio que o branco, com sensação parecida com uma chuva fina distante.',
    whenHelps: 'Bom para leitura, resumos e blocos longos com mais conforto auditivo.',
    whenAvoid: 'Evite se o chiado contínuo começar a causar fadiga auditiva.',
    disclaimer: 'Efeito variável entre pessoas; evidência científica limitada.',
    defaultVolume: 0.55,
    motif: 'particles',
    gradientFrom: '#4c1d3d',
    gradientVia: '#9d174d',
    gradientTo: '#db2777',
    accent: '#fbcfe8',
    synonyms: ['rosa', 'pink', 'suave', 'macio'],
  },
  {
    id: 'marrom',
    name: 'Ruído Marrom',
    shortName: 'Marrom',
    category: 'cores',
    description: 'Grave, denso e encorpado, lembrando uma cachoeira distante ou o ronco suave de um avião.',
    whenHelps: 'Bom para questões difíceis, cálculos e concentração profunda abafando graves externos.',
    whenAvoid: 'Evite em fones intra-auriculares com reforço excessivo de graves ou volume alto.',
    disclaimer: 'Efeito variável entre pessoas; evidência científica limitada.',
    defaultVolume: 0.65,
    motif: 'particles',
    gradientFrom: '#2c1810',
    gradientVia: '#5c3322',
    gradientTo: '#8a5238',
    accent: '#f5d0b5',
    synonyms: ['marrom', 'brown', 'grave', 'profundo', 'cachoeira'],
  },
  {
    id: 'azul',
    name: 'Ruído Azul',
    shortName: 'Azul',
    category: 'cores',
    description: 'Mais brilhante e leve, com energia concentrada nos médios-agudos (suavizado para conforto).',
    whenHelps: 'Bom para revisões rápidas, manter-se desperto e cobrir cliques ou teclados.',
    whenAvoid: 'Evite se você tem sensibilidade a agudos ou estiver com fadiga mental.',
    disclaimer: 'Efeito variável entre pessoas; evidência científica limitada.',
    defaultVolume: 0.35,
    motif: 'particles',
    gradientFrom: '#0c2748',
    gradientVia: '#1d4ed8',
    gradientTo: '#38bdf8',
    accent: '#bae6fd',
    synonyms: ['azul', 'blue', 'brilhante', 'agudo'],
  },
  {
    id: 'violeta',
    name: 'Ruído Violeta',
    shortName: 'Violeta',
    category: 'cores',
    description: 'Bem agudo e arejado, lembrando um vapor fino ou spray bem leve ao fundo.',
    whenHelps: 'Bom em volume bem baixo para mascarar zumbidos agudos ou ruídos finos pontuais.',
    whenAvoid: 'Evite por longos períodos, pois frequências altas tendem a cansar mais rápido.',
    disclaimer: 'Efeito variável entre pessoas; evidência científica limitada.',
    defaultVolume: 0.25,
    motif: 'particles',
    gradientFrom: '#2e1065',
    gradientVia: '#6d28d9',
    gradientTo: '#a78bfa',
    accent: '#ddd6fe',
    synonyms: ['violeta', 'violet', 'roxo', 'vapor'],
  },
  {
    id: 'cinza',
    name: 'Ruído Cinza',
    shortName: 'Cinza',
    category: 'cores',
    description: 'Curva ajustada ao ouvido humano para que todas as frequências pareçam ter volume parecido.',
    whenHelps: 'Bom como fundo neutro e equilibrado entre o branco brilhante e o rosa suave.',
    whenAvoid: 'Evite se preferir som claramente mais grave ou totalmente silencioso.',
    disclaimer: 'Efeito variável entre pessoas; evidência científica limitada.',
    defaultVolume: 0.5,
    motif: 'particles',
    gradientFrom: '#18181b',
    gradientVia: '#3f3f46',
    gradientTo: '#71717a',
    accent: '#d4d4d8',
    synonyms: ['cinza', 'grey', 'gray', 'equilibrado', 'neutro'],
  },
  {
    id: 'verde',
    name: 'Ruído Verde',
    shortName: 'Verde',
    category: 'cores',
    description: 'Concentrado na faixa média do espectro, lembrando o som suave de folhagens em movimento.',
    whenHelps: 'Bom para leitura tranquila e sessões leves com sensação natural discreta.',
    whenAvoid: 'Evite se preferir silêncio total durante tarefas de leitura exigente.',
    disclaimer: 'Efeito variável entre pessoas; evidência científica limitada.',
    defaultVolume: 0.55,
    motif: 'particles',
    gradientFrom: '#062c22',
    gradientVia: '#0f766e',
    gradientTo: '#34d399',
    accent: '#a7f3d0',
    synonyms: ['verde', 'green', 'natureza', 'folhas', 'floresta'],
  },

  // ---------- AMBIENTES ----------
  {
    id: 'chuva_leve',
    name: 'Chuva Leve',
    shortName: 'Chuva leve',
    category: 'ambientes',
    description: 'Garoa contínua e delicada em estéreo, com gotinhas esparsas suaves.',
    whenHelps: 'Ótima companhia para leituras, revisões tranquilas e noites abafadas.',
    whenAvoid: 'Evite se sons de água te derem sono quando precisar manter ritmo ativo.',
    disclaimer: 'Síntese procedural contínua; o efeito varia conforme a pessoa.',
    defaultVolume: 0.6,
    motif: 'rain-light',
    gradientFrom: '#0f172a',
    gradientVia: '#1e3a5f',
    gradientTo: '#38bdf8',
    accent: '#bae6fd',
    synonyms: ['chuva', 'chuva leve', 'garoa', 'rain', 'agua', 'água'],
  },
  {
    id: 'chuva_forte',
    name: 'Chuva Forte',
    shortName: 'Chuva forte',
    category: 'ambientes',
    description: 'Temporal encorpado com som de telhado e maior densidade para abafar a rua.',
    whenHelps: 'Pode ajudar em ambientes barulhentos com trânsito, obra ou vizinhança agitada.',
    whenAvoid: 'Evite se a sensação densa ficar cansativa depois de muitos minutos.',
    disclaimer: 'Síntese procedural contínua; o efeito varia conforme a pessoa.',
    defaultVolume: 0.55,
    motif: 'rain-heavy',
    gradientFrom: '#0b1120',
    gradientVia: '#1e293b',
    gradientTo: '#475569',
    accent: '#93c5fd',
    synonyms: ['chuva forte', 'temporal', 'tempestade', 'chuva'],
  },
  {
    id: 'trovoada',
    name: 'Trovoada Distante',
    shortName: 'Trovoada',
    category: 'ambientes',
    description: 'Chuva serena acompanhada de trovões baixos e bem distantes, sem sustos.',
    whenHelps: 'Agradável para quem gosta de clima de tempestade calma ao fundo.',
    whenAvoid: 'Evite se variações súbitas de grave atrapalharem sua linha de raciocínio.',
    disclaimer: 'Síntese procedural; trovões suaves ocorrem em intervalos aleatórios.',
    defaultVolume: 0.55,
    motif: 'thunder',
    gradientFrom: '#17153b',
    gradientVia: '#2e236c',
    gradientTo: '#433d8b',
    accent: '#fde68a',
    synonyms: ['trovao', 'trovão', 'trovoada', 'tempestade', 'relampago', 'chuva'],
  },
  {
    id: 'ondas',
    name: 'Ondas do Mar',
    shortName: 'Ondas',
    category: 'ambientes',
    description: 'Vai e vem lento da maré em estéreo, alternando espuma leve e recuo grave.',
    whenHelps: 'Costuma trazer sensação de ritmo calmo para pausas e leitura leve.',
    whenAvoid: 'Evite se o ciclo repetitivo de sobe-e-desce chamar sua atenção demais.',
    disclaimer: 'Síntese procedural contínua; o efeito varia conforme a pessoa.',
    defaultVolume: 0.6,
    motif: 'waves',
    gradientFrom: '#083344',
    gradientVia: '#0e7490',
    gradientTo: '#22d3ee',
    accent: '#a5f3fc',
    synonyms: ['ondas', 'mar', 'praia', 'oceano', 'waves'],
  },
  {
    id: 'vento',
    name: 'Vento Suave',
    shortName: 'Vento',
    category: 'ambientes',
    description: 'Brisas lentas passando entre esquerda e direita com leve variação orgânica.',
    whenHelps: 'Agradável em mixes com chuva, fogueira ou riacho para dar amplitude.',
    whenAvoid: 'Evite sozinho se o movimento lateral te distrair nos fones.',
    disclaimer: 'Síntese procedural contínua; o efeito varia conforme a pessoa.',
    defaultVolume: 0.5,
    motif: 'wind',
    gradientFrom: '#1e293b',
    gradientVia: '#334155',
    gradientTo: '#94a3b8',
    accent: '#e2e8f0',
    synonyms: ['vento', 'brisa', 'wind', 'ar'],
  },
  {
    id: 'riacho',
    name: 'Riacho',
    shortName: 'Riacho',
    category: 'ambientes',
    description: 'Água corrente constante com leves ondulações brilhantes e textura suave.',
    whenHelps: 'Pode combinar bem com estudos criativos ou pausas entre blocos.',
    whenAvoid: 'Evite se os médios constantes da água ficarem marcantes demais para você.',
    disclaimer: 'Síntese procedural contínua; o efeito varia conforme a pessoa.',
    defaultVolume: 0.5,
    motif: 'stream',
    gradientFrom: '#064e3b',
    gradientVia: '#0d9488',
    gradientTo: '#5eead4',
    accent: '#ccfbf1',
    synonyms: ['riacho', 'rio', 'corrego', 'córrego', 'agua', 'água', 'stream'],
  },
  {
    id: 'fogueira',
    name: 'Fogueira',
    shortName: 'Fogueira',
    category: 'ambientes',
    description: 'Calor grave das brasas com pequenos estalos ocasionais sintetizados.',
    whenHelps: 'Clima aconchegante para noites tranquilas ou combinado com chuva leve.',
    whenAvoid: 'Evite se estalos pontuais desviarem sua atenção.',
    disclaimer: 'Síntese procedural — os estalos são mais simples que uma gravação real.',
    syntheticNote: 'Estalos gerados por impulsos aleatórios filtrados; pode soar um pouco mais sintético que gravação real.',
    defaultVolume: 0.55,
    motif: 'fire',
    gradientFrom: '#450a0a',
    gradientVia: '#9a3412',
    gradientTo: '#f59e0b',
    accent: '#fde68a',
    synonyms: ['fogueira', 'fogo', 'lareira', 'brasa', 'fire', 'campfire'],
  },
  {
    id: 'ventilador',
    name: 'Ventilador',
    shortName: 'Ventilador',
    category: 'ambientes',
    description: 'Fluxo de ar suave com pulso de hélices bem discreto e contínuo.',
    whenHelps: 'Familiar para muita gente que estuda ou descansa com ventilador ligado.',
    whenAvoid: 'Evite se o pulso grave suave te causar desconforto nos fones.',
    disclaimer: 'Síntese procedural contínua; o efeito varia conforme a pessoa.',
    defaultVolume: 0.55,
    motif: 'fan',
    gradientFrom: '#1f2937',
    gradientVia: '#374151',
    gradientTo: '#6b7280',
    accent: '#e5e7eb',
    synonyms: ['ventilador', 'fan', 'helice', 'vento'],
  },
  {
    id: 'ar_condicionado',
    name: 'Ar-condicionado',
    shortName: 'Ar-cond.',
    category: 'ambientes',
    description: 'Zumbido estacionário suave de compressor acompanhado por saída constante de ar.',
    whenHelps: 'Discreto e estável para disfarçar silêncio absoluto ou barulhos curtos da casa.',
    whenAvoid: 'Evite em volume alto para não gerar fadiga com o tom grave contínuo.',
    disclaimer: 'Síntese procedural contínua; o efeito varia conforme a pessoa.',
    defaultVolume: 0.5,
    motif: 'ac',
    gradientFrom: '#0f172a',
    gradientVia: '#1e3a5f',
    gradientTo: '#7dd3fc',
    accent: '#e0f2fe',
    synonyms: ['ar', 'ar condicionado', 'ar-condicionado', 'ac', 'split'],
  },
  {
    id: 'aviao',
    name: 'Cabine de Avião',
    shortName: 'Avião',
    category: 'ambientes',
    description: 'Ronco grave e abafado de cabine em cruzeiro com ventilação superior suave.',
    whenHelps: 'Excelente máscara para ruídos de escritório, casa ou rua.',
    whenAvoid: 'Evite se a sensação fechada de grave intenso te cansar rapidamente.',
    disclaimer: 'Síntese procedural contínua; o efeito varia conforme a pessoa.',
    defaultVolume: 0.55,
    motif: 'plane',
    gradientFrom: '#0f172a',
    gradientVia: '#312e81',
    gradientTo: '#6366f1',
    accent: '#c7d2fe',
    synonyms: ['aviao', 'avião', 'cabine', 'voo', 'airplane', 'plane'],
  },
  {
    id: 'trem',
    name: 'Viagem de Trem',
    shortName: 'Trem',
    category: 'ambientes',
    description: 'Rolar constante nos trilhos com balanço rítmico discreto e suave.',
    whenHelps: 'Cria sensação de jornada contínua em blocos longos de revisão.',
    whenAvoid: 'Evite se o padrão rítmico suave competir com sua leitura interna.',
    disclaimer: 'Síntese procedural — o balanço nos trilhos é rítmico e simplificado.',
    syntheticNote: 'O padrão periódico de trilhos é gerado matematicamente e pode soar levemente artificial em volume alto.',
    defaultVolume: 0.5,
    motif: 'train',
    gradientFrom: '#1c1917',
    gradientVia: '#44403c',
    gradientTo: '#a8a29e',
    accent: '#fde68a',
    synonyms: ['trem', 'trilho', 'viagem', 'train'],
  },
  {
    id: 'cafeteria',
    name: 'Cafeteria Lo-Fi',
    shortName: 'Cafeteria',
    category: 'ambientes',
    description: 'Murmúrio suave de salão, acordes quentes estilo lo-fi lentos e ambiência acolhedora.',
    whenHelps: 'Bom para redação, exercícios criativos e sensação de estudar acompanhado.',
    whenAvoid: 'Evite se qualquer melodia ou movimento de fundo distrair sua leitura.',
    disclaimer: 'Síntese procedural contínua — sem vozes reais gravadas.',
    syntheticNote: 'O murmúrio de pessoas e os acordes lo-fi são sintetizados matematicamente (não há gravação real de vozes).',
    defaultVolume: 0.55,
    motif: 'cafe',
    gradientFrom: '#2b1912',
    gradientVia: '#6b3a24',
    gradientTo: '#c27b48',
    accent: '#fde68a',
    synonyms: ['cafeteria', 'cafe', 'café', 'lofi', 'lo-fi', 'pessoas', 'conversa', 'coffee'],
  },

  // ---------- EXPERIMENTAL ----------
  {
    id: 'binaural_alfa',
    name: 'Binaural Alfa (10 Hz)',
    shortName: 'Alfa 10 Hz',
    category: 'experimental',
    description: 'Dois tons puros suaves (200 Hz e 210 Hz) gerando batimento de 10 Hz apenas com fones.',
    whenHelps: 'Recurso experimental que algumas pessoas acham relaxante em volume bem baixo.',
    whenAvoid: 'Evite sem fones estéreo, se tiver sensibilidade a tons puros ou histórico de epilepsia fotossensível/auditiva.',
    disclaimer: 'Experimental: exige fones estéreo. Sem promessa de foco ou memória; evidência científica limitada.',
    requiresHeadphones: true,
    defaultVolume: 0.22,
    motif: 'binaural-alpha',
    gradientFrom: '#1e1b4b',
    gradientVia: '#4f46e5',
    gradientTo: '#06b6d4',
    accent: '#a5f3fc',
    synonyms: ['binaural', 'alfa', 'alpha', '10hz', 'fones', 'experimental'],
  },
  {
    id: 'binaural_beta',
    name: 'Binaural Beta (18 Hz)',
    shortName: 'Beta 18 Hz',
    category: 'experimental',
    description: 'Dois tons puros suaves (220 Hz e 238 Hz) gerando batimento de 18 Hz apenas com fones.',
    whenHelps: 'Experimento sonoro leve para alternar com ambientes em sessões curtas.',
    whenAvoid: 'Evite sem fones, se sentir incômodo, tensão ou fadiga; prefira volume muito baixo.',
    disclaimer: 'Experimental: exige fones estéreo. Sem promessa de foco ou memória; evidência científica limitada.',
    requiresHeadphones: true,
    defaultVolume: 0.2,
    motif: 'binaural-beta',
    gradientFrom: '#3b0764',
    gradientVia: '#9333ea',
    gradientTo: '#f43f5e',
    accent: '#f5d0fe',
    synonyms: ['binaural', 'beta', '18hz', 'fones', 'experimental'],
  },
];

export const NOISE_BY_ID: Record<NoiseId, NoiseDefinition> = NOISE_CATALOG.reduce(
  (acc, item) => {
    acc[item.id] = item;
    return acc;
  },
  {} as Record<NoiseId, NoiseDefinition>
);

export const PRESET_MIXES: NoiseMix[] = [
  {
    id: 'preset-biblioteca-chuva',
    name: 'Biblioteca na chuva',
    description: 'Chuva leve na janela com fundo marrom e um toque distante de lareira.',
    isPreset: true,
    tracks: [
      { id: 'chuva_leve', volume: 0.58 },
      { id: 'marrom', volume: 0.36 },
      { id: 'fogueira', volume: 0.24 },
    ],
  },
  {
    id: 'preset-noite-tranquila',
    name: 'Noite tranquila',
    description: 'Ondas calmas, brisa leve e um véu de ruído rosa.',
    isPreset: true,
    tracks: [
      { id: 'ondas', volume: 0.55 },
      { id: 'vento', volume: 0.32 },
      { id: 'rosa', volume: 0.28 },
    ],
  },
  {
    id: 'preset-cabine-chuva',
    name: 'Cabine em viagem',
    description: 'Ronco grave de avião suavizado por chuva leve.',
    isPreset: true,
    tracks: [
      { id: 'aviao', volume: 0.5 },
      { id: 'chuva_leve', volume: 0.35 },
    ],
  },
  {
    id: 'preset-trem-chuvoso',
    name: 'Trem na chuva',
    description: 'Balanço nos trilhos com garoa contínua ao fundo.',
    isPreset: true,
    tracks: [
      { id: 'trem', volume: 0.48 },
      { id: 'chuva_leve', volume: 0.44 },
    ],
  },
  {
    id: 'preset-manha-mata',
    name: 'Manhã na mata',
    description: 'Riacho constante, vento leve e espectro verde.',
    isPreset: true,
    tracks: [
      { id: 'riacho', volume: 0.46 },
      { id: 'vento', volume: 0.3 },
      { id: 'verde', volume: 0.32 },
    ],
  },
  {
    id: 'preset-cafeteria-chuva',
    name: 'Cafeteria na chuva',
    description: 'Murmúrio suave e acordes lo-fi com chuva leve na vitrine.',
    isPreset: true,
    tracks: [
      { id: 'cafeteria', volume: 0.6 },
      { id: 'chuva_leve', volume: 0.34 },
    ],
  },
  {
    id: 'preset-quarto-arejado',
    name: 'Quarto arejado',
    description: 'Ventilador estável combinado com ruído rosa suave.',
    isPreset: true,
    tracks: [
      { id: 'ventilador', volume: 0.5 },
      { id: 'rosa', volume: 0.3 },
    ],
  },
];

export function isNoiseId(val: unknown): val is NoiseId {
  return typeof val === 'string' && val in NOISE_BY_ID;
}

export function normalizeMixTracks(raw: unknown): NoiseMixTrack[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<NoiseId>();
  const out: NoiseMixTrack[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    if (!isNoiseId(rec.id) || seen.has(rec.id)) continue;
    seen.add(rec.id);
    const vol = Number(rec.volume);
    const clamped = Number.isFinite(vol) ? Math.max(0, Math.min(1, vol)) : NOISE_BY_ID[rec.id].defaultVolume;
    out.push({ id: rec.id, volume: clamped });
    if (out.length >= MAX_MIX_TRACKS) break;
  }
  return out;
}

export function normalizeIslandNoiseSettings(raw: unknown): IslandNoiseSettings {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_ISLAND_NOISE_SETTINGS };
  const r = raw as Record<string, unknown>;
  const boolOr = (k: keyof IslandNoiseSettings, fb: boolean) => (typeof r[k] === 'boolean' ? (r[k] as boolean) : fb);
  const soundOr = (val: unknown, fb: NoiseId | 'none'): NoiseId | 'none' =>
    val === 'none' ? 'none' : isNoiseId(val) ? val : fb;

  return {
    islandEnabled: boolOr('islandEnabled', DEFAULT_ISLAND_NOISE_SETTINGS.islandEnabled),
    islandTimer: boolOr('islandTimer', DEFAULT_ISLAND_NOISE_SETTINGS.islandTimer),
    islandNoise: boolOr('islandNoise', DEFAULT_ISLAND_NOISE_SETTINGS.islandNoise),
    islandUploads: boolOr('islandUploads', DEFAULT_ISLAND_NOISE_SETTINGS.islandUploads),
    islandSchedule: boolOr('islandSchedule', DEFAULT_ISLAND_NOISE_SETTINGS.islandSchedule),
    islandReviews: boolOr('islandReviews', DEFAULT_ISLAND_NOISE_SETTINGS.islandReviews),
    islandDailyGoal: boolOr('islandDailyGoal', DEFAULT_ISLAND_NOISE_SETTINGS.islandDailyGoal),
    islandAnimations: boolOr('islandAnimations', DEFAULT_ISLAND_NOISE_SETTINGS.islandAnimations),
    animatedCovers: boolOr('animatedCovers', DEFAULT_ISLAND_NOISE_SETTINGS.animatedCovers),
    playWithTimer: boolOr('playWithTimer', DEFAULT_ISLAND_NOISE_SETTINGS.playWithTimer),
    pomodoroFocusSoundId: soundOr(r.pomodoroFocusSoundId, DEFAULT_ISLAND_NOISE_SETTINGS.pomodoroFocusSoundId),
    pomodoroBreakSoundId: soundOr(r.pomodoroBreakSoundId, DEFAULT_ISLAND_NOISE_SETTINGS.pomodoroBreakSoundId),
    realExamMode: boolOr('realExamMode', DEFAULT_ISLAND_NOISE_SETTINGS.realExamMode),
  };
}

export interface NoiseUsageSummary {
  totalMinutes: number;
  topSoundId: NoiseId | null;
  topSoundName: string | null;
  topSoundMinutes: number;
  minutesBySound: Record<string, number>;
}

/**
 * Computes "Meu som ideal" purely from accumulated listening minutes.
 * Never makes claims about study performance or focus improvement.
 */
export function summarizeNoiseUsage(rawMinutes: Record<string, number> | undefined | null): NoiseUsageSummary {
  const clean: Record<string, number> = {};
  let totalMinutes = 0;
  let topSoundId: NoiseId | null = null;
  let topSoundMinutes = 0;

  if (rawMinutes && typeof rawMinutes === 'object') {
    for (const [k, v] of Object.entries(rawMinutes)) {
      if (!isNoiseId(k)) continue;
      const mins = Math.max(0, Number(v) || 0);
      if (mins <= 0) continue;
      clean[k] = mins;
      totalMinutes += mins;
      if (mins > topSoundMinutes) {
        topSoundMinutes = mins;
        topSoundId = k;
      }
    }
  }

  return {
    totalMinutes: Math.round(totalMinutes),
    topSoundId,
    topSoundName: topSoundId ? NOISE_BY_ID[topSoundId].name : null,
    topSoundMinutes: Math.round(topSoundMinutes),
    minutesBySound: clean,
  };
}

export function findNoiseMatchesByQuery(query: string): NoiseDefinition[] {
  const q = query
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
  if (!q) return NOISE_CATALOG;
  return NOISE_CATALOG.filter((n) => {
    const fields = [n.name, n.shortName, n.category, n.description, ...n.synonyms];
    return fields.some((f) =>
      f
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .includes(q)
    );
  });
}

export function getNextNoiseId(current: NoiseId | null, dir: 1 | -1): NoiseId {
  const idx = current ? NOISE_CATALOG.findIndex((n) => n.id === current) : -1;
  if (idx < 0) return NOISE_CATALOG[0].id;
  const next = (idx + dir + NOISE_CATALOG.length) % NOISE_CATALOG.length;
  return NOISE_CATALOG[next].id;
}
