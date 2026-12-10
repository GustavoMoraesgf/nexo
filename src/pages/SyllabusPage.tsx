import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowUpDown,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Compass,
  HelpCircle,
  Info,
  MessageSquare,
  PieChart as PieChartIcon,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  Star,
  Target,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { api } from '../lib/api';
import { useAppStore } from '../stores/useAppStore';
import { SegmentedPills, SpringModal } from '../components/MotionPrimitives';
import { LiquidSelect } from '../components/LiquidSelect';
import {
  BOARD_COMPARISONS,
  ENEM_DISCIPLINES,
  ENEM_GENERAL_TIPS,
  ENEM_TOPICS,
  FUVEST_DISCIPLINES_META,
  FUVEST_LITERARY_WORKS,
  FUVEST_SYLLABUS_NOTICE,
  FUVEST_TOPICS,
  UFG_COGNITIVE_AXES,
  UFG_DISCIPLINES_META,
  UFG_TOPICS,
  UNIRV_DISCIPLINES_META,
  UNIRV_TOPICS,
  type SyllabusTopicItem,
} from '../shared/syllabusData';
import type {
  EnemExamArea,
  ErrorNote,
  ExamArea,
  MasteryStatus,
  SyllabusMastery,
  SyllabusMasteryPayload,
  SyllabusProgressRecord,
  TopicMasteryResult,
} from '../shared/types';

const AUTO_STATUS_LABELS: Record<MasteryStatus, string> = {
  nao_visto: 'Não visto',
  iniciado: 'Iniciado',
  em_progresso: 'Em progresso',
  dominado: 'Dominado',
  esfriando: 'Esfriando',
};

type ReportMode = 'ENEM' | 'UNIRV' | 'UFG' | 'FUVEST' | 'COMPARE';
type ChecklistFilter = 'all' | 'unseen' | 'seen' | 'revisar' | 'em_andamento' | 'dominado';
type SortMode = 'incidence' | 'recommended';

const ENEM_AREA_FILTERS: Array<{ value: 'ALL' | EnemExamArea; label: string }> = [
  { value: 'ALL', label: 'Todas as Áreas' },
  { value: 'MT', label: 'Matemática' },
  { value: 'CN', label: 'Natureza' },
  { value: 'CH', label: 'Humanas' },
  { value: 'LC', label: 'Linguagens' },
];

const MASTERY_OPTIONS: Array<{ value: SyllabusMastery; label: string; shortLabel: string; color: string }> = [
  { value: 'nao_visto', label: 'Não visto', shortLabel: 'Não visto', color: 'var(--text-tertiary)' },
  { value: 'revisar', label: 'Preciso revisar', shortLabel: 'Revisar', color: '#D97706' },
  { value: 'em_andamento', label: 'Estudando', shortLabel: 'Estudando', color: '#0284C7' },
  { value: 'dominado', label: 'Muito bem', shortLabel: 'Muito bem', color: '#16A34A' },
];

const SLICE_PALETTE = [
  '#1E3A8A',
  '#0284C7',
  '#10B981',
  '#F59E0B',
  '#8B5CF6',
  '#EF4444',
  '#EC4899',
  '#14B8A6',
  '#6366F1',
  '#84CC16',
  '#F97316',
  '#64748B',
];

function isTopicStarred(topic: SyllabusTopicItem, rec?: SyllabusProgressRecord): boolean {
  if (!rec || rec.starred === null || rec.starred === undefined) return topic.defaultStarred;
  return rec.starred === 1;
}

function getTopicMastery(rec?: SyllabusProgressRecord): SyllabusMastery {
  return rec?.mastery ?? 'nao_visto';
}

function isTopicSeen(rec?: SyllabusProgressRecord): boolean {
  if (!rec) return false;
  return rec.seen === 1 || rec.mastery === 'em_andamento' || rec.mastery === 'dominado' || rec.mastery === 'revisar';
}

function ChartTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: Array<{ name?: string; value?: number; payload?: { title?: string; note?: string; label?: string } }>;
}) {
  if (!active || !payload || payload.length === 0) return null;
  const item = payload[0];
  const title = item.payload?.title || item.name || '';
  const note = item.payload?.note || item.payload?.label;
  return (
    <div className="rounded-xl bg-[var(--surface-1)] border border-[var(--border-hairline)] px-3 py-2 shadow-lg max-w-xs text-xs">
      <div className="font-semibold text-[var(--text-primary)]">{title}</div>
      {typeof item.value === 'number' && (
        <div className="font-mono-tabular font-bold text-[var(--accent)] mt-0.5">{item.value.toFixed(1).replace('.0', '')}%</div>
      )}
      {note && <div className="text-[11px] text-[var(--text-secondary)] mt-1 leading-snug">{note}</div>}
    </div>
  );
}

