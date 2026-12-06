export type StudiconMotionState = 'running' | 'paused' | 'idle';

export interface StudiconLayerSpec {
  id: 'head' | 'cat' | 'pages' | 'flame' | 'drops' | 'sparks' | 'hand';
  /** Primary directional mask (1D gradient for crisp 100%-alpha hinge blending) */
  maskCss: string;
  /** Optional secondary orthogonal mask applied to an inner wrapper */
  innerMaskCss?: string;
  /** Optional polygon clip cutting only through transparent margins around isolated elements */
  clipPolygon?: string;
  /** CSS transform-origin placed on the hinge so displacement at seam is ~0px */
  origin: string;
  /** Animation class applied when timer is actively running */
  activeClass: string;
  /** Animation class applied when timer is paused or idle */
  calmClass: string;
}

export interface StudiconAnchorPoint {
  x: number;
  y: number;
  delaySec: number;
  scale?: number;
}

export interface StudiconParticlePoint {
  x: number;
  y: number;
  size: number;
  delaySec: number;
  kind: 'ember' | 'spark' | 'mote' | 'droplet';
}

export interface StudiconEyeGlowPoint {
  x: number;
  y: number;
  r: number;
}

export interface StudiconPageArcSpec {
  x: number;
  y: number;
  width: number;
  delaySec: number;
}

export interface StudiconMotionProfile {
  level: number;
  /** Natural width / height ratio of the PNG artwork so masks & anchors map 1:1 */
  aspectRatio: number;
  summary: string;
  /** Unified aura backdrop tint (rendered behind silhouette) */
  auraClass: string;
  /** Fire/energy level for rich multi-tongue animated SVG flame backdrop behind character */
  fireBackdrop: 'none' | 'sparks' | 'blaze' | 'legend';
  /** Whole-character expressive breathing/bounce class */
  breatheActiveClass: string;
  breatheCalmClass: string;
  /** Complementary layers that sum cleanly to 100% of the character with zero ghosting */
  layers: StudiconLayerSpec[];
  steam: StudiconAnchorPoint[];
  zzz: StudiconAnchorPoint[];
  pencilSparks: StudiconAnchorPoint[];
  pageArcs: StudiconPageArcSpec[];
  particles: StudiconParticlePoint[];
  eyeGlows: StudiconEyeGlowPoint[];
}

export function getStudiconMotionState(params: {
  isRunning?: boolean;
  isPaused?: boolean;
}): StudiconMotionState {
  if (!params.isRunning) return 'idle';
  return params.isPaused ? 'paused' : 'running';
}

/**
 * Builds a linear gradient mask that stays 100% opaque across its solid band and
 * overlaps neighboring layers across a 3-5% hinge zone so combined alpha stays 1.00.
 */
function bandMask(
  dir: 'to bottom' | 'to top' | 'to right' | 'to left',
  startClearPct: number,
  solidStartPct: number,
  solidEndPct?: number,
  fadeOutPct?: number
): string {
  if (solidEndPct !== undefined && fadeOutPct !== undefined) {
    return `linear-gradient(${dir}, transparent 0%, transparent ${startClearPct}%, #000 ${solidStartPct}%, #000 ${solidEndPct}%, transparent ${fadeOutPct}%, transparent 100%)`;
  }
  return `linear-gradient(${dir}, transparent 0%, transparent ${startClearPct}%, #000 ${solidStartPct}%, #000 100%)`;
}

