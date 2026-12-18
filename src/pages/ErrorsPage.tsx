import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowUpRight,
  BookOpen,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  Clock,
  Download,
  Edit3,
  ExternalLink,
  FileText,
  Filter,
  Image as ImageIcon,
  Layers,
  Lightbulb,
  Paperclip,
  PieChart as PieChartIcon,
  Plus,
  Repeat,
  RotateCw,
  Search,
  ShieldCheck,
  Sparkles,
  Target,
  Trash2,
  TrendingDown,
  Upload,
  X,
  Zap,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { api } from '../lib/api';
import { ApiFileAnchor, ApiFileImage } from '../lib/localFiles';
import { useAppStore } from '../stores/useAppStore';
import { LiquidDatePicker } from '../components/LiquidDatePicker';
import { LiquidSelect } from '../components/LiquidSelect';
import { SegmentedPills, SpringModal } from '../components/MotionPrimitives';
import {
  ALL_EXAM_AREA_CODES,
  computeStudyDay,
  formatDateBR,
  formatShortDayTitle,
  getExamBlockMeta,
  getQuestionDifficultyMeta,
} from '../shared/rules';
import {
  DEFAULT_ERROR_FILTERS,
  WEEKDAY_FILTER_OPTIONS,
  applyErrorFilters,
  normalizeErrorNote,
  type BoardFilter,
  type ErrorFilterCriteria,
  type ErrorOriginTypeFilter,
  type ErrorPeriodFilter,
  type ErrorPlanFilter,
  type ErrorStatusFilter,
} from '../shared/errorFilters';
import {
  deriveBoardFromError,
  suggestTopicsForArea,
} from '../shared/syllabusData';
import { MentorProtocolCard } from '../components/mentor/MentorProtocolCard';
import { buildProtocol, getSubReasonLabel } from '../shared/mentor';
import type {
  ErrorFile,
  ErrorNote,
  Exam,
  ExamArea,
  ExamBoard,
  MentorFragileHit,
  MentorRetest,
  PendingExamErrorItem,
  Subject,
} from '../shared/types';

type ErrorsTab = 'diagnostico' | 'questoes' | 'planos' | 'mentor';

const REASON_META: Record<
  ErrorNote['reason'],
  { label: string; short: string; color: string; hint: string }
> = {
  desatencao: {
    label: 'Falta de atenção / leitura',
    short: 'Atenção',
    color: '#F59E0B',
    hint: 'Sublinhe o comando da questão e confira unidades/sinais antes de marcar.',
  },
  lacuna: {
    label: 'Lacuna teórica (conteúdo)',
    short: 'Teoria',
    color: '#DC2626',
    hint: 'Retome a base teórica no módulo Conteúdos e resolva bateria dirigida.',
  },
  interpretacao: {
    label: 'Interpretação do enunciado',
    short: 'Interpretação',
    color: '#0284C7',
    hint: 'Isole a pergunta final do comando e conecte com os dados do texto-base.',
  },
  tempo: {
    label: 'Falta de tempo / ritmo',
    short: 'Tempo',
    color: '#8B5CF6',
    hint: 'Treine triagem de questões fáceis primeiro e defina teto de minutos por bloco.',
  },
};

const REASONS_ORDER: ErrorNote['reason'][] = ['desatencao', 'lacuna', 'interpretacao', 'tempo'];