export function SyllabusPage() {
  const { pushToast, bumpData, dataVersion, playSound, navigate } = useAppStore();

  const [progressMap, setProgressMap] = useState<Record<string, SyllabusProgressRecord>>({});
  const [masteryPayload, setMasteryPayload] = useState<SyllabusMasteryPayload | null>(null);
  const [whyOpenKey, setWhyOpenKey] = useState<string | null>(null);
  const [coolingWhyKey, setCoolingWhyKey] = useState<string | null>(null);
  const [errorsList, setErrorsList] = useState<ErrorNote[]>([]);
  const [loading, setLoading] = useState(true);

  const [reportMode, setReportMode] = useState<ReportMode>('ENEM');
  const [enemAreaFilter, setEnemAreaFilter] = useState<'ALL' | EnemExamArea>('ALL');
  const [selectedEnemDiscId, setSelectedEnemDiscId] = useState<string>(ENEM_DISCIPLINES[0].id);
  const [selectedMacroTitle, setSelectedMacroTitle] = useState<string | null>(null);
  const [showEnemTips, setShowEnemTips] = useState(false);

  const [selectedUniRvDiscId, setSelectedUniRvDiscId] = useState<string>(UNIRV_DISCIPLINES_META[0].id);
  const [unirvChartTab, setUnirvChartTab] = useState<'pie' | 'progress'>('pie');
  const [selectedUniRvKey, setSelectedUniRvKey] = useState<string | null>(null);

  const [selectedUfgDiscId, setSelectedUfgDiscId] = useState<string>(UFG_DISCIPLINES_META[0].id);
  const [selectedUfgMacroTitle, setSelectedUfgMacroTitle] = useState<string | null>(null);
  const [showUfgAxes, setShowUfgAxes] = useState(false);
  const [expandedUfgCompCode, setExpandedUfgCompCode] = useState<string | null>(null);

  const [selectedFuvestDiscId, setSelectedFuvestDiscId] = useState<string>(FUVEST_DISCIPLINES_META[0].id);
  const [selectedFuvestMacroTitle, setSelectedFuvestMacroTitle] = useState<string | null>(null);

  // Checklist controls
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<ChecklistFilter>('all');
  const [onlyStarred, setOnlyStarred] = useState(false);
  const [sortMode, setSortMode] = useState<SortMode>('incidence');

  // Expanded notes & drafts
  const [expandedNotesKey, setExpandedNotesKey] = useState<string | null>(null);
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});
  const [savingKey, setSavingKey] = useState<string | null>(null);

  // Quick log error modal from topic
  const [errorModalTopic, setErrorModalTopic] = useState<SyllabusTopicItem | null>(null);
  const [errOrigin, setErrOrigin] = useState('Lista / Simulado');
  const [errReason, setErrReason] = useState<ErrorNote['reason']>('lacuna');
  const [errActionPlan, setErrActionPlan] = useState('');
  const [errNote, setErrNote] = useState('');

  useEffect(() => {
    let mounted = true;
    Promise.all([
      api.get<SyllabusProgressRecord[]>('/syllabus/progress'),
      api.get<ErrorNote[]>('/errors'),
      api.get<SyllabusMasteryPayload>('/syllabus/mastery').catch(() => null),
    ])
      .then(([prog, errs, mastery]) => {
        if (!mounted) return;
        const map: Record<string, SyllabusProgressRecord> = {};
        const drafts: Record<string, string> = {};
        for (const p of prog) {
          map[p.topic_key] = p;
          if (p.notes) drafts[p.topic_key] = p.notes;
        }
        setProgressMap(map);
        setNoteDrafts((prev) => ({ ...drafts, ...prev }));
        setErrorsList(errs);
        setMasteryPayload(mastery);
        setLoading(false);
      })
      .catch(() => {
        if (mounted) setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, [dataVersion]);

  const masteryByTopicKey = useMemo(() => {
    const map = new Map<string, TopicMasteryResult>();
    if (masteryPayload?.topics) {
      for (const item of masteryPayload.topics) {
        map.set(item.topicKey, item);
      }
    }
    return map;
  }, [masteryPayload]);

  const visibleCoolingTopics = useMemo(() => {
    const list = masteryPayload?.coolingTopics ?? [];
    if (reportMode === 'COMPARE') return list.slice(0, 6);
    const byBoard = list.filter((c) => c.board === reportMode);
    return (byBoard.length > 0 ? byBoard : list).slice(0, 6);
  }, [masteryPayload, reportMode]);

  const filteredEnemDisciplines = useMemo(() => {
    if (enemAreaFilter === 'ALL') return ENEM_DISCIPLINES;
    return ENEM_DISCIPLINES.filter((d) => d.area === enemAreaFilter);
  }, [enemAreaFilter]);

  useEffect(() => {
    if (!filteredEnemDisciplines.some((d) => d.id === selectedEnemDiscId)) {
      setSelectedEnemDiscId(filteredEnemDisciplines[0]?.id ?? ENEM_DISCIPLINES[0].id);
      setSelectedMacroTitle(null);
    }
  }, [filteredEnemDisciplines, selectedEnemDiscId]);

  const activeEnemDisc = useMemo(
    () => ENEM_DISCIPLINES.find((d) => d.id === selectedEnemDiscId) ?? ENEM_DISCIPLINES[0],
    [selectedEnemDiscId]
  );

  const activeUniRvDisc = useMemo(
    () => UNIRV_DISCIPLINES_META.find((d) => d.id === selectedUniRvDiscId) ?? UNIRV_DISCIPLINES_META[0],
    [selectedUniRvDiscId]
  );

  const activeUfgDisc = useMemo(
    () => UFG_DISCIPLINES_META.find((d) => d.id === selectedUfgDiscId) ?? UFG_DISCIPLINES_META[0],
    [selectedUfgDiscId]
  );

  const activeFuvestDisc = useMemo(
    () => FUVEST_DISCIPLINES_META.find((d) => d.id === selectedFuvestDiscId) ?? FUVEST_DISCIPLINES_META[0],
    [selectedFuvestDiscId]
  );

  // Error counts per syllabus_key or fuzzy topic match
  const errorsByTopicKey = useMemo(() => {
    const map = new Map<string, number>();
    for (const err of errorsList) {
      if (err.resolved === 1) continue;
      if (err.syllabus_key) {
        map.set(err.syllabus_key, (map.get(err.syllabus_key) ?? 0) + 1);
      }
    }
    return map;
  }, [errorsList]);

  // Overall KPIs for active board
  const activeBoardTopics = useMemo(
    () =>
      reportMode === 'UNIRV'
        ? UNIRV_TOPICS
        : reportMode === 'UFG'
          ? UFG_TOPICS
          : reportMode === 'FUVEST'
            ? FUVEST_TOPICS
            : ENEM_TOPICS,
    [reportMode]
  );

  const boardStats = useMemo(() => {
    let seen = 0;
    let mastered = 0;
    let review = 0;
    let starred = 0;
    for (const t of activeBoardTopics) {
      const rec = progressMap[t.key];
      if (isTopicSeen(rec)) seen += 1;
      const m = getTopicMastery(rec);
      if (m === 'dominado') mastered += 1;
      if (m === 'revisar') review += 1;
      if (isTopicStarred(t, rec)) starred += 1;
    }
    const total = activeBoardTopics.length;
    const pct = total > 0 ? Math.round((seen / total) * 100) : 0;
    return { total, seen, mastered, review, starred, pct };
  }, [activeBoardTopics, progressMap]);

  // ENEM charts data
  const enemMacroPieData = useMemo(
    () =>
      activeEnemDisc.macros.map((m) => ({
        id: m.id,
        name: m.title,
        title: m.title,
        value: m.percent,
        note: m.note,
        color: m.color,
      })),
    [activeEnemDisc]
  );

  const activeEnemDisciplineTopics = useMemo(
    () => ENEM_TOPICS.filter((t) => t.disciplineId === activeEnemDisc.id),
    [activeEnemDisc]
  );

  const activeMacroSliceTitle = useMemo(() => {
    if (selectedMacroTitle && activeEnemDisc.macros.some((m) => m.title === selectedMacroTitle)) {
      return selectedMacroTitle;
    }
    return activeEnemDisc.macros[0]?.title ?? null;
  }, [selectedMacroTitle, activeEnemDisc]);

  const enemMicroChartData = useMemo(() => {
    const items = activeEnemDisciplineTopics.filter((t) => !activeMacroSliceTitle || t.macroTopic === activeMacroSliceTitle);
    return items
      .filter((t) => t.percent !== null)
      .map((t, idx) => ({
        key: t.key,
        name: t.title.length > 26 ? `${t.title.slice(0, 26)}…` : t.title,
        title: t.title,
        value: t.percent ?? 0,
        note: t.incidenceLabel,
        color: SLICE_PALETTE[idx % SLICE_PALETTE.length],
      }));
  }, [activeEnemDisciplineTopics, activeMacroSliceTitle]);

  const enemAreaCoverageBars = useMemo(() => {
    return filteredEnemDisciplines.map((d) => {
      const topics = ENEM_TOPICS.filter((t) => t.disciplineId === d.id);
      const seenCount = topics.filter((t) => isTopicSeen(progressMap[t.key])).length;
      const masteredCount = topics.filter((t) => getTopicMastery(progressMap[t.key]) === 'dominado').length;
      return {
        name: d.name,
        Visto: topics.length ? Math.round((seenCount / topics.length) * 100) : 0,
        Dominado: topics.length ? Math.round((masteredCount / topics.length) * 100) : 0,
      };
    });
  }, [filteredEnemDisciplines, progressMap]);

  // UniRV charts data
  const activeUniRvTopics = useMemo(
    () => UNIRV_TOPICS.filter((t) => t.disciplineId === activeUniRvDisc.id),
    [activeUniRvDisc]
  );

  const unirvPieData = useMemo(() => {
    return activeUniRvTopics
      .filter((t) => t.percent !== null)
      .map((t, idx) => ({
        key: t.key,
        name: t.title.length > 32 ? `${t.title.slice(0, 32)}…` : t.title,
        title: t.title,
        value: t.percent ?? 0,
        note: `Ordem #${t.recommendedOrder} · ${t.incidenceLabel}`,
        color: SLICE_PALETTE[idx % SLICE_PALETTE.length],
      }));
  }, [activeUniRvTopics]);

  const unirvComparisonBars = useMemo(() => {
    return [...activeUniRvTopics]
      .sort((a, b) => (b.percent ?? 0) - (a.percent ?? 0))
      .slice(0, 8)
      .map((t) => {
        const rec = progressMap[t.key];
        const m = getTopicMastery(rec);
        const masteryScore = m === 'dominado' ? 100 : m === 'em_andamento' ? 60 : m === 'revisar' ? 35 : isTopicSeen(rec) ? 45 : 0;
        return {
          name: t.title.split('(')[0].split('—')[0].trim().slice(0, 22),
          Incidencia: t.percent ?? 0,
          Dominio: masteryScore,
        };
      });
  }, [activeUniRvTopics, progressMap]);

  // UFG charts data
  const activeUfgDisciplineTopics = useMemo(
    () => UFG_TOPICS.filter((t) => t.disciplineId === activeUfgDisc.id),
    [activeUfgDisc]
  );

  const ufgMacroPieData = useMemo(
    () =>
      activeUfgDisc.macros.map((m) => ({
        id: m.id,
        name: m.title,
        title: m.title,
        value: m.percent,
        note: m.note,
        color: m.color,
      })),
    [activeUfgDisc]
  );

  const ufgAreaCoverageBars = useMemo(() => {
    return UFG_DISCIPLINES_META.map((d) => {
      const topics = UFG_TOPICS.filter((t) => t.disciplineId === d.id);
      const seenCount = topics.filter((t) => isTopicSeen(progressMap[t.key])).length;
      const masteredCount = topics.filter((t) => getTopicMastery(progressMap[t.key]) === 'dominado').length;
      return {
        name: d.name === 'Linguagens & Redação' ? 'Linguagens' : d.name === 'Ciências Humanas' ? 'Humanas' : d.name,
        Visto: topics.length ? Math.round((seenCount / topics.length) * 100) : 0,
        Dominado: topics.length ? Math.round((masteredCount / topics.length) * 100) : 0,
      };
    });
  }, [progressMap]);

  const activeFuvestDisciplineTopics = useMemo(
    () => FUVEST_TOPICS.filter((t) => t.disciplineId === activeFuvestDisc.id),
    [activeFuvestDisc]
  );

  // Checklist list for current mode & discipline
  const checklistTopics = useMemo(() => {
    const base =
      reportMode === 'UNIRV'
        ? activeUniRvTopics
        : reportMode === 'UFG'
          ? activeUfgDisciplineTopics
          : reportMode === 'FUVEST'
            ? activeFuvestDisciplineTopics
            : activeEnemDisciplineTopics;
    const q = search.trim().toLowerCase();

    const filtered = base.filter((t) => {
      if (reportMode === 'ENEM' && selectedMacroTitle && t.macroTopic !== selectedMacroTitle) return false;
      if (reportMode === 'UNIRV' && selectedUniRvKey && t.key !== selectedUniRvKey) return false;
      if (reportMode === 'UFG' && selectedUfgMacroTitle && t.macroTopic !== selectedUfgMacroTitle) return false;
      if (reportMode === 'FUVEST' && selectedFuvestMacroTitle && t.macroTopic !== selectedFuvestMacroTitle) return false;

      const rec = progressMap[t.key];
      const seen = isTopicSeen(rec);
      const mastery = getTopicMastery(rec);
      const starred = isTopicStarred(t, rec);

      if (onlyStarred && !starred) return false;
      if (statusFilter === 'unseen' && seen) return false;
      if (statusFilter === 'seen' && !seen) return false;
      if (statusFilter === 'revisar' && mastery !== 'revisar') return false;
      if (statusFilter === 'em_andamento' && mastery !== 'em_andamento') return false;
      if (statusFilter === 'dominado' && mastery !== 'dominado') return false;

      if (q) {
        const hay = `${t.title} ${t.macroTopic} ${t.description} ${rec?.notes ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return [...filtered].sort((a, b) => {
      if (sortMode === 'recommended' || reportMode === 'FUVEST') return a.recommendedOrder - b.recommendedOrder;
      const pa = a.percent ?? -1;
      const pb = b.percent ?? -1;
      if (pb !== pa) return pb - pa;
      return a.recommendedOrder - b.recommendedOrder;
    });
  }, [
    reportMode,
    activeUniRvTopics,
    activeUfgDisciplineTopics,
    activeFuvestDisciplineTopics,
    activeEnemDisciplineTopics,
    selectedMacroTitle,
    selectedUniRvKey,
    selectedUfgMacroTitle,
    selectedFuvestMacroTitle,
    progressMap,
    onlyStarred,
    statusFilter,
    search,
    sortMode,
  ]);

  const updateTopicProgress = async (
    topic: SyllabusTopicItem,
    patch: { seen?: boolean; mastery?: SyllabusMastery; starred?: boolean | null; notes?: string | null },
    toastMsg?: string
  ) => {
    setSavingKey(topic.key);
    try {
      const updated = await api.put<SyllabusProgressRecord>('/syllabus/progress', {
        topic_key: topic.key,
        exam_board: topic.board,
        ...patch,
      });
      setProgressMap((prev) => ({ ...prev, [topic.key]: updated }));
      if (toastMsg) pushToast({ message: toastMsg, tone: 'success' });
      bumpData();
    } catch {
      pushToast({ message: 'Não foi possível salvar a alteração do conteúdo.', tone: 'error' });
    } finally {
      setSavingKey(null);
    }
  };

  const handleToggleSeen = (topic: SyllabusTopicItem) => {
    const rec = progressMap[topic.key];
    const nextSeen = !isTopicSeen(rec);
    const nextMastery: SyllabusMastery = nextSeen
      ? (rec?.mastery && rec.mastery !== 'nao_visto' ? rec.mastery : 'em_andamento')
      : 'nao_visto';
    playSound(nextSeen ? 'task_done' : 'save_item');
    updateTopicProgress(topic, { seen: nextSeen, mastery: nextMastery });
  };

  const handleSetMastery = (topic: SyllabusTopicItem, mastery: SyllabusMastery) => {
    playSound(mastery === 'dominado' ? 'task_done' : 'save_item');
    updateTopicProgress(topic, { mastery, seen: mastery !== 'nao_visto' });
  };

  const handleToggleStar = (topic: SyllabusTopicItem) => {
    const rec = progressMap[topic.key];
    const current = isTopicStarred(topic, rec);
    playSound('save_item');
    updateTopicProgress(topic, { starred: !current });
  };

  const handleSaveNotes = (topic: SyllabusTopicItem) => {
    const text = noteDrafts[topic.key] ?? '';
    playSound('save_item');
    updateTopicProgress(topic, { notes: text }, 'Anotação salva no conteúdo!');
  };

  const handleLogErrorFromTopic = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!errorModalTopic) return;
    const areaForError: ExamArea =
      errorModalTopic.area === 'RED'
        ? errorModalTopic.board === 'FUVEST'
          ? 'FUVEST_D1_POR'
          : 'UNIRV_POR'
        : (errorModalTopic.area as ExamArea);
    try {
      await api.post('/errors', {
        origin: errOrigin.trim() || `${errorModalTopic.board} · Lista`,
        board: errorModalTopic.board,
        area: areaForError,
        topic: errorModalTopic.title,
        syllabus_key: errorModalTopic.key,
        reason: errReason,
        action_plan: errActionPlan.trim() || null,
        question_note: errNote.trim() || null,
      });
      playSound('save_item');
      pushToast({ message: 'Erro registrado na Central de Erros!', tone: 'success' });
      setErrorModalTopic(null);
      setErrActionPlan('');
      setErrNote('');
      bumpData();
    } catch {
      pushToast({ message: 'Falha ao registrar erro.', tone: 'error' });
    }
  };

  return (
    <div className="space-y-6">
      {/* Header & Board Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-display font-bold tracking-tight">Raio-X & Conteúdos (ENEM · UniRV · UFG · FUVEST)</h1>
          <p className="text-xs text-[var(--text-secondary)] mt-0.5">
            Incidência histórica, matrizes e programas oficiais por disciplina, checklist do que você já viu, nível de domínio, prioridades com estrela e anotações.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="p-1 rounded-full bg-[var(--surface-1)] border border-[var(--border-hairline)] text-xs">
            <SegmentedPills
              groupId="syllabus-report-mode"
              value={reportMode}
              onChange={(m) => {
                setReportMode(m);
                setSelectedMacroTitle(null);
                setSelectedUniRvKey(null);
                setSelectedUfgMacroTitle(null);
                setSelectedFuvestMacroTitle(null);
              }}
              buttonClassName="px-3.5 py-1.5"
              options={[
                { value: 'ENEM' as ReportMode, label: "ENEM's Anatomy" },
                { value: 'UNIRV' as ReportMode, label: 'Medicina UniRV' },
                { value: 'UFG' as ReportMode, label: 'Vestibular UFG' },
                { value: 'FUVEST' as ReportMode, label: 'FUVEST 2027' },
                { value: 'COMPARE' as ReportMode, label: 'Comparativo' },
              ]}
            />
          </div>

          <button
            type="button"
            onClick={() => navigate('/erros')}
            className="px-3.5 py-2 rounded-full bg-[var(--surface-1)] border border-[var(--border-hairline)] hover:bg-[var(--surface-2)] text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
          >
            <AlertCircle className="w-3.5 h-3.5 text-[var(--accent)]" />
            Central de Erros
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      {reportMode !== 'COMPARE' && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="rounded-[20px] liquid-glass p-4">
            <div className="text-[11px] text-[var(--text-secondary)]">Conteúdos já vistos ({reportMode})</div>
            <div className="flex items-baseline gap-2 mt-1 font-mono-tabular">
              <span className="text-2xl font-bold">{boardStats.pct}%</span>
              <span className="text-xs text-[var(--text-tertiary)]">
                {boardStats.seen}/{boardStats.total} tópicos
              </span>
            </div>
            <div className="mt-2 h-1.5 rounded-full bg-[var(--surface-3)] overflow-hidden">
              <div className="h-full rounded-full bg-[var(--accent)] transition-all" style={{ width: `${boardStats.pct}%` }} />
            </div>
          </div>

          <div className="rounded-[20px] liquid-glass p-4">
            <div className="text-[11px] text-[var(--text-secondary)]">Dominados ("Muito bem")</div>
            <div className="flex items-baseline gap-2 mt-1 font-mono-tabular">
              <span className="text-2xl font-bold text-[#16A34A]">{boardStats.mastered}</span>
              <span className="text-xs text-[var(--text-tertiary)]">prontos para prova</span>
            </div>
          </div>

          <div className="rounded-[20px] liquid-glass p-4">
            <div className="text-[11px] text-[var(--text-secondary)]">Marcados para revisar</div>
            <div className="flex items-baseline gap-2 mt-1 font-mono-tabular">
              <span className="text-2xl font-bold text-[#D97706]">{boardStats.review}</span>
              <span className="text-xs text-[var(--text-tertiary)]">atenção prioritária</span>
            </div>
          </div>

          <div className="rounded-[20px] liquid-glass p-4">
            <div className="text-[11px] text-[var(--text-secondary)]">Essenciais com estrela</div>
            <div className="flex items-baseline gap-2 mt-1 font-mono-tabular">
              <span className="text-2xl font-bold text-[#F59E0B]">{boardStats.starred}</span>
              <span className="text-xs text-[var(--text-tertiary)]">
                {reportMode === 'FUVEST' ? 'prioridade no programa' : 'alta incidência na prova'}
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Conteúdos esfriando (decaimento de retenção) */}
      {visibleCoolingTopics.length > 0 && (
        <div className="rounded-[22px] liquid-glass p-4 sm:p-5 space-y-3 border border-[#D97706]/30">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-display font-bold text-[var(--text-primary)]">
                Conteúdos esfriando ({visibleCoolingTopics.length})
              </h2>
              <p className="text-[11px] text-[var(--text-secondary)]">
                Assuntos com boa base anterior que perderam retenção pelo tempo sem prática recente.
              </p>
            </div>
            <span className="text-[11px] font-mono-tabular text-[var(--text-tertiary)]">
              Modo: {masteryPayload?.masteryMode === 'manual' ? 'Manual' : 'Automático'}
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {visibleCoolingTopics.map((item) => {
              const whyOpen = coolingWhyKey === item.topicKey;
              return (
                <div
                  key={item.topicKey}
                  className="rounded-xl bg-[var(--surface-2)]/70 border border-[var(--border-hairline)] p-3 space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => navigate(`/conteudos/${encodeURIComponent(item.topicKey)}`)}
                      className="text-left text-xs font-semibold text-[var(--text-primary)] hover:text-[var(--accent)] hover:underline leading-snug"
                    >
                      {item.title}
                    </button>
                    <span className="text-xs font-mono-tabular font-bold text-[#D97706] shrink-0">
                      {Math.round(item.retrievability * 100)}%
                    </span>
                  </div>

                  <div className="text-[11px] text-[var(--text-tertiary)] font-mono-tabular">
                    {item.board} · {item.discipline}
                    {item.daysSinceLastPractice !== null ? ` · há ${item.daysSinceLastPractice}d` : ''} · domínio {item.score}%
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-0.5 text-[11px]">
                    <button
                      type="button"
                      onClick={() =>
                        window.dispatchEvent(
                          new CustomEvent('nexo:open-practice-log', {
                            detail: { syllabusKey: item.topicKey },
                          })
                        )
                      }
                      className="px-2.5 py-1 rounded-lg bg-[var(--accent)] text-[var(--accent-fg)] font-semibold"
                    >
                      Praticar
                    </button>
                    <button
                      type="button"
                      onClick={() => navigate(`/conteudos/${encodeURIComponent(item.topicKey)}`)}
                      className="px-2.5 py-1 rounded-lg bg-[var(--surface-1)] border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    >
                      Abrir
                    </button>
                    <button
                      type="button"
                      onClick={() => setCoolingWhyKey((prev) => (prev === item.topicKey ? null : item.topicKey))}
                      className="ml-auto text-[var(--accent)] font-medium inline-flex items-center gap-1 hover:underline"
                    >
                      <HelpCircle className="w-3 h-3" /> Por quê?
                    </button>
                  </div>

                  {whyOpen && (
                    <ul className="pt-1.5 border-t border-[var(--border-hairline)] text-[11px] text-[var(--text-secondary)] space-y-1">
                      {item.reasons.map((r, i) => (
                        <li key={i}>• {r}</li>
                      ))}
                    </ul>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ============================================================ */}
      {/* MODE 1: ENEM'S ANATOMY                                       */}
      {/* ============================================================ */}
      {reportMode === 'ENEM' && (
        <>
          {/* Area Filter + Discipline Tabs */}
          <div className="rounded-[22px] liquid-glass p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-1.5">
                {ENEM_AREA_FILTERS.map((af) => (
                  <button
                    key={af.value}
                    type="button"
                    onClick={() => setEnemAreaFilter(af.value)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      enemAreaFilter === af.value
                        ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                        : 'bg-[var(--surface-2)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {af.label}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={() => setShowEnemTips((v) => !v)}
                className="px-3 py-1.5 rounded-lg bg-[var(--surface-2)] hover:bg-[var(--surface-3)] text-xs font-medium text-[var(--text-secondary)] flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <Compass className="w-3.5 h-3.5 text-[var(--accent)]" />
                Orientações Gerais ENEM
                {showEnemTips ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              </button>
            </div>

            {showEnemTips && (
              <div className="rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] p-4 grid grid-cols-1 md:grid-cols-2 gap-2.5">
                {ENEM_GENERAL_TIPS.map((tip, idx) => (
                  <div key={idx} className="text-xs text-[var(--text-secondary)] leading-relaxed flex gap-2">
                    <span className="font-mono-tabular font-bold text-[var(--accent)] shrink-0">0{idx + 1}.</span>
                    <span>{tip}</span>
                  </div>
                ))}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-[var(--border-hairline)]">
              {filteredEnemDisciplines.map((d) => {
                const active = d.id === activeEnemDisc.id;
                const topics = ENEM_TOPICS.filter((t) => t.disciplineId === d.id);
                const seenCount = topics.filter((t) => isTopicSeen(progressMap[t.key])).length;
                return (
                  <button
                    key={d.id}
                    type="button"
                    onClick={() => {
                      setSelectedEnemDiscId(d.id);
                      setSelectedMacroTitle(null);
                    }}
                    className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all flex items-center gap-2 whitespace-nowrap shrink-0 border ${
                      active
                        ? 'bg-[var(--surface-1)] text-[var(--text-primary)] border-[var(--accent)] shadow-sm'
                        : 'bg-transparent text-[var(--text-secondary)] border-transparent hover:bg-[var(--surface-2)]'
                    }`}
                  >
                    <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: d.color }} />
                    <span>{d.name}</span>
                    <span className="text-[11px] font-mono-tabular text-[var(--text-tertiary)]">
                      {seenCount}/{topics.length}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Interactive Sector Charts Grid */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
            {/* Left: Macroassuntos Pie Chart */}
            <div className="lg:col-span-6 rounded-[22px] liquid-glass p-5 flex flex-col justify-between space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="text-xs text-[var(--text-tertiary)]">
                    {activeEnemDisc.area} · {activeEnemDisc.professors}
                  </div>
                  <h2 className="text-lg font-display font-bold mt-0.5">
                    {activeEnemDisc.name} — Macroassuntos
                  </h2>
                  <p className="text-xs text-[var(--text-secondary)] mt-1 leading-relaxed">
                    {activeEnemDisc.summary}
                  </p>
                </div>
                {selectedMacroTitle && (
                  <button
                    type="button"
                    onClick={() => setSelectedMacroTitle(null)}
                    className="px-2.5 py-1 rounded-lg bg-[var(--surface-2)] text-[11px] font-medium text-[var(--accent)] hover:bg-[var(--surface-3)] flex items-center gap-1 shrink-0 whitespace-nowrap"
                  >
                    <RotateCcw className="w-3 h-3" /> Ver todos
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-center">
                <div className="sm:col-span-6 h-60">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={enemMacroPieData}
                        dataKey="value"
                        nameKey="name"
                        cx="50%"
                        cy="50%"
                        innerRadius={52}
                        outerRadius={88}
                        paddingAngle={2}
                        isAnimationActive={false}
                        onClick={(entry) => {
                          const item = entry as unknown as { title?: string; name?: string; payload?: { title?: string; name?: string } };
                          const clicked = String(item?.title ?? item?.payload?.title ?? item?.name ?? item?.payload?.name ?? '');
                          if (clicked) {
                            setSelectedMacroTitle((prev) => (prev === clicked ? null : clicked));
                          }
                        }}
                        className="cursor-pointer outline-none"
                      >
                        {enemMacroPieData.map((entry) => {
                          const isSelected = selectedMacroTitle === entry.title;
                          const dimmed = Boolean(selectedMacroTitle && !isSelected);
                          return (
                            <Cell
                              key={entry.id}
                              fill={entry.color}
                              fillOpacity={dimmed ? 0.35 : 0.95}
                              stroke={isSelected ? 'var(--text-primary)' : 'var(--surface-1)'}
                              strokeWidth={isSelected ? 2 : 1}
                            />
                          );
                        })}
                      </Pie>
                      <Tooltip content={<ChartTooltip />} />
                    </PieChart>
                  </ResponsiveContainer>
                </div>

                <div className="sm:col-span-6 space-y-1.5">
                  <div className="text-[11px] text-[var(--text-tertiary)] mb-1">
                    Clique em um setor para detalhar e filtrar a lista
                  </div>
                  {enemMacroPieData.map((m) => {
                    const isActive = selectedMacroTitle === m.title;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setSelectedMacroTitle((prev) => (prev === m.title ? null : m.title))}
                        className={`w-full text-left px-2.5 py-2 rounded-xl border transition-colors flex items-center justify-between gap-2 ${
                          isActive
                            ? 'bg-[var(--accent-soft)] border-[var(--accent)]/40'
                            : 'bg-[var(--surface-2)]/60 border-transparent hover:bg-[var(--surface-2)]'
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: m.color }} />
                          <span className="text-xs font-medium truncate">{m.title}</span>
                        </div>
                        <span className="text-xs font-mono-tabular font-bold shrink-0">
                          {m.value.toFixed(1).replace('.0', '')}%
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Right: Microassuntos Breakdown + Area Mastery Bar Chart */}
            <div className="lg:col-span-6 rounded-[22px] liquid-glass p-5 flex flex-col justify-between space-y-4">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-xs text-[var(--text-tertiary)]">
                      {selectedMacroTitle ? 'Filtro ativo no gráfico' : 'Detalhamento do macroassunto principal'}
                    </div>
                    <h3 className="text-base font-display font-bold mt-0.5">
                      {activeMacroSliceTitle || activeEnemDisc.name} — Microassuntos
                    </h3>
                  </div>
                  <PieChartIcon className="w-4 h-4 text-[var(--text-tertiary)] shrink-0" />
                </div>
              </div>

              {enemMicroChartData.length > 0 ? (
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-center">
                  <div className="sm:col-span-6 h-52">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={enemMicroChartData}
                          dataKey="value"
                          nameKey="name"
                          cx="50%"
                          cy="50%"
                          innerRadius={42}
                          outerRadius={76}
                          paddingAngle={2}
                          isAnimationActive={false}
                        >
                          {enemMicroChartData.map((entry) => (
                            <Cell key={entry.key} fill={entry.color} stroke="var(--surface-1)" strokeWidth={1} />
                          ))}
                        </Pie>
                        <Tooltip content={<ChartTooltip />} />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>
                  <div className="sm:col-span-6 space-y-1.5 max-h-52 overflow-y-auto pr-1">
                    {enemMicroChartData.map((sub) => (
                      <div key={sub.key} className="flex items-center justify-between gap-2 text-xs py-1 border-b border-[var(--border-hairline)] last:border-0">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: sub.color }} />
                          <span className="truncate text-[var(--text-secondary)]" title={sub.title}>
                            {sub.title}
                          </span>
                        </div>
                        <span className="font-mono-tabular font-semibold shrink-0">
                          {sub.value.toFixed(1).replace('.0', '')}%
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="h-44 flex items-center justify-center text-xs text-[var(--text-tertiary)]">
                  Selecione um macroassunto ao lado para visualizar os microassuntos.
                </div>
              )}

              <div className="pt-3 border-t border-[var(--border-hairline)]">
                <div className="text-[11px] font-semibold text-[var(--text-secondary)] mb-2">
                  Seu avanço por disciplina ({enemAreaFilter === 'ALL' ? 'ENEM completo' : enemAreaFilter})
                </div>
                <div className="h-32">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={enemAreaCoverageBars} margin={{ top: 4, right: 8, left: -24, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="var(--border-hairline)" vertical={false} />
                      <XAxis dataKey="name" tick={{ fill: 'var(--text-tertiary)', fontSize: 10 }} axisLine={false} tickLine={false} />
                      <YAxis domain={[0, 100]} tick={{ fill: 'var(--text-tertiary)', fontSize: 10 }} axisLine={false} tickLine={false} />
                      <Tooltip />
                      <Bar dataKey="Visto" fill="#0284C7" radius={[4, 4, 0, 0]} isAnimationActive={false} />
                      <Bar dataKey="Dominado" fill="#16A34A" radius={[4, 4, 0, 0]} isAnimationActive={false} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </div>
          </div>
        </>
      )}

      {/* ============================================================ */}
      {/* MODE 2: MEDICINA UNIRV (2024–2025)                           */}
      {/* ============================================================ */}
      {reportMode === 'UNIRV' && (
        <>
          <div className="rounded-[22px] liquid-glass p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs text-[var(--text-secondary)]">
                Relatório Vestibular Medicina UniRV (2024–2025 · 4 edições analisadas)
              </div>
              {activeUniRvDisc.chartMode === 'incidence' && (
                <div className="flex items-center gap-1 p-1 rounded-lg bg-[var(--surface-2)] text-xs">
                  <button
                    type="button"
                    onClick={() => setUnirvChartTab('pie')}
                    className={`px-3 py-1 rounded-md font-medium transition-colors whitespace-nowrap ${
                      unirvChartTab === 'pie'
                        ? 'bg-[var(--surface-1)] text-[var(--text-primary)] shadow-sm'
                        : 'text-[var(--text-secondary)]'
                    }`}
                  >
                    Gráfico de Setores (%)
                  </button>
                  <button
                    type="button"
                    onClick={() => setUnirvChartTab('progress')}
                    className={`px-3 py-1 rounded-md font-medium transition-colors whitespace-nowrap ${
                      unirvChartTab === 'progress'
                        ? 'bg-[var(--surface-1)] text-[var(--text-primary)] shadow-sm'
                        : 'text-[var(--text-secondary)]'
                    }`}
                  >
                    Incidência × Seu Domínio
                  </button>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-[var(--border-hairline)]">
              {UNIRV_DISCIPLINES_META.map((d) => {
                const active = d.id === activeUniRvDisc.id;
                const topics = UNIRV_TOPICS.filter((t) => t.disciplineId === d.id);
                const seenCount = topics.filter((t) => isTopicSeen(progressMap[t.key])).length;
                return (
                  <button
                    key={d.id}
                    type="button"
                    onClick={() => {
                      setSelectedUniRvDiscId(d.id);
                      setSelectedUniRvKey(null);
                    }}
                    className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all flex items-center gap-2 whitespace-nowrap shrink-0 border ${
                      active
                        ? 'bg-[var(--surface-1)] text-[var(--text-primary)] border-[var(--accent)] shadow-sm'
                        : 'bg-transparent text-[var(--text-secondary)] border-transparent hover:bg-[var(--surface-2)]'
                    }`}
                  >
                    <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: d.color }} />
                    <span>{d.name}</span>
                    <span className="text-[11px] font-mono-tabular text-[var(--text-tertiary)]">
                      {seenCount}/{topics.length}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {activeUniRvDisc.chartMode === 'incidence' ? (
            <div className="rounded-[22px] liquid-glass p-5 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="text-xs text-[var(--text-tertiary)]">UniRV Medicina · {activeUniRvDisc.area}</div>
                  <h2 className="text-lg font-display font-bold mt-0.5">{activeUniRvDisc.name} — Distribuição de Incidência</h2>
                  <p className="text-xs text-[var(--text-secondary)] mt-1 max-w-3xl leading-relaxed">
                    {activeUniRvDisc.summary}
                  </p>
                </div>
                {selectedUniRvKey && (
                  <button
                    type="button"
                    onClick={() => setSelectedUniRvKey(null)}
                    className="px-3 py-1.5 rounded-lg bg-[var(--surface-2)] text-xs font-medium text-[var(--accent)] hover:bg-[var(--surface-3)] flex items-center gap-1 whitespace-nowrap"
                  >
                    <RotateCcw className="w-3.5 h-3.5" /> Mostrar todos os conteúdos
                  </button>
                )}
              </div>

              {unirvChartTab === 'pie' ? (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-center">
                  <div className="lg:col-span-5 h-72">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={unirvPieData}
                          dataKey="value"
                          nameKey="name"
                          cx="50%"
                          cy="50%"
                          innerRadius={58}
                          outerRadius={104}
                          paddingAngle={2}
                          isAnimationActive={false}
                          onClick={(entry) => {
                            const clickedKey = String(entry?.key ?? '');
                            setSelectedUniRvKey((prev) => (prev === clickedKey ? null : clickedKey));
                          }}
                          className="cursor-pointer outline-none"
                        >
                          {unirvPieData.map((entry) => {
                            const isSelected = selectedUniRvKey === entry.key;
                            const dimmed = Boolean(selectedUniRvKey && !isSelected);
                            return (
                              <Cell
                                key={entry.key}
                                fill={entry.color}
                                fillOpacity={dimmed ? 0.3 : 0.95}
                                stroke={isSelected ? 'var(--text-primary)' : 'var(--surface-1)'}
                                strokeWidth={isSelected ? 2 : 1}
                              />
                            );
                          })}
                        </Pie>
                        <Tooltip content={<ChartTooltip />} />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>

                  <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-72 overflow-y-auto pr-1">
                    {unirvPieData.map((slice) => {
                      const active = selectedUniRvKey === slice.key;
                      return (
                        <button
                          key={slice.key}
                          type="button"
                          onClick={() => setSelectedUniRvKey((prev) => (prev === slice.key ? null : slice.key))}
                          className={`text-left px-3 py-2 rounded-xl border transition-colors flex items-center justify-between gap-2 ${
                            active
                              ? 'bg-[var(--accent-soft)] border-[var(--accent)]/40'
                              : 'bg-[var(--surface-2)]/65 border-transparent hover:bg-[var(--surface-2)]'
                          }`}
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: slice.color }} />
                            <span className="text-xs font-medium truncate" title={slice.title}>
                              {slice.title}
                            </span>
                          </div>
                          <span className="text-xs font-mono-tabular font-bold shrink-0">
                            {slice.value.toFixed(1).replace('.0', '')}%
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <div className="h-72">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={unirvComparisonBars} margin={{ top: 8, right: 16, left: -12, bottom: 8 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="var(--border-hairline)" vertical={false} />
                      <XAxis dataKey="name" tick={{ fill: 'var(--text-secondary)', fontSize: 11 }} axisLine={false} tickLine={false} />
                      <YAxis domain={[0, 100]} tick={{ fill: 'var(--text-tertiary)', fontSize: 11 }} axisLine={false} tickLine={false} />
                      <Tooltip />
                      <Bar dataKey="Incidencia" name="Incidência na prova (%)" fill="#0284C7" radius={[4, 4, 0, 0]} isAnimationActive={false} />
                      <Bar dataKey="Dominio" name="Seu nível de domínio (%)" fill="#16A34A" radius={[4, 4, 0, 0]} isAnimationActive={false} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>
          ) : (
            /* Qualitative Pattern Cards (Literatura, Inglês, Redação UniRV) */
            <div className="rounded-[22px] liquid-glass p-5 space-y-4">
              <div>
                <div className="text-xs text-[var(--text-tertiary)]">Análise Qualitativa UniRV</div>
                <h2 className="text-lg font-display font-bold mt-0.5">{activeUniRvDisc.name} — Padrão de Cobrança</h2>
                <p className="text-xs text-[var(--text-secondary)] mt-1 leading-relaxed">{activeUniRvDisc.summary}</p>
              </div>

              {activeUniRvDisc.patterns && (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                  {activeUniRvDisc.patterns.map((p, idx) => (
                    <div key={idx} className="rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] p-3.5 space-y-1.5">
                      <div className="text-xs font-semibold text-[var(--text-primary)]">
                        {String(idx + 1).padStart(2, '0')}. {p.title}
                      </div>
                      <p className="text-xs text-[var(--text-secondary)] leading-relaxed">{p.detail}</p>
                    </div>
                  ))}
                </div>
              )}

              {activeUniRvDisc.essayRules && (
                <div className="rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] p-4 space-y-2">
                  <div className="text-xs font-semibold text-[var(--text-primary)] flex items-center gap-1.5">
                    <Info className="w-3.5 h-3.5 text-[var(--accent)]" />
                    Regras Eliminatórias & Critérios ANEXO III (UniRV)
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                    {activeUniRvDisc.essayRules.map((rule, idx) => (
                      <div key={idx} className="text-xs text-[var(--text-secondary)] flex gap-2">
                        <span className="font-mono-tabular font-bold text-[var(--accent)]">•</span>
                        <span>{rule}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </>
      )}

      {/* ============================================================ */}
      {/* MODE 3: MATRIZ DE REFERÊNCIA UFG (VESTIBULAR 2026)           */}
      {/* ============================================================ */}
      {reportMode === 'UFG' && (
        <>
          <div className="rounded-[22px] liquid-glass p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs text-[var(--text-secondary)]">
                Matriz de Referência UFG — Vestibular 2026 (Anexo VI · Instituto Verbena · 5 Eixos Cognitivos e H1–H30)
              </div>

              <button
                type="button"
                onClick={() => setShowUfgAxes((v) => !v)}
                className="px-3 py-1.5 rounded-lg bg-[var(--surface-2)] hover:bg-[var(--surface-3)] text-xs font-medium text-[var(--text-secondary)] flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <Compass className="w-3.5 h-3.5 text-[var(--accent)]" />
                Eixos Cognitivos (DL–EP)
                {showUfgAxes ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              </button>
            </div>

            {showUfgAxes && (
              <div className="rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] p-4 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {UFG_COGNITIVE_AXES.map((axis) => (
                  <div key={axis.code} className="rounded-lg bg-[var(--surface-1)]/70 border border-[var(--border-hairline)] p-3 space-y-1">
                    <div className="text-xs font-semibold text-[var(--accent)] font-mono-tabular">
                      {axis.code} — {axis.name}
                    </div>
                    <p className="text-[11px] text-[var(--text-secondary)] leading-relaxed">{axis.description}</p>
                  </div>
                ))}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-[var(--border-hairline)]">
              {UFG_DISCIPLINES_META.map((d) => {
                const active = d.id === activeUfgDisc.id;
                const topics = UFG_TOPICS.filter((t) => t.disciplineId === d.id);
                const seenCount = topics.filter((t) => isTopicSeen(progressMap[t.key])).length;
                return (
                  <button
                    key={d.id}
                    type="button"
                    onClick={() => {
                      setSelectedUfgDiscId(d.id);
                      setSelectedUfgMacroTitle(null);
                      setExpandedUfgCompCode(null);
                    }}
                    className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all flex items-center gap-2 whitespace-nowrap shrink-0 border ${
                      active
                        ? 'bg-[var(--surface-1)] text-[var(--text-primary)] border-[var(--accent)] shadow-sm'
                        : 'bg-transparent text-[var(--text-secondary)] border-transparent hover:bg-[var(--surface-2)]'
                    }`}
                  >
                    <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: d.color }} />
                    <span>{d.name}</span>
                    <span className="text-[11px] font-mono-tabular text-[var(--text-tertiary)]">
                      {seenCount}/{topics.length}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
            {/* Left: UFG Discipline Macro Blocks Pie Chart */}
            <div className="lg:col-span-6 rounded-[22px] liquid-glass p-5 flex flex-col justify-between space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="text-xs text-[var(--text-tertiary)]">
                    {activeUfgDisc.area} · {activeUfgDisc.shiftLabel}
                  </div>
                  <h2 className="text-lg font-display font-bold mt-0.5">
                    {activeUfgDisc.name} — Blocos da Matriz
                  </h2>
                  <p className="text-xs text-[var(--text-secondary)] mt-1 leading-relaxed">
                    {activeUfgDisc.summary}
                  </p>
                </div>
                {selectedUfgMacroTitle && (
                  <button
                    type="button"
                    onClick={() => setSelectedUfgMacroTitle(null)}
                    className="px-2.5 py-1 rounded-lg bg-[var(--surface-2)] text-[11px] font-medium text-[var(--accent)] hover:bg-[var(--surface-3)] flex items-center gap-1 shrink-0 whitespace-nowrap"
                  >
                    <RotateCcw className="w-3 h-3" /> Ver todos
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-center">
                <div className="sm:col-span-6 h-60">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={ufgMacroPieData}
                        dataKey="value"
                        nameKey="name"
                        cx="50%"
                        cy="50%"
                        innerRadius={52}
                        outerRadius={88}
                        paddingAngle={2}
                        isAnimationActive={false}
                        onClick={(entry) => {
                          const item = entry as unknown as { title?: string; name?: string; payload?: { title?: string; name?: string } };
                          const clicked = String(item?.title ?? item?.payload?.title ?? item?.name ?? item?.payload?.name ?? '');
                          if (clicked) {
                            setSelectedUfgMacroTitle((prev) => (prev === clicked ? null : clicked));
                          }
                        }}
                        className="cursor-pointer outline-none"
                      >
                        {ufgMacroPieData.map((entry) => {
                          const isSelected = selectedUfgMacroTitle === entry.title;
                          const dimmed = Boolean(selectedUfgMacroTitle && !isSelected);
                          return (
                            <Cell
                              key={entry.id}
                              fill={entry.color}
                              fillOpacity={dimmed ? 0.35 : 0.95}
                              stroke={isSelected ? 'var(--text-primary)' : 'var(--surface-1)'}
                              strokeWidth={isSelected ? 2 : 1}
                            />
                          );
                        })}
                      </Pie>
                      <Tooltip content={<ChartTooltip />} />
                    </PieChart>
                  </ResponsiveContainer>
                </div>

                <div className="sm:col-span-6 space-y-1.5">
                  <div className="text-[11px] text-[var(--text-tertiary)] mb-1">
                    Clique em um bloco para filtrar os objetos de conhecimento
                  </div>
                  {ufgMacroPieData.map((m) => {
                    const isActive = selectedUfgMacroTitle === m.title;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setSelectedUfgMacroTitle((prev) => (prev === m.title ? null : m.title))}
                        className={`w-full text-left px-2.5 py-2 rounded-xl border transition-colors flex items-center justify-between gap-2 ${
                          isActive
                            ? 'bg-[var(--accent-soft)] border-[var(--accent)]/40'
                            : 'bg-[var(--surface-2)]/60 border-transparent hover:bg-[var(--surface-2)]'
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: m.color }} />
                          <span className="text-xs font-medium truncate">{m.title}</span>
                        </div>
                        <span className="text-xs font-mono-tabular font-bold shrink-0">
                          {m.value.toFixed(1).replace('.0', '')}%
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Right: UFG Competences & Skills (H1-H30) + Coverage Bar Chart */}
            <div className="lg:col-span-6 rounded-[22px] liquid-glass p-5 flex flex-col justify-between space-y-4">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-xs text-[var(--text-tertiary)]">Matriz de Competências e Habilidades</div>
                    <h3 className="text-base font-display font-bold mt-0.5">
                      {activeUfgDisc.name} — Habilidades Oficiais
                    </h3>
                  </div>
                  <Target className="w-4 h-4 text-[var(--text-tertiary)] shrink-0" />
                </div>

                <div className="mt-3 space-y-1.5 max-h-56 overflow-y-auto pr-1">
                  {activeUfgDisc.competences.map((comp, idx) => {
                    const isExpanded =
                      expandedUfgCompCode === '__none__'
                        ? false
                        : expandedUfgCompCode
                          ? expandedUfgCompCode === comp.code
                          : idx === 0;
                    return (
                      <div
                        key={comp.code}
                        className="rounded-xl bg-[var(--surface-2)]/70 border border-[var(--border-hairline)] overflow-hidden"
                      >
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedUfgCompCode(isExpanded ? '__none__' : comp.code)
                          }
                          className="w-full px-3 py-2 text-left flex items-center justify-between gap-2 hover:bg-[var(--surface-2)] transition-colors"
                        >
                          <div className="min-w-0">
                            <span className="text-[11px] font-mono-tabular font-bold text-[var(--accent)] mr-1.5">
                              {comp.code}
                            </span>
                            <span className="text-xs font-semibold text-[var(--text-primary)]">{comp.title}</span>
                          </div>
                          {isExpanded ? (
                            <ChevronUp className="w-3.5 h-3.5 text-[var(--text-tertiary)] shrink-0" />
                          ) : (
                            <ChevronDown className="w-3.5 h-3.5 text-[var(--text-tertiary)] shrink-0" />
                          )}
                        </button>
                        {isExpanded && (
                          <div className="px-3 pb-2.5 pt-1 border-t border-[var(--border-hairline)] space-y-1">
                            {comp.skills.map((skill, sIdx) => (
                              <div key={sIdx} className="text-[11px] text-[var(--text-secondary)] leading-relaxed">
                                {skill}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="pt-3 border-t border-[var(--border-hairline)]">
                <div className="text-[11px] font-semibold text-[var(--text-secondary)] mb-2">
                  Seu avanço por disciplina (Matriz UFG)
                </div>
                <div className="h-32">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={ufgAreaCoverageBars} margin={{ top: 4, right: 8, left: -24, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="var(--border-hairline)" vertical={false} />
                      <XAxis dataKey="name" tick={{ fill: 'var(--text-tertiary)', fontSize: 10 }} axisLine={false} tickLine={false} />
                      <YAxis domain={[0, 100]} tick={{ fill: 'var(--text-tertiary)', fontSize: 10 }} axisLine={false} tickLine={false} />
                      <Tooltip />
                      <Bar dataKey="Visto" fill="#0284C7" radius={[4, 4, 0, 0]} isAnimationActive={false} />
                      <Bar dataKey="Dominado" fill="#16A34A" radius={[4, 4, 0, 0]} isAnimationActive={false} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </div>
          </div>
        </>
      )}

      {/* ============================================================ */}
      {/* MODE 3B: PROGRAMA OFICIAL FUVEST 2027 (QUALITATIVO)          */}
      {/* ============================================================ */}
      {reportMode === 'FUVEST' && (
        <>
          <div className="rounded-[22px] liquid-glass p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs text-[#D97706] dark:text-[#FBBF24] font-medium">
                <Info className="w-4 h-4 shrink-0" />
                <span>{FUVEST_SYLLABUS_NOTICE}</span>
              </div>

              <button
                type="button"
                onClick={() => navigate('/leituras?tab=shelf')}
                className="px-3 py-1.5 rounded-lg bg-[#F59E0B]/15 hover:bg-[#F59E0B]/25 text-xs font-semibold text-[#D97706] dark:text-[#FBBF24] flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <BookOpen className="w-3.5 h-3.5" />
                9 Leituras Obrigatórias 2027
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-[var(--border-hairline)]">
              {FUVEST_DISCIPLINES_META.map((d) => {
                const active = d.id === activeFuvestDisc.id;
                const topics = FUVEST_TOPICS.filter((t) => t.disciplineId === d.id);
                const seenCount = topics.filter((t) => isTopicSeen(progressMap[t.key])).length;
                return (
                  <button
                    key={d.id}
                    type="button"
                    onClick={() => {
                      setSelectedFuvestDiscId(d.id);
                      setSelectedFuvestMacroTitle(null);
                    }}
                    className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all flex items-center gap-2 whitespace-nowrap shrink-0 border ${
                      active
                        ? 'bg-[var(--surface-1)] text-[var(--text-primary)] border-[#F59E0B] shadow-sm'
                        : 'bg-transparent text-[var(--text-secondary)] border-transparent hover:bg-[var(--surface-2)]'
                    }`}
                  >
                    <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: d.color }} />
                    <span>{d.short}</span>
                    <span className="text-[11px] font-mono-tabular text-[var(--text-tertiary)]">
                      {seenCount}/{topics.length}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
            {/* Left: Qualitative Macro Breakdown (sem porcentagens inventadas) */}
            <div className="lg:col-span-6 rounded-[22px] liquid-glass p-5 flex flex-col justify-between space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="text-xs text-[var(--text-tertiary)]">
                    {activeFuvestDisc.areaGroup} · {activeFuvestDisc.phasePresence} · Visão qualitativa
                  </div>
                  <h2 className="text-lg font-display font-bold mt-0.5">{activeFuvestDisc.name}</h2>
                  <p className="text-xs text-[var(--text-secondary)] mt-1 leading-relaxed">
                    {activeFuvestDisc.summary}
                  </p>
                </div>
                {selectedFuvestMacroTitle && (
                  <button
                    type="button"
                    onClick={() => setSelectedFuvestMacroTitle(null)}
                    className="px-2.5 py-1 rounded-lg bg-[var(--surface-2)] text-[11px] font-medium text-[var(--accent)] hover:bg-[var(--surface-3)] flex items-center gap-1 shrink-0 whitespace-nowrap"
                  >
                    <RotateCcw className="w-3 h-3" /> Ver todos
                  </button>
                )}
              </div>

              <div className="space-y-2">
                <div className="text-[11px] text-[var(--text-tertiary)]">
                  Eixos do Guia FUVEST 2027 (clique para filtrar o checklist abaixo)
                </div>
                {activeFuvestDisc.macros.map((m) => {
                  const isActive = selectedFuvestMacroTitle === m.title;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setSelectedFuvestMacroTitle((prev) => (prev === m.title ? null : m.title))}
                      className={`w-full text-left px-3 py-2.5 rounded-xl border transition-colors flex items-start justify-between gap-3 ${
                        isActive
                          ? 'bg-[#F59E0B]/12 border-[#F59E0B]/50'
                          : 'bg-[var(--surface-2)]/65 border-transparent hover:bg-[var(--surface-2)]'
                      }`}
                    >
                      <div className="flex items-start gap-2.5 min-w-0">
                        <span className="w-2.5 h-2.5 rounded-full shrink-0 mt-1" style={{ backgroundColor: m.color }} />
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-[var(--text-primary)]">{m.title}</div>
                          <div className="text-[11px] text-[var(--text-secondary)] mt-0.5 leading-snug">{m.note}</div>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Right: FUVEST Competences + Obras / Redação callout */}
            <div className="lg:col-span-6 rounded-[22px] liquid-glass p-5 flex flex-col justify-between space-y-4">
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-xs text-[var(--text-tertiary)]">O que a banca espera na 1ª e 2ª Fase</div>
                    <h3 className="text-base font-display font-bold mt-0.5">
                      Competências-Chave — {activeFuvestDisc.short}
                    </h3>
                  </div>
                  <Target className="w-4 h-4 text-[#F59E0B] shrink-0" />
                </div>

                <ul className="space-y-2">
                  {activeFuvestDisc.competences.map((comp, idx) => (
                    <li
                      key={idx}
                      className="rounded-xl bg-[var(--surface-2)]/70 border border-[var(--border-hairline)] px-3 py-2.5 text-xs text-[var(--text-secondary)] flex items-start gap-2 leading-relaxed"
                    >
                      <span className="font-mono-tabular font-bold text-[#F59E0B] shrink-0">
                        {String(idx + 1).padStart(2, '0')}.
                      </span>
                      <span>{comp}</span>
                    </li>
                  ))}
                </ul>
              </div>

              {activeFuvestDisc.id === 'fuvest_port' ? (
                <div className="rounded-xl bg-[#F59E0B]/10 border border-[#F59E0B]/30 p-3.5 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[var(--text-primary)]">
                      9 Leituras Obrigatórias FUVEST 2027 (Autoria Feminina)
                    </span>
                    <button
                      type="button"
                      onClick={() => navigate('/leituras?tab=shelf')}
                      className="text-[11px] font-semibold text-[#D97706] hover:underline whitespace-nowrap"
                    >
                      Importar em Leituras →
                    </button>
                  </div>
                  <div className="text-[11px] text-[var(--text-secondary)] leading-relaxed">
                    {FUVEST_LITERARY_WORKS.map((w) => `${w.title} (${w.year})`).join(' · ')}
                  </div>
                </div>
              ) : activeFuvestDisc.id === 'fuvest_red' ? (
                <div className="rounded-xl bg-[#F59E0B]/10 border border-[#F59E0B]/30 p-3.5 flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs text-[var(--text-secondary)]">
                    Pratique com a grade oficial (4 quesitos, escala 0–50 pts) e prevenção de zero por proposta não marcada.
                  </div>
                  <button
                    type="button"
                    onClick={() => navigate('/redacoes')}
                    className="text-[11px] font-semibold text-[#D97706] hover:underline whitespace-nowrap"
                  >
                    Ir para Redações FUVEST →
                  </button>
                </div>
              ) : (
                <div className="rounded-xl bg-[var(--surface-2)]/60 border border-[var(--border-hairline)] p-3 text-[11px] text-[var(--text-secondary)]">
                  Sem inventar percentuais de incidência: a FUVEST não divulga distribuição estatística fixa no Guia 2027. Use o checklist abaixo para controlar seu domínio por assunto.
                </div>
              )}
            </div>
          </div>
        </>
      )}

      {/* ============================================================ */}
      {/* MODE 4: COMPARATIVO ENEM × UNIRV × UFG × FUVEST              */}
      {/* ============================================================ */}
      {reportMode === 'COMPARE' && (
        <div className="space-y-4">
          <div className="rounded-[22px] liquid-glass p-5">
            <h2 className="text-lg font-display font-bold">
              Estratégia Quádrupla: ENEM × Medicina UniRV × Vestibular UFG × FUVEST 2027
            </h2>
            <p className="text-xs text-[var(--text-secondary)] mt-1 leading-relaxed max-w-4xl">
              Compare o peso real, o formato de correção e os objetos exigidos em cada disciplina nas quatro bancas. Use este painel para calibrar suas prioridades entre TRI (ENEM), V/F conteudista (UniRV), Matriz UFG e prova em duas fases (FUVEST).
            </p>
          </div>

          <div className="grid grid-cols-1 gap-4">
            {BOARD_COMPARISONS.map((cmp) => (
              <div key={cmp.discipline} className="rounded-[20px] liquid-glass p-5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: cmp.color }} />
                    <h3 className="text-base font-display font-bold">{cmp.discipline}</h3>
                  </div>
                  <span className="text-[11px] text-[var(--text-tertiary)]">ENEM · UniRV · UFG · FUVEST</span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3 pt-1">
                  <div className="rounded-xl bg-[var(--surface-2)]/70 p-3 space-y-1">
                    <div className="text-[11px] font-semibold text-[var(--text-tertiary)]">Foco ENEM</div>
                    <p className="text-xs text-[var(--text-primary)] leading-relaxed">{cmp.enemFocus}</p>
                  </div>
                  <div className="rounded-xl bg-[var(--surface-2)]/70 p-3 space-y-1">
                    <div className="text-[11px] font-semibold text-[var(--text-tertiary)]">Foco UniRV</div>
                    <p className="text-xs text-[var(--text-primary)] leading-relaxed">{cmp.unirvFocus}</p>
                  </div>
                  <div className="rounded-xl bg-[var(--surface-2)]/70 p-3 space-y-1">
                    <div className="text-[11px] font-semibold text-[var(--text-tertiary)]">Foco UFG (Matriz 2026)</div>
                    <p className="text-xs text-[var(--text-primary)] leading-relaxed">{cmp.ufgFocus}</p>
                  </div>
                  <div className="rounded-xl bg-[#F59E0B]/8 border border-[#F59E0B]/25 p-3 space-y-1">
                    <div className="text-[11px] font-semibold text-[#D97706]">Foco FUVEST (Guia 2027)</div>
                    <p className="text-xs text-[var(--text-primary)] leading-relaxed">{cmp.fuvestFocus}</p>
                  </div>
                </div>

                <div className="pt-2 border-t border-[var(--border-hairline)] text-xs text-[var(--text-secondary)]">
                  <span className="font-semibold text-[var(--accent)]">Ajuste prático: </span>
                  {cmp.keyContrast}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ============================================================ */}
      {/* INTERACTIVE TOPIC CHECKLIST ("TO-DO + DOMÍNIO + NOTAS")      */}
      {/* ============================================================ */}
      {reportMode !== 'COMPARE' && (
        <div className="rounded-[22px] liquid-glass p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-display font-bold">
                Checklist de Conteúdos —{' '}
                {reportMode === 'ENEM'
                  ? activeEnemDisc.name
                  : reportMode === 'UNIRV'
                    ? activeUniRvDisc.name
                    : reportMode === 'UFG'
                      ? activeUfgDisc.name
                      : activeFuvestDisc.name}
              </h3>
              <p className="text-xs text-[var(--text-secondary)]">
                Marque o que já viu, defina seu nível de domínio, adicione anotações e ajuste as estrelas dos tópicos essenciais.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setOnlyStarred((v) => !v)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors flex items-center gap-1.5 whitespace-nowrap ${
                  onlyStarred
                    ? 'bg-[#F59E0B]/15 border-[#F59E0B]/50 text-[#D97706]'
                    : 'bg-[var(--surface-2)] border-[var(--border-hairline)] text-[var(--text-secondary)]'
                }`}
              >
                <Star className={`w-3.5 h-3.5 ${onlyStarred ? 'fill-[#F59E0B] text-[#F59E0B]' : ''}`} />
                Só essenciais
              </button>

              {reportMode !== 'FUVEST' && (
                <button
                  type="button"
                  onClick={() => setSortMode((m) => (m === 'incidence' ? 'recommended' : 'incidence'))}
                  className="px-3 py-1.5 rounded-lg bg-[var(--surface-2)] border border-[var(--border-hairline)] text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] flex items-center gap-1.5 whitespace-nowrap"
                >
                  <ArrowUpDown className="w-3.5 h-3.5" />
                  {sortMode === 'incidence' ? 'Ordem: Maior Incidência' : 'Ordem: Sequência Recomendada'}
                </button>
              )}
            </div>
          </div>

          {/* Search & Status Filters */}
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="w-4 h-4 text-[var(--text-tertiary)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar assunto, subtema ou anotação..."
                className="w-full pl-9 pr-3 py-2 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] text-xs"
              />
            </div>

            <LiquidSelect
              ariaLabel="Filtrar por status do conteúdo"
              compact
              value={statusFilter}
              onChange={(v) => setStatusFilter(v as ChecklistFilter)}
              options={[
                { value: 'all', label: 'Todos os status' },
                { value: 'unseen', label: 'Ainda não vistos' },
                { value: 'seen', label: 'Já vistos' },
                { value: 'revisar', label: 'Preciso revisar' },
                { value: 'em_andamento', label: 'Estudando' },
                { value: 'dominado', label: 'Muito bem (Dominado)' },
              ]}
            />
          </div>

          {/* Topic Rows */}
          {loading ? (
            <div className="py-10 text-center text-xs text-[var(--text-tertiary)]">Carregando seu progresso de conteúdos...</div>
          ) : checklistTopics.length === 0 ? (
            <div className="py-10 text-center space-y-2">
              <p className="text-sm text-[var(--text-secondary)]">Nenhum conteúdo encontrado com os filtros atuais.</p>
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  setStatusFilter('all');
                  setOnlyStarred(false);
                  setSelectedMacroTitle(null);
                  setSelectedUniRvKey(null);
                  setSelectedUfgMacroTitle(null);
                  setSelectedFuvestMacroTitle(null);
                }}
                className="px-3.5 py-1.5 rounded-lg bg-[var(--surface-2)] text-xs font-medium text-[var(--accent)]"
              >
                Limpar filtros
              </button>
            </div>
          ) : (
            <div className="divide-y divide-[var(--border-hairline)]">
              {checklistTopics.map((topic) => {
                const rec = progressMap[topic.key];
                const seen = isTopicSeen(rec);
                const mastery = getTopicMastery(rec);
                const autoMastery = masteryByTopicKey.get(topic.key);
                const starred = isTopicStarred(topic, rec);
                const linkedErrorsCount = errorsByTopicKey.get(topic.key) ?? 0;
                const notesOpen = expandedNotesKey === topic.key;
                const whyOpen = whyOpenKey === topic.key;
                const hasNote = Boolean(rec?.notes && rec.notes.trim().length > 0);
                const isSaving = savingKey === topic.key;

                return (
                  <div key={topic.key} className="py-3.5 first:pt-1 last:pb-1 space-y-2.5">
                    <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                      {/* Left: Checkbox + Star + Title & Metadata */}
                      <div className="flex items-start gap-3 min-w-0 flex-1">
                        <button
                          type="button"
                          aria-label={seen ? `Desmarcar ${topic.title} como visto` : `Marcar ${topic.title} como já visto`}
                          onClick={() => handleToggleSeen(topic)}
                          className={`mt-0.5 w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition-colors ${
                            seen
                              ? 'bg-[#16A34A] border-[#16A34A] text-white'
                              : 'bg-[var(--surface-2)] border-[var(--border-hairline)] hover:border-[var(--accent)]'
                          }`}
                        >
                          {seen && <Check className="w-3.5 h-3.5" />}
                        </button>

                        <button
                          type="button"
                          aria-label={starred ? `Remover estrela de ${topic.title}` : `Marcar ${topic.title} com estrela`}
                          title={
                            topic.defaultStarred
                              ? 'Conteúdo de alta incidência (estrela do sistema — clique para alternar)'
                              : 'Marcar como prioritário com estrela'
                          }
                          onClick={() => handleToggleStar(topic)}
                          className="mt-0.5 p-0.5 rounded hover:scale-110 transition-transform shrink-0"
                        >
                          <Star
                            className={`w-4 h-4 ${
                              starred ? 'fill-[#F59E0B] text-[#F59E0B]' : 'text-[var(--text-tertiary)] hover:text-[#F59E0B]'
                            }`}
                          />
                        </button>

                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                            <button
                              type="button"
                              onClick={() => navigate(`/conteudos/${encodeURIComponent(topic.key)}`)}
                              className="text-left text-sm font-semibold text-[var(--text-primary)] hover:text-[var(--accent)] hover:underline"
                            >
                              {topic.title}
                            </button>
                            {autoMastery && (
                              <span className="text-[11px] font-mono-tabular font-semibold text-[var(--text-secondary)]">
                                · {autoMastery.score}% ({AUTO_STATUS_LABELS[autoMastery.status]})
                              </span>
                            )}
                            {isSaving && <span className="text-[11px] text-[var(--text-tertiary)]">Salvando...</span>}
                          </div>

                          {/* Clean unboxed metadata line */}
                          <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--text-tertiary)] mt-0.5 font-mono-tabular">
                            <span>Ordem #{topic.recommendedOrder}</span>
                            <span aria-hidden="true">·</span>
                            <span>{topic.macroTopic}</span>
                            <span aria-hidden="true">·</span>
                            <span className="font-semibold text-[var(--accent)]">{topic.incidenceLabel}</span>
                            {autoMastery && (
                              <>
                                <span aria-hidden="true">·</span>
                                <button
                                  type="button"
                                  onClick={() => setWhyOpenKey((prev) => (prev === topic.key ? null : topic.key))}
                                  className="font-sans text-[var(--accent)] hover:underline inline-flex items-center gap-1"
                                >
                                  <HelpCircle className="w-3 h-3" /> Por quê?
                                </button>
                              </>
                            )}
                            {linkedErrorsCount > 0 && (
                              <>
                                <span aria-hidden="true">·</span>
                                <button
                                  type="button"
                                  onClick={() => navigate('/erros')}
                                  className="text-[#DC2626] font-semibold hover:underline"
                                >
                                  {linkedErrorsCount} erro(s) ativo(s)
                                </button>
                              </>
                            )}
                          </div>

                          <p className="text-xs text-[var(--text-secondary)] mt-1 leading-relaxed">{topic.description}</p>
                        </div>
                      </div>

                      {/* Right: Mastery selector + Notes + Log Error */}
                      <div className="flex flex-wrap items-center gap-2 shrink-0 pl-8 lg:pl-0">
                        <div className="flex items-center p-0.5 rounded-lg bg-[var(--surface-2)] border border-[var(--border-hairline)]">
                          {MASTERY_OPTIONS.map((opt) => {
                            const active = mastery === opt.value;
                            return (
                              <button
                                key={opt.value}
                                type="button"
                                onClick={() => handleSetMastery(topic, opt.value)}
                                className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                                  active
                                    ? 'bg-[var(--surface-1)] text-[var(--text-primary)] shadow-sm'
                                    : 'text-[var(--text-tertiary)] hover:text-[var(--text-primary)]'
                                }`}
                                style={active ? { color: opt.color } : undefined}
                              >
                                {opt.shortLabel}
                              </button>
                            );
                          })}
                        </div>

                        <button
                          type="button"
                          onClick={() =>
                            window.dispatchEvent(
                              new CustomEvent('nexo:open-practice-log', { detail: { syllabusKey: topic.key } })
                            )
                          }
                          title="Registrar bateria de questões avulsas neste assunto"
                          className="px-2.5 py-1.5 rounded-lg bg-[var(--surface-2)] border border-[var(--border-hairline)] text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--accent)] transition-colors flex items-center gap-1 whitespace-nowrap shrink-0"
                        >
                          <Plus className="w-3.5 h-3.5" /> Questões
                        </button>

                        <button
                          type="button"
                          onClick={() => setExpandedNotesKey((prev) => (prev === topic.key ? null : topic.key))}
                          className={`px-2.5 py-1.5 rounded-lg text-[11px] font-medium border transition-colors flex items-center gap-1 whitespace-nowrap shrink-0 ${
                            hasNote || notesOpen
                              ? 'bg-[var(--accent-soft)] border-[var(--accent)]/35 text-[var(--accent)]'
                              : 'bg-[var(--surface-2)] border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                          }`}
                        >
                          <MessageSquare className="w-3.5 h-3.5" />
                          {hasNote ? 'Ver nota' : 'Anotar'}
                        </button>

                        <button
                          type="button"
                          title="Registrar erro deste assunto na Central de Erros"
                          onClick={() => {
                            setErrorModalTopic(topic);
                            setErrOrigin(`${topic.board} · ${topic.discipline}`);
                            setErrReason('lacuna');
                            setErrActionPlan('');
                            setErrNote('');
                          }}
                          className="px-2.5 py-1.5 rounded-lg bg-[var(--surface-2)] border border-[var(--border-hairline)] text-[11px] font-medium text-[var(--text-secondary)] hover:text-[#DC2626] transition-colors whitespace-nowrap shrink-0"
                        >
                          + Erro
                        </button>
                      </div>
                    </div>

                    {/* Expandable Why Drawer */}
                    {whyOpen && autoMastery && (
                      <div className="pl-8 lg:pl-14 pt-1">
                        <div className="rounded-xl bg-[var(--surface-2)]/80 border border-[var(--border-hairline)] p-3 space-y-2 text-xs">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-semibold text-[var(--text-primary)]">
                              Por que {autoMastery.score}% ({AUTO_STATUS_LABELS[autoMastery.status]})?
                            </span>
                            <button
                              type="button"
                              onClick={() => navigate(`/conteudos/${encodeURIComponent(topic.key)}`)}
                              className="text-[11px] font-semibold text-[var(--accent)] hover:underline"
                            >
                              Abrir página completa do tópico →
                            </button>
                          </div>
                          <ul className="space-y-1 text-[11px] text-[var(--text-secondary)]">
                            {autoMastery.reasons.map((r, i) => (
                              <li key={i}>• {r}</li>
                            ))}
                          </ul>
                        </div>
                      </div>
                    )}

                    {/* Expandable Notes Drawer */}
                    {notesOpen && (
                      <div className="pl-8 lg:pl-14 pt-1">
                        <div className="rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] p-3 space-y-2">
                          <label className="block text-[11px] font-semibold text-[var(--text-secondary)]">
                            Anotação pessoal sobre "{topic.title}"
                          </label>
                          <textarea
                            rows={2}
                            value={noteDrafts[topic.key] ?? ''}
                            onChange={(e) => setNoteDrafts((prev) => ({ ...prev, [topic.key]: e.target.value }))}
                            placeholder="Ex.: Lembrar da fórmula de rendimento, revisar aula 14 ou erros de leitura no comando..."
                            className="w-full px-3 py-2 rounded-lg bg-[var(--surface-1)] border border-[var(--border-hairline)] text-xs"
                          />
                          <div className="flex items-center justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setExpandedNotesKey(null)}
                              className="px-3 py-1 rounded-lg text-[11px] text-[var(--text-secondary)] hover:bg-[var(--surface-1)]"
                            >
                              Fechar
                            </button>
                            <button
                              type="button"
                              onClick={() => handleSaveNotes(topic)}
                              className="px-3.5 py-1 rounded-lg bg-[var(--accent)] text-[var(--accent-fg)] text-[11px] font-semibold"
                            >
                              Salvar anotação
                            </button>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Quick Register Error Modal from Syllabus Topic */}
      <SpringModal
        open={Boolean(errorModalTopic)}
        onClose={() => setErrorModalTopic(null)}
        ariaLabel="Registrar erro do conteúdo"
        zIndexClass="z-[80]"
        panelClassName="w-full max-w-md rounded-[22px] liquid-modal p-6"
      >
        {errorModalTopic && (
          <form onSubmit={handleLogErrorFromTopic} className="space-y-4">
            <div>
              <div className="text-xs text-[var(--text-tertiary)]">
                {errorModalTopic.board} · {errorModalTopic.discipline}
              </div>
              <h3 className="text-base font-display font-bold mt-0.5">Registrar erro no assunto</h3>
              <p className="text-xs text-[var(--text-secondary)] mt-1">{errorModalTopic.title}</p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-[var(--text-secondary)] mb-1">Origem / Simulado</label>
                <input
                  type="text"
                  required
                  value={errOrigin}
                  onChange={(e) => setErrOrigin(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] text-xs"
                />
              </div>
              <div>
                <label className="block text-xs text-[var(--text-secondary)] mb-1">Por que errei?</label>
                <LiquidSelect
                  ariaLabel="Motivo do erro"
                  value={errReason}
                  onChange={(v) => setErrReason(v as ErrorNote['reason'])}
                  options={[
                    { value: 'lacuna', label: 'Lacuna teórica' },
                    { value: 'desatencao', label: 'Falta de atenção' },
                    { value: 'interpretacao', label: 'Interpretação' },
                    { value: 'tempo', label: 'Falta de tempo' },
                  ]}
                  className="w-full text-xs"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs text-[var(--text-secondary)] mb-1">O que preciso melhorar (Plano de ação)</label>
              <textarea
                rows={2}
                value={errActionPlan}
                onChange={(e) => setErrActionPlan(e.target.value)}
                placeholder="Ex.: Ler o comando duas vezes antes de marcar ou refazer 10 exercícios base."
                className="w-full px-3 py-2 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] text-xs"
              />
            </div>

            <div>
              <label className="block text-xs text-[var(--text-secondary)] mb-1">Observação da questão (opcional)</label>
              <input
                type="text"
                value={errNote}
                onChange={(e) => setErrNote(e.target.value)}
                placeholder="Ex.: Q.142 — confundi fórmula de potência"
                className="w-full px-3 py-2 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] text-xs"
              />
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setErrorModalTopic(null)}
                className="px-4 py-2 rounded-full text-xs border border-[var(--border-hairline)]"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="px-5 py-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold"
              >
                Enviar para Central de Erros
              </button>
            </div>
          </form>
        )}
      </SpringModal>
    </div>
  );
}
