import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  Bar,
  BarChart,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  Calendar,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Eye,
  EyeOff,
  Flame,
  Moon,
  Pause,
  PenTool,
  Play,
  RotateCw,
  Share2,
  Shield,
  Sun,
  Target,
  Trophy,
  X,
} from 'lucide-react';
import { api, ApiError } from '../lib/api';
import { useNoiseStore } from '../stores/useNoiseStore';
import {
  copyRecapCardToClipboard,
  downloadBlob,
  renderRecapCardBlob,
  shareRecapCard,
} from '../lib/recapCardCanvas';
import {
  formatHMRecap,
  formatHoursCompactPt,
  getMonthBoundsIso,
  getNextMonthKey,
  WEEKDAY_NAMES_PT,
} from '../shared/recap';
import type { MonthlyRecapPayload, RecapSuperlative } from '../shared/types';
import { MilestoneBadgeArt } from './MilestoneBadgeArt';
import { UserAvatar } from './UserAvatar';

interface RecapStoriesModalProps {
  month: string;
  onClose: () => void;
  onErrorToast?: (msg: string) => void;
}

const SLIDE_DURATION_MS = 8500;

interface SlidePalette {
  label: string;
  bg: string;
  accent: string;
  motif: 'rings' | 'arcs' | 'bars' | 'grid';
}

// Curated jewel-tone editorial color fields paired with Liquid Glass surfaces
const SLIDE_PALETTES: Record<string, SlidePalette> = {
  cover: {
    label: 'Capa',
    bg: 'linear-gradient(155deg, #E25822 0%, #9E2A2B 58%, #3B1221 100%)',
    accent: '#FFE08A',
    motif: 'rings',
  },
  'study-time': {
    label: 'Tempo',
    bg: 'linear-gradient(155deg, #1E4FD6 0%, #172B7A 58%, #0C1536 100%)',
    accent: '#FDE68A',
    motif: 'arcs',
  },
  'pace-rhythm': {
    label: 'Ritmo',
    bg: 'linear-gradient(155deg, #3B49C8 0%, #24216B 58%, #110F33 100%)',
    accent: '#A5F3FC',
    motif: 'bars',
  },
  consistency: {
    label: 'Constância',
    bg: 'linear-gradient(155deg, #0A8762 0%, #065744 58%, #042820 100%)',
    accent: '#A7F3D0',
    motif: 'grid',
  },
  subjects: {
    label: 'Matérias',
    bg: 'linear-gradient(155deg, #2563EB 0%, #3730A3 58%, #191442 100%)',
    accent: '#BAE6FD',
    motif: 'bars',
  },
  questions: {
    label: 'Questões',
    bg: 'linear-gradient(155deg, #6D28D9 0%, #4C1D95 58%, #200D40 100%)',
    accent: '#FDE68A',
    motif: 'rings',
  },
  exams: {
    label: 'Simulados',
    bg: 'linear-gradient(155deg, #0E7C99 0%, #0C4A6E 58%, #061E2E 100%)',
    accent: '#A5F3FC',
    motif: 'arcs',
  },
  essays: {
    label: 'Redação',
    bg: 'linear-gradient(155deg, #C92A68 0%, #831843 58%, #38091F 100%)',
    accent: '#FDE68A',
    motif: 'bars',
  },
  reviews: {
    label: 'Revisões',
    bg: 'linear-gradient(155deg, #0D847B 0%, #115E59 58%, #042928 100%)',
    accent: '#99F6E4',
    motif: 'rings',
  },
  errors: {
    label: 'Erros',
    bg: 'linear-gradient(155deg, #C86A14 0%, #853E0D 58%, #361805 100%)',
    accent: '#FEF08A',
    motif: 'grid',
  },
  reading: {
    label: 'Leituras',
    bg: 'linear-gradient(155deg, #1E7E4A 0%, #14532D 58%, #052212 100%)',
    accent: '#BBF7D0',
    motif: 'arcs',
  },
  balance: {
    label: 'Equilíbrio',
    bg: 'linear-gradient(155deg, #0F766E 0%, #1D4ED8 60%, #131B45 100%)',
    accent: '#FDE68A',
    motif: 'rings',
  },
  'accuracy-compare': {
    label: 'Evolução',
    bg: 'linear-gradient(155deg, #7E22CE 0%, #1E3A8A 60%, #0F172A 100%)',
    accent: '#A7F3D0',
    motif: 'arcs',
  },
  gamification: {
    label: 'Marcos',
    bg: 'linear-gradient(155deg, #B4234E 0%, #6B1F5B 58%, #260E30 100%)',
    accent: '#FDE047',
    motif: 'rings',
  },
  planning: {
    label: 'Rotina',
    bg: 'linear-gradient(155deg, #2C5282 0%, #1E293B 58%, #0C1322 100%)',
    accent: '#6EE7B7',
    motif: 'bars',
  },
  superlatives: {
    label: 'Destaques',
    bg: 'linear-gradient(155deg, #D9480F 0%, #9A3412 58%, #3B1206 100%)',
    accent: '#FFE8CC',
    motif: 'arcs',
  },
  personality: {
    label: 'Perfil',
    bg: 'linear-gradient(155deg, #5B21B6 0%, #3730A3 55%, #1A1742 100%)',
    accent: '#FDE68A',
    motif: 'rings',
  },
  'next-goal': {
    label: 'Próxima meta',
    bg: 'linear-gradient(155deg, #0F766E 0%, #155E75 58%, #08242E 100%)',
    accent: '#CCFBF1',
    motif: 'grid',
  },
  farewell: {
    label: 'Até logo',
    bg: 'linear-gradient(155deg, #B4234E 0%, #4C1D95 56%, #141432 100%)',
    accent: '#FFE08A',
    motif: 'rings',
  },
  summary: {
    label: 'Compartilhar',
    bg: 'linear-gradient(155deg, #231F54 0%, #312E81 42%, #8C2F1C 100%)',
    accent: '#FFE08A',
    motif: 'arcs',
  },
};

// Reusable Liquid Glass surface classes matching Nexo's design language
const GLASS_TILE =
  'rounded-2xl bg-white/[0.11] backdrop-blur-md border border-white/[0.20] shadow-[inset_0_1px_0_rgba(255,255,255,0.28),0_8px_22px_rgba(0,0,0,0.16)]';
const GLASS_PANEL =
  'rounded-[22px] bg-black/[0.18] backdrop-blur-md border border-white/[0.16] shadow-[inset_0_1px_0_rgba(255,255,255,0.16),0_10px_28px_rgba(0,0,0,0.20)]';
const GLASS_CHIP_BTN =
  'backdrop-blur-md border border-white/[0.22] shadow-[inset_0_1px_0_rgba(255,255,255,0.28)]';

function SlideMotif({ motif }: { motif: SlidePalette['motif'] }) {
  if (motif === 'rings') {
    return (
      <svg
        aria-hidden="true"
        viewBox="0 0 400 400"
        className="pointer-events-none absolute -top-24 -right-24 w-[360px] h-[360px] opacity-[0.14]"
      >
        <circle cx="200" cy="200" r="180" fill="none" stroke="white" strokeWidth="1.5" />
        <circle cx="200" cy="200" r="132" fill="none" stroke="white" strokeWidth="1.5" />
        <circle cx="200" cy="200" r="84" fill="none" stroke="white" strokeWidth="1.5" />
        <circle cx="200" cy="200" r="36" fill="white" fillOpacity="0.20" />
      </svg>
    );
  }
  if (motif === 'arcs') {
    return (
      <svg
        aria-hidden="true"
        viewBox="0 0 400 400"
        className="pointer-events-none absolute -bottom-28 -left-24 w-[380px] h-[380px] opacity-[0.12]"
      >
        <path d="M 40 360 A 300 300 0 0 1 340 60" fill="none" stroke="white" strokeWidth="2" />
        <path d="M 100 360 A 240 240 0 0 1 340 120" fill="none" stroke="white" strokeWidth="2" />
        <path d="M 160 360 A 180 180 0 0 1 340 180" fill="none" stroke="white" strokeWidth="2" />
      </svg>
    );
  }
  if (motif === 'bars') {
    return (
      <svg
        aria-hidden="true"
        viewBox="0 0 400 400"
        className="pointer-events-none absolute -top-10 -right-10 w-[260px] h-[260px] opacity-[0.11]"
      >
        <rect x="40" y="60" width="38" height="240" rx="19" fill="white" transform="rotate(24 59 180)" />
        <rect x="120" y="20" width="38" height="300" rx="19" fill="white" transform="rotate(24 139 170)" />
        <rect x="200" y="80" width="38" height="220" rx="19" fill="white" transform="rotate(24 219 190)" />
      </svg>
    );
  }
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 280 280"
      className="pointer-events-none absolute -top-12 -right-12 w-[260px] h-[260px] opacity-[0.11]"
    >
      <circle cx="60" cy="60" r="24" fill="white" />
      <circle cx="130" cy="60" r="24" fill="none" stroke="white" strokeWidth="2" />
      <circle cx="200" cy="60" r="24" fill="white" fillOpacity="0.45" />
      <circle cx="130" cy="130" r="24" fill="white" fillOpacity="0.7" />
      <circle cx="200" cy="130" r="24" fill="none" stroke="white" strokeWidth="2" />
      <circle cx="200" cy="200" r="24" fill="white" />
    </svg>
  );
}

function getFirstName(fullName: string): string {
  const first = fullName.trim().split(/\s+/)[0] || '';
  return first || 'você';
}

function useCountUp(target: number, activeKey: string, disabled: boolean, durationMs = 560): number {
  const [val, setVal] = useState(disabled ? target : 0);

  useEffect(() => {
    if (disabled || !Number.isFinite(target)) {
      setVal(target);
      return;
    }
    const start = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const p = Math.min(1, (now - start) / durationMs);
      const eased = 1 - Math.pow(1 - p, 3);
      setVal(target * eased);
      if (p < 1) raf = requestAnimationFrame(tick);
      else setVal(target);
    };
    setVal(0);
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, activeKey, disabled, durationMs]);

  return val;
}

function SuperlativeIcon({ iconKey }: { iconKey: string }) {
  switch (iconKey) {
    case 'flame':
      return <Flame className="w-4 h-4" />;
    case 'calendar':
      return <Calendar className="w-4 h-4" />;
    case 'moon':
      return <Moon className="w-4 h-4" />;
    case 'sun':
      return <Sun className="w-4 h-4" />;
    case 'rotate':
      return <RotateCw className="w-4 h-4" />;
    case 'check':
      return <Check className="w-4 h-4" />;
    case 'pen':
      return <PenTool className="w-4 h-4" />;
    case 'book':
      return <BookOpen className="w-4 h-4" />;
    case 'shield':
      return <Shield className="w-4 h-4" />;
    default:
      return <Target className="w-4 h-4" />;
  }
}

function BigNumber({
  value,
  decimals = 0,
  suffix = '',
  slideKey,
  reducedMotion,
}: {
  value: number;
  decimals?: number;
  suffix?: string;
  slideKey: string;
  reducedMotion: boolean;
}) {
  const animated = useCountUp(value, slideKey, reducedMotion);
  const formatted =
    decimals > 0
      ? animated.toFixed(decimals).replace('.', ',')
      : Math.round(animated).toLocaleString('pt-BR');
  return (
    <span className="tabular-nums">
      {formatted}
      {suffix}
    </span>
  );
}