function getIsoWeekLabel(isoDate: string): string {
  const parts = isoDate.split('-').map(Number);
  if (parts.length !== 3 || !parts[0]) return isoDate;
  const dt = new Date(Date.UTC(parts[0], (parts[1] || 1) - 1, parts[2] || 1));
  const dayNum = dt.getUTCDay() || 7;
  dt.setUTCDate(dt.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(dt.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((dt.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `Sem ${String(weekNo).padStart(2, '0')}/${String(dt.getUTCFullYear()).slice(-2)}`;
}

function getAreasForBoard(board: BoardFilter): ExamArea[] {
  if (board === 'ALL') return ALL_EXAM_AREA_CODES;
  return ALL_EXAM_AREA_CODES.filter((a) => getExamBlockMeta(a).board === board);
}

function ErrorsChartTooltip({
  active,
  payload,
  label,
}: {
  active?: boolean;
  payload?: Array<{ name?: string; value?: number; color?: string }>;
  label?: string;
}) {
  if (!active || !payload || payload.length === 0) return null;
  return (
    <div className="rounded-xl bg-[var(--surface-1)] border border-[var(--border-hairline)] px-3 py-2 shadow-lg text-xs space-y-1">
      {label && <div className="font-semibold text-[var(--text-primary)]">{label}</div>}
      {payload.map((entry, idx) => (
        <div key={idx} className="flex items-center justify-between gap-4">
          <span className="flex items-center gap-1.5 text-[var(--text-secondary)]">
            <span className="w-2 h-2 rounded-full" style={{ backgroundColor: entry.color || 'var(--accent)' }} />
            {entry.name}
          </span>
          <span className="font-mono-tabular font-bold">{entry.value ?? 0}</span>
        </div>
      ))}
    </div>
  );
}

export function ErrorsPage() {
  const { pushToast, bumpData, dataVersion, playSound, navigate, route } = useAppStore();

  const [errors, setErrors] = useState<ErrorNote[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [exams, setExams] = useState<Exam[]>([]);
  const [pendingExamErrors, setPendingExamErrors] = useState<PendingExamErrorItem[]>([]);
  const [loading, setLoading] = useState(true);

  const [activeTab, setActiveTab] = useState<ErrorsTab>('diagnostico');
  const [evolutionMode, setEvolutionMode] = useState<'exam' | 'week'>('exam');

  // Global multi-criteria filters (apply across Diagnóstico, Questões & Simulados, and Planos)
  const [filters, setFilters] = useState<ErrorFilterCriteria>(DEFAULT_ERROR_FILTERS);
  const [filtersExpanded, setFiltersExpanded] = useState<boolean>(true);
  const [recentSelectMode, setRecentSelectMode] = useState<'ALL' | '1' | '2' | '3' | '5' | '10' | 'custom'>('ALL');
  const [customRecentStr, setCustomRecentStr] = useState<string>('4');

  // Create / Edit modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingError, setEditingError] = useState<ErrorNote | null>(null);
  const [formBoard, setFormBoard] = useState<ExamBoard>('ENEM');
  const [formArea, setFormArea] = useState<ExamArea>('MT');
  const [formExamId, setFormExamId] = useState<string>('');
  const [formOrigin, setFormOrigin] = useState('Lista de exercícios');
  const [formQuestionNum, setFormQuestionNum] = useState<string>('');
  const [formTopic, setFormTopic] = useState('');
  const [formSyllabusKey, setFormSyllabusKey] = useState<string>('');
  const [formSubjectId, setFormSubjectId] = useState<string>('');
  const [formReason, setFormReason] = useState<ErrorNote['reason']>('lacuna');
  const [formErrorDate, setFormErrorDate] = useState('');
  const [formQuestionNote, setFormQuestionNote] = useState('');
  const [formActionPlan, setFormActionPlan] = useState('');
  const [formResolution, setFormResolution] = useState('');
  const [formCarelessEasy, setFormCarelessEasy] = useState(false);
  const [formSolveTimeSec, setFormSolveTimeSec] = useState('');
  const [queuedUploadFiles, setQueuedUploadFiles] = useState<File[]>([]);
  const [uploadingFiles, setUploadingFiles] = useState(false);
  const [previewErrorFile, setPreviewErrorFile] = useState<ErrorFile | null>(null);

  // Triagem rápida modal state
  const [triageOpen, setTriageOpen] = useState(false);
  const [triageIndex, setTriageIndex] = useState(0);
  const [triageReason, setTriageReason] = useState<ErrorNote['reason']>('lacuna');
  const [triageCareless, setTriageCareless] = useState(false);
  const [triageSolveSec, setTriageSolveSec] = useState('');
  const [triageActionPlan, setTriageActionPlan] = useState('');
  const [triageSaving, setTriageSaving] = useState(false);

  // Pending gabarito import modal
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [selectedImportExamId, setSelectedImportExamId] = useState<number | 'ALL'>('ALL');
  const [importDrafts, setImportDrafts] = useState<
    Record<
      string,
      {
        selected: boolean;
        reason: ErrorNote['reason'];
        topic: string;
        syllabus_key: string;
        action_plan: string;
      }
    >
  >({});
  const [importing, setImporting] = useState(false);

  // Inline action_plan draft in Planos tab
  const [planDrafts, setPlanDrafts] = useState<Record<number, string>>({});

  // Mentor tab state
  const [mentorRetests, setMentorRetests] = useState<MentorRetest[]>([]);
  const [fragileHits, setFragileHits] = useState<Array<MentorFragileHit & { exam_name?: string | null; exam_date?: string | null }>>([]);
  const [expandedMentorErrorIds, setExpandedMentorErrorIds] = useState<Record<number, boolean>>({});
  const [completingRetestId, setCompletingRetestId] = useState<number | null>(null);
  const [togglingFragileId, setTogglingFragileId] = useState<number | null>(null);
  const [retestSuggestResolve, setRetestSuggestResolve] = useState<{ errorId: number; message: string } | null>(null);

  const todayIso = computeStudyDay(Date.now(), 5);

  const loadAll = () => {
    Promise.all([
      api.get<ErrorNote[]>('/errors'),
      api.get<Subject[]>('/subjects'),
      api.get<Exam[]>('/exams'),
      api.get<PendingExamErrorItem[]>('/errors/pending-from-exams'),
      api.get<MentorRetest[]>('/mentor/retests?scope=all').catch(() => [] as MentorRetest[]),
      api.get<Array<MentorFragileHit & { exam_name?: string | null; exam_date?: string | null }>>('/mentor/fragile-hits').catch(() => []),
    ])
      .then(([er, sub, ex, pend, retests, fragiles]) => {
        setErrors(er);
        setSubjects(sub);
        setExams(ex);
        setPendingExamErrors(pend);
        setMentorRetests(Array.isArray(retests) ? retests : []);
        setFragileHits(Array.isArray(fragiles) ? fragiles : []);
        const drafts: Record<number, string> = {};
        for (const item of er) {
          drafts[item.id] = item.action_plan ?? '';
        }
        setPlanDrafts(drafts);
        setLoading(false);
      })
      .catch(() => setLoading(false));
  };

  useEffect(() => {
    loadAll();
  }, [dataVersion]);

  useEffect(() => {
    const query = route.split('?')[1] || '';
    if (!query) return;
    const tab = new URLSearchParams(query).get('tab');
    if (tab === 'diagnostico' || tab === 'questoes' || tab === 'planos' || tab === 'mentor') {
      setActiveTab(tab);
    }
  }, [route]);

  const boardFilter = filters.board;

  useEffect(() => {
    const onNewError = (ev: Event) => {
      const prefill = (
        ev as CustomEvent<{
          prefill?: { title?: string; date?: string; subject?: { id?: number | null; area?: ExamArea } };
        }>
      ).detail?.prefill;
      openCreateModal();
      if (prefill?.title) setFormTopic(prefill.title);
      if (prefill?.date && /^\d{4}-\d{2}-\d{2}$/.test(prefill.date)) setFormErrorDate(prefill.date);
      if (prefill?.subject?.area) {
        setFormArea(prefill.subject.area);
        setFormBoard(getExamBlockMeta(prefill.subject.area).board);
      }
      if (prefill?.subject?.id) {
        setFormSubjectId(String(prefill.subject.id));
      }
    };
    window.addEventListener('enemhub:new-error', onNewError);
    return () => window.removeEventListener('enemhub:new-error', onNewError);
  }, [boardFilter, todayIso]);

  const updateFilter = <K extends keyof ErrorFilterCriteria>(key: K, value: ErrorFilterCriteria[K]) => {
    setFilters((prev) => ({ ...prev, [key]: value }));
  };

  const resetAllFilters = (keepBoard = true) => {
    setFilters((prev) => ({
      ...DEFAULT_ERROR_FILTERS,
      board: keepBoard ? prev.board : 'ALL',
    }));
    setRecentSelectMode('ALL');
    setCustomRecentStr('4');
  };

  // Normalize all error records once
  const normalizedErrors = useMemo(
    () => errors.map((e) => normalizeErrorNote(e, 5)),
    [errors]
  );

  // Errors in selected board (used to distinguish empty state vs filtered-out empty state)
  const boardErrors = useMemo(() => {
    if (boardFilter === 'ALL') return normalizedErrors;
    return normalizedErrors.filter((e) => e.resolvedBoard === boardFilter);
  }, [normalizedErrors, boardFilter]);

  useEffect(() => {
    if (filters.area && !getAreasForBoard(boardFilter).includes(filters.area as ExamArea)) {
      setFilters((prev) => ({ ...prev, area: '' }));
    }
  }, [boardFilter, filters.area]);

  // Apply global multi-criteria filters across all 3 tabs (including Last N simulados/provas & weekday)
  const filterResult = useMemo(
    () => applyErrorFilters(normalizedErrors, filters, todayIso),
    [normalizedErrors, filters, todayIso]
  );

  const scopedErrors = filterResult.items;
  const activeFilterCount = filterResult.activeFilterCount;

  // Keep originUnitKey valid if board/originType changes
  useEffect(() => {
    if (
      filters.originUnitKey &&
      !filterResult.availableOriginUnits.some((u) => u.key === filters.originUnitKey)
    ) {
      setFilters((prev) => ({ ...prev, originUnitKey: '' }));
    }
  }, [filters.originUnitKey, filterResult.availableOriginUnits]);

  // KPI metrics (computed on globally filtered slice)
  const metrics = useMemo(() => {
    const total = scopedErrors.length;
    const active = scopedErrors.filter((e) => !e.resolved);
    const resolvedCount = total - active.length;
    const dueCount = active.filter((e) => !e.next_review_date || e.next_review_date <= todayIso).length;

    const reasonCounts: Record<ErrorNote['reason'], number> = {
      desatencao: 0,
      lacuna: 0,
      interpretacao: 0,
      tempo: 0,
    };
    for (const e of active) {
      reasonCounts[e.reason] = (reasonCounts[e.reason] ?? 0) + 1;
    }
    const sortedReasons = REASONS_ORDER.map((r) => ({ reason: r, count: reasonCounts[r] })).sort(
      (a, b) => b.count - a.count
    );
    const topReason = sortedReasons[0]?.count > 0 ? sortedReasons[0] : null;
    const topReasonPct = topReason && active.length > 0 ? Math.round((topReason.count / active.length) * 100) : 0;

    return {
      total,
      activeCount: active.length,
      resolvedCount,
      resolvedPct: total > 0 ? Math.round((resolvedCount / total) * 100) : 0,
      dueCount,
      reasonCounts,
      topReason,
      topReasonPct,
    };
  }, [scopedErrors, todayIso]);

  // Pie data of causes (for active or all errors in filtered slice)
  const reasonPieData = useMemo(() => {
    const counts: Record<ErrorNote['reason'], number> = {
      desatencao: 0,
      lacuna: 0,
      interpretacao: 0,
      tempo: 0,
    };
    const pool = scopedErrors.filter((e) => !e.resolved);
    const source = pool.length > 0 ? pool : scopedErrors;
    for (const e of source) {
      counts[e.reason] = (counts[e.reason] ?? 0) + 1;
    }
    return REASONS_ORDER.map((r) => ({
      reason: r,
      name: REASON_META[r].label,
      short: REASON_META[r].short,
      value: counts[r],
      color: REASON_META[r].color,
    })).filter((d) => d.value > 0);
  }, [scopedErrors]);

  // Temporal evolution chart data (grouped by exam/origin unit or week)
  const evolutionChartData = useMemo(() => {
    type Bucket = {
      key: string;
      label: string;
      sortKey: string;
      desatencao: number;
      lacuna: number;
      interpretacao: number;
      tempo: number;
      total: number;
    };
    const buckets = new Map<string, Bucket>();

    for (const e of scopedErrors) {
      const dateStr = e.resolvedDate;
      let key: string;
      let label: string;
      let sortKey: string;

      if (evolutionMode === 'exam') {
        key = e.originUnitKey;
        const rawName = e.originUnitLabel || formatDateBR(dateStr).slice(0, 5);
        label = rawName.length > 18 ? `${rawName.slice(0, 18)}…` : rawName;
        sortKey = `${e.originUnitSortDate}:${e.originUnitKey}`;
      } else {
        const wk = getIsoWeekLabel(dateStr);
        key = `wk:${wk}`;
        label = wk;
        sortKey = dateStr.slice(0, 7) + ':' + wk;
      }

      const b = buckets.get(key) ?? {
        key,
        label,
        sortKey,
        desatencao: 0,
        lacuna: 0,
        interpretacao: 0,
        tempo: 0,
        total: 0,
      };
      b[e.reason] += 1;
      b.total += 1;
      buckets.set(key, b);
    }

    const maxPoints =
      evolutionMode === 'exam' && filters.recentExamsCount
        ? Math.max(12, filters.recentExamsCount)
        : 16;

    return Array.from(buckets.values())
      .sort((a, b) => a.sortKey.localeCompare(b.sortKey))
      .slice(-maxPoints);
  }, [scopedErrors, evolutionMode, filters.recentExamsCount]);

  // Area / Discipline stacked bar breakdown
  const areaBreakdownData = useMemo(() => {
    const map = new Map<
      string,
      {
        area: ExamArea;
        name: string;
        desatencao: number;
        lacuna: number;
        interpretacao: number;
        tempo: number;
        total: number;
      }
    >();

    for (const e of scopedErrors) {
      const meta = getExamBlockMeta(e.area);
      const entry = map.get(e.area) ?? {
        area: e.area,
        name: meta.short,
        desatencao: 0,
        lacuna: 0,
        interpretacao: 0,
        tempo: 0,
        total: 0,
      };
      entry[e.reason] += 1;
      entry.total += 1;
      map.set(e.area, entry);
    }

    return Array.from(map.values()).sort((a, b) => b.total - a.total);
  }, [scopedErrors]);

  // Ranking of critical topics
  const criticalTopicsRanking = useMemo(() => {
    const map = new Map<
      string,
      {
        topic: string;
        area: ExamArea;
        board: ExamBoard;
        count: number;
        resolvedCount: number;
        reasons: Record<ErrorNote['reason'], number>;
        exams: Set<string>;
        latestPlan: string | null;
      }
    >();

    for (const e of scopedErrors) {
      const cleanTitle = e.topic.replace(/\s*\(Q\.?\d+[A-D]?\)\s*$/i, '').trim() || e.topic;
      const key = `${e.area}::${cleanTitle.toLowerCase()}`;
      const cur = map.get(key) ?? {
        topic: cleanTitle,
        area: e.area,
        board: e.resolvedBoard,
        count: 0,
        resolvedCount: 0,
        reasons: { desatencao: 0, lacuna: 0, interpretacao: 0, tempo: 0 },
        exams: new Set<string>(),
        latestPlan: null,
      };
      cur.count += 1;
      if (e.resolved) cur.resolvedCount += 1;
      cur.reasons[e.reason] += 1;
      if (e.exam_name || e.origin) {
        const qSuffix = e.question_number ? ` Q.${e.question_number}` : '';
        cur.exams.add(`${e.exam_name || e.origin}${qSuffix}`);
      }
      if (!cur.latestPlan && e.action_plan) cur.latestPlan = e.action_plan;
      map.set(key, cur);
    }

    return Array.from(map.values())
      .map((item) => {
        const topReason = REASONS_ORDER.slice().sort((a, b) => item.reasons[b] - item.reasons[a])[0];
        return {
          ...item,
          topReason,
          examList: Array.from(item.exams).slice(0, 4),
        };
      })
      .sort((a, b) => b.count - a.count)
      .slice(0, 10);
  }, [scopedErrors]);

  // Globally filtered list used across Questões & Simulados
  const filteredErrors = scopedErrors;

  // Topic autocomplete suggestions from ENEM Anatomy & UniRV reports
  const topicSuggestions = useMemo(
    () => suggestTopicsForArea(formArea, formBoard),
    [formArea, formBoard]
  );

  // Scoped exams dropdown in modal
  const modalExamsList = useMemo(
    () => exams.filter((ex) => (ex.exam_board || 'ENEM') === formBoard),
    [exams, formBoard]
  );

  const openCreateModal = (prefillReason?: ErrorNote['reason']) => {
    const defaultBoard: ExamBoard = boardFilter === 'ALL' ? 'ENEM' : boardFilter;
    const defaultArea = getAreasForBoard(defaultBoard)[0] ?? 'MT';
    setEditingError(null);
    setFormBoard(defaultBoard);
    setFormArea(defaultArea);
    setFormExamId('');
    setFormOrigin('Lista de exercícios');
    setFormQuestionNum('');
    setFormTopic('');
    setFormSyllabusKey('');
    setFormSubjectId('');
    setFormReason(prefillReason ?? 'lacuna');
    setFormErrorDate(todayIso);
    setFormQuestionNote('');
    setFormActionPlan('');
    setFormResolution('');
    setFormCarelessEasy(false);
    setFormSolveTimeSec('');
    setQueuedUploadFiles([]);
    setModalOpen(true);
  };

  const openEditModal = (err: ErrorNote) => {
    const b = deriveBoardFromError(err.area, err.board, err.exam_board);
    setEditingError(err);
    setFormBoard(b);
    setFormArea(err.area);
    setFormExamId(err.exam_id ? String(err.exam_id) : '');
    setFormOrigin(err.origin);
    setFormQuestionNum(err.question_number ? String(err.question_number) : '');
    setFormTopic(err.topic);
    setFormSyllabusKey(err.syllabus_key ?? '');
    setFormSubjectId(err.subject_id ? String(err.subject_id) : '');
    setFormReason(err.reason);
    setFormErrorDate(err.error_date || err.exam_date || todayIso);
    setFormQuestionNote(err.question_note ?? '');
    setFormActionPlan(err.action_plan ?? '');
    setFormResolution(err.resolution ?? '');
    setFormCarelessEasy(Number(err.is_careless_easy ?? 0) === 1);
    setFormSolveTimeSec(err.solve_time_sec != null ? String(err.solve_time_sec) : '');
    setQueuedUploadFiles([]);
    setModalOpen(true);
  };

  const handleUploadErrorFiles = async (errorId: number, files: FileList | File[] | null) => {
    const arr = files ? Array.from(files) : [];
    if (arr.length === 0) return;
    setUploadingFiles(true);
    try {
      const fd = new FormData();
      arr.forEach((f) => fd.append('files', f));
      const added = await api.upload<ErrorFile[]>(`/errors/${errorId}/files`, fd);
      setEditingError((prev) =>
        prev && prev.id === errorId ? { ...prev, files: [...(prev.files ?? []), ...added] } : prev
      );
      bumpData();
      playSound('save_item');
      pushToast({ message: `${added.length} anexo(s) adicionado(s) ao erro.`, tone: 'success' });
    } catch (err) {
      pushToast({ message: (err as Error).message || 'Falha ao enviar anexo.', tone: 'error' });
    } finally {
      setUploadingFiles(false);
    }
  };

  const handleDeleteErrorFile = async (errorId: number, fileId: number) => {
    try {
      await api.del(`/errors/${errorId}/files/${fileId}`);
      setEditingError((prev) =>
        prev && prev.id === errorId
          ? { ...prev, files: (prev.files ?? []).filter((f) => f.id !== fileId) }
          : prev
      );
      bumpData();
      pushToast({ message: 'Anexo removido.', tone: 'info' });
    } catch {
      pushToast({ message: 'Falha ao remover anexo.', tone: 'error' });
    }
  };

  const handleSubmitForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formTopic.trim()) return;
    const parsedSolveSec =
      formSolveTimeSec.trim() !== '' && Number.isFinite(Number(formSolveTimeSec))
        ? Math.max(0, Math.round(Number(formSolveTimeSec)))
        : null;
    const payload = {
      origin: formOrigin.trim() || 'Simulado',
      exam_id: formExamId ? Number(formExamId) : null,
      board: formBoard,
      area: formArea,
      subject_id: formSubjectId ? Number(formSubjectId) : null,
      topic: formTopic.trim(),
      question_number: formQuestionNum ? Number(formQuestionNum) : null,
      syllabus_key: formSyllabusKey || null,
      reason: formReason,
      error_date: formErrorDate || todayIso,
      question_note: formQuestionNote.trim() || null,
      action_plan: formActionPlan.trim() || null,
      resolution: formResolution.trim() || null,
      is_careless_easy: formCarelessEasy ? 1 : 0,
      solve_time_sec: parsedSolveSec,
      triage_status: formActionPlan.trim() ? 'actionable' : 'triaged',
    };
    try {
      if (editingError) {
        await api.patch(`/errors/${editingError.id}`, payload);
        pushToast({ message: 'Registro atualizado na Central de Erros!', tone: 'success' });
      } else {
        const created = await api.post<ErrorNote>('/errors', payload);
        if (queuedUploadFiles.length > 0 && created?.id) {
          const fd = new FormData();
          queuedUploadFiles.forEach((f) => fd.append('files', f));
          await api.upload(`/errors/${created.id}/files`, fd);
        }
        pushToast({ message: 'Erro catalogado e agendado para revisão em 1 dia!', tone: 'success' });
      }
      playSound('save_item');
      setModalOpen(false);
      bumpData();
    } catch {
      pushToast({ message: 'Não foi possível salvar o registro de erro.', tone: 'error' });
    }
  };

  const handleToggleResolve = async (err: ErrorNote) => {
    try {
      const updated = await api.post<ErrorNote>(`/errors/${err.id}/resolve`);
      playSound('task_done');
      pushToast({
        message: updated.resolved ? 'Erro marcado como superado!' : 'Erro reaberto para acompanhamento.',
        tone: updated.resolved ? 'success' : 'info',
      });
      bumpData();
    } catch {
      pushToast({ message: 'Falha ao atualizar status.', tone: 'error' });
    }
  };

  const handleQuickReview = async (err: ErrorNote) => {
    try {
      const updated = await api.post<ErrorNote>(`/errors/${err.id}/review`);
      playSound('task_done');
      pushToast({
        message: `Revisão registrada! Próxima em ${updated.review_interval_days} dia(s).`,
        tone: 'success',
      });
      bumpData();
    } catch {
      pushToast({ message: 'Falha ao registrar revisão.', tone: 'error' });
    }
  };

  const handleCreateFlashcardFromError = async (err: ErrorNote) => {
    try {
      const res = await api.post<{ created: boolean; deck?: { title?: string } }>(`/flashcards/from-error/${err.id}`);
      playSound('save_item');
      pushToast({
        message: res.created
          ? `Flashcard criado em "${res.deck?.title || 'Erros'}"!`
          : `Este erro já possui flashcard em "${res.deck?.title || 'Erros'}".`,
        tone: res.created ? 'success' : 'info',
        actionLabel: 'Abrir Revisões',
        onAction: () => navigate('/revisoes'),
      });
      bumpData();
    } catch {
      pushToast({ message: 'Falha ao criar flashcard deste erro.', tone: 'error' });
    }
  };

  const handleSavePlanInline = async (err: ErrorNote) => {
    const nextPlan = (planDrafts[err.id] ?? '').trim();
    try {
      await api.patch(`/errors/${err.id}`, { action_plan: nextPlan || null });
      playSound('save_item');
      pushToast({ message: 'Plano de melhoria salvo!', tone: 'success' });
      bumpData();
    } catch {
      pushToast({ message: 'Falha ao salvar plano.', tone: 'error' });
    }
  };

  const handleDeleteError = async (id: number) => {
    await api.del(`/errors/${id}`);
    pushToast({ message: 'Erro movido para a lixeira.', tone: 'info' });
    bumpData();
  };

  const openOriginExam = (err: ErrorNote) => {
    if (!err.exam_id) return;
    if (err.session_kind === 'enem_past' || err.session_kind === 'unirv_past' || err.session_kind === 'ufg_past') {
      navigate('/enem');
      return;
    }
    navigate(`/simulados?open=${err.exam_id}`);
  };

  // Pending gabarito import helpers
  const openImportModal = () => {
    const nextDrafts: typeof importDrafts = {};
    for (const p of pendingExamErrors) {
      const key = `${p.exam_id}:${p.area}:${p.item_label ?? p.question_number}`;
      nextDrafts[key] = {
        selected: true,
        reason: 'lacuna',
        topic: '',
        syllabus_key: '',
        action_plan: '',
      };
    }
    setImportDrafts(nextDrafts);
    setSelectedImportExamId('ALL');
    setImportModalOpen(true);
  };

  const visiblePendingItems = useMemo(() => {
    if (selectedImportExamId === 'ALL') return pendingExamErrors;
    return pendingExamErrors.filter((p) => p.exam_id === selectedImportExamId);
  }, [pendingExamErrors, selectedImportExamId]);

  const pendingExamsDistinct = useMemo(() => {
    const map = new Map<number, { id: number; name: string; count: number }>();
    for (const p of pendingExamErrors) {
      const cur = map.get(p.exam_id) ?? { id: p.exam_id, name: p.exam_name, count: 0 };
      cur.count += 1;
      map.set(p.exam_id, cur);
    }
    return Array.from(map.values());
  }, [pendingExamErrors]);

  const handleConfirmImportPending = async () => {
    const chosen = visiblePendingItems.filter((p) => {
      const k = `${p.exam_id}:${p.area}:${p.item_label ?? p.question_number}`;
      return importDrafts[k]?.selected;
    });
    if (chosen.length === 0) return;

    setImporting(true);
    try {
      // Group by (exam_id, area)
      const groups = new Map<string, PendingExamErrorItem[]>();
      for (const item of chosen) {
        const gk = `${item.exam_id}:${item.area}`;
        const arr = groups.get(gk) ?? [];
        arr.push(item);
        groups.set(gk, arr);
      }

      for (const [, groupItems] of groups.entries()) {
        const first = groupItems[0];
        await api.post('/errors/batch', {
          origin: first.exam_name,
          exam_id: first.exam_id,
          board: first.exam_board,
          area: first.area,
          error_date: first.exam_date,
          items: groupItems.map((it) => {
            const k = `${it.exam_id}:${it.area}:${it.item_label ?? it.question_number}`;
            const d = importDrafts[k];
            return {
              questionNumber: it.question_number,
              itemLabel: it.item_label,
              choice: it.choice,
              topic: d?.topic || undefined,
              syllabus_key: d?.syllabus_key || null,
              reason: d?.reason || 'lacuna',
              action_plan: d?.action_plan || null,
            };
          }),
        });
      }

      playSound('save_item');
      pushToast({ message: `${chosen.length} erro(s) importados dos simulados e provas!`, tone: 'success' });
      setImportModalOpen(false);
      bumpData();
    } catch {
      pushToast({ message: 'Erro ao importar questões dos simulados.', tone: 'error' });
    } finally {
      setImporting(false);
    }
  };

  const untriagedQueue = useMemo(
    () => scopedErrors.filter((e) => !e.resolved && (e.triage_status ?? 'pending') === 'pending'),
    [scopedErrors]
  );

  const currentTriageError = untriagedQueue[triageIndex] ?? untriagedQueue[0] ?? null;

  const openTriageWorkflow = () => {
    const first = untriagedQueue[0];
    if (!first) return;
    setTriageIndex(0);
    setTriageReason(first.reason);
    setTriageCareless(Number(first.is_careless_easy ?? 0) === 1);
    setTriageSolveSec(first.solve_time_sec != null ? String(first.solve_time_sec) : '');
    setTriageActionPlan(first.action_plan ?? '');
    setTriageOpen(true);
  };

  const syncTriageDraftForItem = (item: ErrorNote | undefined) => {
    if (!item) return;
    setTriageReason(item.reason);
    setTriageCareless(Number(item.is_careless_easy ?? 0) === 1);
    setTriageSolveSec(item.solve_time_sec != null ? String(item.solve_time_sec) : '');
    setTriageActionPlan(item.action_plan ?? '');
  };

  const handleSaveTriageStep = async (markResolved = false) => {
    if (!currentTriageError) return;
    setTriageSaving(true);
    try {
      const nextStatus = markResolved
        ? 'resolved'
        : triageActionPlan.trim()
          ? 'actionable'
          : 'triaged';
      await api.patch(`/errors/${currentTriageError.id}`, {
        reason: triageReason,
        is_careless_easy: triageCareless ? 1 : 0,
        solve_time_sec: triageSolveSec.trim() ? Number(triageSolveSec) : null,
        action_plan: triageActionPlan.trim() || null,
        resolved: markResolved ? 1 : 0,
        triage_status: nextStatus,
      });
      playSound('task_done');
      const remainingAfter = untriagedQueue.filter((x) => x.id !== currentTriageError.id);
      bumpData();
      if (remainingAfter.length === 0) {
        setTriageOpen(false);
        pushToast({ message: 'Triagem concluída! Todos os erros pendentes foram classificados.', tone: 'success' });
      } else {
        setTriageIndex(0);
        syncTriageDraftForItem(remainingAfter[0]);
      }
    } catch {
      pushToast({ message: 'Falha ao salvar triagem do erro.', tone: 'error' });
    } finally {
      setTriageSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-display font-bold tracking-tight">Central de Análise de Erros & Evolução</h1>
          <p className="text-xs text-[var(--text-secondary)] mt-0.5">
            Descubra por que você erra em cada simulado (atenção, teoria, interpretação ou tempo), acompanhe sua evolução e execute planos de melhoria.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {untriagedQueue.length > 0 && (
            <button
              type="button"
              onClick={openTriageWorkflow}
              className="px-3.5 py-2 rounded-full bg-[var(--surface-1)] border border-[#F59E0B]/50 text-xs font-semibold text-[#F59E0B] hover:bg-[#F59E0B]/10 transition-colors flex items-center gap-1.5 whitespace-nowrap"
            >
              <Zap className="w-3.5 h-3.5" />
              Triagem rápida ({untriagedQueue.length})
            </button>
          )}
          {pendingExamErrors.length > 0 && (
            <button
              type="button"
              onClick={openImportModal}
              className="px-3.5 py-2 rounded-full bg-[var(--surface-1)] border border-[var(--accent)]/45 text-xs font-semibold text-[var(--accent)] hover:bg-[var(--accent-soft)] transition-colors flex items-center gap-1.5 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              Puxar erros dos simulados ({pendingExamErrors.length})
            </button>
          )}
          <button
            type="button"
            onClick={() => openCreateModal()}
            className="px-4 py-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap"
          >
            <Plus className="w-4 h-4" /> Registrar erro
          </button>
        </div>
      </div>

      {/* Board + View Switchers */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="p-1 rounded-full bg-[var(--surface-1)] border border-[var(--border-hairline)] text-xs">
          <SegmentedPills
            groupId="errors-board-filter"
            value={boardFilter}
            onChange={(b) => updateFilter('board', b)}
            buttonClassName="px-3.5 py-1.5"
            options={[
              { value: 'ALL' as BoardFilter, label: 'Todas as Bancas' },
              { value: 'ENEM' as BoardFilter, label: 'ENEM' },
              { value: 'UNIRV' as BoardFilter, label: 'UniRV' },
              { value: 'UFG' as BoardFilter, label: 'UFG' },
              { value: 'FUVEST' as BoardFilter, label: 'FUVEST' },
            ]}
          />
        </div>

        <div className="p-1 rounded-full bg-[var(--surface-1)] border border-[var(--border-hairline)] text-xs">
          <SegmentedPills
            groupId="errors-view-tab"
            value={activeTab}
            onChange={(t) => setActiveTab(t)}
            buttonClassName="px-3.5 py-1.5"
            options={[
              { value: 'diagnostico' as ErrorsTab, label: 'Diagnóstico & Evolução' },
              { value: 'questoes' as ErrorsTab, label: `Questões & Simulados (${scopedErrors.length})` },
              { value: 'planos' as ErrorsTab, label: 'Planos de Melhoria' },
              { value: 'mentor' as ErrorsTab, label: 'Mentor' },
            ]}
          />
        </div>
      </div>

      {/* Global Multi-Criteria Filter Bar */}
      <div className="rounded-[20px] liquid-glass p-4 space-y-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="w-4 h-4 text-[var(--text-tertiary)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={filters.search}
              onChange={(e) => updateFilter('search', e.target.value)}
              placeholder="Buscar assunto, simulado, nº da questão, anotação ou plano..."
              className="w-full pl-9 pr-3 py-2 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] text-xs"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="text-[11px] text-[var(--text-secondary)] font-mono-tabular whitespace-nowrap">
              {scopedErrors.length} de {boardErrors.length} erro(s)
              {filters.recentExamsCount && filterResult.allUnitsInPool.length > 0
                ? ` · ${filterResult.selectedUnits.length}/${filterResult.allUnitsInPool.length} simulado(s)/prova(s)`
                : ''}
            </span>

            {activeFilterCount > 0 && (
              <button
                type="button"
                onClick={() => resetAllFilters(true)}
                className="px-3 py-1.5 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] text-xs font-medium text-[var(--accent)] hover:bg-[var(--accent-soft)] transition-colors flex items-center gap-1 whitespace-nowrap"
              >
                <X className="w-3.5 h-3.5" />
                Limpar filtros ({activeFilterCount})
              </button>
            )}

            <button
              type="button"
              onClick={() => setFiltersExpanded((v) => !v)}
              className={`px-3 py-1.5 rounded-xl border text-xs font-medium transition-colors flex items-center gap-1.5 whitespace-nowrap ${
                filtersExpanded || activeFilterCount > 0
                  ? 'bg-[var(--accent-soft)] border-[var(--accent)]/40 text-[var(--accent)]'
                  : 'bg-[var(--surface-2)] border-[var(--border-hairline)] text-[var(--text-secondary)]'
              }`}
            >
              <Filter className="w-3.5 h-3.5" />
              {filtersExpanded ? 'Recolher filtros' : `Filtros${activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}`}
            </button>
          </div>
        </div>

        {filtersExpanded && (
          <div className="space-y-3 pt-2 border-t border-[var(--border-hairline)]">
            {/* Row 1: Tipo de Origem, Últimos N Simulados/Provas, Simulado específico, Período */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
              <div>
                <label className="block text-[11px] text-[var(--text-tertiary)] mb-1">
                  Tipo de simulado / prova
                </label>
                <LiquidSelect
                  ariaLabel="Filtrar por tipo de origem"
                  compact
                  className="w-full text-xs"
                  value={filters.originType}
                  onChange={(v) => {
                    updateFilter('originType', v as ErrorOriginTypeFilter);
                  }}
                  options={[
                    { value: 'ALL', label: 'Todos os tipos' },
                    { value: 'custom', label: 'Simulados Autorais' },
                    { value: 'past_all', label: 'Provas Antigas (Todas)' },
                    { value: 'enem_past', label: 'Provas Antigas ENEM' },
                    { value: 'unirv_past', label: 'Provas Antigas UniRV' },
                    { value: 'ufg_past', label: 'Provas Antigas UFG' },
                    { value: 'fuvest_past', label: 'Provas Antigas FUVEST' },
                    { value: 'all_exams', label: 'Todos Simulados & Provas' },
                    { value: 'standalone', label: 'Avulsos / Listas' },
                  ]}
                />
              </div>

              <div>
                <label className="block text-[11px] text-[var(--text-tertiary)] mb-1">
                  Recorte dos últimos N simulados
                </label>
                <div className="flex items-center gap-1.5">
                  <LiquidSelect
                    ariaLabel="Filtrar pelos últimos N simulados ou provas"
                    compact
                    className="flex-1 min-w-0 text-xs"
                    value={recentSelectMode}
                    onChange={(v) => {
                      const mode = v as typeof recentSelectMode;
                      setRecentSelectMode(mode);
                      if (mode === 'ALL') {
                        updateFilter('recentExamsCount', null);
                      } else if (mode === 'custom') {
                        const parsed = Math.max(1, parseInt(customRecentStr, 10) || 4);
                        setCustomRecentStr(String(parsed));
                        updateFilter('recentExamsCount', parsed);
                      } else {
                        updateFilter('recentExamsCount', Number(mode));
                      }
                      if (mode !== 'ALL' && filters.originUnitKey) {
                        updateFilter('originUnitKey', '');
                      }
                    }}
                    options={[
                      { value: 'ALL', label: 'Todos os registrados' },
                      { value: '1', label: 'Último (1)' },
                      { value: '2', label: 'Últimos 2' },
                      { value: '3', label: 'Últimos 3' },
                      { value: '5', label: 'Últimos 5' },
                      { value: '10', label: 'Últimos 10' },
                      { value: 'custom', label: 'Quantidade personalizada…' },
                    ]}
                  />
                  {recentSelectMode === 'custom' && (
                    <input
                      type="number"
                      min={1}
                      max={999}
                      aria-label="Quantidade personalizada de últimos simulados"
                      value={customRecentStr}
                      onChange={(e) => {
                        const raw = e.target.value;
                        setCustomRecentStr(raw);
                        const parsed = parseInt(raw, 10);
                        if (Number.isFinite(parsed) && parsed >= 1) {
                          updateFilter('recentExamsCount', parsed);
                        }
                      }}
                      className="w-16 px-2 py-1.5 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] text-xs font-mono-tabular text-center"
                    />
                  )}
                </div>
              </div>

              <div>
                <label className="block text-[11px] text-[var(--text-tertiary)] mb-1">
                  Simulado / Origem específica
                </label>
                <LiquidSelect
                  ariaLabel="Filtrar por simulado ou origem específica"
                  compact
                  className="w-full text-xs"
                  value={filters.originUnitKey}
                  onChange={(v) => updateFilter('originUnitKey', v)}
                  options={[
                    {
                      value: '',
                      label: `Todos (${filterResult.availableOriginUnits.length} origens)`,
                    },
                    ...filterResult.availableOriginUnits.map((u) => ({
                      value: u.key,
                      label: `${u.label} (${formatDateBR(u.sortDate).slice(0, 5)} · ${u.errorCount})`,
                    })),
                  ]}
                />
              </div>

              <div>
                <label className="block text-[11px] text-[var(--text-tertiary)] mb-1">
                  Período / Data do erro
                </label>
                <LiquidSelect
                  ariaLabel="Filtrar por período"
                  compact
                  className="w-full text-xs"
                  value={filters.period}
                  onChange={(v) => updateFilter('period', v as ErrorPeriodFilter)}
                  options={[
                    { value: 'ALL', label: 'Todo período' },
                    { value: 'today', label: 'Hoje' },
                    { value: '7d', label: 'Últimos 7 dias' },
                    { value: '30d', label: 'Últimos 30 dias' },
                    { value: '90d', label: 'Últimos 90 dias' },
                    { value: 'custom', label: 'Intervalo personalizado…' },
                  ]}
                />
              </div>
            </div>

            {filters.period === 'custom' && (
              <div className="flex flex-wrap items-center gap-2.5 text-xs">
                <span className="text-[11px] text-[var(--text-secondary)] flex items-center gap-1">
                  <Calendar className="w-3.5 h-3.5" /> Intervalo:
                </span>
                <LiquidDatePicker
                  compact
                  ariaLabel="Data inicial"
                  value={filters.dateFrom}
                  onChange={(iso) => updateFilter('dateFrom', iso)}
                />
                <span className="text-[var(--text-tertiary)]">até</span>
                <LiquidDatePicker
                  compact
                  ariaLabel="Data final"
                  value={filters.dateTo}
                  onChange={(iso) => updateFilter('dateTo', iso)}
                />
              </div>
            )}

            {/* Row 2: Área, Matéria, Motivo, Dificuldade, Situação, Plano */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
              <div>
                <label className="block text-[11px] text-[var(--text-tertiary)] mb-1">Área / Disciplina</label>
                <LiquidSelect
                  ariaLabel="Filtrar por área"
                  compact
                  className="w-full text-xs"
                  value={filters.area}
                  onChange={(v) => updateFilter('area', v)}
                  options={[
                    { value: '', label: 'Todas as áreas' },
                    ...getAreasForBoard(boardFilter).map((a) => {
                      const meta = getExamBlockMeta(a);
                      return { value: a, label: `${meta.board} · ${meta.short}`, dotColor: meta.color };
                    }),
                  ]}
                />
              </div>

              <div>
                <label className="block text-[11px] text-[var(--text-tertiary)] mb-1">Matéria vinculada</label>
                <LiquidSelect
                  ariaLabel="Filtrar por matéria"
                  compact
                  className="w-full text-xs"
                  value={filters.subjectId}
                  onChange={(v) => updateFilter('subjectId', v)}
                  options={[
                    { value: '', label: 'Todas as matérias' },
                    { value: 'none', label: 'Sem matéria vinculada' },
                    ...subjects.map((s) => ({ value: String(s.id), label: s.name, dotColor: s.color })),
                  ]}
                />
              </div>

              <div>
                <label className="block text-[11px] text-[var(--text-tertiary)] mb-1">Motivo do erro</label>
                <LiquidSelect
                  ariaLabel="Filtrar por motivo"
                  compact
                  className="w-full text-xs"
                  value={filters.reason}
                  onChange={(v) => updateFilter('reason', v)}
                  options={[
                    { value: '', label: 'Todos os motivos' },
                    ...REASONS_ORDER.map((r) => ({
                      value: r,
                      label: REASON_META[r].label,
                      dotColor: REASON_META[r].color,
                    })),
                  ]}
                />
              </div>

              <div>
                <label className="block text-[11px] text-[var(--text-tertiary)] mb-1">Dificuldade (Banco)</label>
                <LiquidSelect
                  ariaLabel="Filtrar por dificuldade"
                  compact
                  className="w-full text-xs"
                  value={filters.difficulty}
                  onChange={(v) =>
                    updateFilter('difficulty', v as '' | 'facil' | 'media' | 'dificil' | 'erro_base')
                  }
                  options={[
                    { value: '', label: 'Todas dificuldades' },
                    { value: 'erro_base', label: 'Erro de base (Fácil)', dotColor: '#EF4444' },
                    { value: 'facil', label: 'Fácil', dotColor: '#22C55E' },
                    { value: 'media', label: 'Média', dotColor: '#F59E0B' },
                    { value: 'dificil', label: 'Difícil', dotColor: '#EF4444' },
                  ]}
                />
              </div>

              <div>
                <label className="block text-[11px] text-[var(--text-tertiary)] mb-1">Situação</label>
                <LiquidSelect
                  ariaLabel="Filtrar por situação"
                  compact
                  className="w-full text-xs"
                  value={filters.status}
                  onChange={(v) => updateFilter('status', v as ErrorStatusFilter)}
                  options={[
                    { value: 'all', label: 'Todas situações' },
                    { value: 'active', label: 'Ativos' },
                    { value: 'untriaged', label: 'A triar' },
                    { value: 'due', label: 'Para revisar hoje' },
                    { value: 'resolved', label: 'Superados' },
                  ]}
                />
              </div>

              <div>
                <label className="block text-[11px] text-[var(--text-tertiary)] mb-1">Plano de ação</label>
                <LiquidSelect
                  ariaLabel="Filtrar por plano de ação"
                  compact
                  className="w-full text-xs"
                  value={filters.planFilter}
                  onChange={(v) => updateFilter('planFilter', v as ErrorPlanFilter)}
                  options={[
                    { value: 'all', label: 'Com ou sem plano' },
                    { value: 'with_plan', label: 'Com plano preenchido' },
                    { value: 'without_plan', label: 'Sem plano preenchido' },
                  ]}
                />
              </div>
            </div>

            {/* Row 3: Dia da semana + Recorte dos últimos N simulados incluídos */}
            <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] text-[var(--text-secondary)] font-medium whitespace-nowrap">
                  Dia da semana:
                </span>
                <div className="inline-flex flex-wrap items-center gap-0.5 p-0.5 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)]">
                  <button
                    type="button"
                    onClick={() => updateFilter('weekdays', [])}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-medium transition-colors ${
                      filters.weekdays.length === 0
                        ? 'bg-[var(--surface-1)] text-[var(--text-primary)] shadow-sm'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    Todos
                  </button>
                  {WEEKDAY_FILTER_OPTIONS.map((wd) => {
                    const selected = filters.weekdays.includes(wd.value);
                    return (
                      <button
                        key={wd.value}
                        type="button"
                        title={wd.label}
                        aria-pressed={selected}
                        onClick={() => {
                          const next = selected
                            ? filters.weekdays.filter((d) => d !== wd.value)
                            : [...filters.weekdays, wd.value].sort((a, b) => a - b);
                          updateFilter('weekdays', next);
                        }}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-medium transition-colors ${
                          selected
                            ? 'bg-[var(--accent)] text-[var(--accent-fg)] shadow-sm'
                            : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        {wd.short}
                      </button>
                    );
                  })}
                </div>
              </div>

              {filters.recentExamsCount && filterResult.selectedUnits.length > 0 && !filters.originUnitKey && (
                <div className="text-[11px] text-[var(--text-secondary)] truncate max-w-full">
                  <span className="font-semibold text-[var(--accent)]">
                    Últimos {filterResult.selectedUnits.length}:
                  </span>{' '}
                  {filterResult.selectedUnits
                    .slice(0, 4)
                    .map((u) => `${u.label} (${formatDateBR(u.sortDate).slice(0, 5)})`)
                    .join(' · ')}
                  {filterResult.selectedUnits.length > 4
                    ? ` +${filterResult.selectedUnits.length - 4}`
                    : ''}
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-[20px] liquid-glass p-4">
          <div className="text-[11px] text-[var(--text-secondary)]">Erros ativos (para vencer)</div>
          <div className="flex items-baseline gap-2 mt-1 font-mono-tabular">
            <span className="text-2xl font-bold">{metrics.activeCount}</span>
            <span className="text-xs text-[var(--text-tertiary)]">de {metrics.total} totais</span>
          </div>
        </div>

        <div className="rounded-[20px] liquid-glass p-4">
          <div className="text-[11px] text-[var(--text-secondary)]">Para revisar hoje (SRS)</div>
          <div className="flex items-baseline gap-2 mt-1 font-mono-tabular">
            <span className="text-2xl font-bold text-[var(--accent)]">{metrics.dueCount}</span>
            <span className="text-xs text-[var(--text-tertiary)]">ciclo 1 → 7 → 30d</span>
          </div>
        </div>

        <div className="rounded-[20px] liquid-glass p-4">
          <div className="text-[11px] text-[var(--text-secondary)]">Erros superados</div>
          <div className="flex items-baseline gap-2 mt-1 font-mono-tabular">
            <span className="text-2xl font-bold text-[#16A34A]">{metrics.resolvedPct}%</span>
            <span className="text-xs text-[var(--text-tertiary)]">{metrics.resolvedCount} resolvidos</span>
          </div>
        </div>

        <div className="rounded-[20px] liquid-glass p-4">
          <div className="text-[11px] text-[var(--text-secondary)]">Principal causa atual</div>
          {metrics.topReason ? (
            <>
              <div className="flex items-baseline gap-2 mt-1">
                <span className="text-lg font-bold truncate" style={{ color: REASON_META[metrics.topReason.reason].color }}>
                  {REASON_META[metrics.topReason.reason].short}
                </span>
                <span className="text-xs font-mono-tabular text-[var(--text-tertiary)]">
                  {metrics.topReasonPct}%
                </span>
              </div>
              <div className="text-[11px] text-[var(--text-secondary)] truncate mt-0.5">
                {REASON_META[metrics.topReason.reason].label}
              </div>
            </>
          ) : (
            <div className="text-sm font-semibold text-[var(--text-tertiary)] mt-1.5">Sem erros ativos</div>
          )}
        </div>
      </div>

      {/* ============================================================ */}
      {/* TAB 1: DIAGNÓSTICO & EVOLUÇÃO                                */}
      {/* ============================================================ */}
      {activeTab === 'diagnostico' && (
        <>
          {boardErrors.length === 0 ? (
            <div className="rounded-[22px] liquid-glass p-10 text-center space-y-3">
              <p className="text-sm text-[var(--text-secondary)]">
                Ainda não há erros catalogados {boardFilter === 'ALL' ? '' : `para ${boardFilter}`}.
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2">
                {pendingExamErrors.length > 0 && (
                  <button
                    type="button"
                    onClick={openImportModal}
                    className="px-4 py-2 rounded-full bg-[var(--surface-2)] text-xs font-semibold text-[var(--accent)]"
                  >
                    Puxar {pendingExamErrors.length} erro(s) dos gabaritos
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => openCreateModal()}
                  className="px-4 py-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold"
                >
                  Registrar primeiro erro
                </button>
              </div>
            </div>
          ) : scopedErrors.length === 0 ? (
            <div className="rounded-[22px] liquid-glass p-10 text-center space-y-3">
              <p className="text-sm text-[var(--text-secondary)]">
                Nenhum erro encontrado no recorte de filtros atual.
              </p>
              <button
                type="button"
                onClick={() => resetAllFilters(true)}
                className="px-4 py-2 rounded-full bg-[var(--surface-2)] text-xs font-semibold text-[var(--accent)]"
              >
                Limpar filtros e mostrar todos
              </button>
            </div>
          ) : (
            <div className="space-y-5">
              {/* Row 1: Cause Pie + Temporal Evolution */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
                {/* Pie of Causes */}
                <div className="lg:col-span-5 rounded-[22px] liquid-glass p-5 space-y-4">
                  <div>
                    <h2 className="text-base font-display font-bold">Por que você está errando?</h2>
                    <p className="text-xs text-[var(--text-secondary)]">
                      Proporção entre atenção, lacuna teórica, interpretação e tempo.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-center">
                    <div className="sm:col-span-6 h-52">
                      <ResponsiveContainer width="100%" height="100%">
                        <PieChart>
                          <Pie
                            data={reasonPieData}
                            dataKey="value"
                            nameKey="name"
                            cx="50%"
                            cy="50%"
                            innerRadius={44}
                            outerRadius={78}
                            paddingAngle={3}
                            isAnimationActive={false}
                            onClick={(entry) => {
                              const item = entry as unknown as {
                                reason?: ErrorNote['reason'];
                                payload?: { reason?: ErrorNote['reason'] };
                              };
                              const reason = item?.reason ?? item?.payload?.reason;
                              if (reason) {
                                updateFilter('reason', String(reason));
                                setActiveTab('questoes');
                              }
                            }}
                            className="cursor-pointer outline-none"
                          >
                            {reasonPieData.map((entry) => (
                              <Cell key={entry.reason} fill={entry.color} stroke="var(--surface-1)" strokeWidth={1.5} />
                            ))}
                          </Pie>
                          <Tooltip content={<ErrorsChartTooltip />} />
                        </PieChart>
                      </ResponsiveContainer>
                    </div>

                    <div className="sm:col-span-6 space-y-2">
                      {REASONS_ORDER.map((r) => {
                        const meta = REASON_META[r];
                        const count = metrics.reasonCounts[r] ?? 0;
                        const pct = metrics.activeCount > 0 ? Math.round((count / metrics.activeCount) * 100) : 0;
                        return (
                          <button
                            key={r}
                            type="button"
                            onClick={() => {
                              updateFilter('reason', r);
                              setActiveTab('questoes');
                            }}
                            className="w-full text-left px-2.5 py-2 rounded-xl bg-[var(--surface-2)]/70 hover:bg-[var(--surface-2)] transition-colors flex items-center justify-between gap-2"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: meta.color }} />
                              <span className="text-xs font-medium truncate">{meta.short}</span>
                            </div>
                            <span className="text-xs font-mono-tabular font-bold shrink-0">
                              {count} <span className="text-[var(--text-tertiary)] font-normal">({pct}%)</span>
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* Evolution over Exams / Weeks */}
                <div className="lg:col-span-7 rounded-[22px] liquid-glass p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="text-base font-display font-bold">Evolução dos Motivos de Erro</h2>
                      <p className="text-xs text-[var(--text-secondary)]">
                        Veja se os erros de atenção estão caindo de um simulado ou semana para a seguinte.
                      </p>
                    </div>

                    <div className="flex items-center gap-1 p-1 rounded-lg bg-[var(--surface-2)] text-xs">
                      <button
                        type="button"
                        onClick={() => setEvolutionMode('exam')}
                        className={`px-2.5 py-1 rounded-md font-medium whitespace-nowrap ${
                          evolutionMode === 'exam' ? 'bg-[var(--surface-1)] text-[var(--text-primary)] shadow-sm' : 'text-[var(--text-secondary)]'
                        }`}
                      >
                        Por Simulado/Prova
                      </button>
                      <button
                        type="button"
                        onClick={() => setEvolutionMode('week')}
                        className={`px-2.5 py-1 rounded-md font-medium whitespace-nowrap ${
                          evolutionMode === 'week' ? 'bg-[var(--surface-1)] text-[var(--text-primary)] shadow-sm' : 'text-[var(--text-secondary)]'
                        }`}
                      >
                        Por Semana
                      </button>
                    </div>
                  </div>

                  <div className="h-56">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={evolutionChartData} margin={{ top: 8, right: 12, left: -20, bottom: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="var(--border-hairline)" vertical={false} />
                        <XAxis dataKey="label" tick={{ fill: 'var(--text-tertiary)', fontSize: 10 }} axisLine={false} tickLine={false} />
                        <YAxis allowDecimals={false} tick={{ fill: 'var(--text-tertiary)', fontSize: 10 }} axisLine={false} tickLine={false} />
                        <Tooltip content={<ErrorsChartTooltip />} />
                        <Legend wrapperStyle={{ fontSize: 11 }} />
                        {REASONS_ORDER.map((r) => (
                          <Line
                            key={r}
                            type="monotone"
                            dataKey={r}
                            name={REASON_META[r].short}
                            stroke={REASON_META[r].color}
                            strokeWidth={2.2}
                            dot={{ r: 3 }}
                            activeDot={{ r: 5 }}
                          />
                        ))}
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </div>

              {/* Row 2: Stacked Bar by Area/Discipline + Critical Topics Ranking */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
                <div className="lg:col-span-6 rounded-[22px] liquid-glass p-5 space-y-4">
                  <div>
                    <h2 className="text-base font-display font-bold">Erros por Área / Disciplina</h2>
                    <p className="text-xs text-[var(--text-secondary)]">
                      Onde seus erros se concentram e qual causa predomina em cada matéria.
                    </p>
                  </div>

                  <div className="h-64">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={areaBreakdownData} margin={{ top: 8, right: 12, left: -20, bottom: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="var(--border-hairline)" vertical={false} />
                        <XAxis dataKey="name" tick={{ fill: 'var(--text-secondary)', fontSize: 11 }} axisLine={false} tickLine={false} />
                        <YAxis allowDecimals={false} tick={{ fill: 'var(--text-tertiary)', fontSize: 10 }} axisLine={false} tickLine={false} />
                        <Tooltip content={<ErrorsChartTooltip />} />
                        <Legend wrapperStyle={{ fontSize: 11 }} />
                        {REASONS_ORDER.map((r) => (
                          <Bar
                            key={r}
                            dataKey={r}
                            stackId="a"
                            name={REASON_META[r].short}
                            fill={REASON_META[r].color}
                          />
                        ))}
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                {/* Critical Topics Ranking */}
                <div className="lg:col-span-6 rounded-[22px] liquid-glass p-5 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h2 className="text-base font-display font-bold">Ranking de Assuntos Críticos</h2>
                      <p className="text-xs text-[var(--text-secondary)]">
                        Tópicos com maior recorrência de erros e seus simulados de origem.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => navigate('/conteudos')}
                      className="text-xs font-medium text-[var(--accent)] hover:underline flex items-center gap-1 whitespace-nowrap"
                    >
                      Abrir Conteúdos <ArrowUpRight className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <div className="divide-y divide-[var(--border-hairline)] max-h-64 overflow-y-auto pr-1">
                    {criticalTopicsRanking.map((item, idx) => {
                      const meta = getExamBlockMeta(item.area);
                      const reasonInfo = REASON_META[item.topReason];
                      return (
                        <div key={`${item.area}:${item.topic}`} className="py-2.5 flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="text-[11px] font-mono-tabular font-bold text-[var(--text-tertiary)]">
                                {String(idx + 1).padStart(2, '0')}.
                              </span>
                              <span className="text-xs font-semibold truncate">{item.topic}</span>
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--text-tertiary)] mt-0.5 pl-5">
                              <span>{item.board} · {meta.short}</span>
                              <span aria-hidden="true">·</span>
                              <span style={{ color: reasonInfo.color }} className="font-medium">
                                Predomina: {reasonInfo.short}
                              </span>
                              {item.examList.length > 0 && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="truncate max-w-[220px]">{item.examList.join(', ')}</span>
                                </>
                              )}
                            </div>
                          </div>
                          <div className="text-right shrink-0 font-mono-tabular">
                            <div className="text-sm font-bold">{item.count}</div>
                            <div className="text-[10px] text-[var(--text-tertiary)]">
                              {item.resolvedCount}/{item.count} sup.
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
          )}
        </>
      )}

      {/* ============================================================ */}
      {/* TAB 2: QUESTÕES & SIMULADOS                                  */}
      {/* ============================================================ */}
      {activeTab === 'questoes' && (
        <div className="space-y-4">
          {/* Errors List */}
          {loading ? (
            <div className="py-10 text-center text-xs text-[var(--text-tertiary)]">Carregando erros...</div>
          ) : filteredErrors.length === 0 ? (
            <div className="rounded-[20px] liquid-glass p-8 text-center space-y-2">
              <p className="text-sm text-[var(--text-secondary)]">Nenhum erro encontrado com os filtros selecionados.</p>
              {activeFilterCount > 0 && (
                <button
                  type="button"
                  onClick={() => resetAllFilters(true)}
                  className="px-3.5 py-1.5 rounded-lg bg-[var(--surface-2)] text-xs font-medium text-[var(--accent)]"
                >
                  Mostrar todos os erros
                </button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {filteredErrors.map((err) => {
                const areaMeta = getExamBlockMeta(err.area);
                const rMeta = REASON_META[err.reason];
                const isDue = !err.resolved && (!err.next_review_date || err.next_review_date <= todayIso);

                return (
                  <div
                    key={err.id}
                    className={`rounded-[20px] liquid-glass p-4 space-y-3 transition-opacity ${
                      err.resolved ? 'opacity-70' : ''
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        {/* Clean unboxed metadata line */}
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--text-tertiary)]">
                          <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: areaMeta.color }} />
                          <span className="font-semibold text-[var(--text-secondary)]">
                            {err.resolvedBoard} · {areaMeta.short}
                          </span>
                          {err.question_number && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono-tabular font-semibold text-[var(--text-primary)]">
                                Q.{String(err.question_number).padStart(2, '0')}
                              </span>
                            </>
                          )}
                          <span aria-hidden="true">·</span>
                          <span className="font-mono-tabular">
                            {formatShortDayTitle(err.resolvedDate)}/{err.resolvedDate.slice(0, 4)}
                          </span>
                        </div>

                        <h3 className={`text-sm font-semibold mt-1 ${err.resolved ? 'line-through' : ''}`}>
                          {err.topic}
                        </h3>

                        <div className="mt-1 flex flex-wrap items-center gap-2 text-xs">
                          {err.exam_id ? (
                            <button
                              type="button"
                              onClick={() => openOriginExam(err)}
                              className="text-[var(--accent)] hover:underline inline-flex items-center gap-1 font-medium"
                            >
                              {err.exam_name || err.origin}
                              <ExternalLink className="w-3 h-3" />
                            </button>
                          ) : (
                            <span className="text-[var(--text-secondary)]">{err.origin}</span>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          title={err.resolved ? 'Reabrir erro' : 'Marcar como superado'}
                          onClick={() => handleToggleResolve(err)}
                          className={`p-1.5 rounded-lg transition-colors ${
                            err.resolved
                              ? 'text-[#16A34A] bg-[#16A34A]/10'
                              : 'text-[var(--text-tertiary)] hover:text-[#16A34A]'
                          }`}
                        >
                          <CheckCircle2 className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          aria-label={`Editar erro ${err.topic}`}
                          onClick={() => openEditModal(err)}
                          className="p-1.5 rounded-lg text-[var(--text-tertiary)] hover:text-[var(--text-primary)]"
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          aria-label="Excluir erro"
                          onClick={() => handleDeleteError(err.id)}
                          className="p-1.5 rounded-lg text-[var(--text-tertiary)] hover:text-[var(--semantic-error)]"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[var(--text-secondary)]">
                          Motivo:{' '}
                          <strong style={{ color: rMeta.color }}>{rMeta.label}</strong>
                        </span>
                        {err.sub_reason && getSubReasonLabel(err.reason, err.sub_reason) && (
                          <span className="px-2 py-0.5 rounded-full bg-[var(--surface-2)] border border-[var(--border-hairline)] text-[10px] text-[var(--text-secondary)]">
                            {getSubReasonLabel(err.reason, err.sub_reason)}
                          </span>
                        )}
                        {Number(err.mentor_level ?? 0) > 1 && (
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                              err.mentor_level === 3
                                ? 'bg-[#DC2626]/12 text-[#DC2626] border-[#DC2626]/30'
                                : 'bg-[#F59E0B]/12 text-[#F59E0B] border-[#F59E0B]/30'
                            }`}
                          >
                            Nível {err.mentor_level}
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {err.question_difficulty && (
                          <span
                            className={`px-2 py-0.5 rounded-md border text-[11px] font-semibold inline-flex items-center gap-1 tabular-nums ${
                              getQuestionDifficultyMeta(err.question_difficulty).badgeClass
                            }`}
                          >
                            <span
                              className={`w-1.5 h-1.5 rounded-full ${
                                getQuestionDifficultyMeta(err.question_difficulty).dotClass
                              }`}
                            />
                            {getQuestionDifficultyMeta(err.question_difficulty).label}
                            {err.question_difficulty_score != null
                              ? ` · ${Math.round(err.question_difficulty_score)}`
                              : ''}
                          </span>
                        )}
                        {err.pedagogical_label && (
                          <span className="text-[11px] font-semibold text-red-400">
                            {err.pedagogical_label}
                          </span>
                        )}
                        {Number(err.is_careless_easy ?? 0) === 1 && (
                          <span className="text-[11px] font-semibold text-[#F59E0B]">Questão fácil / fadiga</span>
                        )}
                        {(err.triage_status ?? 'pending') === 'pending' && !err.resolved && (
                          <span className="text-[11px] text-[var(--text-tertiary)]">A triar</span>
                        )}
                        {err.resolved ? (
                          <span className="text-[11px] font-semibold text-[#16A34A]">Superado</span>
                        ) : isDue ? (
                          <span className="text-[11px] font-semibold text-[var(--accent)]">Revisar hoje</span>
                        ) : null}
                      </div>
                    </div>

                    {err.action_plan && (
                      <div className="rounded-xl bg-[var(--surface-2)] p-2.5 text-xs">
                        <span className="font-semibold text-[var(--accent)]">O que melhorar: </span>
                        {err.action_plan}
                      </div>
                    )}

                    {err.question_note && (
                      <p className="text-xs text-[var(--text-secondary)] leading-relaxed">{err.question_note}</p>
                    )}

                    {err.resolution && (
                      <div className="rounded-xl bg-[var(--surface-2)]/60 border border-[var(--border-hairline)] p-2.5 text-xs">
                        <span className="font-semibold text-[var(--text-primary)]">Resolução: </span>
                        {err.resolution}
                      </div>
                    )}

                    {(err.files ?? []).length > 0 && (
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        {err.files!.map((f) => {
                          const isPdf = f.mime === 'application/pdf';
                          return (
                            <button
                              key={f.id}
                              type="button"
                              onClick={() => setPreviewErrorFile(f)}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] hover:border-[var(--accent)] text-[11px] transition-colors max-w-[200px]"
                            >
                              {isPdf ? (
                                <FileText className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
                              ) : (
                                <ImageIcon className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
                              )}
                              <span className="truncate">{f.original_name}</span>
                            </button>
                          );
                        })}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-tertiary)] pt-1 border-t border-[var(--border-hairline)]">
                      <span className="font-mono-tabular">
                        Revisões: {err.reviewed} · Próx: {err.next_review_date ? formatDateBR(err.next_review_date) : '—'}
                      </span>
                      <div className="flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() => void handleCreateFlashcardFromError(err)}
                          className="text-[var(--text-secondary)] hover:text-[var(--accent)] font-medium flex items-center gap-1"
                        >
                          <Layers className="w-3 h-3" /> Criar Flashcard
                        </button>
                        {!err.resolved && (
                          <button
                            type="button"
                            onClick={() => handleQuickReview(err)}
                            className="text-[var(--accent)] font-semibold hover:underline flex items-center gap-1"
                          >
                            <RotateCw className="w-3 h-3" /> Revisar agora
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ============================================================ */}
      {/* TAB 3: PLANOS DE MELHORIA                                    */}
      {/* ============================================================ */}
      {activeTab === 'planos' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {REASONS_ORDER.map((reasonKey) => {
            const meta = REASON_META[reasonKey];
            const items = scopedErrors.filter((e) =>
              e.reason === reasonKey && (filters.status === 'resolved' ? Boolean(e.resolved) : !e.resolved)
            );
            return (
              <div key={reasonKey} className="rounded-[22px] liquid-glass p-5 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: meta.color }} />
                      <h2 className="text-base font-display font-bold">{meta.label}</h2>
                    </div>
                    <p className="text-xs text-[var(--text-secondary)] mt-0.5">{meta.hint}</p>
                  </div>
                  <span className="text-sm font-mono-tabular font-bold" style={{ color: meta.color }}>
                    {items.length}
                  </span>
                </div>

                {items.length === 0 ? (
                  <div className="rounded-xl bg-[var(--surface-2)]/60 p-4 text-xs text-[var(--text-tertiary)] text-center">
                    Nenhum erro ativo nessa categoria.
                  </div>
                ) : (
                  <div className="space-y-2.5 max-h-96 overflow-y-auto pr-1">
                    {items.map((err) => {
                      const areaMeta = getExamBlockMeta(err.area);
                      const draftVal = planDrafts[err.id] ?? '';
                      const dirty = draftVal.trim() !== (err.action_plan ?? '').trim();
                      return (
                        <div key={err.id} className="rounded-xl bg-[var(--surface-2)]/80 border border-[var(--border-hairline)] p-3 space-y-2">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="text-[11px] text-[var(--text-tertiary)]">
                                {err.resolvedBoard} · {areaMeta.short} · {err.exam_name || err.origin}
                              </div>
                              <div className="text-xs font-semibold mt-0.5">{err.topic}</div>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleToggleResolve(err)}
                              className="px-2.5 py-1 rounded-lg bg-[var(--surface-1)] border border-[var(--border-hairline)] text-[11px] font-medium hover:text-[#16A34A] shrink-0 whitespace-nowrap"
                            >
                              Marcar superado
                            </button>
                          </div>

                          <div className="flex items-center gap-2">
                            <input
                              type="text"
                              value={draftVal}
                              onChange={(e) => setPlanDrafts((prev) => ({ ...prev, [err.id]: e.target.value }))}
                              placeholder="Escreva o que você vai fazer para não errar isso de novo..."
                              className="flex-1 px-2.5 py-1.5 rounded-lg bg-[var(--surface-1)] border border-[var(--border-hairline)] text-xs"
                            />
                            {dirty && (
                              <button
                                type="button"
                                onClick={() => handleSavePlanInline(err)}
                                className="px-3 py-1.5 rounded-lg bg-[var(--accent)] text-[var(--accent-fg)] text-[11px] font-semibold shrink-0"
                              >
                                Salvar
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* ============================================================ */}
      {/* TAB 4: MENTOR DE CORREÇÃO                                    */}
      {/* ============================================================ */}
      {activeTab === 'mentor' && (() => {
        const activeScoped = scopedErrors.filter((e) => !e.resolved);
        const itemsWithProtocol = activeScoped.map((err) => ({
          err,
          protocol: buildProtocol(
            {
              id: err.id,
              area: err.area,
              topic: err.topic,
              syllabus_key: err.syllabus_key,
              reason: err.reason,
              sub_reason: err.sub_reason,
            },
            errors,
            mentorRetests
          ),
        }));
        const levelGroups: Array<{ level: 3 | 2 | 1; title: string; subtitle: string; toneClass: string }> = [
          {
            level: 3,
            title: 'Nível 3 – Voltar à base',
            subtitle: 'Erros recorrentes ou com retestes falhados: recorte de teoria + pré-requisitos.',
            toneClass: 'text-[#DC2626]',
          },
          {
            level: 2,
            title: 'Nível 2 – Reforço',
            subtitle: 'Reincidência recente ou deslize repetido: baterias dobradas + regra anti-erro.',
            toneClass: 'text-[#F59E0B]',
          },
          {
            level: 1,
            title: 'Nível 1 – Ajuste pontual',
            subtitle: 'Primeira ocorrência recente: protocolo objetivo para fechar o ponto rápido.',
            toneClass: 'text-[var(--accent)]',
          },
        ];
        const pendingRetests = mentorRetests.filter((r) => r.status === 'pending');
        const unreviewedFragiles = fragileHits.filter((f) => Number(f.reviewed) === 0);

        const handleCompleteRetestInline = async (
          retest: MentorRetest,
          result: 'acertei' | 'acertei_com_dificuldade' | 'errei'
        ) => {
          setCompletingRetestId(retest.id);
          try {
            const res = await api.post<{
              retest: MentorRetest | null;
              error: ErrorNote | null;
              suggestResolve?: boolean;
              celebrationMessage?: string | null;
              relapsed?: boolean;
            }>(`/mentor/retests/${retest.id}/complete`, { result });
            playSound(result === 'errei' ? 'save_item' : 'task_done');
            if (res.relapsed) {
              pushToast({
                message: `Erro escalado para Nível ${res.error?.mentor_level ?? 2} com novo reteste em D+3.`,
                tone: 'warning',
              });
            } else if (res.suggestResolve && res.celebrationMessage) {
              setRetestSuggestResolve({ errorId: retest.error_id, message: res.celebrationMessage });
              pushToast({ message: res.celebrationMessage, tone: 'success' });
            } else {
              pushToast({ message: 'Reteste registrado!', tone: 'success' });
            }
            bumpData();
          } catch {
            pushToast({ message: 'Não foi possível concluir o reteste.', tone: 'error' });
          } finally {
            setCompletingRetestId(null);
          }
        };

        const handleToggleFragile = async (hit: MentorFragileHit) => {
          setTogglingFragileId(hit.id);
          try {
            const nextReviewed = Number(hit.reviewed) === 1 ? 0 : 1;
            await api.patch(`/mentor/fragile-hits/${hit.id}`, { reviewed: nextReviewed });
            playSound('save_item');
            bumpData();
          } catch {
            pushToast({ message: 'Erro ao atualizar acerto frágil.', tone: 'error' });
          } finally {
            setTogglingFragileId(null);
          }
        };

        return (
          <div className="space-y-5">
            {/* Header Strip */}
            <div className="rounded-[22px] liquid-glass p-5 flex flex-wrap items-center justify-between gap-4 border border-[var(--accent)]/25">
              <div className="space-y-1 max-w-2xl">
                <div className="text-xs font-semibold text-[var(--accent)] inline-flex items-center gap-1.5">
                  <Sparkles className="w-4 h-4" /> Visão do Mentor dentro do Caderno de Erros
                </div>
                <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                  Protocolos automáticos por nível (1 a 3), fila de retestes D+3 / D+10 / D+30 e acertos frágeis marcados no chute ou na dúvida.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => navigate('/mentor')}
                  className="px-4 py-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold inline-flex items-center gap-1.5 hover:opacity-95"
                >
                  <Sparkles className="w-3.5 h-3.5" /> Abrir central do Mentor <ArrowUpRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {retestSuggestResolve && (
              <div className="rounded-[18px] liquid-glass p-4 border border-[#16A34A]/40 bg-[#16A34A]/8 flex flex-wrap items-center justify-between gap-3">
                <div className="text-xs text-[var(--text-primary)] font-medium">
                  {retestSuggestResolve.message}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setRetestSuggestResolve(null)}
                    className="px-3 py-1.5 rounded-full bg-[var(--surface-2)] text-xs text-[var(--text-secondary)]"
                  >
                    Agora não
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await api.put(`/errors/${retestSuggestResolve.errorId}`, { resolved: 1 });
                      playSound('task_done');
                      pushToast({ message: 'Erro marcado como superado!', tone: 'success' });
                      setRetestSuggestResolve(null);
                      bumpData();
                    }}
                    className="px-3.5 py-1.5 rounded-full bg-[#16A34A] text-white text-xs font-semibold inline-flex items-center gap-1"
                  >
                    <Check className="w-3.5 h-3.5" /> Marcar como superado
                  </button>
                </div>
              </div>
            )}

            {/* Level-Grouped Active Errors */}
            <div className="space-y-4">
              {levelGroups.map((group) => {
                const groupItems = itemsWithProtocol.filter((it) => it.protocol.level === group.level);
                return (
                  <div key={group.level} className="rounded-[22px] liquid-glass p-5 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className={`text-sm font-display font-bold ${group.toneClass}`}>{group.title}</h3>
                        <p className="text-[11px] text-[var(--text-secondary)]">{group.subtitle}</p>
                      </div>
                      <span className={`text-sm font-mono-tabular font-bold ${group.toneClass}`}>
                        {groupItems.length}
                      </span>
                    </div>

                    {groupItems.length === 0 ? (
                      <div className="rounded-xl bg-[var(--surface-2)]/60 p-3 text-xs text-[var(--text-tertiary)]">
                        Nenhum erro ativo no filtro atual para este nível.
                      </div>
                    ) : (
                      <div className="space-y-2.5">
                        {groupItems.map(({ err, protocol }) => {
                          const isExpanded = Boolean(expandedMentorErrorIds[err.id]);
                          const subLbl = getSubReasonLabel(err.reason, err.sub_reason);
                          const areaMeta = getExamBlockMeta(err.area);
                          return (
                            <div
                              key={err.id}
                              className="rounded-2xl bg-[var(--surface-2)]/70 border border-[var(--border-hairline)] overflow-hidden"
                            >
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedMentorErrorIds((prev) => ({ ...prev, [err.id]: !prev[err.id] }))
                                }
                                className="w-full p-3.5 flex items-center justify-between gap-3 text-left hover:bg-[var(--surface-2)] transition-colors"
                              >
                                <div className="min-w-0 space-y-0.5">
                                  <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--text-tertiary)]">
                                    <span className="font-semibold text-[var(--text-primary)]">{err.resolvedBoard}</span>
                                    <span>·</span>
                                    <span style={{ color: areaMeta.color }} className="font-semibold">
                                      {areaMeta.short}
                                    </span>
                                    {err.question_number != null && <span>· Q{err.question_number}</span>}
                                    {subLbl && <span>· {subLbl}</span>}
                                  </div>
                                  <div className="text-xs font-semibold text-[var(--text-primary)] truncate">
                                    {err.topic}
                                  </div>
                                </div>
                                <div className="flex items-center gap-2 shrink-0 text-xs text-[var(--accent)] font-semibold">
                                  <span>{isExpanded ? 'Ocultar plano' : 'Ver protocolo'}</span>
                                  {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                                </div>
                              </button>

                              {isExpanded && (
                                <div className="px-3.5 pb-3.5 pt-1 border-t border-[var(--border-hairline)]">
                                  <MentorProtocolCard
                                    protocol={protocol}
                                    errorId={err.id}
                                    area={err.area}
                                    board={err.resolvedBoard}
                                    compact
                                    hidePlaybook
                                  />
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Retests Queue + Fragile Hits */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* Retests Queue */}
              <div className="rounded-[22px] liquid-glass p-5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-display font-bold inline-flex items-center gap-1.5">
                      <Repeat className="w-4 h-4 text-[var(--accent)]" /> Fila de retestes (D+3 / D+10 / D+30)
                    </h3>
                    <p className="text-[11px] text-[var(--text-secondary)]">
                      {pendingRetests.length} pendente(s) · refaça sem olhar antes de responder
                    </p>
                  </div>
                </div>

                {pendingRetests.length === 0 ? (
                  <div className="rounded-xl bg-[var(--surface-2)]/60 p-4 text-xs text-[var(--text-tertiary)] text-center">
                    Nenhum reteste pendente no momento.
                  </div>
                ) : (
                  <div className="space-y-2.5 max-h-96 overflow-y-auto pr-1">
                    {pendingRetests.slice(0, 12).map((rt) => {
                      const overdue = rt.due_date < todayIso;
                      const isToday = rt.due_date === todayIso;
                      const stepLbl = rt.step === 1 ? 'D+3' : rt.step === 2 ? 'D+10' : rt.step === 3 ? 'D+30' : `Etapa ${rt.step}`;
                      const busy = completingRetestId === rt.id;
                      return (
                        <div
                          key={rt.id}
                          className="rounded-xl bg-[var(--surface-2)]/75 border border-[var(--border-hairline)] p-3 space-y-2"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                                <span className="px-1.5 py-0.5 rounded bg-[var(--accent-soft)] text-[var(--accent)] font-semibold">
                                  {stepLbl}
                                </span>
                                <span
                                  className={`font-mono-tabular ${
                                    overdue
                                      ? 'text-[#DC2626] font-semibold'
                                      : isToday
                                        ? 'text-[var(--accent)] font-semibold'
                                        : 'text-[var(--text-tertiary)]'
                                  }`}
                                >
                                  {overdue ? `Atrasado (${formatDateBR(rt.due_date)})` : isToday ? 'Hoje' : formatDateBR(rt.due_date)}
                                </span>
                                {rt.error_question_number != null && (
                                  <span className="text-[var(--text-tertiary)]">· Q{rt.error_question_number}</span>
                                )}
                              </div>
                              <div className="text-xs font-semibold text-[var(--text-primary)] mt-1">
                                {rt.error_topic || `Erro #${rt.error_id}`}
                              </div>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleCompleteRetestInline(rt, 'acertei')}
                              className="px-2.5 py-1 rounded-lg bg-[#16A34A]/15 text-[#16A34A] hover:bg-[#16A34A] hover:text-white text-[11px] font-semibold transition-colors disabled:opacity-50"
                            >
                              Acertei
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleCompleteRetestInline(rt, 'acertei_com_dificuldade')}
                              className="px-2.5 py-1 rounded-lg bg-[#F59E0B]/15 text-[#F59E0B] hover:bg-[#F59E0B] hover:text-white text-[11px] font-semibold transition-colors disabled:opacity-50"
                            >
                              Com dificuldade
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleCompleteRetestInline(rt, 'errei')}
                              className="px-2.5 py-1 rounded-lg bg-[#DC2626]/15 text-[#DC2626] hover:bg-[#DC2626] hover:text-white text-[11px] font-semibold transition-colors disabled:opacity-50"
                            >
                              Errei
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Fragile Hits */}
              <div className="rounded-[22px] liquid-glass p-5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-display font-bold inline-flex items-center gap-1.5">
                      <ShieldCheck className="w-4 h-4 text-[#F59E0B]" /> Acertos frágeis (chute ou dúvida)
                    </h3>
                    <p className="text-[11px] text-[var(--text-secondary)]">
                      {unreviewedFragiles.length} por revisar · nunca entram como erro nas estatísticas
                    </p>
                  </div>
                </div>

                {fragileHits.length === 0 ? (
                  <div className="rounded-xl bg-[var(--surface-2)]/60 p-4 text-xs text-[var(--text-tertiary)] text-center">
                    Nenhum acerto frágil registrado ainda. Marque-os ao corrigir simulados no Mentor.
                  </div>
                ) : (
                  <div className="space-y-2.5 max-h-96 overflow-y-auto pr-1">
                    {fragileHits.slice(0, 15).map((hit) => {
                      const reviewed = Number(hit.reviewed) === 1;
                      const areaMeta = getExamBlockMeta(hit.area);
                      return (
                        <div
                          key={hit.id}
                          className={`rounded-xl border p-3 flex items-start justify-between gap-3 ${
                            reviewed
                              ? 'bg-[var(--surface-2)]/40 border-[var(--border-hairline)] opacity-75'
                              : 'bg-[var(--surface-2)]/80 border-[#F59E0B]/30'
                          }`}
                        >
                          <div className="min-w-0 space-y-0.5">
                            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                              <span
                                className={`px-1.5 py-0.5 rounded font-semibold ${
                                  hit.confidence === 'chute'
                                    ? 'bg-[#DC2626]/12 text-[#DC2626]'
                                    : 'bg-[#F59E0B]/15 text-[#F59E0B]'
                                }`}
                              >
                                {hit.confidence === 'chute' ? 'Chute' : 'Dúvida'}
                              </span>
                              <span style={{ color: areaMeta.color }} className="font-semibold">
                                {areaMeta.short}
                              </span>
                              {hit.item_label && <span className="font-mono-tabular text-[var(--text-tertiary)]">{hit.item_label}</span>}
                              {hit.exam_name && <span className="text-[var(--text-tertiary)] truncate">· {hit.exam_name}</span>}
                            </div>
                            <div className="text-xs font-medium text-[var(--text-primary)]">
                              {hit.topic || hit.note || 'Revisar justificativa dessa alternativa'}
                            </div>
                          </div>

                          <button
                            type="button"
                            disabled={togglingFragileId === hit.id}
                            onClick={() => void handleToggleFragile(hit)}
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold shrink-0 transition-colors ${
                              reviewed
                                ? 'bg-[#16A34A]/15 text-[#16A34A]'
                                : 'bg-[var(--surface-1)] border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[#16A34A]'
                            }`}
                          >
                            {reviewed ? 'Revisado ✓' : 'Marcar revisado'}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>
        );
      })()}

      {/* ============================================================ */}
      {/* MODAL: CREATE / EDIT ERROR                                   */}
      {/* ============================================================ */}
      <SpringModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        ariaLabel={editingError ? 'Editar registro de erro' : 'Registrar novo erro'}
        zIndexClass="z-[80]"
        panelClassName="w-full max-w-2xl rounded-[22px] liquid-modal p-6 max-h-[90vh] overflow-y-auto"
      >
        <form onSubmit={handleSubmitForm} className="space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-display font-bold">
              {editingError ? 'Editar análise do erro' : 'Registrar novo erro & plano de melhoria'}
            </h3>
            <button
              type="button"
              aria-label="Fechar"
              onClick={() => setModalOpen(false)}
              className="p-1.5 rounded-full hover:bg-[var(--surface-2)]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs text-[var(--text-secondary)] mb-1">Banca</label>
              <LiquidSelect
                ariaLabel="Banca"
                value={formBoard}
                onChange={(v) => {
                  const b = v as ExamBoard;
                  setFormBoard(b);
                  const firstArea = getAreasForBoard(b)[0] ?? 'MT';
                  setFormArea(firstArea);
                  setFormExamId('');
                }}
                options={[
                  { value: 'ENEM', label: 'ENEM' },
                  { value: 'UNIRV', label: 'UniRV Medicina' },
                  { value: 'UFG', label: 'UFG' },
                  { value: 'FUVEST', label: 'FUVEST — USP' },
                ]}
                className="w-full text-xs"
              />
            </div>

            <div>
              <label className="block text-xs text-[var(--text-secondary)] mb-1">Área / Disciplina</label>
              <LiquidSelect
                ariaLabel="Área ou disciplina"
                value={formArea}
                onChange={(v) => setFormArea(v as ExamArea)}
                options={getAreasForBoard(formBoard).map((a) => {
                  const meta = getExamBlockMeta(a);
                  return { value: a, label: meta.name, dotColor: meta.color };
                })}
                className="w-full text-xs"
              />
            </div>

            <div>
              <label className="block text-xs text-[var(--text-secondary)] mb-1">Motivo do erro</label>
              <LiquidSelect
                ariaLabel="Motivo do erro"
                value={formReason}
                onChange={(v) => setFormReason(v as ErrorNote['reason'])}
                options={REASONS_ORDER.map((r) => ({
                  value: r,
                  label: REASON_META[r].label,
                  dotColor: REASON_META[r].color,
                }))}
                className="w-full text-xs"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
            <div className="sm:col-span-5">
              <label className="block text-xs text-[var(--text-secondary)] mb-1">Vincular a Simulado / Prova (opcional)</label>
              <LiquidSelect
                ariaLabel="Simulado ou prova"
                value={formExamId}
                onChange={(v) => {
                  setFormExamId(v);
                  const found = exams.find((ex) => String(ex.id) === v);
                  if (found) {
                    setFormOrigin(found.name);
                    setFormErrorDate(found.date);
                  }
                }}
                options={[
                  { value: '', label: 'Avulso (lista / exercício)' },
                  ...modalExamsList.map((ex) => ({ value: String(ex.id), label: ex.name })),
                ]}
                className="w-full text-xs"
              />
            </div>

            <div className="sm:col-span-4">
              <label className="block text-xs text-[var(--text-secondary)] mb-1">Origem (texto)</label>
              <input
                type="text"
                value={formOrigin}
                onChange={(e) => setFormOrigin(e.target.value)}
                placeholder="Ex.: Simulado SAS 04"
                className="w-full px-3 py-2 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] text-xs"
              />
            </div>

            <div className="sm:col-span-3">
              <label className="block text-xs text-[var(--text-secondary)] mb-1">Nº da Questão</label>
              <input
                type="number"
                min={1}
                max={300}
                value={formQuestionNum}
                onChange={(e) => setFormQuestionNum(e.target.value)}
                placeholder="Ex.: 142"
                className="w-full px-3 py-2 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] text-xs font-mono-tabular"
              />
            </div>
          </div>

          {/* Topic + Suggestions from ENEM / UniRV reports */}
          <div className="space-y-2">
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
              <div className="sm:col-span-8">
                <label className="block text-xs text-[var(--text-secondary)] mb-1">Assunto / Conteúdo da questão</label>
                <input
                  type="text"
                  required
                  value={formTopic}
                  onChange={(e) => {
                    setFormTopic(e.target.value);
                    setFormSyllabusKey('');
                  }}
                  placeholder="Ex.: Eletrodinâmica — Circuitos ou escolha abaixo"
                  className="w-full px-3 py-2 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] text-sm"
                />
              </div>
              <div className="sm:col-span-4">
                <label className="block text-xs text-[var(--text-secondary)] mb-1">Data do simulado/erro</label>
                <LiquidDatePicker
                  compact
                  ariaLabel="Data do simulado ou erro"
                  value={formErrorDate}
                  onChange={(iso) => setFormErrorDate(iso)}
                  className="w-full"
                />
              </div>
            </div>

            {topicSuggestions.length > 0 && (
              <div>
                <div className="text-[11px] text-[var(--text-tertiary)] mb-1">
                  Sugestões rápidas dos relatórios ({formBoard}):
                </div>
                <div className="flex flex-wrap gap-1.5 max-h-20 overflow-y-auto">
                  {topicSuggestions.slice(0, 10).map((s) => (
                    <button
                      key={s.key}
                      type="button"
                      onClick={() => {
                        setFormTopic(s.title);
                        setFormSyllabusKey(s.key);
                      }}
                      className={`px-2.5 py-1 rounded-lg text-[11px] border transition-colors ${
                        formSyllabusKey === s.key
                          ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--accent)] font-semibold'
                          : 'bg-[var(--surface-2)] border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {s.title.split('(')[0].trim()}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div>
            <label className="block text-xs font-medium text-[var(--accent)] mb-1">
              O que preciso melhorar? (Plano de ação)
            </label>
            <textarea
              rows={2}
              value={formActionPlan}
              onChange={(e) => setFormActionPlan(e.target.value)}
              placeholder="Ex.: Ler o comando duas vezes antes de fazer conta / Revisar fórmula de calor latente e fazer 10 questões."
              className="w-full px-3 py-2 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] text-xs"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-[var(--text-secondary)] mb-1">O que aconteceu na questão?</label>
              <textarea
                rows={2}
                value={formQuestionNote}
                onChange={(e) => setFormQuestionNote(e.target.value)}
                placeholder="Ex.: Marquei B por não converter minutos para segundos."
                className="w-full px-3 py-2 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] text-xs"
              />
            </div>
            <div>
              <label className="block text-xs text-[var(--text-secondary)] mb-1">Resolução correta / resumo</label>
              <textarea
                rows={2}
                value={formResolution}
                onChange={(e) => setFormResolution(e.target.value)}
                placeholder="Passo a passo ou conceito correto para revisar."
                className="w-full px-3 py-2 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] text-xs"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
            <label className="flex items-center gap-2 text-xs font-medium cursor-pointer select-none px-3 py-2 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)]">
              <input
                type="checkbox"
                checked={formCarelessEasy}
                onChange={(e) => setFormCarelessEasy(e.target.checked)}
                className="rounded accent-[var(--accent)]"
              />
              <span>Questão fácil perdida por pressa ou fadiga</span>
            </label>
            <div>
              <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Tempo gasto na questão (seg, opcional)</label>
              <input
                type="number"
                min={0}
                max={7200}
                value={formSolveTimeSec}
                onChange={(e) => setFormSolveTimeSec(e.target.value)}
                placeholder="Ex.: 240"
                className="w-full px-3 py-1.5 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] text-xs font-mono-tabular"
              />
            </div>
          </div>

          {/* Anexos (Foto da questão / Resolução / PDF) */}
          <div className="rounded-xl bg-[var(--surface-2)]/70 border border-[var(--border-hairline)] p-3 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold flex items-center gap-1.5">
                <Paperclip className="w-3.5 h-3.5 text-[var(--accent)]" />
                Anexos da questão / resolução ({editingError ? (editingError.files?.length ?? 0) : queuedUploadFiles.length})
              </span>
              <label className="cursor-pointer px-3 py-1 rounded-full bg-[var(--surface-1)] border border-[var(--border-hairline)] text-[11px] font-semibold flex items-center gap-1 hover:border-[var(--accent)]">
                <Upload className="w-3 h-3" /> {uploadingFiles ? 'Enviando...' : 'Anexar foto/PDF'}
                <input
                  type="file"
                  accept=".jpg,.jpeg,.png,.webp,.pdf"
                  multiple
                  disabled={uploadingFiles}
                  onChange={(e) => {
                    if (editingError) {
                      void handleUploadErrorFiles(editingError.id, e.target.files);
                    } else if (e.target.files) {
                      setQueuedUploadFiles((prev) => [...prev, ...Array.from(e.target.files!)]);
                    }
                    e.target.value = '';
                  }}
                  className="hidden"
                />
              </label>
            </div>

            {editingError ? (
              (editingError.files ?? []).length === 0 ? (
                <p className="text-[11px] text-[var(--text-tertiary)]">Nenhuma imagem ou PDF anexado.</p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {editingError.files!.map((f) => {
                    const isPdf = f.mime === 'application/pdf';
                    return (
                      <div key={f.id} className="flex items-center justify-between gap-2 p-2 rounded-lg bg-[var(--surface-1)] border border-[var(--border-hairline)] text-xs">
                        <button
                          type="button"
                          onClick={() => setPreviewErrorFile(f)}
                          className="flex items-center gap-2 min-w-0 text-left hover:underline"
                        >
                          {isPdf ? (
                            <FileText className="w-4 h-4 text-[var(--accent)] shrink-0" />
                          ) : (
                            <ApiFileImage
                              apiPath={`/api/files/error/${f.id}`}
                              alt={f.original_name}
                              className="w-8 h-8 rounded object-cover shrink-0"
                            />
                          )}
                          <span className="truncate text-[11px]">{f.original_name}</span>
                        </button>
                        <button
                          type="button"
                          aria-label="Excluir anexo"
                          onClick={() => void handleDeleteErrorFile(editingError.id, f.id)}
                          className="p-1 text-[var(--text-tertiary)] hover:text-[var(--semantic-error)] shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )
            ) : queuedUploadFiles.length > 0 ? (
              <div className="flex flex-wrap gap-1.5">
                {queuedUploadFiles.map((qf, idx) => (
                  <span key={`${qf.name}-${idx}`} className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[var(--surface-1)] border border-[var(--border-hairline)] text-[11px]">
                    <span className="truncate max-w-[160px]">{qf.name}</span>
                    <button
                      type="button"
                      onClick={() => setQueuedUploadFiles((prev) => prev.filter((_, i) => i !== idx))}
                      className="text-[var(--text-tertiary)] hover:text-[var(--semantic-error)]"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                ))}
              </div>
            ) : (
              <p className="text-[11px] text-[var(--text-tertiary)]">Envie print do enunciado ou foto da resolução comentada.</p>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
            <div>
              <label className="block text-xs text-[var(--text-secondary)] mb-1">Matéria vinculada (opcional)</label>
              <LiquidSelect
                ariaLabel="Matéria vinculada"
                value={formSubjectId}
                onChange={(v) => setFormSubjectId(v)}
                options={[
                  { value: '', label: 'Opcional' },
                  ...subjects.map((s) => ({ value: String(s.id), label: s.name, dotColor: s.color })),
                ]}
                className="w-full text-xs"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="px-4 py-2 rounded-full text-xs border border-[var(--border-hairline)]"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="px-5 py-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold"
              >
                {editingError ? 'Salvar alterações' : 'Registrar erro'}
              </button>
            </div>
          </div>
        </form>
      </SpringModal>

      {/* ============================================================ */}
      {/* MODAL: IMPORT PENDING ERRORS FROM EXAMS / GABARITOS          */}
      {/* ============================================================ */}
      <SpringModal
        open={importModalOpen}
        onClose={() => setImportModalOpen(false)}
        ariaLabel="Puxar erros dos simulados e provas"
        zIndexClass="z-[80]"
        panelClassName="w-full max-w-3xl rounded-[22px] liquid-modal p-6 max-h-[90vh] overflow-y-auto"
      >
        <div className="space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h3 className="text-base font-display font-bold">Puxar erros marcados nos Simulados & Provas</h3>
              <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                Encontramos {pendingExamErrors.length} questão(ões) marcada(s) como errada(s) nos gabaritos que ainda não foram catalogadas aqui.
              </p>
            </div>
            <button
              type="button"
              aria-label="Fechar"
              onClick={() => setImportModalOpen(false)}
              className="p-1.5 rounded-full hover:bg-[var(--surface-2)]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <LiquidSelect
              ariaLabel="Filtrar prova para importar"
              compact
              value={String(selectedImportExamId)}
              onChange={(v) => setSelectedImportExamId(v === 'ALL' ? 'ALL' : Number(v))}
              options={[
                { value: 'ALL', label: `Todas as provas (${pendingExamErrors.length})` },
                ...pendingExamsDistinct.map((ex) => ({
                  value: String(ex.id),
                  label: `${ex.name} (${ex.count})`,
                })),
              ]}
            />
            <span className="text-xs text-[var(--text-tertiary)]">
              Defina o assunto, motivo e plano antes de importar
            </span>
          </div>

          <div className="space-y-2.5 max-h-[52vh] overflow-y-auto pr-1">
            {visiblePendingItems.map((it) => {
              const k = `${it.exam_id}:${it.area}:${it.item_label ?? it.question_number}`;
              const draft = importDrafts[k] ?? {
                selected: true,
                reason: 'lacuna' as const,
                topic: '',
                syllabus_key: '',
                action_plan: '',
              };
              const meta = getExamBlockMeta(it.area);
              const suggestions = suggestTopicsForArea(it.area, it.exam_board);

              return (
                <div key={k} className="rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] p-3 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer">
                      <input
                        type="checkbox"
                        checked={draft.selected}
                        onChange={(e) =>
                          setImportDrafts((prev) => ({
                            ...prev,
                            [k]: { ...draft, selected: e.target.checked },
                          }))
                        }
                        className="rounded accent-[var(--accent)]"
                      />
                      <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: meta.color }} />
                      <span>
                        {it.exam_name} · {meta.short} · {it.item_label || `Q.${String(it.question_number).padStart(2, '0')}`}
                      </span>
                      {it.choice && (
                        <span className="text-[11px] font-normal text-[var(--text-tertiary)]">
                          (Marcada: {it.choice})
                        </span>
                      )}
                    </label>

                    <LiquidSelect
                      ariaLabel="Motivo"
                      compact
                      value={draft.reason}
                      onChange={(v) =>
                        setImportDrafts((prev) => ({
                          ...prev,
                          [k]: { ...draft, reason: v as ErrorNote['reason'] },
                        }))
                      }
                      options={REASONS_ORDER.map((r) => ({
                        value: r,
                        label: REASON_META[r].short,
                        dotColor: REASON_META[r].color,
                      }))}
                    />
                  </div>

                  {draft.selected && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <div>
                        <input
                          type="text"
                          list={`sugg-${it.area}`}
                          value={draft.topic}
                          onChange={(e) => {
                            const val = e.target.value;
                            const match = suggestions.find((s) => s.title === val);
                            setImportDrafts((prev) => ({
                              ...prev,
                              [k]: { ...draft, topic: val, syllabus_key: match?.key ?? '' },
                            }));
                          }}
                          placeholder="Assunto (ex.: Eletrodinâmica, Razão e Proporção...)"
                          className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--surface-1)] border border-[var(--border-hairline)] text-xs"
                        />
                        <datalist id={`sugg-${it.area}`}>
                          {suggestions.map((s) => (
                            <option key={s.key} value={s.title} />
                          ))}
                        </datalist>
                      </div>
                      <input
                        type="text"
                        value={draft.action_plan}
                        onChange={(e) =>
                          setImportDrafts((prev) => ({
                            ...prev,
                            [k]: { ...draft, action_plan: e.target.value },
                          }))
                        }
                        placeholder="O que preciso melhorar?"
                        className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--surface-1)] border border-[var(--border-hairline)] text-xs"
                      />
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border-hairline)]">
            <button
              type="button"
              onClick={() => setImportModalOpen(false)}
              className="px-4 py-2 rounded-full text-xs border border-[var(--border-hairline)]"
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={importing}
              onClick={handleConfirmImportPending}
              className="px-5 py-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold disabled:opacity-50"
            >
              {importing ? 'Importando...' : 'Catalogar selecionados'}
            </button>
          </div>
        </div>
      </SpringModal>

      {/* ============================================================ */}
      {/* MODAL: TRIAGEM RÁPIDA WORKFLOW                               */}
      {/* ============================================================ */}
      <SpringModal
        open={triageOpen && Boolean(currentTriageError)}
        onClose={() => setTriageOpen(false)}
        ariaLabel="Triagem rápida de erros"
        zIndexClass="z-[82]"
        panelClassName="w-full max-w-xl rounded-[22px] liquid-modal p-6 space-y-4 max-h-[90vh] overflow-y-auto"
      >
        {currentTriageError && (
          <div className="space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-[11px] font-semibold text-[var(--accent)] font-mono-tabular">
                  Triagem Rápida · Restam {untriagedQueue.length} erro(s)
                </div>
                <h3 className="text-base font-display font-bold mt-0.5">{currentTriageError.topic}</h3>
                <p className="text-xs text-[var(--text-secondary)]">
                  {currentTriageError.resolvedBoard} · {getExamBlockMeta(currentTriageError.area).name} ·{' '}
                  {currentTriageError.exam_name || currentTriageError.origin}
                </p>
              </div>
              <button
                type="button"
                aria-label="Fechar triagem"
                onClick={() => setTriageOpen(false)}
                className="p-1.5 rounded-full hover:bg-[var(--surface-2)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {currentTriageError.question_note && (
              <div className="rounded-xl bg-[var(--surface-2)] p-3 text-xs text-[var(--text-secondary)]">
                {currentTriageError.question_note}
              </div>
            )}

            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-[var(--text-secondary)]">1. Qual foi a causa real?</label>
              <div className="grid grid-cols-2 gap-2">
                {REASONS_ORDER.map((r) => {
                  const meta = REASON_META[r];
                  const active = triageReason === r;
                  return (
                    <button
                      key={r}
                      type="button"
                      onClick={() => setTriageReason(r)}
                      className={`px-3 py-2 rounded-xl border text-left text-xs transition-colors ${
                        active
                          ? 'bg-[var(--accent-soft)] border-[var(--accent)] font-semibold'
                          : 'bg-[var(--surface-2)] border-[var(--border-hairline)] text-[var(--text-secondary)]'
                      }`}
                    >
                      <span className="inline-block w-2 h-2 rounded-full mr-2" style={{ backgroundColor: meta.color }} />
                      {meta.short}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
              <label className="flex items-center gap-2 text-xs font-medium cursor-pointer px-3 py-2 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)]">
                <input
                  type="checkbox"
                  checked={triageCareless}
                  onChange={(e) => setTriageCareless(e.target.checked)}
                  className="rounded accent-[var(--accent)]"
                />
                <span>Questão fácil perdida por pressa/fadiga</span>
              </label>
              <input
                type="number"
                min={0}
                max={7200}
                value={triageSolveSec}
                onChange={(e) => setTriageSolveSec(e.target.value)}
                placeholder="Tempo gasto (seg, opcional)"
                className="w-full px-3 py-2 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] text-xs font-mono-tabular"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                2. Ação corretiva em 1 linha
              </label>
              <input
                type="text"
                value={triageActionPlan}
                onChange={(e) => setTriageActionPlan(e.target.value)}
                placeholder="Ex.: Fazer 10 questões de circuito simples antes de domingo"
                className="w-full px-3 py-2 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] text-xs"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--border-hairline)]">
              <button
                type="button"
                disabled={triageSaving}
                onClick={() => void handleSaveTriageStep(true)}
                className="px-3.5 py-2 rounded-full border border-[#16A34A]/40 text-[#16A34A] text-xs font-semibold hover:bg-[#16A34A]/10 disabled:opacity-50"
              >
                Já superado
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const nextIdx = (triageIndex + 1) % untriagedQueue.length;
                    setTriageIndex(nextIdx);
                    syncTriageDraftForItem(untriagedQueue[nextIdx]);
                  }}
                  className="px-3.5 py-2 rounded-full border border-[var(--border-hairline)] text-xs"
                >
                  Pular
                </button>
                <button
                  type="button"
                  disabled={triageSaving}
                  onClick={() => void handleSaveTriageStep(false)}
                  className="px-5 py-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold disabled:opacity-50"
                >
                  {triageSaving ? 'Salvando...' : 'Salvar e próximo'}
                </button>
              </div>
            </div>
          </div>
        )}
      </SpringModal>

      {/* ============================================================ */}
      {/* LIGHTBOX: PREVIEW ERROR ATTACHMENT                           */}
      {/* ============================================================ */}
      <SpringModal
        open={Boolean(previewErrorFile)}
        onClose={() => setPreviewErrorFile(null)}
        ariaLabel="Visualizar anexo do erro"
        zIndexClass="z-[90]"
        panelClassName="w-full max-w-3xl h-[82vh] rounded-[22px] liquid-modal flex flex-col overflow-hidden"
      >
        {previewErrorFile && (
          <div className="flex flex-col flex-1 min-h-0 overflow-hidden">
            <div className="px-5 py-3 border-b border-[var(--border-hairline)] flex items-center justify-between gap-3 text-xs shrink-0">
              <span className="font-semibold truncate">{previewErrorFile.original_name}</span>
              <div className="flex items-center gap-2 shrink-0">
                <ApiFileAnchor
                  apiPath={`/api/files/error/${previewErrorFile.id}?download=1`}
                  download
                  downloadFilename={previewErrorFile.original_name}
                  className="px-3 py-1 rounded-full bg-[var(--surface-2)] text-xs font-medium flex items-center gap-1"
                >
                  <Download className="w-3.5 h-3.5" /> Baixar
                </ApiFileAnchor>
                <button
                  type="button"
                  aria-label="Fechar anexo"
                  onClick={() => setPreviewErrorFile(null)}
                  className="p-1.5 rounded-full hover:bg-[var(--surface-2)]"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="flex-1 overflow-auto flex items-center justify-center bg-[var(--bg-base)] p-4">
              {previewErrorFile.mime === 'application/pdf' ? (
                <ApiFileAnchor
                  apiPath={`/api/files/error/${previewErrorFile.id}`}
                  className="px-4 py-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold flex items-center gap-2"
                >
                  <FileText className="w-4 h-4" /> Abrir PDF em nova aba
                </ApiFileAnchor>
              ) : (
                <ApiFileImage
                  apiPath={`/api/files/error/${previewErrorFile.id}`}
                  alt={previewErrorFile.original_name}
                  className="max-w-full max-h-full object-contain rounded-lg"
                />
              )}
            </div>
          </div>
        )}
      </SpringModal>
    </div>
  );
}