export const STUDICON_MOTION_PROFILES: Record<number, StudiconMotionProfile> = {
  // Nível 1: Menino lendo livro marrom, gato dormindo enrolado embaixo à esquerda
  1: {
    level: 1,
    aspectRatio: 1075 / 1952,
    summary: 'Balanço claro de leitura, livro folheando, gato respirando fundo e Zzz subindo',
    auraClass: 'studicon-aura-calm',
    fireBackdrop: 'none',
    breatheActiveClass: 'studicon-breathe-calm',
    breatheCalmClass: 'studicon-breathe-idle',
    layers: [
      {
        id: 'head',
        maskCss: bandMask('to top', 44, 49),
        origin: '52% 51%',
        activeClass: 'studicon-head-calm',
        calmClass: 'studicon-head-idle',
      },
      {
        id: 'cat',
        maskCss: bandMask('to bottom', 47, 51),
        innerMaskCss: bandMask('to left', 42, 47),
        origin: '52% 74%',
        activeClass: 'studicon-cat-sleep',
        calmClass: 'studicon-cat-sleep-idle',
      },
      {
        id: 'pages',
        maskCss: bandMask('to bottom', 47, 51),
        innerMaskCss: bandMask('to right', 45, 50),
        origin: '52% 68%',
        activeClass: 'studicon-pages-soft',
        calmClass: 'studicon-still',
      },
    ],
    steam: [],
    zzz: [{ x: 24, y: 76, delaySec: 0, scale: 1 }],
    pencilSparks: [],
    pageArcs: [{ x: 54, y: 65, width: 32, delaySec: 0.3 }],
    particles: [
      { x: 18, y: 24, size: 2.2, delaySec: 0, kind: 'mote' },
      { x: 84, y: 30, size: 2.0, delaySec: 1.2, kind: 'mote' },
      { x: 14, y: 52, size: 1.8, delaySec: 2.1, kind: 'spark' },
    ],
    eyeGlows: [],
  },

  // Nível 2: Menino lendo, gato sentado à esquerda olhando o livro, gotinha no topo direito
  2: {
    level: 2,
    aspectRatio: 1463 / 1433,
    summary: 'Gato balançando alegre à esquerda, cabeça lendo e gota pulando no topo',
    auraClass: 'studicon-aura-calm',
    fireBackdrop: 'none',
    breatheActiveClass: 'studicon-breathe-calm',
    breatheCalmClass: 'studicon-breathe-idle',
    layers: [
      {
        id: 'drops',
        maskCss: bandMask('to top', 78, 82),
        innerMaskCss: bandMask('to right', 80, 84),
        origin: '92% 10%',
        activeClass: 'studicon-drop-bob',
        calmClass: 'studicon-drop-idle',
      },
      {
        id: 'head',
        maskCss: bandMask('to top', 46, 50),
        clipPolygon: 'polygon(0% 0%, 84% 0%, 84% 21%, 100% 21%, 100% 100%, 0% 100%)',
        origin: '58% 52%',
        activeClass: 'studicon-head-calm',
        calmClass: 'studicon-head-idle',
      },
      {
        id: 'cat',
        maskCss: bandMask('to bottom', 45, 49),
        innerMaskCss: bandMask('to left', 54, 59),
        origin: '40% 80%',
        activeClass: 'studicon-cat-perky',
        calmClass: 'studicon-cat-sleep-idle',
      },
      {
        id: 'pages',
        maskCss: bandMask('to bottom', 45, 49),
        innerMaskCss: bandMask('to right', 37, 41),
        origin: '55% 74%',
        activeClass: 'studicon-pages-soft',
        calmClass: 'studicon-still',
      },
    ],
    steam: [],
    zzz: [],
    pencilSparks: [],
    pageArcs: [{ x: 54, y: 74, width: 34, delaySec: 0.4 }],
    particles: [
      { x: 92, y: 12, size: 2.5, delaySec: 0.2, kind: 'droplet' },
      { x: 18, y: 32, size: 2.1, delaySec: 1.1, kind: 'spark' },
      { x: 10, y: 66, size: 1.9, delaySec: 1.8, kind: 'mote' },
    ],
    eyeGlows: [],
  },

  // Nível 3: Menino lendo sobre livrão aberto, gato deitado à direita, 2 gotas no topo esquerdo
  3: {
    level: 3,
    aspectRatio: 1198 / 1751,
    summary: 'Páginas do livro aberto virando, gato se espreguiçando e gotas saltando',
    auraClass: 'studicon-aura-warm',
    fireBackdrop: 'none',
    breatheActiveClass: 'studicon-breathe-steady',
    breatheCalmClass: 'studicon-breathe-idle',
    layers: [
      {
        id: 'drops',
        maskCss: bandMask('to top', 80, 84),
        innerMaskCss: bandMask('to left', 58, 63),
        origin: '24% 12%',
        activeClass: 'studicon-drop-bob',
        calmClass: 'studicon-drop-idle',
      },
      {
        id: 'head',
        maskCss: bandMask('to top', 44, 48),
        clipPolygon: 'polygon(38% 0%, 100% 0%, 100% 100%, 0% 100%, 0% 18%, 38% 18%)',
        origin: '54% 53%',
        activeClass: 'studicon-head-sway',
        calmClass: 'studicon-head-idle',
      },
      {
        id: 'pages',
        maskCss: bandMask('to bottom', 46, 50),
        innerMaskCss: bandMask('to left', 36, 41),
        origin: '48% 76%',
        activeClass: 'studicon-pages-rustle',
        calmClass: 'studicon-pages-soft',
      },
      {
        id: 'cat',
        maskCss: bandMask('to bottom', 46, 50),
        innerMaskCss: bandMask('to right', 55, 59),
        origin: '64% 78%',
        activeClass: 'studicon-cat-lounge',
        calmClass: 'studicon-cat-sleep-idle',
      },
    ],
    steam: [],
    zzz: [],
    pencilSparks: [],
    pageArcs: [
      { x: 42, y: 78, width: 42, delaySec: 0 },
      { x: 56, y: 60, width: 26, delaySec: 1.2 },
    ],
    particles: [
      { x: 20, y: 12, size: 2.5, delaySec: 0.2, kind: 'droplet' },
      { x: 84, y: 28, size: 2.1, delaySec: 1.0, kind: 'spark' },
      { x: 88, y: 62, size: 2.0, delaySec: 1.9, kind: 'mote' },
    ],
    eyeGlows: [],
  },

  // Nível 4: Menino escrevendo com lápis laranja, gato dormindo à direita, 3 gotas no topo
  4: {
    level: 4,
    aspectRatio: 1196 / 1754,
    summary: 'Escrita rítmica visível com lápis, gato dormindo com Zzz e gotas no topo',
    auraClass: 'studicon-aura-warm',
    fireBackdrop: 'none',
    breatheActiveClass: 'studicon-breathe-steady',
    breatheCalmClass: 'studicon-breathe-idle',
    layers: [
      {
        id: 'drops',
        maskCss: bandMask('to top', 80, 84),
        origin: '40% 12%',
        activeClass: 'studicon-drop-bob',
        calmClass: 'studicon-drop-idle',
      },
      {
        id: 'head',
        maskCss: bandMask('to bottom', 15, 19, 57, 61),
        origin: '46% 58%',
        activeClass: 'studicon-head-sway',
        calmClass: 'studicon-head-idle',
      },
      {
        id: 'hand',
        maskCss: bandMask('to bottom', 55, 59),
        innerMaskCss: bandMask('to left', 35, 40),
        origin: '42% 72%',
        activeClass: 'studicon-write-bob',
        calmClass: 'studicon-still',
      },
      {
        id: 'cat',
        maskCss: bandMask('to bottom', 55, 59),
        innerMaskCss: bandMask('to right', 56, 60),
        origin: '64% 78%',
        activeClass: 'studicon-cat-sleep',
        calmClass: 'studicon-cat-sleep-idle',
      },
    ],
    steam: [],
    zzz: [{ x: 82, y: 66, delaySec: 0.2, scale: 1 }],
    pencilSparks: [{ x: 24, y: 78, delaySec: 0, scale: 1 }],
    pageArcs: [],
    particles: [
      { x: 30, y: 10, size: 2.4, delaySec: 0.2, kind: 'droplet' },
      { x: 14, y: 46, size: 2.1, delaySec: 1.2, kind: 'spark' },
      { x: 88, y: 36, size: 1.9, delaySec: 1.9, kind: 'mote' },
    ],
    eyeGlows: [],
  },

  // Nível 5: Menino escrevendo + copo de café + caneca rosa à direita + gato atrás do copo
  5: {
    level: 5,
    aspectRatio: 1649 / 1272,
    summary: 'Vapor intenso subindo do café e da caneca, escrita rápida e gato curioso',
    auraClass: 'studicon-aura-warm',
    fireBackdrop: 'none',
    breatheActiveClass: 'studicon-breathe-steady',
    breatheCalmClass: 'studicon-breathe-idle',
    layers: [
      {
        id: 'head',
        maskCss: bandMask('to top', 45, 50),
        origin: '46% 53%',
        activeClass: 'studicon-head-sway',
        calmClass: 'studicon-head-idle',
      },
      {
        id: 'hand',
        maskCss: bandMask('to bottom', 47, 52),
        innerMaskCss: bandMask('to left', 41, 46),
        origin: '38% 72%',
        activeClass: 'studicon-write-bob',
        calmClass: 'studicon-still',
      },
      {
        id: 'cat',
        maskCss: bandMask('to bottom', 47, 52),
        innerMaskCss: bandMask('to right', 48, 53),
        origin: '68% 68%',
        activeClass: 'studicon-cat-perky',
        calmClass: 'studicon-cat-sleep-idle',
      },
    ],
    steam: [
      { x: 52, y: 47, delaySec: 0, scale: 1.15 },
      { x: 89, y: 61, delaySec: 0.9, scale: 1.1 },
    ],
    zzz: [],
    pencilSparks: [{ x: 22, y: 80, delaySec: 0.1, scale: 1 }],
    pageArcs: [],
    particles: [
      { x: 10, y: 44, size: 2.4, delaySec: 0.3, kind: 'spark' },
      { x: 92, y: 36, size: 2.3, delaySec: 1.1, kind: 'spark' },
      { x: 56, y: 18, size: 2.0, delaySec: 1.8, kind: 'mote' },
    ],
    eyeGlows: [],
  },

  // Nível 6: Menino de coque no cabelo, copo inclinado, gato ao lado, caneca rosa à direita
  6: {
    level: 6,
    aspectRatio: 1601 / 1310,
    summary: 'Coque balançando com energia, café fumegando e escrita em ritmo acelerado',
    auraClass: 'studicon-aura-warm',
    fireBackdrop: 'none',
    breatheActiveClass: 'studicon-breathe-active',
    breatheCalmClass: 'studicon-breathe-idle',
    layers: [
      {
        id: 'head',
        maskCss: bandMask('to top', 42, 47),
        innerMaskCss: bandMask('to left', 40, 45),
        origin: '36% 55%',
        activeClass: 'studicon-head-lively',
        calmClass: 'studicon-head-idle',
      },
      {
        id: 'hand',
        maskCss: bandMask('to bottom', 50, 55),
        innerMaskCss: bandMask('to left', 40, 45),
        origin: '36% 74%',
        activeClass: 'studicon-write-bob',
        calmClass: 'studicon-still',
      },
      {
        id: 'cat',
        maskCss: bandMask('to right', 50, 54),
        origin: '68% 74%',
        activeClass: 'studicon-cat-perky',
        calmClass: 'studicon-cat-sleep-idle',
      },
    ],
    steam: [
      { x: 49, y: 51, delaySec: 0.1, scale: 1.15 },
      { x: 89, y: 62, delaySec: 1.0, scale: 1.15 },
    ],
    zzz: [],
    pencilSparks: [{ x: 22, y: 79, delaySec: 0, scale: 1.05 }],
    pageArcs: [{ x: 35, y: 84, width: 32, delaySec: 0.6 }],
    particles: [
      { x: 34, y: 10, size: 2.5, delaySec: 0.3, kind: 'spark' },
      { x: 76, y: 28, size: 2.3, delaySec: 1.1, kind: 'spark' },
      { x: 10, y: 36, size: 2.0, delaySec: 1.9, kind: 'mote' },
    ],
    eyeGlows: [],
  },

  // Nível 7: Menino deitado escrevendo determinado, gato em cima da cabeça, 4 faíscas âmbar
  7: {
    level: 7,
    aspectRatio: 1482 / 1415,
    summary: 'Gato balançando no topo da cabeça, faíscas de fogo orbitando e escrita turbo',
    auraClass: 'studicon-aura-ember',
    fireBackdrop: 'sparks',
    breatheActiveClass: 'studicon-breathe-active',
    breatheCalmClass: 'studicon-breathe-idle',
    layers: [
      {
        id: 'cat',
        maskCss: bandMask('to top', 54, 59),
        origin: '46% 42%',
        activeClass: 'studicon-cat-perky',
        calmClass: 'studicon-cat-sleep-idle',
      },
      {
        id: 'head',
        maskCss: bandMask('to bottom', 37, 41, 72, 76),
        origin: '46% 73%',
        activeClass: 'studicon-head-sway',
        calmClass: 'studicon-head-idle',
      },
      {
        id: 'hand',
        maskCss: bandMask('to bottom', 68, 72),
        origin: '46% 84%',
        activeClass: 'studicon-write-bob',
        calmClass: 'studicon-still',
      },
    ],
    steam: [],
    zzz: [],
    pencilSparks: [{ x: 45, y: 86, delaySec: 0.15, scale: 1.15 }],
    pageArcs: [],
    particles: [
      { x: 64, y: 12, size: 3.4, delaySec: 0, kind: 'ember' },
      { x: 10, y: 40, size: 3.0, delaySec: 0.6, kind: 'ember' },
      { x: 88, y: 66, size: 3.2, delaySec: 1.2, kind: 'ember' },
      { x: 14, y: 74, size: 2.8, delaySec: 1.8, kind: 'spark' },
      { x: 48, y: 6, size: 2.4, delaySec: 2.2, kind: 'ember' },
    ],
    eyeGlows: [],
  },

  // Nível 8: Menino com gato nos ombros como cachecol, livro aberto embaixo, 8 faíscas em órbita
  8: {
    level: 8,
    aspectRatio: 1341 / 1564,
    summary: 'Anel de energia dourada, gato nos ombros dançando, páginas virando e brasas',
    auraClass: 'studicon-aura-ember',
    fireBackdrop: 'sparks',
    breatheActiveClass: 'studicon-breathe-active',
    breatheCalmClass: 'studicon-breathe-idle',
    layers: [
      {
        id: 'sparks',
        maskCss: bandMask('to top', 80, 84),
        origin: '50% 14%',
        activeClass: 'studicon-flame-sway',
        calmClass: 'studicon-flame-idle',
      },
      {
        id: 'head',
        maskCss: bandMask('to bottom', 14, 18, 53, 57),
        origin: '51% 54%',
        activeClass: 'studicon-head-lively',
        calmClass: 'studicon-head-idle',
      },
      {
        id: 'cat',
        maskCss: bandMask('to bottom', 49, 53, 68, 72),
        origin: '50% 58%',
        activeClass: 'studicon-cat-scarf',
        calmClass: 'studicon-cat-sleep-idle',
      },
      {
        id: 'pages',
        maskCss: bandMask('to bottom', 64, 68),
        origin: '50% 82%',
        activeClass: 'studicon-pages-rustle',
        calmClass: 'studicon-pages-soft',
      },
    ],
    steam: [],
    zzz: [],
    pencilSparks: [{ x: 30, y: 80, delaySec: 0, scale: 1.1 }],
    pageArcs: [{ x: 52, y: 82, width: 42, delaySec: 0.2 }],
    particles: [
      { x: 58, y: 10, size: 3.5, delaySec: 0.1, kind: 'ember' },
      { x: 12, y: 54, size: 3.2, delaySec: 0.7, kind: 'ember' },
      { x: 90, y: 46, size: 3.4, delaySec: 1.3, kind: 'ember' },
      { x: 86, y: 74, size: 2.9, delaySec: 1.9, kind: 'spark' },
      { x: 24, y: 24, size: 2.8, delaySec: 2.3, kind: 'ember' },
    ],
    eyeGlows: [],
  },

  // Nível 9: Menino e gato no topo com olhos em brasa, caneca à esquerda, aura de fogo atrás
  9: {
    level: 9,
    aspectRatio: 1384 / 1515,
    summary: 'Labaredas vivas dançando atrás, olhos em brasa cintilando, gato e vapor quente',
    auraClass: 'studicon-aura-fire',
    fireBackdrop: 'blaze',
    breatheActiveClass: 'studicon-breathe-active',
    breatheCalmClass: 'studicon-breathe-idle',
    layers: [
      {
        id: 'flame',
        maskCss: bandMask('to top', 78, 82),
        origin: '50% 22%',
        activeClass: 'studicon-flame-flicker',
        calmClass: 'studicon-flame-idle',
      },
      {
        id: 'cat',
        maskCss: bandMask('to bottom', 14, 18, 38, 42),
        origin: '48% 36%',
        activeClass: 'studicon-cat-perky',
        calmClass: 'studicon-cat-sleep-idle',
      },
      {
        id: 'head',
        maskCss: bandMask('to bottom', 34, 38, 54, 58),
        origin: '50% 57%',
        activeClass: 'studicon-head-lively',
        calmClass: 'studicon-head-idle',
      },
      {
        id: 'pages',
        maskCss: bandMask('to bottom', 50, 54),
        origin: '50% 78%',
        activeClass: 'studicon-pages-rustle',
        calmClass: 'studicon-pages-soft',
      },
    ],
    steam: [{ x: 8, y: 72, delaySec: 0.2, scale: 1.15 }],
    zzz: [],
    pencilSparks: [{ x: 70, y: 80, delaySec: 0.25, scale: 1.15 }],
    pageArcs: [{ x: 52, y: 82, width: 38, delaySec: 0.4 }],
    particles: [
      { x: 22, y: 34, size: 3.6, delaySec: 0, kind: 'ember' },
      { x: 52, y: 10, size: 4.0, delaySec: 0.5, kind: 'ember' },
      { x: 84, y: 36, size: 3.6, delaySec: 1.0, kind: 'ember' },
      { x: 36, y: 18, size: 3.0, delaySec: 1.5, kind: 'spark' },
      { x: 72, y: 20, size: 3.2, delaySec: 2.0, kind: 'ember' },
      { x: 14, y: 58, size: 2.8, delaySec: 2.4, kind: 'ember' },
    ],
    eyeGlows: [
      { x: 41.5, y: 44.5, r: 4.2 },
      { x: 52.8, y: 44.5, r: 4.2 },
    ],
  },

  // Nível 10: Modo lendário — explosão dourada/fogo ao fundo, olhos brilhantes, gato à direita, caneca
  10: {
    level: 10,
    aspectRatio: 1405 / 1492,
    summary: 'Inferno dourado ondulando forte, olhos flamejantes, gato vivo e chuva de brasas',
    auraClass: 'studicon-aura-legend',
    fireBackdrop: 'legend',
    breatheActiveClass: 'studicon-breathe-active',
    breatheCalmClass: 'studicon-breathe-idle',
    layers: [
      {
        id: 'flame',
        maskCss: bandMask('to top', 54, 59),
        innerMaskCss: bandMask('to right', 45, 50),
        origin: '58% 42%',
        activeClass: 'studicon-flame-flicker',
        calmClass: 'studicon-flame-idle',
      },
      {
        id: 'head',
        maskCss: bandMask('to top', 44, 49),
        innerMaskCss: bandMask('to left', 44, 49),
        origin: '32% 52%',
        activeClass: 'studicon-head-lively',
        calmClass: 'studicon-head-idle',
      },
      {
        id: 'hand',
        maskCss: bandMask('to bottom', 47, 52),
        innerMaskCss: bandMask('to left', 44, 49),
        origin: '36% 74%',
        activeClass: 'studicon-write-bob',
        calmClass: 'studicon-still',
      },
      {
        id: 'cat',
        maskCss: bandMask('to bottom', 37, 41),
        innerMaskCss: bandMask('to right', 45, 50),
        origin: '68% 72%',
        activeClass: 'studicon-cat-perky',
        calmClass: 'studicon-cat-sleep-idle',
      },
    ],
    steam: [{ x: 88, y: 61, delaySec: 0.2, scale: 1.15 }],
    zzz: [],
    pencilSparks: [{ x: 20, y: 74, delaySec: 0.1, scale: 1.25 }],
    pageArcs: [],
    particles: [
      { x: 16, y: 14, size: 3.8, delaySec: 0, kind: 'ember' },
      { x: 48, y: 8, size: 4.2, delaySec: 0.45, kind: 'ember' },
      { x: 86, y: 18, size: 3.9, delaySec: 0.9, kind: 'ember' },
      { x: 70, y: 26, size: 3.3, delaySec: 1.35, kind: 'spark' },
      { x: 10, y: 36, size: 3.2, delaySec: 1.8, kind: 'ember' },
      { x: 92, y: 42, size: 3.4, delaySec: 2.25, kind: 'ember' },
      { x: 34, y: 10, size: 3.0, delaySec: 2.6, kind: 'spark' },
    ],
    eyeGlows: [
      { x: 27.2, y: 35.4, r: 4.5 },
      { x: 41.2, y: 36.2, r: 4.5 },
    ],
  },
};

export function getStudiconMotionProfile(level: number): StudiconMotionProfile {
  const safeLevel = Math.min(10, Math.max(1, Math.round(level)));
  return STUDICON_MOTION_PROFILES[safeLevel] ?? STUDICON_MOTION_PROFILES[1];
}