function formatShortDateBr(iso: string | null): string {
  if (!iso || iso.length < 10) return '—';
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
}

function formatWeekdayShort(iso: string): string {
  const d = new Date(`${iso}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return '';
  return WEEKDAY_NAMES_PT[d.getUTCDay()] ?? '';
}

function formatDeltaLabel(value: number | null, suffix: string): string | null {
  if (value === null || !Number.isFinite(value) || value === 0) return null;
  return `${value > 0 ? '+' : ''}${value}${suffix}`;
}

function StatTile({
  label,
  value,
  hint,
  accent,
}: {
  label: string;
  value: string;
  hint?: string | null;
  accent?: string;
}) {
  return (
    <div className={`${GLASS_TILE} px-3.5 py-2.5 min-w-0`}>
      <div className="text-[11px] font-medium text-white/75 truncate">{label}</div>
      <div
        className="text-[19px] sm:text-[21px] font-display font-bold text-white tabular-nums leading-tight mt-0.5 truncate"
        style={accent ? { color: accent } : undefined}
      >
        {value}
      </div>
      {hint ? <div className="text-[11px] text-white/68 truncate tabular-nums">{hint}</div> : null}
    </div>
  );
}

function ColorBarRow({
  label,
  rightText,
  pct,
  color,
  reducedMotion,
  delay = 0,
}: {
  label: string;
  rightText: string;
  pct: number;
  color: string;
  reducedMotion: boolean;
  delay?: number;
}) {
  const safePct = Math.max(0, Math.min(100, pct));
  return (
    <div className="space-y-1">
      <div className="flex items-baseline justify-between gap-2 text-[12px]">
        <span className="font-medium text-white truncate">{label}</span>
        <span className="text-white/85 font-mono-tabular text-[11px] shrink-0">{rightText}</span>
      </div>
      <div className="h-2 w-full rounded-full bg-white/[0.14] overflow-hidden">
        <motion.div
          initial={reducedMotion ? false : { scaleX: 0 }}
          animate={{ scaleX: Math.max(safePct > 0 ? 0.03 : 0, safePct / 100) }}
          transition={{ duration: 0.55, delay, ease: [0.22, 1, 0.36, 1] }}
          className="h-full w-full origin-left rounded-full"
          style={{ backgroundColor: color }}
        />
      </div>
    </div>
  );
}

function buildEnhancedSlideIds(data: MonthlyRecapPayload): string[] {
  const base = data.availableSlideIds ?? ['cover', 'summary'];
  if (!data.hasActivity) {
    const out = base.filter((id) => id !== 'summary');
    if (!out.includes('farewell')) out.push('farewell');
    out.push('summary');
    return out;
  }

  const out: string[] = [];
  for (const id of base) {
    if (id === 'summary') {
      out.push('farewell');
      out.push('summary');
      continue;
    }
    out.push(id);
    if (id === 'study-time' && data.consistency.heatmap.some((d) => d.seconds > 0)) {
      out.push('pace-rhythm');
    }
    if (id === 'subjects') {
      out.push('balance');
    }
    if (id === 'essays' || (id === 'questions' && !base.includes('exams') && !base.includes('essays'))) {
      const hasAnyCompare =
        data.studyTime.deltaPct !== null ||
        data.questions.deltaTotalPct !== null ||
        data.questions.deltaAccuracyPts !== null ||
        data.exams.evolutionPts !== null ||
        data.essays.deltaScore !== null;
      if (hasAnyCompare && !out.includes('accuracy-compare')) {
        out.push('accuracy-compare');
      }
    }
  }
  if (!out.includes('farewell')) {
    const summaryIdx = out.indexOf('summary');
    if (summaryIdx >= 0) out.splice(summaryIdx, 0, 'farewell');
    else out.push('farewell');
  }
  return out;
}

export function RecapStoriesModal({ month, onClose, onErrorToast }: RecapStoriesModalProps) {
  const prefersReducedMotion = Boolean(useReducedMotion());
  const [recap, setRecap] = useState<MonthlyRecapPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [slideIdx, setSlideIdx] = useState(0);
  const [direction, setDirection] = useState(1);
  const [paused, setPaused] = useState(false);
  const [holdPaused, setHoldPaused] = useState(false);
  const [selectedDay, setSelectedDay] = useState<{ date: string; seconds: number; isDayOff: boolean } | null>(null);
  const [hideName, setHideName] = useState(false);
  const [exporting, setExporting] = useState<'save' | 'share' | 'copy' | null>(null);
  const [exportFeedback, setExportFeedback] = useState<string | null>(null);

  const onCloseRef = useRef(onClose);
  const onErrorToastRef = useRef(onErrorToast);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);
  useEffect(() => {
    onErrorToastRef.current = onErrorToast;
  }, [onErrorToast]);

  const activeProgressFillRef = useRef<HTMLDivElement | null>(null);
  const elapsedRef = useRef(0);
  const lastFrameRef = useRef<number | null>(null);
  const markedCompleteRef = useRef(false);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const ignoreClickUntilRef = useRef(0);
  const holdTimerRef = useRef<number | null>(null);
  const didHoldRef = useRef(false);
  const pointerDownInsideInteractiveRef = useRef(false);
  const contentScrollRef = useRef<HTMLDivElement | null>(null);

  const fetchRecap = useCallback(async (targetMonth: string, signal?: { cancelled: boolean }) => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.get<MonthlyRecapPayload>(`/recap/${encodeURIComponent(targetMonth)}`);
      if (signal?.cancelled) return;
      setRecap(data);
      setSlideIdx(0);
      setDirection(1);
      setSelectedDay(null);
      elapsedRef.current = 0;
      if (activeProgressFillRef.current) {
        activeProgressFillRef.current.style.transform = 'scaleX(0)';
      }
      markedCompleteRef.current = false;
      api.post(`/recap/${encodeURIComponent(targetMonth)}/seen`, {}).catch(() => {});
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('nexo:recap-updated'));
      }
    } catch (err) {
      if (signal?.cancelled) return;
      const msg = err instanceof ApiError ? err.message : 'Erro ao carregar sua retrospectiva mensal.';
      setError(msg);
      onErrorToastRef.current?.(msg);
    } finally {
      if (!signal?.cancelled) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    const signal = { cancelled: false };
    void fetchRecap(month, signal);
    return () => {
      signal.cancelled = true;
    };
  }, [month, fetchRecap]);

  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  useEffect(() => {
    return () => {
      if (holdTimerRef.current !== null) {
        window.clearTimeout(holdTimerRef.current);
      }
    };
  }, []);

  const slides = useMemo(() => (recap ? buildEnhancedSlideIds(recap) : ['cover']), [recap]);
  const safeSlideIdx = Math.min(Math.max(0, slideIdx), Math.max(0, slides.length - 1));
  const currentSlideId = slides[safeSlideIdx] ?? 'cover';
  const isLastSlide = safeSlideIdx >= slides.length - 1;
  const palette = SLIDE_PALETTES[currentSlideId] ?? SLIDE_PALETTES.cover;

  useEffect(() => {
    if (contentScrollRef.current) {
      contentScrollRef.current.scrollTop = 0;
    }
  }, [safeSlideIdx]);

  const goToSlide = useCallback(
    (targetIdx: number) => {
      const clamped = Math.max(0, Math.min(slides.length - 1, targetIdx));
      if (clamped === safeSlideIdx) return;
      setSelectedDay(null);
      setDirection(clamped > safeSlideIdx ? 1 : -1);
      setSlideIdx(clamped);
      elapsedRef.current = 0;
      if (activeProgressFillRef.current) {
        activeProgressFillRef.current.style.transform = 'scaleX(0)';
      }
    },
    [safeSlideIdx, slides.length]
  );

  const goNext = useCallback(() => {
    if (safeSlideIdx < slides.length - 1) {
      goToSlide(safeSlideIdx + 1);
    } else {
      onCloseRef.current();
    }
  }, [safeSlideIdx, slides.length, goToSlide]);

  const goPrev = useCallback(() => {
    if (safeSlideIdx > 0) {
      goToSlide(safeSlideIdx - 1);
    }
  }, [safeSlideIdx, goToSlide]);

  useEffect(() => {
    if (recap && isLastSlide && !markedCompleteRef.current) {
      markedCompleteRef.current = true;
      api.post(`/recap/${encodeURIComponent(month)}/complete`, {}).catch(() => {});
    }
  }, [recap, isLastSlide, month]);

  useEffect(() => {
    if (isLastSlide) {
      elapsedRef.current = 0;
      if (activeProgressFillRef.current) {
        activeProgressFillRef.current.style.transform = 'scaleX(1)';
      }
      lastFrameRef.current = null;
      return;
    }

    if (!recap || loading || error || paused || holdPaused || prefersReducedMotion) {
      lastFrameRef.current = null;
      if (prefersReducedMotion && activeProgressFillRef.current) {
        activeProgressFillRef.current.style.transform = 'scaleX(1)';
      }
      return;
    }

    let raf = 0;
    const step = (now: number) => {
      if (lastFrameRef.current === null) lastFrameRef.current = now;
      const dt = Math.min(200, Math.max(0, now - lastFrameRef.current));
      lastFrameRef.current = now;
      elapsedRef.current += dt;
      const nextP = Math.min(1, elapsedRef.current / SLIDE_DURATION_MS);

      if (activeProgressFillRef.current) {
        activeProgressFillRef.current.style.transform = `scaleX(${nextP})`;
      }

      if (nextP >= 1) {
        elapsedRef.current = 0;
        lastFrameRef.current = null;
        setSelectedDay(null);
        setDirection(1);
        setSlideIdx((prev) => Math.min(slides.length - 1, prev + 1));
        return;
      }
      raf = requestAnimationFrame(step);
    };

    raf = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(raf);
      lastFrameRef.current = null;
    };
  }, [recap, loading, error, paused, holdPaused, isLastSlide, prefersReducedMotion, safeSlideIdx, slides.length]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
        return;
      }
      if (e.key === 'Escape') {
        onCloseRef.current();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        goNext();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        goPrev();
      } else if (e.key === 'Home') {
        e.preventDefault();
        goToSlide(0);
      } else if (e.key === 'End') {
        e.preventDefault();
        goToSlide(slides.length - 1);
      } else if (e.key === ' ') {
        e.preventDefault();
        setPaused((p) => !p);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [goNext, goPrev, goToSlide, slides.length]);

  const handleCardExport = async (mode: 'save' | 'share' | 'copy') => {
    if (!recap) return;
    setExporting(mode);
    setExportFeedback(null);
    try {
      const blob = await renderRecapCardBlob(recap, { hideName });
      const filename = `nexo-retrospectiva-${recap.month}.png`;
      if (mode === 'save') {
        downloadBlob(blob, filename);
        setExportFeedback('Imagem 1080×1920 salva!');
      } else if (mode === 'share') {
        const res = await shareRecapCard(blob, filename, recap.monthLabelPt);
        setExportFeedback(res === 'shared' ? 'Compartilhamento aberto!' : 'Imagem salva para compartilhar.');
      } else {
        const ok = await copyRecapCardToClipboard(blob);
        if (ok) {
          setExportFeedback('Imagem copiada para colar onde quiser!');
        } else {
          downloadBlob(blob, filename);
          setExportFeedback('Cópia indisponível — imagem salva.');
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Falha ao gerar imagem.';
      setExportFeedback(msg);
      onErrorToastRef.current?.(msg);
    } finally {
      setExporting(null);
    }
  };

  const handleStagePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null;
    if (target?.closest('[data-story-control="true"]')) {
      pointerDownInsideInteractiveRef.current = true;
      return;
    }
    pointerDownInsideInteractiveRef.current = false;
    didHoldRef.current = false;
    if (holdTimerRef.current !== null) window.clearTimeout(holdTimerRef.current);
    holdTimerRef.current = window.setTimeout(() => {
      didHoldRef.current = true;
      setHoldPaused(true);
    }, 220);
  };

  const clearHold = () => {
    if (holdTimerRef.current !== null) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    if (didHoldRef.current) {
      ignoreClickUntilRef.current = Date.now() + 260;
      setHoldPaused(false);
    }
  };

  const handleStageClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (loading || error || !recap) return;
    if (Date.now() < ignoreClickUntilRef.current) return;
    if (pointerDownInsideInteractiveRef.current) return;

    const target = e.target as HTMLElement | null;
    if (target?.closest('[data-story-control="true"]')) return;

    const rect = e.currentTarget.getBoundingClientRect();
    const relX = (e.clientX - rect.left) / Math.max(1, rect.width);

    if (relX < 0.3) {
      goPrev();
    } else if (!isLastSlide) {
      goNext();
    }
  };

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null;
    if (target?.closest('[data-story-control="true"]')) {
      touchStartRef.current = null;
      return;
    }
    const touch = e.touches[0];
    if (!touch) return;
    touchStartRef.current = { x: touch.clientX, y: touch.clientY };
  };

  const handleTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    const start = touchStartRef.current;
    touchStartRef.current = null;
    if (!start || loading || error || !recap) return;
    const touch = e.changedTouches[0];
    if (!touch) return;
    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;
    if (Math.abs(dx) > 44 && Math.abs(dx) > Math.abs(dy) * 1.35) {
      ignoreClickUntilRef.current = Date.now() + 360;
      if (dx < 0 && !isLastSlide) {
        goNext();
      } else if (dx > 0) {
        goPrev();
      }
    }
  };

  const renderSlideBody = (id: string, data: MonthlyRecapPayload) => {
    const firstName = getFirstName(data.user.displayName);
    const hoursFloat = data.studyTime.totalSec / 3600;
    const totalReviews = data.reviews.contentReviewsDone + data.reviews.flashcardReviewsDone;
    const attendancePct =
      data.consistency.daysInMonth > 0
        ? Math.round((data.consistency.daysStudied / data.consistency.daysInMonth) * 100)
        : 0;
    const nextMonthInfo = getMonthBoundsIso(getNextMonthKey(data.month));
    const followingMonthInfo = getMonthBoundsIso(getNextMonthKey(nextMonthInfo.month));

    switch (id) {
      case 'cover':
        return (
          <div className="space-y-5 py-2">
            <div className="flex items-center gap-3.5">
              <UserAvatar
                displayName={data.user.displayName}
                color={data.user.avatarColor}
                avatarUrl={data.user.avatarUrl}
                size="lg"
                className="ring-2 ring-white/35 shadow-xl"
              />
              <div className="min-w-0">
                <div className="text-[14px] font-semibold text-white truncate">{data.user.displayName}</div>
                <div className="text-[12px] text-white/75">{data.cover.greeting}</div>
              </div>
            </div>

            <div className="space-y-2.5 pt-1">
              <div className="text-[13px] font-semibold" style={{ color: palette.accent }}>
                Retrospectiva · {data.monthLabelPt}
              </div>
              <h2 className="text-[35px] sm:text-[40px] font-display font-bold text-white tracking-[-0.03em] leading-[1.06] [text-wrap:balance]">
                {data.cover.headline}
              </h2>
              <p className="text-[14px] text-white/82 leading-relaxed max-w-[34ch]">
                Preparamos um resumo especial do que você construiu, {firstName}.
              </p>
            </div>

            {data.hasActivity ? (
              <div className="grid grid-cols-3 gap-2.5 pt-1">
                <div className={`${GLASS_TILE} px-3 py-2.5`}>
                  <div className="text-[11px] text-white/72">Estudo</div>
                  <div className="text-[19px] font-display font-bold text-white tabular-nums mt-0.5">
                    {formatHoursCompactPt(data.studyTime.totalSec)}
                  </div>
                </div>
                <div className={`${GLASS_TILE} px-3 py-2.5`}>
                  <div className="text-[11px] text-white/72">Dias</div>
                  <div className="text-[19px] font-display font-bold text-white tabular-nums mt-0.5">
                    {data.consistency.daysStudied}
                  </div>
                </div>
                <div className={`${GLASS_TILE} px-3 py-2.5`}>
                  <div className="text-[11px] text-white/72">Questões</div>
                  <div className="text-[19px] font-display font-bold text-white tabular-nums mt-0.5">
                    {data.questions.total}
                  </div>
                </div>
              </div>
            ) : (
              <div className={`${GLASS_TILE} px-4 py-3 text-[13px] text-white/88`}>
                Edição curta com uma meta leve para você recomeçar no seu ritmo, {firstName}.
              </div>
            )}
          </div>
        );

      case 'study-time': {
        const delta = formatDeltaLabel(data.studyTime.deltaPct, '%');
        return (
          <div className="space-y-4">
            <div className="space-y-1">
              <div className="text-[13px] font-semibold" style={{ color: palette.accent }}>
                Tempo de estudo
              </div>
              <div className="flex items-baseline gap-2.5 flex-wrap">
                <div className="text-[50px] sm:text-[56px] font-display font-bold text-white tracking-[-0.04em] leading-none">
                  <BigNumber
                    value={hoursFloat >= 10 ? Math.round(hoursFloat) : hoursFloat}
                    decimals={hoursFloat >= 10 ? 0 : 1}
                    suffix="h"
                    slideKey={id}
                    reducedMotion={prefersReducedMotion}
                  />
                </div>
                {delta && (
                  <span className="text-[13px] font-mono-tabular font-semibold" style={{ color: palette.accent }}>
                    {delta} vs anterior
                  </span>
                )}
              </div>
              <p className="text-[13px] text-white/82 leading-snug">{data.studyTime.copy}</p>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <StatTile
                label="Sessões concluídas"
                value={String(data.studyTime.sessionsCount)}
                hint={data.studyTime.prevMonthSec > 0 ? `${formatHoursCompactPt(data.studyTime.prevMonthSec)} no mês anterior` : null}
              />
              <StatTile
                label="Média por dia ativo"
                value={formatHMRecap(data.studyTime.avgPerStudiedDaySec)}
                hint={`${data.consistency.daysStudied} dias no mês`}
              />
              <StatTile
                label="Maior sessão"
                value={formatHMRecap(data.studyTime.longestSessionSec)}
                hint={[data.studyTime.longestSessionSubject, formatShortDateBr(data.studyTime.longestSessionDay)]
                  .filter((v) => v && v !== '—')
                  .join(' · ')}
              />
              <StatTile
                label="Dia mais forte"
                value={data.studyTime.topWeekdayLabel?.replace('-feira', '') ?? '—'}
                hint={data.studyTime.topPeriodLabel ?? null}
              />
            </div>

            <div className={`${GLASS_PANEL} p-3.5 space-y-2.5`}>
              <div className="text-[11px] font-medium text-white/75">Distribuição por turno</div>
              <div className="space-y-2">
                {data.studyTime.periodDistribution.map((p, idx) => (
                  <ColorBarRow
                    key={p.id}
                    label={p.label}
                    rightText={`${formatHoursCompactPt(p.seconds)} · ${p.pct}%`}
                    pct={p.pct}
                    color={p.id === data.studyTime.topPeriodId ? palette.accent : 'rgba(255,255,255,0.68)'}
                    reducedMotion={prefersReducedMotion}
                    delay={idx * 0.05}
                  />
                ))}
              </div>
            </div>
          </div>
        );
      }

      case 'pace-rhythm': {
        const weekdaySec = [0, 0, 0, 0, 0, 0, 0];
        const weekBuckets = [
          { label: 'Sem 1', sec: 0 },
          { label: 'Sem 2', sec: 0 },
          { label: 'Sem 3', sec: 0 },
          { label: 'Sem 4', sec: 0 },
        ];
        for (const cell of data.consistency.heatmap) {
          const d = new Date(`${cell.date}T12:00:00Z`);
          if (!Number.isNaN(d.getTime())) {
            weekdaySec[d.getUTCDay()] += cell.seconds;
          }
          const wIdx = Math.min(3, Math.floor((cell.day - 1) / 7));
          weekBuckets[wIdx].sec += cell.seconds;
        }
        const orderedDays = [
          { label: 'Seg', sec: weekdaySec[1] },
          { label: 'Ter', sec: weekdaySec[2] },
          { label: 'Qua', sec: weekdaySec[3] },
          { label: 'Qui', sec: weekdaySec[4] },
          { label: 'Sex', sec: weekdaySec[5] },
          { label: 'Sáb', sec: weekdaySec[6] },
          { label: 'Dom', sec: weekdaySec[0] },
        ].map((item) => ({ ...item, hours: Math.round((item.sec / 3600) * 10) / 10 }));

        const weekdayTotalSec = weekdaySec[1] + weekdaySec[2] + weekdaySec[3] + weekdaySec[4] + weekdaySec[5];
        const weekendTotalSec = weekdaySec[6] + weekdaySec[0];
        const grandSec = Math.max(1, weekdayTotalSec + weekendTotalSec);
        const weekendPct = Math.round((weekendTotalSec / grandSec) * 100);
        const bestWeek = weekBuckets.reduce((best, cur) => (cur.sec > best.sec ? cur : best), weekBuckets[0]);
        const peakDay = orderedDays.reduce((best, cur) => (cur.sec > best.sec ? cur : best), orderedDays[0]);

        return (
          <div className="space-y-4">
            <div className="space-y-1">
              <div className="text-[13px] font-semibold" style={{ color: palette.accent }}>
                Seu ritmo na semana
              </div>
              <h2 className="text-[30px] sm:text-[34px] font-display font-bold text-white tracking-[-0.03em] leading-[1.08] [text-wrap:balance]">
                {peakDay.label === 'Sáb' || peakDay.label === 'Dom'
                  ? `Você rende forte no fim de semana, ${firstName}`
                  : `${data.studyTime.topWeekdayLabel?.replace('-feira', '') ?? peakDay.label} foi seu dia de pico`}
              </h2>
              <p className="text-[13px] text-white/80">
                Horas somadas em cada dia da semana durante {data.monthNamePt}.
              </p>
            </div>

            <div className={`${GLASS_PANEL} h-44 p-3`} data-story-control="true">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={orderedDays} margin={{ top: 8, right: 2, left: 2, bottom: 0 }}>
                  <XAxis dataKey="label" stroke="rgba(255,255,255,0.78)" fontSize={11} tickLine={false} axisLine={false} />
                  <YAxis hide />
                  <Tooltip
                    cursor={{ fill: 'rgba(255,255,255,0.08)' }}
                    contentStyle={{
                      background: 'rgba(17,15,51,0.92)',
                      border: '1px solid rgba(255,255,255,0.22)',
                      borderRadius: 12,
                      color: '#fff',
                      fontSize: 12,
                    }}
                    formatter={(val: unknown) => [`${val}h`, 'Total']}
                  />
                  <Bar dataKey="hours" radius={[6, 6, 2, 2]} maxBarSize={32}>
                    {orderedDays.map((d) => (
                      <Cell
                        key={d.label}
                        fill={d.label === peakDay.label ? palette.accent : 'rgba(255,255,255,0.48)'}
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <StatTile
                label="Melhor semana"
                value={bestWeek.label}
                hint={formatHoursCompactPt(bestWeek.sec)}
                accent={palette.accent}
              />
              <StatTile
                label="Dias úteis vs FDS"
                value={`${100 - weekendPct}% / ${weekendPct}%`}
                hint={`${formatHoursCompactPt(weekendTotalSec)} no FDS`}
              />
            </div>

            <div className={`${GLASS_TILE} px-3.5 py-2.5 space-y-1.5`}>
              <div className="flex items-center justify-between text-[11px] text-white/80">
                <span>Segunda a sexta ({formatHoursCompactPt(weekdayTotalSec)})</span>
                <span>FDS ({formatHoursCompactPt(weekendTotalSec)})</span>
              </div>
              <div className="h-2 w-full rounded-full overflow-hidden bg-white/[0.15] flex">
                <div className="h-full" style={{ width: `${100 - weekendPct}%`, backgroundColor: palette.accent }} />
                <div className="h-full bg-white/60" style={{ width: `${weekendPct}%` }} />
              </div>
            </div>
          </div>
        );
      }

      case 'consistency':
        return (
          <div className="space-y-4">
            <div className="space-y-1">
              <div className="text-[13px] font-semibold" style={{ color: palette.accent }}>
                Constância
              </div>
              <div className="flex items-baseline gap-2 flex-wrap">
                <div className="text-[48px] sm:text-[54px] font-display font-bold text-white tracking-[-0.04em] leading-none">
                  <BigNumber value={data.consistency.daysStudied} slideKey={id} reducedMotion={prefersReducedMotion} />
                </div>
                <span className="text-[17px] text-white/78 font-display tabular-nums">
                  de {data.consistency.daysInMonth} dias ({attendancePct}%)
                </span>
              </div>
              <p className="text-[13px] text-white/82 leading-snug">{data.consistency.copy}</p>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <StatTile label="Melhor seq." value={`${data.consistency.bestStreakInMonth}d`} />
              <StatTile label="Fechamento" value={`${data.consistency.currentStreakDays}d`} />
              <StatTile
                label="Pico do mês"
                value={formatShortDateBr(data.consistency.mostProductiveDay)}
                hint={formatHMRecap(data.consistency.mostProductiveDaySec)}
              />
            </div>

            <div className={`${GLASS_PANEL} p-3.5 space-y-2`} data-story-control="true">
              <div className="flex items-baseline justify-between gap-2 text-[11px]">
                <span className="text-white/75">Mapa do mês · toque em um dia</span>
                {selectedDay ? (
                  <span className="text-white font-mono-tabular font-semibold">
                    {formatShortDateBr(selectedDay.date)} ({formatWeekdayShort(selectedDay.date).slice(0, 3)}) ·{' '}
                    {selectedDay.seconds > 0
                      ? formatHMRecap(selectedDay.seconds)
                      : selectedDay.isDayOff
                        ? 'folga'
                        : 'pausa'}
                  </span>
                ) : null}
              </div>

              <div className="grid grid-cols-7 gap-1.5">
                {data.consistency.heatmap.map((cell, idx) => {
                  const isSelected = selectedDay?.date === cell.date;
                  const bg =
                    cell.level === 4
                      ? '#A7F3D0'
                      : cell.level === 3
                        ? 'rgba(167, 243, 208, 0.72)'
                        : cell.level === 2
                          ? 'rgba(167, 243, 208, 0.44)'
                          : cell.level === 1
                            ? 'rgba(167, 243, 208, 0.22)'
                            : cell.isDayOff
                              ? 'rgba(253, 224, 71, 0.30)'
                              : 'rgba(255, 255, 255, 0.08)';
                  const textCls = cell.level >= 3 ? 'text-emerald-950 font-bold' : 'text-white/90';
                  return (
                    <motion.button
                      key={cell.date}
                      type="button"
                      data-story-control="true"
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedDay({ date: cell.date, seconds: cell.seconds, isDayOff: cell.isDayOff });
                      }}
                      initial={prefersReducedMotion ? false : { opacity: 0, scale: 0.86 }}
                      animate={{ opacity: 1, scale: 1 }}
                      transition={{ duration: 0.2, delay: Math.min(idx * 0.008, 0.18) }}
                      className={`aspect-square rounded-lg flex items-center justify-center text-[11px] font-mono-tabular transition-transform hover:scale-105 ${textCls} ${
                        isSelected ? 'ring-2 ring-white' : ''
                      }`}
                      style={{ backgroundColor: bg }}
                      aria-label={`Dia ${cell.day}: ${formatHMRecap(cell.seconds)}`}
                    >
                      {cell.day}
                    </motion.button>
                  );
                })}
              </div>
            </div>
          </div>
        );

      case 'subjects':
        return (
          <div className="space-y-4">
            <div className="space-y-1">
              <div className="text-[13px] font-semibold" style={{ color: palette.accent }}>
                Matérias · {data.subjects.totalActiveSubjects} estudadas
              </div>
              <h2 className="text-[32px] sm:text-[36px] font-display font-bold text-white tracking-[-0.03em] leading-[1.08] [text-wrap:balance]">
                {data.subjects.topSubject?.name ?? 'Suas matérias'}
              </h2>
              <p className="text-[13px] text-white/82 leading-snug">{data.subjects.copy}</p>
            </div>

            <div className={`${GLASS_PANEL} p-4 space-y-3`}>
              {data.subjects.ranking.slice(0, 6).map((sub, idx) => (
                <ColorBarRow
                  key={sub.subjectId}
                  label={`${idx + 1}. ${sub.name}`}
                  rightText={`${formatHoursCompactPt(sub.seconds)} · ${sub.pct}%`}
                  pct={sub.pct}
                  color={idx === 0 ? palette.accent : 'rgba(255,255,255,0.74)'}
                  reducedMotion={prefersReducedMotion}
                  delay={idx * 0.04}
                />
              ))}
            </div>

            {data.subjects.forgottenSubject && (
              <div className={`${GLASS_TILE} px-4 py-3 flex items-center justify-between gap-3 text-[12px]`}>
                <span className="text-white/75 shrink-0">Vale retomar</span>
                <span className="text-white font-semibold text-right truncate">
                  {data.subjects.forgottenSubject.name}
                  <span className="text-white/65 font-normal">
                    {data.subjects.forgottenSubject.daysSinceLast !== null
                      ? ` · ${data.subjects.forgottenSubject.daysSinceLast}d sem estudo`
                      : ' · sem registro'}
                  </span>
                </span>
              </div>
            )}
          </div>
        );

      case 'balance': {
        const pillars = [
          { label: 'Teoria & Foco', value: Math.round(data.studyTime.totalSec / 3600), unit: 'h', weight: Math.min(100, (data.studyTime.totalSec / 3600 / 60) * 100) },
          { label: 'Questões', value: data.questions.total, unit: '', weight: Math.min(100, (data.questions.total / 250) * 100) },
          { label: 'Revisões', value: totalReviews, unit: '', weight: Math.min(100, (totalReviews / 80) * 100) },
          { label: 'Simulados', value: data.exams.count, unit: '', weight: Math.min(100, (data.exams.count / 4) * 100) },
          { label: 'Redações', value: data.essays.count, unit: '', weight: Math.min(100, (data.essays.count / 4) * 100) },
          { label: 'Leituras', value: data.reading.pagesRead, unit: ' págs', weight: Math.min(100, (data.reading.pagesRead / 150) * 100) },
        ];
        const activeCount = pillars.filter((p) => p.value > 0).length;
        const strongest = [...pillars].sort((a, b) => b.weight - a.weight)[0];

        return (
          <div className="space-y-4">
            <div className="space-y-1">
              <div className="text-[13px] font-semibold" style={{ color: palette.accent }}>
                Equilíbrio dos pilares
              </div>
              <h2 className="text-[30px] sm:text-[34px] font-display font-bold text-white tracking-[-0.03em] leading-[1.08] [text-wrap:balance]">
                {activeCount >= 5
                  ? `Preparação completa, ${firstName}`
                  : `Você ativou ${activeCount} de 6 frentes este mês`}
              </h2>
              <p className="text-[13px] text-white/80">
                Seu pilar mais forte foi <strong>{strongest.label}</strong>.
              </p>
            </div>

            <div className={`${GLASS_PANEL} p-4 space-y-2.5`}>
              {pillars.map((p, idx) => (
                <ColorBarRow
                  key={p.label}
                  label={p.label}
                  rightText={`${p.value}${p.unit}`}
                  pct={Math.round(p.weight)}
                  color={p.label === strongest.label ? palette.accent : p.value > 0 ? 'rgba(255,255,255,0.75)' : 'rgba(255,255,255,0.2)'}
                  reducedMotion={prefersReducedMotion}
                  delay={idx * 0.04}
                />
              ))}
            </div>

            <div className={`${GLASS_TILE} px-4 py-3 text-[12px] text-white/85 leading-relaxed`}>
              {activeCount >= 5
                ? `Você combinou teoria, prática e revisão — essa é a mistura que segura nota alta no longo prazo.`
                : `Manter pequenos blocos nas frentes mais leves ajuda a evitar pontos cegos na prova.`}
            </div>
          </div>
        );
      }

      case 'questions': {
        const wrongCount = Math.max(0, data.questions.total - data.questions.correct);
        const totalDelta = formatDeltaLabel(data.questions.deltaTotalPct, '%');
        const accDelta = formatDeltaLabel(data.questions.deltaAccuracyPts, ' p.p.');
        return (
          <div className="space-y-4">
            <div className="space-y-1">
              <div className="text-[13px] font-semibold" style={{ color: palette.accent }}>
                Questões resolvidas
              </div>
              <div className="flex items-baseline gap-2.5 flex-wrap">
                <div className="text-[50px] sm:text-[56px] font-display font-bold text-white tracking-[-0.04em] leading-none">
                  <BigNumber value={data.questions.total} slideKey={id} reducedMotion={prefersReducedMotion} />
                </div>
                <span className="text-[18px] font-mono-tabular font-semibold" style={{ color: palette.accent }}>
                  {data.questions.accuracyPct}% acerto
                </span>
              </div>
              <p className="text-[13px] text-white/82">
                {data.questions.correct} certas · {wrongCount} erradas
                {totalDelta ? ` · ${totalDelta} vol.` : ''}
                {accDelta ? ` · ${accDelta}` : ''}
              </p>
            </div>

            <div className={`${GLASS_PANEL} h-40 p-3`} data-story-control="true">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.questions.weeklySeries} margin={{ top: 8, right: 4, left: 4, bottom: 0 }}>
                  <XAxis dataKey="label" stroke="rgba(255,255,255,0.78)" fontSize={11} tickLine={false} axisLine={false} />
                  <YAxis hide />
                  <Tooltip
                    cursor={{ fill: 'rgba(255,255,255,0.08)' }}
                    contentStyle={{
                      background: 'rgba(32,13,64,0.92)',
                      border: '1px solid rgba(255,255,255,0.2)',
                      borderRadius: 12,
                      color: '#fff',
                      fontSize: 12,
                    }}
                    formatter={(val: unknown, _name: unknown, item: { payload?: { accuracyPct?: number; correct?: number } }) => [
                      `${val} questões (${item.payload?.correct ?? 0} certas · ${item.payload?.accuracyPct ?? 0}%)`,
                      'Semana',
                    ]}
                  />
                  <Bar dataKey="total" radius={[6, 6, 2, 2]} maxBarSize={44}>
                    {data.questions.weeklySeries.map((_, i) => (
                      <Cell
                        key={i}
                        fill={i === data.questions.weeklySeries.length - 1 ? palette.accent : 'rgba(255,255,255,0.48)'}
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              {data.questions.bestSubject && (
                <StatTile
                  label="Melhor matéria"
                  value={`${data.questions.bestSubject.accuracyPct}%`}
                  hint={`${data.questions.bestSubject.name} · ${data.questions.bestSubject.total} q.`}
                />
              )}
              {data.questions.mostImprovedSubject ? (
                <StatTile
                  label="Maior evolução"
                  value={`+${data.questions.mostImprovedSubject.deltaPts} p.p.`}
                  hint={data.questions.mostImprovedSubject.name}
                  accent="#A7F3D0"
                />
              ) : data.questions.prevMonthAccuracyPct !== null ? (
                <StatTile
                  label="Mês anterior"
                  value={`${data.questions.prevMonthAccuracyPct}%`}
                  hint={`${data.questions.prevMonthTotal} questões`}
                />
              ) : null}
            </div>
          </div>
        );
      }

      case 'exams': {
        const evo = formatDeltaLabel(data.exams.evolutionPts, ' p.p.');
        return (
          <div className="space-y-4">
            <div className="space-y-1">
              <div className="text-[13px] font-semibold" style={{ color: palette.accent }}>
                Simulados e provas
              </div>
              <div className="flex items-baseline gap-2.5 flex-wrap">
                <div className="text-[50px] sm:text-[56px] font-display font-bold text-white tracking-[-0.04em] leading-none tabular-nums">
                  {data.exams.count}
                </div>
                {data.exams.avgAccuracyPct !== null && (
                  <span className="text-[18px] font-mono-tabular font-semibold" style={{ color: palette.accent }}>
                    média {data.exams.avgAccuracyPct}%
                  </span>
                )}
              </div>
              <p className="text-[13px] text-white/82">
                {data.exams.totalCorrect}/{data.exams.totalQuestions} acertos
                {evo ? ` · ${evo} vs mês anterior` : ''}
              </p>
            </div>

            {data.exams.bestExamName && (
              <div className={`${GLASS_TILE} px-4 py-3 flex items-center justify-between gap-3`}>
                <div className="min-w-0">
                  <div className="text-[11px] text-white/72">Melhor desempenho</div>
                  <div className="text-[15px] font-display font-bold text-white truncate mt-0.5">
                    {data.exams.bestExamName}
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <div className="text-[15px] font-mono-tabular font-bold" style={{ color: palette.accent }}>
                    {data.exams.bestExamScoreLabel ?? `${data.exams.bestExamAccuracyPct}%`}
                  </div>
                  {data.exams.bestExamAccuracyPct !== null && (
                    <div className="text-[11px] text-white/70 tabular-nums">{data.exams.bestExamAccuracyPct}% acerto</div>
                  )}
                </div>
              </div>
            )}

            {data.exams.areaStats.length > 0 && (
              <div className={`${GLASS_PANEL} p-4 space-y-2.5`}>
                {data.exams.areaStats.map((area, idx) => (
                  <ColorBarRow
                    key={area.area}
                    label={area.label}
                    rightText={`${area.correct}/${area.questions} · ${area.accuracyPct}%${area.avgTri ? ` · TRI ${area.avgTri}` : ''}`}
                    pct={area.accuracyPct}
                    color={idx === 0 ? palette.accent : 'rgba(255,255,255,0.70)'}
                    reducedMotion={prefersReducedMotion}
                    delay={idx * 0.04}
                  />
                ))}
              </div>
            )}
          </div>
        );
      }

      case 'essays': {
        const scoreDelta = formatDeltaLabel(data.essays.deltaScore, ' pts');
        return (
          <div className="space-y-4">
            <div className="space-y-1">
              <div className="text-[13px] font-semibold" style={{ color: palette.accent }}>
                Redação · {data.essays.count} {data.essays.count === 1 ? 'feita' : 'feitas'}
              </div>
              <div className="flex items-baseline gap-2.5 flex-wrap">
                <div className="text-[50px] sm:text-[56px] font-display font-bold text-white tracking-[-0.04em] leading-none tabular-nums">
                  {data.essays.avgScore ?? data.essays.count}
                </div>
                <span className="text-[15px] text-white/80">
                  {data.essays.avgScore !== null ? 'pts média' : 'redações'}
                </span>
                {scoreDelta && (
                  <span className="text-[13px] font-mono-tabular font-semibold" style={{ color: palette.accent }}>
                    {scoreDelta}
                  </span>
                )}
              </div>
              {data.essays.bestScore !== null && (
                <p className="text-[12px] text-white/78 truncate">
                  Melhor: <strong className="text-white tabular-nums">{data.essays.bestScore}</strong>
                  {data.essays.bestTheme ? ` · ${data.essays.bestTheme}` : ''}
                </p>
              )}
            </div>

            {data.essays.competencies.length > 0 && (
              <>
                <div className={`${GLASS_PANEL} h-32 p-2.5`} data-story-control="true">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data.essays.competencies} margin={{ top: 6, right: 4, left: 4, bottom: 0 }}>
                      <XAxis
                        dataKey="key"
                        stroke="rgba(255,255,255,0.78)"
                        fontSize={11}
                        tickFormatter={(v) => String(v).toUpperCase()}
                        tickLine={false}
                        axisLine={false}
                      />
                      <YAxis domain={[0, 200]} hide />
                      <Tooltip
                        cursor={{ fill: 'rgba(255,255,255,0.08)' }}
                        contentStyle={{
                          background: 'rgba(56,9,31,0.92)',
                          border: '1px solid rgba(255,255,255,0.2)',
                          borderRadius: 12,
                          color: '#fff',
                          fontSize: 12,
                        }}
                        formatter={(val: unknown) => [`${val} / 200`, 'Média']}
                      />
                      <Bar dataKey="avg" radius={[6, 6, 2, 2]} maxBarSize={38}>
                        {data.essays.competencies.map((comp) => (
                          <Cell
                            key={comp.key}
                            fill={data.essays.strongestComp?.key === comp.key ? palette.accent : 'rgba(255,255,255,0.52)'}
                          />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>

                <div className={`${GLASS_TILE} divide-y divide-white/[0.12] px-3.5`}>
                  {data.essays.competencies.map((c) => {
                    const d = formatDeltaLabel(c.delta, '');
                    return (
                      <div key={c.key} className="flex items-center justify-between py-1.5 text-[12px]">
                        <span className="text-white/90">{c.label}</span>
                        <div className="flex items-center gap-2.5 font-mono-tabular">
                          {d && <span className="text-[11px] font-semibold" style={{ color: palette.accent }}>{d}</span>}
                          <span className="text-white font-semibold w-9 text-right">{c.avg}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        );
      }

      case 'accuracy-compare': {
        const rows = [
          data.studyTime.deltaPct !== null
            ? { label: 'Horas de estudo', current: formatHoursCompactPt(data.studyTime.totalSec), delta: data.studyTime.deltaPct, unit: '%' }
            : null,
          data.questions.deltaTotalPct !== null
            ? { label: 'Volume de questões', current: String(data.questions.total), delta: data.questions.deltaTotalPct, unit: '%' }
            : null,
          data.questions.deltaAccuracyPts !== null
            ? { label: 'Acerto em questões', current: `${data.questions.accuracyPct}%`, delta: data.questions.deltaAccuracyPts, unit: ' p.p.' }
            : null,
          data.exams.evolutionPts !== null && data.exams.avgAccuracyPct !== null
            ? { label: 'Média em simulados', current: `${data.exams.avgAccuracyPct}%`, delta: data.exams.evolutionPts, unit: ' p.p.' }
            : null,
          data.essays.deltaScore !== null && data.essays.avgScore !== null
            ? { label: 'Média em redação', current: `${data.essays.avgScore} pts`, delta: data.essays.deltaScore, unit: ' pts' }
            : null,
        ].filter((r): r is NonNullable<typeof r> => r !== null);

        const improvedCount = rows.filter((r) => r.delta > 0).length;

        return (
          <div className="space-y-4">
            <div className="space-y-1">
              <div className="text-[13px] font-semibold" style={{ color: palette.accent }}>
                Comparativo mensal
              </div>
              <h2 className="text-[30px] sm:text-[34px] font-display font-bold text-white tracking-[-0.03em] leading-[1.08] [text-wrap:balance]">
                {improvedCount >= 2
                  ? `Você avançou em ${improvedCount} indicadores, ${firstName}`
                  : `Como ${data.monthNamePt} se compara ao mês anterior`}
              </h2>
            </div>

            <div className={`${GLASS_PANEL} divide-y divide-white/[0.12] px-4`}>
              {rows.map((r) => {
                const up = r.delta > 0;
                const flat = r.delta === 0;
                return (
                  <div key={r.label} className="py-3 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-[12px] text-white/75">{r.label}</div>
                      <div className="text-[19px] font-display font-bold text-white tabular-nums">{r.current}</div>
                    </div>
                    <div
                      className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-[12px] font-mono-tabular font-semibold ${
                        up
                          ? 'bg-emerald-400/20 text-emerald-200 border border-emerald-300/30'
                          : flat
                            ? 'bg-white/10 text-white/80 border border-white/15'
                            : 'bg-amber-400/20 text-amber-200 border border-amber-300/30'
                      }`}
                    >
                      {up ? <ArrowUpRight className="w-3.5 h-3.5" /> : !flat ? <ArrowDownRight className="w-3.5 h-3.5" /> : null}
                      <span>{`${r.delta > 0 ? '+' : ''}${r.delta}${r.unit}`}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        );
      }

      case 'reviews': {
        const flashPct = totalReviews > 0 ? Math.round((data.reviews.flashcardReviewsDone / totalReviews) * 100) : 0;
        const contentPct = totalReviews > 0 ? 100 - flashPct : 0;
        return (
          <div className="space-y-4">
            <div className="space-y-1">
              <div className="text-[13px] font-semibold" style={{ color: palette.accent }}>
                Revisões e memória
              </div>
              <div className="flex items-baseline gap-2.5 flex-wrap">
                <div className="text-[52px] sm:text-[58px] font-display font-bold text-white tracking-[-0.04em] leading-none">
                  <BigNumber value={totalReviews} slideKey={id} reducedMotion={prefersReducedMotion} />
                </div>
                {data.reviews.recallRatePct !== null && (
                  <span className="text-[18px] font-mono-tabular font-semibold" style={{ color: palette.accent }}>
                    {data.reviews.recallRatePct}% retenção
                  </span>
                )}
              </div>
              <p className="text-[13px] text-white/82 leading-snug">{data.reviews.copy}</p>
            </div>

            <div className={`${GLASS_PANEL} p-3.5 space-y-2`}>
              <div className="flex items-center justify-between text-[12px] text-white/80">
                <span>Flashcards ({flashPct}%)</span>
                <span>Conteúdo ({contentPct}%)</span>
              </div>
              <div className="h-2.5 w-full rounded-full overflow-hidden bg-white/[0.14] flex">
                <div className="h-full" style={{ width: `${flashPct}%`, backgroundColor: palette.accent }} />
                <div className="h-full bg-white/60" style={{ width: `${contentPct}%` }} />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <StatTile label="Flashcards" value={String(data.reviews.flashcardReviewsDone)} />
              <StatTile label="Conteúdo" value={String(data.reviews.contentReviewsDone)} />
              <StatTile
                label="Retenção"
                value={data.reviews.recallRatePct !== null ? `${data.reviews.recallRatePct}%` : '—'}
                accent={palette.accent}
              />
              <StatTile label="Dominados" value={String(data.reviews.masteredCount)} hint="≥ 21 dias" />
            </div>
          </div>
        );
      }

      case 'errors': {
        const pendingCount = Math.max(0, data.errors.registered - data.errors.resolved);
        const resPct = data.errors.resolutionPct ?? 0;
        const reasonPct =
          data.errors.registered > 0 && data.errors.topReasonCount > 0
            ? Math.round((data.errors.topReasonCount / data.errors.registered) * 100)
            : null;
        return (
          <div className="space-y-4">
            <div className="space-y-1">
              <div className="text-[13px] font-semibold" style={{ color: palette.accent }}>
                Caderno de erros
              </div>
              <div className="flex items-baseline gap-2.5 flex-wrap">
                <div className="text-[52px] sm:text-[58px] font-display font-bold text-white tracking-[-0.04em] leading-none tabular-nums">
                  {data.errors.resolved}
                </div>
                <span className="text-[18px] text-white/78 tabular-nums">
                  de {data.errors.registered} resolvidos
                </span>
              </div>
              <p className="text-[13px] text-white/82">{data.errors.copy}</p>
            </div>

            <div className={`${GLASS_PANEL} p-4`}>
              <ColorBarRow
                label="Taxa de resolução"
                rightText={`${resPct}%`}
                pct={resPct}
                color={palette.accent}
                reducedMotion={prefersReducedMotion}
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <StatTile label="Resolvidos" value={String(data.errors.resolved)} accent="#BBF7D0" />
              <StatTile label="Em aberto" value={String(pendingCount)} />
            </div>

            {data.errors.topReasonLabel && (
              <div className={`${GLASS_TILE} px-4 py-3.5 space-y-0.5`}>
                <div className="text-[11px] text-white/72">Causa mais frequente</div>
                <div className="text-[20px] font-display font-bold text-white leading-tight">
                  {data.errors.topReasonLabel}
                </div>
                <div className="text-[12px] text-white/82 tabular-nums">
                  {data.errors.topReasonCount} {data.errors.topReasonCount === 1 ? 'ocorrência' : 'ocorrências'}
                  {reasonPct !== null ? ` · ${reasonPct}% dos registros` : ''}
                </div>
              </div>
            )}
          </div>
        );
      }

      case 'reading': {
        const avgPages =
          data.reading.booksActive > 0 ? Math.round(data.reading.pagesRead / data.reading.booksActive) : null;
        return (
          <div className="space-y-4">
            <div className="space-y-1">
              <div className="text-[13px] font-semibold" style={{ color: palette.accent }}>
                Leituras e repertório
              </div>
              <div className="flex items-baseline gap-2.5 flex-wrap">
                <div className="text-[52px] sm:text-[58px] font-display font-bold text-white tracking-[-0.04em] leading-none">
                  <BigNumber value={data.reading.pagesRead} slideKey={id} reducedMotion={prefersReducedMotion} />
                </div>
                <span className="text-[18px] text-white/78">páginas</span>
              </div>
              <p className="text-[13px] text-white/82 leading-snug">{data.reading.copy}</p>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <StatTile
                label="Livros em leitura"
                value={String(data.reading.booksActive)}
                hint={avgPages !== null && avgPages > 0 ? `média ${avgPages} págs/livro` : null}
              />
              <StatTile label="Concluídos" value={String(data.reading.booksFinished)} />
              <StatTile label="Destaques salvos" value={String(data.reading.highlightsAdded)} />
              <StatTile label="Repertórios novos" value={String(data.reading.repertoiresAdded)} />
            </div>
          </div>
        );
      }

      case 'gamification':
        return (
          <div className="space-y-4">
            <div className="space-y-1">
              <div className="text-[13px] font-semibold" style={{ color: palette.accent }}>
                Evolução e marcos
              </div>
              <div className="text-[46px] sm:text-[52px] font-display font-bold text-white tracking-[-0.03em] leading-none tabular-nums">
                Nível {data.gamification.level}
              </div>
              <p className="text-[13px] text-white/82">
                {data.gamification.rankTitle} · +{data.gamification.monthXpEstimated.toLocaleString('pt-BR')} XP no mês
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <StatTile label="XP acumulado" value={data.gamification.totalXp.toLocaleString('pt-BR')} />
              {data.gamification.rankingPosition !== null && data.gamification.rankingTotalUsers !== null ? (
                <StatTile
                  label="Ranking mensal"
                  value={`#${data.gamification.rankingPosition}/${data.gamification.rankingTotalUsers}`}
                  hint={
                    data.gamification.rankingDelta !== null && data.gamification.rankingDelta !== 0
                      ? data.gamification.rankingDelta > 0
                        ? `Subiu ${data.gamification.rankingDelta} pos.`
                        : `Caiu ${Math.abs(data.gamification.rankingDelta)} pos.`
                      : 'posição no mês'
                  }
                  accent={palette.accent}
                />
              ) : (
                <StatTile
                  label="Marcos do mês"
                  value={String(data.gamification.milestonesUnlocked.length)}
                  hint="desbloqueados"
                />
              )}
            </div>

            {data.gamification.milestonesUnlocked.length > 0 && (
              <div className="space-y-2">
                {data.gamification.milestonesUnlocked.slice(0, 3).map((ms) => (
                  <div key={ms.id} className={`${GLASS_TILE} p-2.5 flex items-center gap-3`}>
                    <MilestoneBadgeArt
                      tier={
                        ms.tier as
                          | 'bronze'
                          | 'ambar'
                          | 'cobalto'
                          | 'violeta'
                          | 'esmeralda'
                          | 'ouro'
                          | 'safira'
                          | 'rubi'
                          | 'diamante'
                          | 'solar'
                      }
                      unlocked
                      size={38}
                      idSuffix={ms.id}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="text-[13px] font-bold text-white truncate">{ms.title}</div>
                      <div className="text-[11px] text-white/75">
                        {ms.badgeName} · {ms.hoursThreshold}h acumuladas
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        );

      case 'planning': {
        const primaryPct = data.planning.scheduleAdherencePct ?? data.planning.tasksPct ?? 0;
        return (
          <div className="space-y-4">
            <div className="space-y-1">
              <div className="text-[13px] font-semibold" style={{ color: palette.accent }}>
                Rotina e planejamento
              </div>
              <div className="flex items-baseline gap-2.5 flex-wrap">
                <div className="text-[52px] sm:text-[58px] font-display font-bold text-white tracking-[-0.04em] leading-none">
                  <BigNumber value={primaryPct} suffix="%" slideKey={id} reducedMotion={prefersReducedMotion} />
                </div>
                <span className="text-[15px] text-white/80">aderência</span>
              </div>
              <p className="text-[13px] text-white/82">{data.planning.copy}</p>
            </div>

            <div className={`${GLASS_PANEL} p-4 space-y-3.5`}>
              {data.planning.scheduleEntriesTotal > 0 && (
                <ColorBarRow
                  label="Blocos do cronograma"
                  rightText={`${data.planning.scheduleEntriesDone}/${data.planning.scheduleEntriesTotal} · ${data.planning.scheduleAdherencePct ?? 0}%`}
                  pct={data.planning.scheduleAdherencePct ?? 0}
                  color={palette.accent}
                  reducedMotion={prefersReducedMotion}
                />
              )}
              {data.planning.tasksTotal > 0 && (
                <ColorBarRow
                  label="Tarefas concluídas"
                  rightText={`${data.planning.tasksDone}/${data.planning.tasksTotal} · ${data.planning.tasksPct ?? 0}%`}
                  pct={data.planning.tasksPct ?? 0}
                  color="#93C5FD"
                  reducedMotion={prefersReducedMotion}
                  delay={0.07}
                />
              )}
            </div>

            {(data.planning.goalsActive > 0 || data.planning.goalsCompleted > 0) && (
              <div className="grid grid-cols-2 gap-2.5">
                <StatTile label="Metas concluídas" value={String(data.planning.goalsCompleted)} />
                <StatTile label="Metas ativas" value={String(data.planning.goalsActive)} />
              </div>
            )}
          </div>
        );
      }

      case 'superlatives':
        return (
          <div className="space-y-4">
            <div className="space-y-1">
              <div className="text-[13px] font-semibold" style={{ color: palette.accent }}>
                Destaques do mês
              </div>
              <h2 className="text-[30px] sm:text-[34px] font-display font-bold text-white tracking-[-0.03em] leading-tight">
                Selos que você conquistou
              </h2>
            </div>

            <div className="space-y-2.5">
              {data.superlatives.map((sup: RecapSuperlative, idx: number) => (
                <motion.div
                  key={sup.id}
                  initial={prefersReducedMotion ? false : { opacity: 0, x: -12 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ duration: 0.25, delay: idx * 0.05 }}
                  className={`${GLASS_TILE} px-3.5 py-3 flex items-center justify-between gap-3`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="h-9 w-9 rounded-xl bg-white/[0.16] border border-white/[0.20] flex items-center justify-center shrink-0 text-white">
                      <SuperlativeIcon iconKey={sup.iconKey} />
                    </span>
                    <div className="min-w-0">
                      <div className="text-[14px] font-bold text-white truncate">{sup.title}</div>
                      <div className="text-[11px] text-white/75 truncate">{sup.subtitle}</div>
                    </div>
                  </div>
                  <div className="text-[13px] font-mono-tabular font-bold shrink-0" style={{ color: palette.accent }}>
                    {sup.value}
                  </div>
                </motion.div>
              ))}
            </div>
          </div>
        );

      case 'personality':
        return (
          <div className="space-y-5 text-center py-2">
            <div className={`mx-auto h-16 w-16 ${GLASS_TILE} flex items-center justify-center`}>
              <Trophy className="w-8 h-8" style={{ color: palette.accent }} />
            </div>

            <div className="space-y-1.5">
              <div className="text-[13px] font-semibold" style={{ color: palette.accent }}>
                Seu perfil de {data.monthNamePt}, {firstName}
              </div>
              <h2 className="text-[34px] sm:text-[40px] font-display font-bold text-white tracking-[-0.03em] leading-[1.08] [text-wrap:balance]">
                {data.personality.title}
              </h2>
              <div className="text-[15px] font-medium text-white/90">{data.personality.subtitle}</div>
              <p className="text-[13px] text-white/80 leading-relaxed max-w-[34ch] mx-auto pt-1">
                {data.personality.description}
              </p>
            </div>

            {data.hasActivity && (
              <div className="grid grid-cols-3 gap-2 pt-1">
                <div className={`${GLASS_TILE} py-2.5 px-2`}>
                  <div className="text-[10px] text-white/72">Horas</div>
                  <div className="text-[17px] font-display font-bold text-white tabular-nums">
                    {formatHoursCompactPt(data.studyTime.totalSec)}
                  </div>
                </div>
                <div className={`${GLASS_TILE} py-2.5 px-2`}>
                  <div className="text-[10px] text-white/72">Presença</div>
                  <div className="text-[17px] font-display font-bold text-white tabular-nums">{attendancePct}%</div>
                </div>
                <div className={`${GLASS_TILE} py-2.5 px-2`}>
                  <div className="text-[10px] text-white/72">Questões</div>
                  <div className="text-[17px] font-display font-bold text-white tabular-nums">
                    {data.questions.total}
                  </div>
                </div>
              </div>
            )}
          </div>
        );

      case 'next-goal':
        return (
          <div className="space-y-4">
            <div className="space-y-1">
              <div className="text-[13px] font-semibold" style={{ color: palette.accent }}>
                Próximo mês · {nextMonthInfo.monthNameCapPt}
              </div>
              <h2 className="text-[30px] sm:text-[34px] font-display font-bold text-white tracking-[-0.03em] leading-[1.1] [text-wrap:balance]">
                {data.nextMonthGoal.headline}
              </h2>
              <p className="text-[13px] text-white/82 leading-snug">{data.nextMonthGoal.reason}</p>
            </div>

            <div className="space-y-2.5">
              <div className={`${GLASS_TILE} px-4 py-3 flex items-center justify-between gap-3`}>
                <span className="text-[13px] text-white/82">Meta de horas</span>
                <div className="flex items-center gap-2 font-mono-tabular">
                  {data.hasActivity && (
                    <>
                      <span className="text-[13px] text-white/65">{formatHoursCompactPt(data.studyTime.totalSec)}</span>
                      <ArrowRight className="w-3.5 h-3.5 text-white/60" />
                    </>
                  )}
                  <span className="text-[22px] font-display font-bold text-white">{data.nextMonthGoal.targetHours}h</span>
                </div>
              </div>
              <div className={`${GLASS_TILE} px-4 py-3 flex items-center justify-between gap-3`}>
                <span className="text-[13px] text-white/82">Meta de questões</span>
                <div className="flex items-center gap-2 font-mono-tabular">
                  {data.hasActivity && (
                    <>
                      <span className="text-[13px] text-white/65">{data.questions.total}</span>
                      <ArrowRight className="w-3.5 h-3.5 text-white/60" />
                    </>
                  )}
                  <span className="text-[22px] font-display font-bold text-white">
                    {data.nextMonthGoal.targetQuestions}
                  </span>
                </div>
              </div>
            </div>

            {data.nextMonthGoal.focusSubjectName && (
              <div className={`${GLASS_PANEL} px-4 py-3 space-y-1`}>
                <div className="text-[11px] text-white/72">Foco recomendado para {firstName}</div>
                <div className="text-[17px] font-display font-bold text-white">
                  {data.nextMonthGoal.focusSubjectName}
                </div>
                <p className="text-[12px] text-white/82 leading-relaxed">{data.nextMonthGoal.actionTip}</p>
              </div>
            )}
          </div>
        );

      case 'farewell':
        return (
          <div className="space-y-6 text-center py-6">
            <div className="space-y-2.5">
              <div className="text-[13px] font-semibold" style={{ color: palette.accent }}>
                Fim da edição de {data.monthNamePt}
              </div>
              <h2 className="text-[34px] sm:text-[40px] font-display font-bold text-white tracking-[-0.03em] leading-[1.08] [text-wrap:balance]">
                Nos vemos mês que vem, {firstName}.
              </h2>
              <p className="text-[14px] text-white/82 leading-relaxed max-w-[33ch] mx-auto">
                {data.hasActivity
                  ? `Obrigado por registrar cada sessão de ${data.monthNamePt}. ${formatHoursCompactPt(data.studyTime.totalSec)} e ${data.consistency.daysStudied} dias depois, você está mais perto do seu objetivo.`
                  : `Tudo bem fazer uma pausa. Um pequeno bloco em ${nextMonthInfo.monthNamePt} já coloca tudo em movimento de novo.`}
              </p>
            </div>

            <div className={`${GLASS_PANEL} mx-auto max-w-[310px] p-4 space-y-1.5`}>
              <div className="text-[11px] text-white/70">Próxima retrospectiva</div>
              <div className="text-[18px] font-display font-bold text-white">
                1º de {followingMonthInfo.monthNamePt}
              </div>
              <div className="text-[12px] text-white/75">
                Com o resumo completo de {nextMonthInfo.monthNamePt}
              </div>
            </div>

            <RecapTopSoundBadge glassPanel={GLASS_PANEL} />

            <div className="text-[12px] text-white/70">
              No próximo slide: seu card pronto para salvar e compartilhar
            </div>
          </div>
        );

      case 'summary':
      default: {
        const top3 = data.subjects.ranking.slice(0, 3);
        return (
          <div className="space-y-3.5" data-story-control="true">
            {/* Upgraded Collectible Liquid Glass Share Card Preview (matches 1080x1920 PNG) */}
            <div
              className="relative mx-auto w-full max-w-[336px] overflow-hidden rounded-[26px] p-4 sm:p-5 border-0 shadow-[inset_0_1px_0_rgba(255,255,255,0.34),0_20px_48px_rgba(0,0,0,0.42)] space-y-3.5"
              style={{
                background: `linear-gradient(150deg, ${data.personality.accentHex || '#E25822'} 0%, #241F5E 58%, #0E1428 100%)`,
                backgroundRepeat: 'no-repeat',
                backgroundOrigin: 'border-box',
                backgroundSize: '100% 100%',
              }}
            >
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 rounded-[26px] ring-1 ring-inset ring-white/[0.24] z-20"
              />
              {/* Subtle card rings */}
              <svg
                aria-hidden="true"
                viewBox="0 0 260 260"
                className="pointer-events-none absolute -top-16 -right-16 w-48 h-48 opacity-[0.16]"
              >
                <circle cx="130" cy="130" r="110" fill="none" stroke="white" strokeWidth="1.5" />
                <circle cx="130" cy="130" r="74" fill="none" stroke="white" strokeWidth="1.5" />
                <circle cx="130" cy="130" r="38" fill="white" fillOpacity="0.18" />
              </svg>

              <div className="relative z-10 flex items-center justify-between text-[11px] font-semibold">
                <span className="text-white tracking-tight">Nexo</span>
                <span className="text-white/90 font-mono-tabular">{data.monthLabelPt}</span>
              </div>

              {!hideName && (
                <div className="relative z-10 flex items-center gap-2.5">
                  <UserAvatar
                    displayName={data.user.displayName}
                    color={data.user.avatarColor}
                    avatarUrl={data.user.avatarUrl}
                    size="sm"
                    className="ring-1 ring-white/30"
                  />
                  <div className="min-w-0">
                    <div className="text-[13px] font-bold text-white truncate">{data.user.displayName}</div>
                    <div className="text-[10px] text-white/75">Retrospectiva mensal</div>
                  </div>
                </div>
              )}

              <div className="relative z-10 rounded-2xl bg-white/[0.15] backdrop-blur-md border border-white/[0.22] px-3.5 py-2.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.28)]">
                <div className="text-[10px] font-medium" style={{ color: '#FFE08A' }}>
                  Perfil do mês
                </div>
                <div className="text-[20px] font-display font-bold text-white leading-tight mt-0.5">
                  {data.personality.title}
                </div>
                <div className="text-[10px] text-white/80 truncate mt-0.5">{data.personality.subtitle}</div>
              </div>

              {/* 6-metric grid matching PNG 1:1 */}
              <div className="relative z-10 grid grid-cols-3 gap-1.5">
                <div className="rounded-xl bg-white/[0.13] border border-white/[0.16] px-2.5 py-2">
                  <div className="text-[9px] text-white/75">Horas</div>
                  <div className="text-[16px] font-display font-bold text-white tabular-nums leading-tight">
                    {formatHoursCompactPt(data.studyTime.totalSec)}
                  </div>
                </div>
                <div className="rounded-xl bg-white/[0.13] border border-white/[0.16] px-2.5 py-2">
                  <div className="text-[9px] text-white/75">Dias</div>
                  <div className="text-[16px] font-display font-bold text-white tabular-nums leading-tight">
                    {data.consistency.daysStudied}
                    <span className="text-[10px] text-white/65 font-normal">/{data.consistency.daysInMonth}</span>
                  </div>
                </div>
                <div className="rounded-xl bg-white/[0.13] border border-white/[0.16] px-2.5 py-2">
                  <div className="text-[9px] text-white/75">Sequência</div>
                  <div className="text-[16px] font-display font-bold text-white tabular-nums leading-tight">
                    {data.consistency.bestStreakInMonth}d
                  </div>
                </div>
                <div className="rounded-xl bg-white/[0.13] border border-white/[0.16] px-2.5 py-2">
                  <div className="text-[9px] text-white/75">Questões</div>
                  <div className="text-[16px] font-display font-bold text-white tabular-nums leading-tight">
                    {data.questions.total}
                  </div>
                </div>
                <div className="rounded-xl bg-white/[0.13] border border-white/[0.16] px-2.5 py-2">
                  <div className="text-[9px] text-white/75">Simulados</div>
                  <div className="text-[16px] font-display font-bold text-white tabular-nums leading-tight">
                    {data.exams.count}
                  </div>
                </div>
                <div className="rounded-xl bg-white/[0.13] border border-white/[0.16] px-2.5 py-2">
                  <div className="text-[9px] text-white/75">Redação</div>
                  <div className="text-[16px] font-display font-bold text-white tabular-nums leading-tight">
                    {data.essays.avgScore ?? data.essays.count}
                  </div>
                </div>
              </div>

              {/* Top 3 subjects strip */}
              {top3.length > 0 && (
                <div className="relative z-10 rounded-xl bg-black/25 border border-white/[0.14] px-3 py-2 space-y-1.5">
                  <div className="text-[9px] font-medium text-white/70">Matérias que lideraram</div>
                  {top3.map((s, idx) => (
                    <div key={s.subjectId} className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="text-white/92 truncate">
                        <span className="text-white/60 font-mono-tabular mr-1.5">{idx + 1}.</span>
                        {s.name}
                      </span>
                      <span className="font-mono-tabular font-semibold text-[#FFE08A] shrink-0">{s.pct}%</span>
                    </div>
                  ))}
                </div>
              )}

              <div className="relative z-10 flex items-center justify-between pt-2 border-t border-white/[0.16] text-[10px] text-white/72">
                <span>Feito com o Nexo</span>
                <span className="font-mono-tabular">{data.month}</span>
              </div>
            </div>

            {/* Glass Share Controls */}
            <div className="space-y-2">
              <div className="flex justify-center">
                <button
                  type="button"
                  data-story-control="true"
                  onClick={() => setHideName((v) => !v)}
                  className={`inline-flex items-center gap-2 text-[12px] text-white/90 hover:text-white transition-colors min-h-[34px] px-3.5 rounded-full bg-white/[0.13] hover:bg-white/[0.20] ${GLASS_CHIP_BTN}`}
                >
                  {hideName ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                  <span>{hideName ? 'Mostrar meu nome na imagem' : 'Ocultar meu nome na imagem'}</span>
                </button>
              </div>

              <div className="grid grid-cols-3 gap-2 max-w-[336px] mx-auto">
                <button
                  type="button"
                  data-story-control="true"
                  disabled={exporting !== null}
                  onClick={() => void handleCardExport('save')}
                  className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-full bg-white px-3 text-[12px] font-bold text-zinc-950 shadow-md hover:bg-zinc-100 transition-colors disabled:opacity-50"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{exporting === 'save' ? 'Salvando' : 'Salvar'}</span>
                </button>

                <button
                  type="button"
                  data-story-control="true"
                  disabled={exporting !== null}
                  onClick={() => void handleCardExport('share')}
                  className={`inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-full bg-white/[0.18] px-3 text-[12px] font-semibold text-white hover:bg-white/[0.26] transition-colors disabled:opacity-50 ${GLASS_CHIP_BTN}`}
                >
                  <Share2 className="w-3.5 h-3.5" />
                  <span>{exporting === 'share' ? 'Abrindo' : 'Enviar'}</span>
                </button>

                <button
                  type="button"
                  data-story-control="true"
                  disabled={exporting !== null}
                  onClick={() => void handleCardExport('copy')}
                  className={`inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-full bg-white/[0.14] px-3 text-[12px] font-semibold text-white hover:bg-white/[0.22] transition-colors disabled:opacity-50 ${GLASS_CHIP_BTN}`}
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copiar</span>
                </button>
              </div>

              {exportFeedback && (
                <div className="text-center text-[12px] font-medium text-emerald-200" role="status">
                  {exportFeedback}
                </div>
              )}
            </div>
          </div>
        );
      }
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[130] flex items-center justify-center bg-black/86 backdrop-blur-lg p-0 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-label={`Retrospectiva mensal de ${recap?.monthLabelPt ?? month}`}
    >
      {/* Desktop flanking Liquid Glass Previous button */}
      <button
        type="button"
        onClick={goPrev}
        disabled={safeSlideIdx === 0 || loading || !!error}
        aria-label="Slide anterior"
        className={`hidden sm:inline-flex mr-4 h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white/[0.10] text-white hover:bg-white/[0.20] transition-colors disabled:opacity-25 disabled:pointer-events-none ${GLASS_CHIP_BTN}`}
      >
        <ChevronLeft className="w-5 h-5" />
      </button>

      {/* Main vertical Liquid Glass + Color Editorial Stories frame */}
      <div
        className="relative flex h-full w-full sm:h-[min(800px,94vh)] sm:max-w-[444px] flex-col overflow-hidden sm:rounded-[32px] border-0 shadow-[inset_0_1px_0_rgba(255,255,255,0.28),0_28px_80px_rgba(0,0,0,0.60)] select-none transition-[background] duration-500"
        style={{
          background: palette.bg,
          backgroundRepeat: 'no-repeat',
          backgroundOrigin: 'border-box',
          backgroundSize: '100% 100%',
        }}
        onPointerDown={handleStagePointerDown}
        onPointerUp={clearHold}
        onPointerCancel={clearHold}
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
        onClick={handleStageClick}
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 sm:rounded-[32px] sm:ring-1 sm:ring-inset sm:ring-white/[0.22] z-40"
        />
        {/* Crisp top Liquid Glass specular reflection line */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-28 bg-gradient-to-b from-white/[0.13] to-transparent"
        />

        {/* Crisp Swiss geometric motif */}
        <SlideMotif motif={palette.motif} />

        {/* Top segmented progress bar (clickable) + header */}
        <div className="relative z-30 px-4 sm:px-5 pt-4 pb-2 space-y-2.5 shrink-0" data-story-control="true">
          <div className="flex items-center gap-[3px]" role="tablist" aria-label="Etapas da retrospectiva">
            {slides.map((sId, idx) => {
              const isPast = idx < safeSlideIdx;
              const isActive = idx === safeSlideIdx;
              const meta = SLIDE_PALETTES[sId];
              return (
                <button
                  key={`${sId}-${idx}`}
                  type="button"
                  data-story-control="true"
                  role="tab"
                  aria-selected={isActive}
                  aria-label={`Ir para ${meta?.label ?? `slide ${idx + 1}`}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    goToSlide(idx);
                  }}
                  className="py-1.5 flex-1 group focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/60 rounded-sm"
                >
                  <div className="h-[3px] w-full overflow-hidden rounded-full bg-white/30 group-hover:bg-white/45 transition-colors">
                    {isActive ? (
                      <div
                        ref={activeProgressFillRef}
                        className="h-full w-full origin-left rounded-full will-change-transform bg-white"
                        style={{
                          transform: isLastSlide || prefersReducedMotion ? 'scaleX(1)' : 'scaleX(0)',
                        }}
                      />
                    ) : (
                      <div
                        className="h-full w-full rounded-full"
                        style={{
                          backgroundColor: isPast ? 'rgba(255,255,255,0.92)' : 'transparent',
                        }}
                      />
                    )}
                  </div>
                </button>
              );
            })}
          </div>

          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0 text-[12px]">
              <span className="text-white font-semibold truncate">
                {recap ? recap.monthLabelPt : month}
              </span>
              <span className="text-white/50" aria-hidden="true">·</span>
              <span className="text-white/85 font-mono-tabular shrink-0">
                {String(safeSlideIdx + 1).padStart(2, '0')}/{String(slides.length).padStart(2, '0')}
              </span>
              {(paused || holdPaused) && !isLastSlide && (
                <>
                  <span className="text-white/50" aria-hidden="true">·</span>
                  <span className="text-white font-medium shrink-0">Pausado</span>
                </>
              )}
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {!isLastSlide && !prefersReducedMotion && recap && !loading && !error && (
                <button
                  type="button"
                  data-story-control="true"
                  onClick={(e) => {
                    e.stopPropagation();
                    setPaused((p) => !p);
                  }}
                  aria-label={paused ? 'Retomar reprodução' : 'Pausar reprodução'}
                  className={`inline-flex h-9 w-9 items-center justify-center rounded-full bg-black/22 text-white hover:bg-black/38 transition-colors ${GLASS_CHIP_BTN}`}
                >
                  {paused ? <Play className="w-3.5 h-3.5 fill-current" /> : <Pause className="w-3.5 h-3.5" />}
                </button>
              )}
              <button
                type="button"
                data-story-control="true"
                onClick={(e) => {
                  e.stopPropagation();
                  onCloseRef.current();
                }}
                aria-label="Fechar retrospectiva"
                className={`inline-flex h-9 w-9 items-center justify-center rounded-full bg-black/22 text-white hover:bg-black/38 transition-colors ${GLASS_CHIP_BTN}`}
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>

        {/* Slide Content — my-auto inside flex-col prevents any top clipping */}
        <div
          ref={contentScrollRef}
          className="relative z-10 flex-1 overflow-y-auto px-5 py-2 flex flex-col cursor-pointer"
        >
          <div className="my-auto py-1">
            {loading ? (
              <div className="space-y-4 animate-pulse py-4">
                <div className="h-4 w-28 rounded bg-white/20" />
                <div className="h-14 w-3/5 rounded-xl bg-white/20" />
                <div className="grid grid-cols-2 gap-3">
                  <div className="h-20 rounded-2xl bg-white/15" />
                  <div className="h-20 rounded-2xl bg-white/15" />
                </div>
                <div className="h-28 w-full rounded-2xl bg-white/12" />
              </div>
            ) : error ? (
              <div className="text-center space-y-4 py-10" data-story-control="true">
                <p className="text-[14px] text-white">{error}</p>
                <button
                  type="button"
                  data-story-control="true"
                  onClick={() => void fetchRecap(month)}
                  className="inline-flex min-h-[42px] items-center gap-2 rounded-full bg-white px-5 py-2 text-[13px] font-bold text-zinc-950"
                >
                  Tentar novamente
                </button>
              </div>
            ) : recap ? (
              <AnimatePresence mode="wait" initial={false} custom={direction}>
                <motion.div
                  key={currentSlideId}
                  initial={prefersReducedMotion ? false : { opacity: 0, x: direction * 20 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={prefersReducedMotion ? undefined : { opacity: 0, x: direction * -20 }}
                  transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                >
                  {renderSlideBody(currentSlideId, recap)}
                </motion.div>
              </AnimatePresence>
            ) : null}
          </div>
        </div>

        {/* Liquid Glass bottom navigation bar */}
        <div
          className="relative z-30 flex items-center justify-between gap-2 px-4 py-3 border-t border-white/[0.18] bg-black/[0.20] backdrop-blur-md shrink-0"
          data-story-control="true"
        >
          <button
            type="button"
            data-story-control="true"
            disabled={safeSlideIdx === 0 || loading || !!error}
            onClick={(e) => {
              e.stopPropagation();
              goPrev();
            }}
            className="inline-flex min-h-[40px] items-center gap-1 rounded-full px-3 text-[13px] font-medium text-white/90 hover:bg-white/14 transition-colors disabled:opacity-30 disabled:pointer-events-none"
          >
            <ChevronLeft className="w-4 h-4" />
            <span>Anterior</span>
          </button>

          <span className="text-[12px] font-medium text-white/80 truncate">{palette.label}</span>

          <button
            type="button"
            data-story-control="true"
            disabled={loading || !!error}
            onClick={(e) => {
              e.stopPropagation();
              goNext();
            }}
            className="inline-flex min-h-[40px] items-center gap-1 rounded-full bg-white text-zinc-950 hover:bg-zinc-100 px-4 text-[13px] font-bold shadow-sm transition-colors disabled:opacity-30"
          >
            <span>{isLastSlide ? 'Concluir' : 'Próximo'}</span>
            {!isLastSlide && <ChevronRight className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {/* Desktop flanking Liquid Glass Next button */}
      <button
        type="button"
        onClick={goNext}
        disabled={loading || !!error}
        aria-label={isLastSlide ? 'Concluir retrospectiva' : 'Próximo slide'}
        className={`hidden sm:inline-flex ml-4 h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white/[0.10] text-white hover:bg-white/[0.20] transition-colors disabled:opacity-25 disabled:pointer-events-none ${GLASS_CHIP_BTN}`}
      >
        {isLastSlide ? <Check className="w-5 h-5" /> : <ChevronRight className="w-5 h-5" />}
      </button>
    </div>,
    document.body
  );
}

function RecapTopSoundBadge({ glassPanel }: { glassPanel: string }) {
  const { usage } = useNoiseStore();
  if (!usage.topSoundName || usage.topSoundMinutes <= 0) return null;
  return (
    <div className={`${glassPanel} mx-auto max-w-[310px] px-4 py-3 space-y-0.5`}>
      <div className="text-[11px] text-white/70">Meu som ideal (mais ouvido)</div>
      <div className="text-[15px] font-display font-bold text-white">
        {usage.topSoundName} · {usage.topSoundMinutes} min
      </div>
      <div className="text-[10.5px] text-white/65">
        Registro de preferência pessoal, sem medir desempenho.
      </div>
    </div>
  );
}

