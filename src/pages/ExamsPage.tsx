import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import {
  Plus,
  Play,
  Pause,
  Square,
  Flag,
  Upload,
  FileText,
  GraduationCap,
  ChevronRight,
  Trash2,
  X,
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Edit3,
  Image as ImageIcon,
  MessageSquare,
  ZoomIn,
  ZoomOut,
  RotateCw,
  Download,
  ExternalLink,
  Clock,
  Printer,
  Monitor,
  BookOpen,
  ChevronDown,
  ChevronUp,
  RotateCcw,
  Ban,
  Gauge,
  Maximize2,
  Minimize2,
} from 'lucide-react';
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  RadarChart,
  PolarGrid,
  PolarAngleAxis,
  Radar,
} from 'recharts';
import { api, ApiError } from '../lib/api';
import { ApiFileAnchor, ApiFileIframe, ApiFileImage } from '../lib/localFiles';
import { ColorPicker } from '../components/ColorPicker';
import { LiquidDatePicker } from '../components/LiquidDatePicker';
import { LiquidSelect } from '../components/LiquidSelect';
import { SegmentedPills, SpringModal, TactileBackButton } from '../components/MotionPrimitives';
import { IOS_ICON_SPRING, IOS_ROUTE_EASE } from '../components/motionConfig';
import { useAppStore } from '../stores/useAppStore';
import { useNoiseStore } from '../stores/useNoiseStore';
import { NoiseTriggerButton } from '../components/NoiseTriggerButton';
import { BoardBadge, BoardRubricDetail } from '../components/BoardEssayRubricFields';
import { ExamDiagnosticsOverview, ExamPostDiagnosticsCard } from '../components/ExamDiagnosticsPanel';
import { FuvestDiscursiveEditor } from '../components/FuvestDiscursiveEditor';
import { MentorCorrectionCard } from '../components/mentor/MentorCorrectionCard';

const StandardEssayModal = React.lazy(() =>
  import('../components/StandardEssayModal').then((m) => ({ default: m.StandardEssayModal }))
);
const FuvestFinalScoreCalculator = React.lazy(() =>
  import('../components/FuvestFinalScoreCalculator').then((m) => ({ default: m.FuvestFinalScoreCalculator }))
);
const QuestionBankPanel = React.lazy(() =>
  import('../components/QuestionBankPanel').then((m) => ({ default: m.QuestionBankPanel }))
);
const MentorCorrectionWizard = React.lazy(() =>
  import('../components/mentor/MentorCorrectionWizard').then((m) => ({ default: m.MentorCorrectionWizard }))
);
const CustomExamGallery = React.lazy(() =>
  import('../components/customExams/CustomExamGallery').then((m) => ({ default: m.CustomExamGallery }))
);
const CustomExamCreatorModal = React.lazy(() =>
  import('../components/customExams/CustomExamCreatorModal').then((m) => ({ default: m.CustomExamCreatorModal }))
);
const CustomExamWorkspace = React.lazy(() =>
  import('../components/customExams/CustomExamWorkspace').then((m) => ({ default: m.CustomExamWorkspace }))
);
import type {
  CustomExamBlueprint,
  CustomExamTemplate,
  CustomPastGroup,
  CustomStarterPreset,
} from '../shared/customExam';
import type { Subject } from '../shared/types';
import {
  ALL_EXAM_BLOCK_META,
  COMPETENCIES,
  EXAM_BOARD_META,
  FOREIGN_LANGUAGES,
  FUVEST_DAY2_DISCIPLINE_AREAS,
  FUVEST_DAY2_V2028_TYPES,
  GABARITO_CHOICES,
  SUBJECT_COLOR_PALETTE,
  UFG_AREAS,
  UFG_BOOKLET_TYPES,
  UNIRV_DISCIPLINES,
  UNIRV_VF_DISCIPLINES,
  UNIRV_VF_LETTERS,
  applyGabaritoAction,
  applyUniRvVfAction,
  computeEffectiveQuestions,
  computeFuvestDayScore,
  computeFuvestPhase1Score,
  computeStudyDay,
  extractGabaritoWrongQuestions,
  formatDateBR,
  formatEssayScore,
  formatHMS,
  getEnemAccuracyLevel,
  getExamBlockMeta,
  getExamBlockQuestionStart,
  getQuestionDifficultyMeta,
  summarizeGabarito,
  summarizeUniRvVfGabarito,
} from '../shared/rules';
import {
  ENEM_BOOKLET_COLORS,
  type Axis,
  type EnemYearSummary,
  type ErrorNote,
  type Essay,
  type EssayFile,
  type EssayGrader,
  type Exam,
  type ExamArea,
  type ExamBlock,
  type ExamBoard,
  type ExamDeliveryMode,
  type ExamDiagnosticsPayload,
  type ExamFile,
  type ExamQuestion,
  type ExamQuestionJob,
  type ExamSession,
  type ForeignLanguageChoice,
  type FuvestDay2Type,
  type FuvestFormat,
  type FuvestPastEdition,
  type FuvestPhase,
  type GabaritoChoice,
  type GabaritoMap,
  type QuestionDifficulty,
  type Repertoire,
  type UfgBookletType,
  type UfgPastEdition,
  type UfgShift,
  type UniRvModel,
  type UniRvPastEdition,
} from '../shared/types';
import { deriveBoardFromError, suggestTopicsForArea } from '../shared/syllabusData';
import {
  computeProjectedEndClock,
  formatClockHM,
  formatMinutesCompact,
  resolveExamTargetSeconds,
  splitMinutesToHM,
} from '../shared/examTimers';

type CompCommentKey = 'c1_comment' | 'c2_comment' | 'c3_comment' | 'c4_comment' | 'c5_comment';

interface GabaritoWrongItem {
  questionNumber: number;
  itemLabel?: string;
  choice?: GabaritoChoice;
  topic?: string;
  syllabus_key?: string | null;
  reason?: ErrorNote['reason'];
  action_plan?: string | null;
  question_id?: number | null;
  question_note?: string | null;
}

interface GabaritoWrongBatchPayload {
  defaultReason?: ErrorNote['reason'];
  defaultActionPlan?: string;
  items: GabaritoWrongItem[];
}

const DEFAULT_WIZ_QUESTIONS: Record<string, number> = Object.fromEntries(
  Object.values(ALL_EXAM_BLOCK_META).map((m) => [m.code, m.defaultQuestions])
);

const ENEM_EDITION_VARIANTS = ['Regular', 'PPL', 'Reaplicação', 'Outros'] as const;
type EnemEditionVariantChoice = (typeof ENEM_EDITION_VARIANTS)[number];

function getEnemEditionKey(y: EnemYearSummary): string {
  return y.edition_key ?? `${y.year}::${String(y.application_type || 'Regular').trim() || 'Regular'}`;
}

function getEnemVariantLabel(y: EnemYearSummary): string | null {
  const app = String(y.application_type || 'Regular').trim();
  return app && app !== 'Regular' ? app : null;
}

function formatEnemEditionTitle(y: EnemYearSummary): string {
  const v = getEnemVariantLabel(y);
  return v ? `ENEM ${y.year} (${v})` : `ENEM ${y.year}`;
}

export function ExamsPage({ mode = 'simulados' }: { mode?: 'simulados' | 'enem' }) {
  const { route, navigate, settings, dataVersion, bumpData, pushToast, playSound } = useAppStore();
  const todayIso = computeStudyDay(Date.now(), 5);

  const [sessions, setSessions] = useState<ExamSession[]>([]);
  const [exams, setExams] = useState<Exam[]>([]);
  const [enemYears, setEnemYears] = useState<EnemYearSummary[]>([]);
  const [unirvEditions, setUnirvEditions] = useState<UniRvPastEdition[]>([]);
  const [ufgEditions, setUfgEditions] = useState<UfgPastEdition[]>([]);
  const [fuvestEditions, setFuvestEditions] = useState<FuvestPastEdition[]>([]);
  const [graders, setGraders] = useState<EssayGrader[]>([]);
  const [axes, setAxes] = useState<Axis[]>([]);
  const [repertoires, setRepertoires] = useState<Repertoire[]>([]);

  const [selectedSessionId, setSelectedSessionId] = useState<number | null>(null);
  const [selectedExam, setSelectedExam] = useState<Exam | null>(null);
  const [diagnostics, setDiagnostics] = useState<ExamDiagnosticsPayload | null>(null);

  // Provas Anteriores states (ENEM / UniRV / UFG / FUVEST)
  const [pastBoard, setPastBoard] = useState<ExamBoard>('ENEM');
  const [selectedEnemKey, setSelectedEnemKey] = useState<string | null>(null);
  const [selectedEnemDay, setSelectedEnemDay] = useState<1 | 2>(1);
  const [selectedUniRvEdition, setSelectedUniRvEdition] = useState<string | null>(null);
  const [selectedUfgEdition, setSelectedUfgEdition] = useState<string | null>(null);
  const [selectedUfgShift, setSelectedUfgShift] = useState<'matutino' | 'vespertino'>('matutino');
  const [selectedFuvestEdition, setSelectedFuvestEdition] = useState<string | null>(null);
  const [selectedFuvestPhase, setSelectedFuvestPhase] = useState<FuvestPhase>('fase1');
  const [compareEditionA, setCompareEditionA] = useState<string>('2024::Regular');
  const [compareEditionB, setCompareEditionB] = useState<string>('2023::Regular');
  const [showCompare, setShowCompare] = useState(false);

  // Add UniRV/UFG/FUVEST Past Edition modal
  const [addPastOpen, setAddPastOpen] = useState(false);
  const [newPastEdition, setNewPastEdition] = useState('2026/2');
  const [newPastColor, setNewPastColor] = useState('#10B981');
  const [newPastLang, setNewPastLang] = useState<ForeignLanguageChoice>('Inglês');
  const [newPastBooklet, setNewPastBooklet] = useState<UfgBookletType>('Tipo A');
  const [newPastUniRvModel, setNewPastUniRvModel] = useState<UniRvModel>('multiple_choice');
  const [newFuvestPhaseMode, setNewFuvestPhaseMode] = useState<'all' | FuvestPhase>('all');
  const [newFuvestFormat, setNewFuvestFormat] = useState<FuvestFormat>('v2027');
  const [newFuvestBooklet, setNewFuvestBooklet] = useState('V1');
  const [newFuvestCareer, setNewFuvestCareer] = useState('');
  const [newFuvestQCount, setNewFuvestQCount] = useState<number>(80);
  const [newFuvestDay2Type, setNewFuvestDay2Type] = useState<FuvestDay2Type>(1);
  const [newFuvestDay2Discs, setNewFuvestDay2Discs] = useState<Record<string, number>>({
    FUVEST_D2_MAT: 4,
    FUVEST_D2_FIS: 4,
    FUVEST_D2_QUI: 4,
  });

  // Create Session Modal
  const [sessionModalOpen, setSessionModalOpen] = useState(false);
  const [sessName, setSessName] = useState('');
  const [sessColor, setSessColor] = useState('#FF7A1F');

  // 3-Step New Exam Wizard
  const [wizardOpen, setWizardOpen] = useState(false);
  const [wizardStep, setWizardStep] = useState<1 | 2 | 3>(1);
  const [wizBoard, setWizBoard] = useState<ExamBoard>('ENEM');
  const [wizUniRvModel, setWizUniRvModel] = useState<UniRvModel>('multiple_choice');
  const [wizFuvestPhase, setWizFuvestPhase] = useState<FuvestPhase>('fase1');
  const [wizFuvestFormat, setWizFuvestFormat] = useState<FuvestFormat>('v2027');
  const [wizFuvestBooklet, setWizFuvestBooklet] = useState('');
  const [wizFuvestCareer, setWizFuvestCareer] = useState('');
  const [wizFuvestDay2Type, setWizFuvestDay2Type] = useState<FuvestDay2Type>(1);
  const [wizFuvestIsSimulado, setWizFuvestIsSimulado] = useState<boolean>(true);
  const [wizFuvestQCount, setWizFuvestQCount] = useState<number>(80);
  const [wizFuvestDay2Discs, setWizFuvestDay2Discs] = useState<Record<string, number>>({
    FUVEST_D2_MAT: 4,
    FUVEST_D2_FIS: 4,
    FUVEST_D2_QUI: 4,
  });
  const [wizSessionId, setWizSessionId] = useState<number>(0);
  const [wizNewSessionName, setWizNewSessionName] = useState('Simulados Gerais');
  const [wizSubmitting, setWizSubmitting] = useState(false);
  const [wizName, setWizName] = useState('');
  const [wizDate, setWizDate] = useState(todayIso);
  const [wizColor, setWizColor] = useState('#FF7A1F');
  const [wizDeliveryMode, setWizDeliveryMode] = useState<ExamDeliveryMode>('printed');
  const [wizForeignLang, setWizForeignLang] = useState<ForeignLanguageChoice>('Inglês');
  const [wizBookletType, setWizBookletType] = useState<UfgBookletType>('Tipo A');
  const [wizNotes, setWizNotes] = useState('');
  const [wizSplitMode, setWizSplitMode] = useState<'day' | 'area'>('day');
  const [wizDayChoice, setWizDayChoice] = useState<'1' | '2' | 'both'>('1');
  const [wizUfgShift, setWizUfgShift] = useState<UfgShift>('completo');
  const [wizAreas, setWizAreas] = useState<ExamArea[]>(['MT']);
  const [wizQuestions, setWizQuestions] = useState<Record<string, number>>(DEFAULT_WIZ_QUESTIONS);
  const [wizPredictedPercent, setWizPredictedPercent] = useState('');
  const [wizPredictedScore, setWizPredictedScore] = useState('');

  // Full-Screen Exam Chronometer
  const [chronoExam, setChronoExam] = useState<Exam | null>(null);
  const { setExamModeActive } = useNoiseStore();
  useEffect(() => {
    setExamModeActive(Boolean(chronoExam));
    return () => setExamModeActive(false);
  }, [chronoExam, setExamModeActive]);
  const [chronoMode, setChronoMode] = useState<'progressive' | 'countdown'>('countdown');
  const [chronoTargetSec, setChronoTargetSec] = useState(5 * 3600 + 1800);
  const [chronoStartedAtMs, setChronoStartedAtMs] = useState<number>(() => Date.now());
  const [chronoAdjustOpen, setChronoAdjustOpen] = useState(false);
  const [chronoAdjHours, setChronoAdjHours] = useState(5);
  const [chronoAdjMinutes, setChronoAdjMinutes] = useState(30);
  const [chronoSec, setChronoSec] = useState(0);
  const [chronoRunning, setChronoRunning] = useState(false);
  const [essayChronoSec, setEssayChronoSec] = useState(0);
  const [essayChronoRunning, setEssayChronoRunning] = useState(false);
  const [chronoSplits, setChronoSplits] = useState<Array<{ label: string; at_sec: number }>>([]);
  const [chronoSplitLabel, setChronoSplitLabel] = useState('Linguagens');

  // Standardized Essay Modal inside Exam / ENEM Dia 1 / UniRV / UFG Matutino
  const [examEssayModal, setExamEssayModal] = useState<{ open: boolean; exam: Exam | null; editingEssay: Essay | null }>({
    open: false,
    exam: null,
    editingEssay: null,
  });

  // Lightbox for previewing essay image/PDF directly inside ENEM / Simulado
  const [previewEssayFile, setPreviewEssayFile] = useState<EssayFile | null>(null);
  const [previewZoom, setPreviewZoom] = useState(1);
  const [previewRotate, setPreviewRotate] = useState(0);

  // Add Edition Modal (ENEM)
  const [addYearOpen, setAddYearOpen] = useState(false);
  const [newYearInput, setNewYearInput] = useState(() => String(new Date().getFullYear()));
  const [newEnemVariant, setNewEnemVariant] = useState<EnemEditionVariantChoice>('Regular');
  const [newEnemCustomVariant, setNewEnemCustomVariant] = useState('');
  const [newYearColor, setNewYearColor] = useState('#FF7A1F');

  // Mentor de Correção Wizard
  const [mentorWizardExamId, setMentorWizardExamId] = useState<number | null>(null);

  // Modelos Personalizados (lazy loaded)
  const [customTemplates, setCustomTemplates] = useState<CustomExamTemplate[]>([]);
  const [customPastGroups, setCustomPastGroups] = useState<CustomPastGroup[]>([]);
  const [customSubjects, setCustomSubjects] = useState<Subject[]>([]);
  const [customLoading, setCustomLoading] = useState(false);
  const [customShowArchived, setCustomShowArchived] = useState(false);
  const [customCreatorOpen, setCustomCreatorOpen] = useState(false);
  const [customEditingTpl, setCustomEditingTpl] = useState<CustomExamTemplate | null>(null);
  const [customInitPreset, setCustomInitPreset] = useState<{
    title: string;
    color: string;
    icon: string;
    board_name: string;
    blueprint: CustomExamBlueprint;
  } | null>(null);

  const loadCustomTemplates = async (includeArchived = customShowArchived) => {
    setCustomLoading(true);
    try {
      const [tpls, past, subs] = await Promise.all([
        api.get<CustomExamTemplate[]>(`/custom-exams/templates${includeArchived ? '?archived=1' : ''}`),
        api.get<CustomPastGroup[]>('/custom-exams/past'),
        api.get<Subject[]>('/subjects'),
      ]);
      setCustomTemplates(tpls);
      setCustomPastGroups(past);
      setCustomSubjects(subs);
    } catch {
      // ignore offline transient errors
    } finally {
      setCustomLoading(false);
    }
  };

  const handleUseCustomTemplate = async (tpl: CustomExamTemplate, kind: 'simulado' | 'past') => {
    try {
      const res = await api.post<{ id: number }>(`/custom-exams/templates/${tpl.id}/create-exam`, {
        kind,
        name: kind === 'past' ? `${tpl.name} (${new Date().getFullYear()})` : `${tpl.name} — Tentativa`,
        date: todayIso,
      });
      setWizardOpen(false);
      pushToast({ message: `"${tpl.name}" pronto para responder!`, tone: 'success' });
      bumpData();
      navigate(`/simulados/${res.id}`);
    } catch (err: any) {
      pushToast({ message: err?.message || 'Erro ao criar prova a partir do modelo.', tone: 'error' });
    }
  };

  const handleToggleFavCustom = async (tpl: CustomExamTemplate) => {
    await api.patch(`/custom-exams/templates/${tpl.id}/favorite`, { favorite: tpl.favorite !== 1 });
    void loadCustomTemplates();
  };

  const handleToggleArchiveCustom = async (tpl: CustomExamTemplate) => {
    await api.patch(`/custom-exams/templates/${tpl.id}/archive`, { archived: tpl.archived !== 1 });
    pushToast({ message: tpl.archived ? 'Modelo reativado.' : 'Modelo arquivado.', tone: 'info' });
    void loadCustomTemplates();
  };

  const handleDuplicateCustom = async (tpl: CustomExamTemplate) => {
    await api.post(`/custom-exams/templates/${tpl.id}/duplicate`, {});
    pushToast({ message: 'Modelo duplicado!', tone: 'success' });
    void loadCustomTemplates();
  };

  const handleDeleteCustom = async (tpl: CustomExamTemplate) => {
    await api.del(`/custom-exams/templates/${tpl.id}`);
    pushToast({ message: 'Modelo movido para a Lixeira.', tone: 'info' });
    void loadCustomTemplates();
  };

  const openCustomCreatorNew = () => {
    setCustomEditingTpl(null);
    setCustomInitPreset(null);
    setCustomCreatorOpen(true);
    if (customSubjects.length === 0) void loadCustomTemplates();
  };

  const openCustomCreatorPreset = (preset: CustomStarterPreset) => {
    setCustomEditingTpl(null);
    setCustomInitPreset({
      title: preset.title,
      color: preset.color,
      icon: preset.icon,
      board_name: preset.board_name,
      blueprint: preset.blueprint(),
    });
    setCustomCreatorOpen(true);
    if (customSubjects.length === 0) void loadCustomTemplates();
  };

  const openCustomCreatorEdit = (tpl: CustomExamTemplate) => {
    setCustomInitPreset(null);
    setCustomEditingTpl(tpl);
    setCustomCreatorOpen(true);
    if (customSubjects.length === 0) void loadCustomTemplates();
  };

  const loadAll = () => {
    Promise.all([
      api.get<ExamSession[]>('/exam-sessions'),
      api.get<Exam[]>(mode === 'simulados' ? '/exams?kind=custom' : '/exams'),
      api.get<EnemYearSummary[]>('/enem/years'),
      api.get<UniRvPastEdition[]>('/vestibular/past?board=UNIRV'),
      api.get<UfgPastEdition[]>('/vestibular/past?board=UFG'),
      api.get<FuvestPastEdition[]>('/vestibular/past?board=FUVEST'),
      api.get<EssayGrader[]>('/graders'),
      api.get<Axis[]>('/axes'),
      api.get<Repertoire[]>('/repertoires'),
      api.get<ExamDiagnosticsPayload>('/exams/diagnostics'),
    ])
      .then(([s, ex, ey, urv, ufg, fuv, gr, ax, reps, diag]) => {
        setSessions(s);
        setExams(ex);
        setEnemYears(ey);
        setUnirvEditions(urv);
        setUfgEditions(ufg);
        setFuvestEditions(fuv);
        setGraders(gr);
        setAxes(ax);
        setRepertoires(reps);
        setDiagnostics(diag);
        const firstCustom = s.find((x) => x.kind === 'custom');
        if (firstCustom && !wizSessionId) setWizSessionId(firstCustom.id);
      })
      .catch(() => {});
  };

  useEffect(() => {
    loadAll();
  }, [dataVersion, mode]);

  useEffect(() => {
    const onNewExam = (ev: Event) => {
      const prefill = (ev as CustomEvent<{ prefill?: { title?: string; date?: string; board?: ExamBoard } }>).detail?.prefill;
      openNewExamWizard(selectedSessionId ?? undefined);
      if (prefill?.board) setWizBoard(prefill.board);
      if (prefill?.title) setWizName(prefill.title);
      if (prefill?.date && /^\d{4}-\d{2}-\d{2}$/.test(prefill.date)) setWizDate(prefill.date);
    };
    window.addEventListener('enemhub:new-exam', onNewExam);
    const onCustomCreate = () => openCustomCreatorNew();
    window.addEventListener('enemhub:custom-exam-create', onCustomCreate);
    return () => {
      window.removeEventListener('enemhub:new-exam', onNewExam);
      window.removeEventListener('enemhub:custom-exam-create', onCustomCreate);
    };
  }, [sessions, selectedSessionId]);

  // Open custom gallery or creator when deep-linked from Global Search (?customTemplate=ID)
  useEffect(() => {
    const [, qs = ''] = route.split('?');
    if (!qs) return;
    const params = new URLSearchParams(qs);
    const tplId = Number(params.get('customTemplate'));
    if (tplId > 0) {
      setWizBoard('CUSTOM');
      setWizardOpen(true);
      void loadCustomTemplates().then(() => {
        api
          .get<{ template: CustomExamTemplate }>(`/custom-exams/templates/${tplId}`)
          .then((res) => {
            if (res?.template) openCustomCreatorEdit(res.template);
          })
          .catch(() => {});
      });
    }
  }, [route]);

  // Refresh custom templates when Personalizado tab is active
  useEffect(() => {
    if ((wizardOpen && wizBoard === 'CUSTOM') || (mode === 'enem' && pastBoard === 'CUSTOM')) {
      void loadCustomTemplates(customShowArchived);
    }
  }, [wizardOpen, wizBoard, mode, pastBoard, customShowArchived]);

  // Sync deep route /simulados/:id or /enem?board=...
  useEffect(() => {
    const [pathOnly, qs = ''] = route.split('?');
    const parts = pathOnly.split('/').filter(Boolean);
    if (parts[0] === 'simulados' && parts[1] && !Number.isNaN(Number(parts[1]))) {
      const id = Number(parts[1]);
      api.get<Exam>(`/exams/${id}`).then(setSelectedExam).catch(() => {});
    } else if (parts[0] === 'simulados' && !parts[1]) {
      setSelectedExam(null);
    }
    const params = new URLSearchParams(qs);
    const qBoard = params.get('board')?.toUpperCase();
    if (qBoard === 'UNIRV' || qBoard === 'UFG' || qBoard === 'ENEM' || qBoard === 'FUVEST') {
      setPastBoard(qBoard);
      if (qBoard !== 'ENEM') setSelectedEnemKey(null);
      if (qBoard !== 'UNIRV') setSelectedUniRvEdition(null);
      if (qBoard !== 'UFG') setSelectedUfgEdition(null);
      if (qBoard !== 'FUVEST') setSelectedFuvestEdition(null);
    }
    const qYear = params.get('year');
    const qApp = params.get('app');
    if (qYear) setSelectedEnemKey(`${qYear}::${qApp || 'Regular'}`);
    const qEd = params.get('edition');
    if (qEd) {
      if (qBoard === 'UNIRV') setSelectedUniRvEdition(qEd);
      if (qBoard === 'UFG') setSelectedUfgEdition(qEd);
      if (qBoard === 'FUVEST') setSelectedFuvestEdition(qEd);
    }
    const qPhase = params.get('phase');
    if (qPhase === 'fase1' || qPhase === 'fase2_dia1' || qPhase === 'fase2_dia2' || qPhase === 'competencias_especificas') {
      setSelectedFuvestPhase(qPhase);
    }
  }, [route, dataVersion]);

  // Chronometer interval (main exam + independent essay sub-timer)
  useEffect(() => {
    if (!chronoExam || !chronoRunning) return;
    const id = window.setInterval(() => {
      setChronoSec((s) => s + 1);
      if (essayChronoRunning) {
        setEssayChronoSec((e) => e + 1);
      }
    }, 1000);
    return () => window.clearInterval(id);
  }, [chronoExam, chronoRunning, essayChronoRunning]);

  const openNewExamWizard = (sessionId?: number) => {
    const customSessions = sessions.filter((s) => s.kind === 'custom');
    const validProvided = sessionId && customSessions.some((s) => s.id === sessionId) ? sessionId : undefined;
    setWizSessionId(validProvided || customSessions[0]?.id || 0);
    setWizNewSessionName('Simulados Gerais');
    setWizSubmitting(false);
    setWizardStep(1);
    setWizBoard('ENEM');
    setWizUniRvModel('multiple_choice');
    setWizFuvestPhase('fase1');
    setWizFuvestFormat('v2027');
    setWizFuvestBooklet('');
    setWizFuvestCareer('');
    setWizFuvestDay2Type(1);
    setWizFuvestIsSimulado(true);
    setWizFuvestQCount(80);
    setWizFuvestDay2Discs({ FUVEST_D2_MAT: 4, FUVEST_D2_FIS: 4, FUVEST_D2_QUI: 4 });
    setWizName('');
    setWizDate(todayIso);
    setWizColor('#FF7A1F');
    setWizDeliveryMode('printed');
    setWizForeignLang('Inglês');
    setWizBookletType('Tipo A');
    setWizNotes('');
    setWizSplitMode('day');
    setWizDayChoice('1');
    setWizUfgShift('completo');
    setWizAreas(['MT']);
    setWizQuestions(DEFAULT_WIZ_QUESTIONS);
    setWizPredictedPercent('');
    setWizPredictedScore('');
    setWizardOpen(true);
  };

  const handleCreateSession = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sessName.trim()) return;
    try {
      const created = await api.post<ExamSession>('/exam-sessions', { name: sessName.trim(), color: sessColor });
      setSessName('');
      setSessionModalOpen(false);
      setSelectedSessionId(created.id);
      bumpData();
      playSound('save_item');
      pushToast({ message: `Sessão "${created.name}" criada!`, tone: 'success' });
    } catch (err) {
      pushToast({ message: (err as Error).message || 'Não foi possível criar a sessão.', tone: 'error' });
    }
  };

  const getWizardTargetAreas = (): ExamArea[] => {
    if (wizBoard === 'FUVEST') {
      if (wizFuvestPhase === 'fase1') return ['FUVEST_CG'];
      if (wizFuvestPhase === 'fase2_dia1') return [wizFuvestFormat === 'v2028' ? 'FUVEST_D1_LING' : 'FUVEST_D1_POR'];
      if (wizFuvestPhase === 'fase2_dia2') {
        if (wizFuvestFormat === 'v2028') {
          return FUVEST_DAY2_V2028_TYPES[wizFuvestDay2Type].blocks.map((b) => b.area);
        }
        return Object.keys(wizFuvestDay2Discs) as ExamArea[];
      }
      return ['FUVEST_D2_ART'];
    }
    if (wizBoard === 'UNIRV') {
      if (wizSplitMode === 'day') return UNIRV_DISCIPLINES.map((d) => d.code);
      return wizAreas;
    }
    if (wizBoard === 'UFG') {
      if (wizSplitMode === 'day') {
        if (wizUfgShift === 'matutino') return ['UFG_L'];
        if (wizUfgShift === 'vespertino') return ['UFG_M', 'UFG_CN', 'UFG_CH'];
        return UFG_AREAS.map((a) => a.code);
      }
      return wizAreas;
    }
    if (wizSplitMode === 'day') {
      return wizDayChoice === '1' ? ['LC', 'CH'] : wizDayChoice === '2' ? ['CN', 'MT'] : ['LC', 'CH', 'CN', 'MT'];
    }
    return wizAreas;
  };

  const handleWizardSubmit = async () => {
    const trimmedName = wizName.trim();
    if (trimmedName.length < 2) {
      pushToast({ message: 'Informe um nome com pelo menos 2 caracteres para o simulado.', tone: 'error' });
      return;
    }
    const targetAreas = getWizardTargetAreas();

    if (wizBoard === 'FUVEST' && wizFuvestPhase === 'fase2_dia2' && wizFuvestFormat === 'v2027') {
      const discEntries = Object.entries(wizFuvestDay2Discs);
      if (discEntries.length < 2 || discEntries.length > 4) {
        pushToast({ message: 'Na 2ª fase Dia 2 (v2027), selecione de 2 a 4 disciplinas.', tone: 'error' });
        return;
      }
      const sumQ = discEntries.reduce((acc, [, q]) => acc + Number(q || 0), 0);
      if (sumQ !== 12) {
        pushToast({ message: `A distribuição das disciplinas do Dia 2 deve somar 12 questões (atualmente ${sumQ}).`, tone: 'error' });
        return;
      }
    }

    if (targetAreas.length === 0) {
      pushToast({ message: 'Selecione ao menos uma área/disciplina para o simulado.', tone: 'error' });
      return;
    }

    const sanitizedQuestions: Record<string, number> = {};
    for (const ar of targetAreas) {
      if (wizBoard === 'FUVEST') {
        if (ar === 'FUVEST_CG') {
          sanitizedQuestions[ar] = Math.max(10, Math.min(120, Math.round(wizFuvestQCount || 80)));
        } else if (wizFuvestPhase === 'fase2_dia2' && wizFuvestFormat === 'v2027') {
          sanitizedQuestions[ar] = wizFuvestDay2Discs[ar] ?? 4;
        } else {
          sanitizedQuestions[ar] = getExamBlockMeta(ar).defaultQuestions;
        }
        continue;
      }
      if (wizBoard === 'UNIRV' && wizUniRvModel === 'true_false') {
        sanitizedQuestions[ar] = 8;
        continue;
      }
      const defQ = getExamBlockMeta(ar).defaultQuestions;
      const rawVal = Number(wizQuestions[ar]);
      const clamped = Number.isFinite(rawVal) && rawVal >= 1 ? Math.min(180, Math.round(rawVal)) : defQ;
      sanitizedQuestions[ar] = clamped;
    }

    setWizSubmitting(true);
    try {
      let targetSessionId = wizSessionId;
      if (!targetSessionId || !sessions.some((s) => s.id === targetSessionId && s.kind === 'custom')) {
        const fallbackSessionName = wizNewSessionName.trim().length >= 2 ? wizNewSessionName.trim() : 'Simulados Gerais';
        const createdSession = await api.post<ExamSession>('/exam-sessions', {
          name: fallbackSessionName,
          color: wizColor,
        });
        targetSessionId = createdSession.id;
      }

      const created = await api.post<Exam>('/exams', {
        session_id: targetSessionId,
        name: trimmedName,
        date: /^\d{4}-\d{2}-\d{2}$/.test(wizDate) ? wizDate : todayIso,
        color: wizColor,
        exam_board: wizBoard,
        delivery_mode: wizDeliveryMode,
        ...(wizBoard === 'UFG' ? { shift_kind: wizUfgShift, booklet_color: wizBookletType, foreign_language: wizForeignLang } : {}),
        ...(wizBoard === 'UNIRV' ? { shift_kind: 'completo', unirv_model: wizUniRvModel, foreign_language: wizForeignLang } : {}),
        ...(wizBoard === 'FUVEST'
          ? {
              fuvest_phase: wizFuvestPhase,
              fuvest_format: wizFuvestFormat,
              fuvest_booklet: wizFuvestBooklet.trim() || null,
              fuvest_career: wizFuvestCareer.trim() || null,
              fuvest_day2_type: wizFuvestPhase === 'fase2_dia2' && wizFuvestFormat === 'v2028' ? wizFuvestDay2Type : null,
              fuvest_is_simulado: wizFuvestIsSimulado,
              fuvest_question_count: wizFuvestPhase === 'fase1' ? sanitizedQuestions['FUVEST_CG'] : undefined,
              day2_disciplines:
                wizFuvestPhase === 'fase2_dia2' && wizFuvestFormat === 'v2027'
                  ? Object.entries(wizFuvestDay2Discs).map(([area, questions]) => ({ area: area as ExamArea, questions }))
                  : undefined,
            }
          : {}),
        notes: wizNotes || null,
        split_mode: wizBoard === 'FUVEST' ? 'area' : wizSplitMode,
        ...(wizBoard === 'ENEM' && wizSplitMode === 'day' ? { day_choice: wizDayChoice } : { areas: targetAreas }),
        questions_per_area: sanitizedQuestions,
        predicted_percent: wizPredictedPercent.trim() !== '' && Number.isFinite(Number(wizPredictedPercent)) ? Number(wizPredictedPercent) : null,
        predicted_score: wizPredictedScore.trim() !== '' && Number.isFinite(Number(wizPredictedScore)) ? Number(wizPredictedScore) : null,
      });
      setWizardOpen(false);
      bumpData();
      playSound('save_item');
      navigate(`/simulados/${created.id}`);
      pushToast({ message: 'Simulado criado!', tone: 'success' });
    } catch (err) {
      pushToast({ message: (err as Error).message || 'Não foi possível criar o simulado.', tone: 'error' });
    } finally {
      setWizSubmitting(false);
    }
  };

  const handleSaveBlocks = async (exam: Exam, blocks: Exam['blocks']) => {
    try {
      const updated = await api.put<Exam>(`/exams/${exam.id}/blocks`, { blocks, status: 'done' });
      if (selectedExam?.id === exam.id) setSelectedExam(updated);
      bumpData();
      playSound('save_item');
      const hasWrong = (updated.blocks || []).some((b) => {
        const validQ = Math.max(0, b.questions - (b.annulled ?? 0));
        const inferredWrong = Math.max(0, validQ - b.correct - (b.blank ?? 0));
        const gabaritoWrong = b.answers
          ? Object.values(b.answers).some((ans) => ans?.status === 'wrong')
          : false;
        return inferredWrong > 0 || gabaritoWrong;
      });
      if (hasWrong) {
        pushToast({
          message: 'Acertos salvos! Quer transformar seus erros em pontos na próxima prova?',
          tone: 'success',
          actionLabel: 'Corrigir com o Mentor',
          durationMs: 7000,
          onAction: () => setMentorWizardExamId(updated.id),
        });
      } else {
        pushToast({ message: 'Notas, gabarito e acertos salvos!', tone: 'success' });
      }
    } catch (err) {
      pushToast({ message: (err as Error).message || 'Não foi possível salvar os blocos.', tone: 'error' });
    }
  };

  const handleUpdateExamMeta = async (
    examId: number,
    patch: {
      delivery_mode?: ExamDeliveryMode;
      booklet_color?: string | null;
      foreign_language?: string | null;
      unirv_model?: UniRvModel;
      fuvest_phase?: FuvestPhase;
      fuvest_format?: FuvestFormat;
      fuvest_booklet?: string | null;
      fuvest_day2_type?: FuvestDay2Type | null;
      fuvest_career?: string | null;
      fuvest_is_simulado?: boolean;
      predicted_percent?: number | null;
      predicted_score?: number | null;
      perceived_fatigue?: number | null;
      calibration_note?: string | null;
    }
  ) => {
    try {
      const updated = await api.patch<Exam>(`/exams/${examId}`, patch);
      if (selectedExam?.id === examId) setSelectedExam(updated);
      bumpData();
      pushToast({ message: 'Dados da prova atualizados!', tone: 'success' });
    } catch (err) {
      pushToast({ message: (err as Error).message || 'Não foi possível atualizar a prova.', tone: 'error' });
    }
  };

  const handleUploadExamFile = async (examId: number, files: FileList | null, kind: ExamFile['kind']) => {
    if (!files || files.length === 0) return;
    const fd = new FormData();
    Array.from(files).forEach((f) => fd.append('files', f));
    fd.append('kind', kind);
    try {
      const inserted = await api.upload<ExamFile[]>(`/exams/${examId}/files`, fd);
      const refreshed = await api.get<Exam>(`/exams/${examId}`);
      if (selectedExam?.id === examId) setSelectedExam(refreshed);
      bumpData();
      pushToast({ message: 'Arquivo anexado à prova!', tone: 'success' });

      const board = (refreshed.exam_board ?? 'ENEM').toUpperCase();
      const isSupportedBoard = board !== 'UNIRV' && board !== 'UFG' && board !== 'FUVEST';
      const isPastEnem = Boolean(refreshed.enem_year) || refreshed.session_kind === 'enem_past';
      const storageKey = isPastEnem ? 'eh_qb_autotranscribe_enem' : 'eh_qb_autotranscribe_simulados';
      const defaultOn = isPastEnem ? '1' : '0';
      const autoEnabled =
        typeof window !== 'undefined'
          ? (window.localStorage.getItem(storageKey) ?? defaultOn) === '1'
          : defaultOn === '1';

      // Gabaritos oficiais em provas suportadas são sempre extraídos imediatamente para alimentar o cartão de respostas
      const shouldProcess =
        isSupportedBoard &&
        Array.isArray(inserted) &&
        inserted.length > 0 &&
        (kind === 'gabarito' || (autoEnabled && kind === 'prova'));

      if (shouldProcess) {
        const queuedIds: number[] = [];
        for (const fRow of inserted) {
          if (fRow?.id) {
            try {
              await api.post(`/question-transcribe/exam_file/${fRow.id}`, {
                foreign_language: refreshed.foreign_language ?? null,
              });
              queuedIds.push(fRow.id);
            } catch (transErr) {
              pushToast({
                message:
                  transErr instanceof ApiError
                    ? transErr.message
                    : 'Não foi possível iniciar a transcrição com Gemini.',
                tone: 'error',
              });
            }
          }
        }

        if (queuedIds.length > 0) {
          bumpData();
          pushToast({
            message:
              kind === 'gabarito'
                ? 'Extraindo gabarito oficial com Gemini para o cartão de respostas...'
                : 'Transcrição com Gemini iniciada em segundo plano.',
            tone: 'info',
          });

          void (async () => {
            const pending = new Set(queuedIds);
            const errors: string[] = [];
            for (let attempt = 0; attempt < 90 && pending.size > 0; attempt++) {
              await new Promise((r) => setTimeout(r, 1500));
              for (const fid of Array.from(pending)) {
                try {
                  const st = await api.get<{ job: ExamQuestionJob | null }>(
                    `/question-transcribe/status/${fid}?kind=exam_file`
                  );
                  if (!st.job || st.job.status === 'done' || st.job.status === 'error') {
                    if (st.job?.status === 'error') {
                      errors.push(st.job.error_message || 'Falha ao processar anexo com Gemini.');
                    }
                    pending.delete(fid);
                  }
                } catch {
                  pending.delete(fid);
                }
              }
            }
            try {
              const latest = await api.get<Exam>(`/exams/${examId}`);
              setSelectedExam((prev) => (prev?.id === examId ? latest : prev));
              bumpData();
              if (errors.length > 0) {
                pushToast({ message: errors[0], tone: 'error' });
              } else if (kind === 'gabarito') {
                pushToast({
                  message: 'Gabarito oficial extraído e aplicado ao cartão de respostas!',
                  tone: 'success',
                });
              }
            } catch {
              // ignore silent background refresh
            }
          })();
        }
      }
    } catch (err) {
      pushToast({ message: (err as Error).message, tone: 'error' });
    }
  };

  const handleDeleteExamFile = async (examId: number, fileId: number) => {
    await api.del(`/exams/${examId}/files/${fileId}`);
    if (selectedExam?.id === examId) {
      const refreshed = await api.get<Exam>(`/exams/${examId}`);
      setSelectedExam(refreshed);
    }
    bumpData();
    pushToast({ message: 'Arquivo removido.', tone: 'info' });
  };

  const handleUploadEssayFiles = async (essayId: number, files: FileList | null) => {
    if (!files || files.length === 0) return;
    const fd = new FormData();
    for (const f of Array.from(files)) {
      const ext = f.name.toLowerCase();
      if (!ext.endsWith('.jpg') && !ext.endsWith('.jpeg') && !ext.endsWith('.png') && !ext.endsWith('.pdf')) {
        pushToast({ message: `Arquivo "${f.name}" recusado: use JPG, PNG ou PDF.`, tone: 'error' });
        return;
      }
      fd.append('files', f);
    }
    fd.append('kind', 'essay');
    try {
      await api.upload(`/essays/${essayId}/files`, fd);
      bumpData();
      pushToast({ message: 'Foto/PDF anexado à redação!', tone: 'success' });
    } catch (err) {
      pushToast({ message: (err as Error).message, tone: 'error' });
    }
  };

  const handleDeleteEssayFile = async (essayId: number, fileId: number) => {
    await api.del(`/essays/${essayId}/files/${fileId}`);
    if (previewEssayFile?.id === fileId) setPreviewEssayFile(null);
    if (examEssayModal.editingEssay?.id === essayId) {
      setExamEssayModal((prev) =>
        prev.editingEssay
          ? {
              ...prev,
              editingEssay: {
                ...prev.editingEssay,
                files: (prev.editingEssay.files ?? []).filter((f) => f.id !== fileId),
              },
            }
          : prev
      );
    }
    bumpData();
    pushToast({ message: 'Anexo da redação removido.', tone: 'info' });
  };

  const startExamChrono = (exam: Exam) => {
    const resolved = resolveExamTargetSeconds(exam, settings);
    const { hours, minutes } = splitMinutesToHM(Math.round(resolved.seconds / 60));
    setChronoExam(exam);
    setChronoSec(0);
    setChronoStartedAtMs(Date.now());
    setChronoTargetSec(resolved.seconds);
    setChronoAdjHours(hours);
    setChronoAdjMinutes(minutes);
    setChronoAdjustOpen(false);
    setEssayChronoSec(0);
    setEssayChronoRunning(false);
    setChronoSplits([]);
    setChronoSplitLabel(exam.blocks?.[0]?.area ? getExamBlockMeta(exam.blocks[0].area).short : 'Linguagens');
    setChronoRunning(true);
  };

  const applyChronoTargetHM = (nextH: number, nextM: number) => {
    const hClamped = Math.max(0, Math.min(23, Number.isFinite(nextH) ? Math.round(nextH) : 0));
    const mClamped = Math.max(0, Math.min(59, Number.isFinite(nextM) ? Math.round(nextM) : 0));
    const totalMin = Math.max(10, Math.min(1440, hClamped * 60 + mClamped));
    const split = splitMinutesToHM(totalMin);
    setChronoAdjHours(split.hours);
    setChronoAdjMinutes(split.minutes);
    setChronoTargetSec(totalMin * 60);
  };

  const finishExamChrono = async () => {
    if (!chronoExam) return;
    setChronoRunning(false);
    setEssayChronoRunning(false);
    const updated = await api.post<Exam>(`/exams/${chronoExam.id}/timer/finish`, {
      duration_sec: Math.max(10, chronoSec),
      target_duration_sec: chronoTargetSec,
      essay_duration_sec: essayChronoSec > 0 ? essayChronoSec : null,
      splits: chronoSplits,
    });
    if (selectedExam?.id === updated.id) setSelectedExam(updated);
    setChronoExam(null);
    bumpData();
    playSound('timer_stop');
    pushToast({ message: 'Tempo salvo no simulado e registrado no histórico do Timer!', tone: 'success' });
  };

  const openExamEssayModal = async (exam: Exam) => {
    let existing = exam.essay ?? null;
    if (existing?.id) {
      try {
        existing = await api.get<Essay>(`/essays/${existing.id}`);
      } catch {
        // fallback to cached hydrated essay inside exam
      }
    }
    setExamEssayModal({ open: true, exam, editingEssay: existing });
  };

  const openFilePreview = (file: EssayFile) => {
    setPreviewEssayFile(file);
    setPreviewZoom(1);
    setPreviewRotate(0);
  };

  const activeEnemYearObj = useMemo(
    () => enemYears.find((y) => getEnemEditionKey(y) === selectedEnemKey) ?? null,
    [enemYears, selectedEnemKey]
  );
  const activeUniRvObj = useMemo(
    () => unirvEditions.find((e) => e.edition === selectedUniRvEdition) ?? null,
    [unirvEditions, selectedUniRvEdition]
  );
  const activeUfgObj = useMemo(
    () => ufgEditions.find((e) => e.edition === selectedUfgEdition) ?? null,
    [ufgEditions, selectedUfgEdition]
  );
  const activeFuvestObj = useMemo(
    () => fuvestEditions.find((e) => e.edition === selectedFuvestEdition) ?? null,
    [fuvestEditions, selectedFuvestEdition]
  );

  const activeDetailExamIdForMentor = useMemo(() => {
    if (selectedExam?.id) return selectedExam.id;
    if (activeEnemYearObj) {
      return (selectedEnemDay === 1 ? activeEnemYearObj.day1?.id : activeEnemYearObj.day2?.id) ?? activeEnemYearObj.day1?.id ?? activeEnemYearObj.day2?.id ?? null;
    }
    if (activeUniRvObj) {
      return activeUniRvObj.exam?.id ?? null;
    }
    if (activeUfgObj) {
      return (selectedUfgShift === 'matutino' ? activeUfgObj.matutino?.id : activeUfgObj.vespertino?.id) ?? activeUfgObj.matutino?.id ?? activeUfgObj.vespertino?.id ?? null;
    }
    if (activeFuvestObj) {
      const phaseMap: Record<FuvestPhase, Exam | null | undefined> = {
        fase1: activeFuvestObj.fase1,
        fase2_dia1: activeFuvestObj.fase2_dia1,
        fase2_dia2: activeFuvestObj.fase2_dia2,
        competencias_especificas: activeFuvestObj.competencias,
      };
      return phaseMap[selectedFuvestPhase]?.id ?? activeFuvestObj.fase1?.id ?? null;
    }
    return null;
  }, [
    selectedExam,
    activeEnemYearObj,
    selectedEnemDay,
    activeUniRvObj,
    activeUfgObj,
    selectedUfgShift,
    activeFuvestObj,
    selectedFuvestPhase,
  ]);

  useEffect(() => {
    const handleOpenMentor = (ev: Event) => {
      const targetId = (ev as CustomEvent<{ examId?: number }>).detail?.examId ?? activeDetailExamIdForMentor;
      if (targetId) {
        setMentorWizardExamId(targetId);
      }
    };
    window.addEventListener('nexo:open-mentor-wizard', handleOpenMentor);
    return () => window.removeEventListener('nexo:open-mentor-wizard', handleOpenMentor);
  }, [activeDetailExamIdForMentor]);

  // ---------------- FULL-SCREEN EXAM CHRONOMETER + MENTOR WIZARD (PORTALED) ----------------
  const chronoOverlay = (
    <>
      {mentorWizardExamId !== null && (
        <React.Suspense fallback={null}>
          <MentorCorrectionWizard
            open={true}
            examId={mentorWizardExamId}
            onClose={() => setMentorWizardExamId(null)}
          />
        </React.Suspense>
      )}
      {typeof document !== 'undefined' && chronoExam
        ? createPortal(
          <AnimatePresence>
            {chronoExam && (() => {
              const remaining = Math.max(0, chronoTargetSec - chronoSec);
              const displayClock = chronoMode === 'countdown' ? formatHMS(remaining) : formatHMS(chronoSec);
              const startClock = formatClockHM(chronoStartedAtMs);
              const endClock = computeProjectedEndClock(chronoStartedAtMs, chronoTargetSec);
              const targetMinutes = Math.round(chronoTargetSec / 60);
              return (
                <motion.div
                  key="exam-chrono-overlay"
                  initial={{ opacity: 0, scale: 0.97 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.98 }}
                  transition={{ duration: 0.22, ease: IOS_ROUTE_EASE }}
                  className="fixed inset-0 z-[85] bg-[var(--bg-base)] flex flex-col justify-between p-6 lg:p-10 overflow-y-auto"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <span className="text-xs text-[var(--text-secondary)]">Cronômetro de prova</span>
                      <h2 className="text-lg font-bold">{chronoExam.name}</h2>
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-xs font-mono-tabular text-[var(--text-secondary)]">
                        <span className="px-2.5 py-0.5 rounded-full bg-[var(--surface-2)] border border-[var(--border-hairline)]">
                          Início {startClock} · Término previsto {endClock}
                        </span>
                        <span className="px-2.5 py-0.5 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] font-semibold">
                          Duração alvo: {formatMinutesCompact(targetMinutes)}
                        </span>
                        <button
                          type="button"
                          onClick={() => setChronoAdjustOpen((v) => !v)}
                          className="px-2.5 py-0.5 rounded-full bg-[var(--surface-2)] hover:bg-[var(--surface-3)] text-[var(--text-primary)] font-sans font-semibold transition-colors"
                        >
                          {chronoAdjustOpen ? 'Fechar ajuste' : 'Ajustar tempo'}
                        </button>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <NoiseTriggerButton label="Ruídos" />
                      <button
                        type="button"
                        onClick={() => setChronoMode(chronoMode === 'countdown' ? 'progressive' : 'countdown')}
                        className="px-3.5 py-1.5 rounded-full bg-[var(--surface-2)] text-xs font-medium whitespace-nowrap"
                      >
                        Modo: {chronoMode === 'countdown' ? 'Regressivo' : 'Progressivo'}
                      </button>
                      <button type="button" aria-label="Fechar cronômetro" onClick={() => setChronoExam(null)} className="p-2 rounded-full hover:bg-[var(--surface-2)]">
                        <X className="w-5 h-5" />
                      </button>
                    </div>
                  </div>

                  {chronoAdjustOpen && (
                    <div className="max-w-xl mx-auto w-full mt-3 rounded-2xl liquid-glass p-4 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-semibold">Ajustar duração total desta prova</span>
                        <span className="text-[11px] font-mono-tabular text-[var(--text-secondary)]">
                          Novo término previsto: <strong className="text-[var(--accent)]">{endClock}</strong>
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <label className="flex items-center gap-1.5 text-xs">
                          <input
                            type="number"
                            min={0}
                            max={23}
                            value={chronoAdjHours}
                            onChange={(e) => applyChronoTargetHM(Number(e.target.value), chronoAdjMinutes)}
                            className="w-16 px-2.5 py-1.5 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] font-mono-tabular"
                          />
                          <span className="text-[var(--text-secondary)]">h</span>
                        </label>
                        <label className="flex items-center gap-1.5 text-xs">
                          <input
                            type="number"
                            min={0}
                            max={59}
                            step={5}
                            value={chronoAdjMinutes}
                            onChange={(e) => applyChronoTargetHM(chronoAdjHours, Number(e.target.value))}
                            className="w-16 px-2.5 py-1.5 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] font-mono-tabular"
                          />
                          <span className="text-[var(--text-secondary)]">min</span>
                        </label>
                        <div className="flex items-center gap-1.5 ml-auto">
                          <button
                            type="button"
                            onClick={() => applyChronoTargetHM(0, Math.max(10, targetMinutes - 15))}
                            className="px-2.5 py-1.5 rounded-full bg-[var(--surface-2)] text-xs font-mono-tabular hover:bg-[var(--surface-3)]"
                          >
                            -15m
                          </button>
                          <button
                            type="button"
                            onClick={() => applyChronoTargetHM(0, Math.min(1440, targetMinutes + 15))}
                            className="px-2.5 py-1.5 rounded-full bg-[var(--surface-2)] text-xs font-mono-tabular hover:bg-[var(--surface-3)]"
                          >
                            +15m
                          </button>
                          <button
                            type="button"
                            onClick={() => applyChronoTargetHM(0, Math.min(1440, targetMinutes + 30))}
                            className="px-2.5 py-1.5 rounded-full bg-[var(--surface-2)] text-xs font-mono-tabular hover:bg-[var(--surface-3)]"
                          >
                            +30m
                          </button>
                        </div>
                      </div>
                    </div>
                  )}

                  <div className="text-center space-y-6 my-auto py-6">
                    <div className="space-y-1">
                      <div className="text-6xl sm:text-8xl font-mono-tabular font-medium tracking-tight">{displayClock}</div>
                      <div className="text-xs font-mono-tabular text-[var(--text-tertiary)]">
                        {chronoMode === 'countdown'
                          ? `Decorrido: ${formatHMS(chronoSec)}`
                          : `Restante para ${formatMinutesCompact(targetMinutes)}: ${formatHMS(remaining)}`}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-center gap-3">
                      <button
                        type="button"
                        onClick={() => setChronoRunning((r) => !r)}
                        className="px-6 py-3 rounded-full bg-[var(--surface-2)] border border-[var(--border-hairline)] text-sm font-semibold flex items-center gap-2 active:scale-95 transition-transform"
                      >
                        {chronoRunning ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                        {chronoRunning ? 'Pausar prova' : 'Retomar prova'}
                      </button>

                      <div className="flex items-center gap-2 bg-[var(--surface-1)] border border-[var(--border-hairline)] rounded-full px-3 py-1.5">
                        <input
                          type="text"
                          value={chronoSplitLabel}
                          onChange={(e) => setChronoSplitLabel(e.target.value)}
                          className="w-28 bg-transparent text-xs outline-none"
                          placeholder="Área"
                        />
                        <button
                          type="button"
                          onClick={() => setChronoSplits((prev) => [...prev, { label: chronoSplitLabel || 'Parcial', at_sec: chronoSec }])}
                          className="px-3 py-1 rounded-full bg-[var(--surface-2)] text-xs font-semibold flex items-center gap-1"
                        >
                          <Flag className="w-3.5 h-3.5 text-[var(--accent)]" /> Marcar parcial
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={finishExamChrono}
                        className="px-6 py-3 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-sm font-semibold flex items-center gap-2"
                      >
                        <Square className="w-4 h-4" /> Finalizar prova
                      </button>
                    </div>

                    {/* Independent Essay Sub-Timer */}
                    <div className="max-w-lg mx-auto rounded-[22px] liquid-glass p-4 space-y-2.5 text-left">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <FileText className="w-4 h-4 text-[var(--accent)] shrink-0" />
                          <div>
                            <div className="text-xs font-display font-bold">Cronômetro da Redação</div>
                            <div className="text-[11px] text-[var(--text-tertiary)]">
                              Pause e retome a redação livremente enquanto o cronômetro geral da prova continua.
                            </div>
                          </div>
                        </div>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10.5px] font-semibold ${
                            essayChronoRunning && chronoRunning
                              ? 'bg-[var(--semantic-success)]/15 text-[var(--semantic-success)]'
                              : essayChronoSec > 0
                                ? 'bg-[var(--semantic-warning)]/15 text-[var(--semantic-warning)]'
                                : 'bg-[var(--surface-2)] text-[var(--text-secondary)]'
                          }`}
                        >
                          {essayChronoRunning && chronoRunning
                            ? 'Contando'
                            : essayChronoSec > 0
                              ? 'Pausada'
                              : 'Aguardando'}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                        <div className="text-2xl sm:text-3xl font-mono-tabular font-bold tracking-tight">
                          {formatHMS(essayChronoSec)}
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              if (!chronoRunning && !essayChronoRunning) setChronoRunning(true);
                              setEssayChronoRunning((r) => !r);
                            }}
                            className="px-4 py-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                          >
                            {essayChronoRunning ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                            <span>
                              {essayChronoRunning
                                ? 'Pausar redação'
                                : essayChronoSec > 0
                                  ? 'Retomar redação'
                                  : 'Iniciar redação'}
                            </span>
                          </button>
                          {essayChronoSec > 0 && (
                            <button
                              type="button"
                              onClick={() => {
                                setEssayChronoRunning(false);
                                setEssayChronoSec(0);
                              }}
                              className="px-3 py-2 rounded-full bg-[var(--surface-2)] hover:bg-[var(--surface-3)] text-xs font-medium"
                            >
                              Zerar
                            </button>
                          )}
                        </div>
                      </div>
                    </div>

                    {chronoSplits.length > 0 && (
                      <div className="flex flex-wrap justify-center gap-2 pt-2">
                        {chronoSplits.map((sp, i) => (
                          <span key={i} className="px-3 py-1 rounded-full bg-[var(--surface-1)] border border-[var(--border-hairline)] text-xs font-mono-tabular">
                            {sp.label}: {formatHMS(sp.at_sec)}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="text-center text-xs text-[var(--text-tertiary)]">
                    Ao finalizar, o tempo total (e o tempo da redação, se cronometrado) será salvo no simulado e no histórico do Timer.
                  </div>
                </motion.div>
              );
            })()}
          </AnimatePresence>,
          document.body
        )
        : null}
    </>
  );

  const customCreatorModalNode = (
    <React.Suspense fallback={null}>
      <CustomExamCreatorModal
        open={customCreatorOpen}
        onClose={() => setCustomCreatorOpen(false)}
        subjects={customSubjects}
        initialTemplate={customEditingTpl}
        initialPreset={customInitPreset}
        onSaved={(saved, action) => {
          setCustomCreatorOpen(false);
          pushToast({ message: `Modelo "${saved.name}" salvo (v${saved.current_version})!`, tone: 'success' });
          void loadCustomTemplates(customShowArchived);
          if (action === 'simulado') {
            void handleUseCustomTemplate(saved, 'simulado');
          } else if (action === 'past') {
            void handleUseCustomTemplate(saved, 'past');
          }
        }}
      />
    </React.Suspense>
  );

  // ---------------- PROVAS ANTERIORES VIEW (ENEM · UNIRV · UFG · FUVEST · PERSONALIZADO) ----------------
  if (
    mode === 'enem' ||
    selectedEnemKey !== null ||
    selectedUniRvEdition !== null ||
    selectedUfgEdition !== null ||
    selectedFuvestEdition !== null
  ) {
    const completedYearsCount = enemYears.filter((y) => y.status === 'complete').length;
    const chartData = [...enemYears]
      .filter((y) => y.media_sem_redacao !== null)
      .reverse()
      .map((y) => {
        const vLabel = getEnemVariantLabel(y);
        return {
          year: vLabel ? `${y.year} ${vLabel}` : String(y.year),
          semRed: y.media_sem_redacao,
          comRed: y.media_com_redacao,
          LC: y.tri_by_area.LC,
          CH: y.tri_by_area.CH,
          CN: y.tri_by_area.CN,
          MT: y.tri_by_area.MT,
        };
      });

    const cmpA = enemYears.find((y) => getEnemEditionKey(y) === compareEditionA) ?? enemYears[0];
    const cmpB = enemYears.find((y) => getEnemEditionKey(y) === compareEditionB) ?? enemYears[1] ?? enemYears[0];

    const handleSendWrongBatchPast = async (
      exam: Exam,
      area: ExamArea,
      payload: GabaritoWrongBatchPayload
    ) => {
      await api.post('/errors/batch', {
        origin: exam.name,
        exam_id: exam.id,
        board: deriveBoardFromError(area, null, exam.exam_board),
        area,
        error_date: exam.date,
        defaultReason: payload.defaultReason,
        defaultActionPlan: payload.defaultActionPlan,
        items: payload.items,
      });
      bumpData();
      pushToast({
        message: `${payload.items.length} erro(s) de ${getExamBlockMeta(area).short} catalogados na Central de Erros!`,
        tone: 'success',
      });
    };

    return (
      <div className="space-y-6">
        <AnimatePresence mode="wait" initial={false}>
          {activeEnemYearObj ? (
            <motion.div
              key={`enem-year-${getEnemEditionKey(activeEnemYearObj)}`}
              initial={{ opacity: 0, x: 24 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -16 }}
              transition={{ duration: 0.18, ease: IOS_ROUTE_EASE }}
            >
              <EnemYearDetailView
                yearData={activeEnemYearObj}
                activeDay={selectedEnemDay}
                onChangeDay={setSelectedEnemDay}
                onBack={() => setSelectedEnemKey(null)}
                onSaveBlocks={handleSaveBlocks}
                onUpdateExamMeta={handleUpdateExamMeta}
                onStartChrono={startExamChrono}
                onOpenEssay={openExamEssayModal}
                onUploadFile={handleUploadExamFile}
                onDeleteExamFile={handleDeleteExamFile}
                onUploadEssayFiles={handleUploadEssayFiles}
                onDeleteEssayFile={handleDeleteEssayFile}
                onPreviewEssayFile={openFilePreview}
                onUpdateColor={async (yr, color, appType) => {
                  await api.patch(`/enem/years/${yr}`, { color, application_type: appType || 'Regular' });
                  bumpData();
                }}
                onNavigateEssay={(essayId) => navigate(essayId ? `/redacoes?open=${essayId}` : '/redacoes')}
                onSendWrongBatch={handleSendWrongBatchPast}
              />
            </motion.div>
          ) : activeUniRvObj ? (
            <motion.div
              key={`unirv-ed-${activeUniRvObj.edition}`}
              initial={{ opacity: 0, x: 24 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -16 }}
              transition={{ duration: 0.18, ease: IOS_ROUTE_EASE }}
            >
              <UniRvEditionDetailView
                editionData={activeUniRvObj}
                onBack={() => setSelectedUniRvEdition(null)}
                onSaveBlocks={handleSaveBlocks}
                onUpdateExamMeta={handleUpdateExamMeta}
                onStartChrono={startExamChrono}
                onOpenEssay={openExamEssayModal}
                onUploadFile={handleUploadExamFile}
                onDeleteExamFile={handleDeleteExamFile}
                onUploadEssayFiles={handleUploadEssayFiles}
                onDeleteEssayFile={handleDeleteEssayFile}
                onPreviewEssayFile={openFilePreview}
                onNavigateEssay={(essayId) => navigate(essayId ? `/redacoes?open=${essayId}` : '/redacoes')}
                onSendWrongBatch={handleSendWrongBatchPast}
              />
            </motion.div>
          ) : activeUfgObj ? (
            <motion.div
              key={`ufg-ed-${activeUfgObj.edition}`}
              initial={{ opacity: 0, x: 24 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -16 }}
              transition={{ duration: 0.18, ease: IOS_ROUTE_EASE }}
            >
              <UfgEditionDetailView
                editionData={activeUfgObj}
                activeShift={selectedUfgShift}
                onChangeShift={setSelectedUfgShift}
                onBack={() => setSelectedUfgEdition(null)}
                onSaveBlocks={handleSaveBlocks}
                onUpdateExamMeta={handleUpdateExamMeta}
                onStartChrono={startExamChrono}
                onOpenEssay={openExamEssayModal}
                onUploadFile={handleUploadExamFile}
                onDeleteExamFile={handleDeleteExamFile}
                onUploadEssayFiles={handleUploadEssayFiles}
                onDeleteEssayFile={handleDeleteEssayFile}
                onPreviewEssayFile={openFilePreview}
                onNavigateEssay={(essayId) => navigate(essayId ? `/redacoes?open=${essayId}` : '/redacoes')}
                onSendWrongBatch={handleSendWrongBatchPast}
              />
            </motion.div>
          ) : activeFuvestObj ? (
            <motion.div
              key={`fuvest-ed-${activeFuvestObj.edition}`}
              initial={{ opacity: 0, x: 24 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -16 }}
              transition={{ duration: 0.18, ease: IOS_ROUTE_EASE }}
            >
              <FuvestEditionDetailView
                editionData={activeFuvestObj}
                activePhase={selectedFuvestPhase}
                onChangePhase={setSelectedFuvestPhase}
                onBack={() => setSelectedFuvestEdition(null)}
                onSaveBlocks={handleSaveBlocks}
                onDiscursiveSaved={() => {
                  bumpData();
                  playSound('save_item');
                }}
                onUpdateExamMeta={handleUpdateExamMeta}
                onStartChrono={startExamChrono}
                onOpenEssay={openExamEssayModal}
                onUploadFile={handleUploadExamFile}
                onDeleteExamFile={handleDeleteExamFile}
                onUploadEssayFiles={handleUploadEssayFiles}
                onDeleteEssayFile={handleDeleteEssayFile}
                onPreviewEssayFile={openFilePreview}
                onNavigateEssay={(essayId) => navigate(essayId ? `/redacoes?open=${essayId}` : '/redacoes')}
                onSendWrongBatch={handleSendWrongBatchPast}
                onAddMissingPhase={async (phase) => {
                  try {
                    await api.post('/vestibular/past', {
                      board: 'FUVEST',
                      edition: activeFuvestObj.edition,
                      color: activeFuvestObj.color,
                      fuvest_phase: phase,
                      fuvest_format:
                        activeFuvestObj.fase1?.fuvest_format ||
                        (Number(activeFuvestObj.edition.match(/\b(20\d{2})\b/)?.[1] || 2027) >= 2028 ? 'v2028' : 'v2027'),
                    });
                    setSelectedFuvestPhase(phase);
                    bumpData();
                    pushToast({ message: 'Fase adicionada à edição FUVEST!', tone: 'success' });
                  } catch (err) {
                    pushToast({ message: (err as Error).message || 'Não foi possível adicionar a fase.', tone: 'error' });
                  }
                }}
                onToast={(msg, tone) => pushToast({ message: msg, tone: tone ?? 'info' })}
              />
            </motion.div>
          ) : (
            <motion.div
              key={`past-grid-${pastBoard}`}
              initial={{ opacity: 0, x: -20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: 18 }}
              transition={{ duration: 0.18, ease: IOS_ROUTE_EASE }}
              className="space-y-6"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-2xl font-display font-bold">
                    {pastBoard === 'ENEM'
                      ? 'ENEM — Provas Anteriores'
                      : pastBoard === 'UNIRV'
                        ? 'UniRV Medicina — Provas Anteriores'
                        : pastBoard === 'UFG'
                          ? 'UFG Vestibular — Provas Anteriores'
                          : pastBoard === 'CUSTOM'
                            ? 'Provas Personalizadas — Modelos & Histórico'
                            : 'FUVEST — Provas Anteriores'}
                  </h2>
                  <p className="text-xs text-[var(--text-secondary)]">
                    {pastBoard === 'ENEM'
                      ? `Edições de 2009 em diante · Anos completos: ${completedYearsCount} de ${enemYears.length}`
                      : pastBoard === 'UNIRV'
                        ? 'Múltipla escolha (50q) ou Caderno V/F (18 questões · 72 itens) · 9 disciplinas + Redação ANEXO III (0–8,0 pts)'
                        : pastBoard === 'UFG'
                          ? 'Matutino (24q Linguagens + Redação 0–24,0) & Vespertino (72q Mat + Nat + Hum)'
                          : pastBoard === 'CUSTOM'
                            ? 'Use seus modelos salvos para registrar provas antigas organizadas por banca e ano'
                            : '1ª Fase (80/90q Conhecimentos Gerais) + 2ª Fase Dia 1 (Português/Linguagens + Redação /50) + Dia 2 (discursivas) · Nota final /1000'}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="p-1 rounded-full bg-[var(--surface-1)] border border-[var(--border-hairline)] text-xs">
                    <SegmentedPills
                      groupId="past-board-switcher"
                      value={pastBoard}
                      onChange={(b) => setPastBoard(b)}
                      buttonClassName="px-3.5 py-1.5"
                      options={[
                        { value: 'ENEM' as ExamBoard, label: 'ENEM' },
                        { value: 'UNIRV' as ExamBoard, label: 'UniRV' },
                        { value: 'UFG' as ExamBoard, label: 'UFG' },
                        { value: 'FUVEST' as ExamBoard, label: 'FUVEST' },
                        { value: 'CUSTOM' as ExamBoard, label: 'Personalizado' },
                      ]}
                    />
                  </div>

                  {pastBoard === 'ENEM' ? (
                    <>
                      <button
                        type="button"
                        onClick={() => setShowCompare((v) => !v)}
                        className="px-4 py-2 rounded-full border border-[var(--border-hairline)] bg-[var(--surface-1)] text-xs font-semibold whitespace-nowrap"
                      >
                        Comparar anos
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setNewYearInput(String(new Date().getFullYear()));
                          setNewEnemVariant('Regular');
                          setNewEnemCustomVariant('');
                          setNewYearColor('#FF7A1F');
                          setAddYearOpen(true);
                        }}
                        className="px-4 py-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold flex items-center gap-1 whitespace-nowrap"
                      >
                        <Plus className="w-4 h-4" /> Adicionar edição
                      </button>
                    </>
                  ) : pastBoard === 'CUSTOM' ? (
                    <button
                      type="button"
                      onClick={openCustomCreatorNew}
                      className="px-4 py-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold flex items-center gap-1 whitespace-nowrap"
                    >
                      <Plus className="w-4 h-4" /> Criar modelo
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setNewPastEdition(pastBoard === 'UNIRV' ? '2026/2' : '2027');
                        setNewPastColor(pastBoard === 'UNIRV' ? '#10B981' : pastBoard === 'UFG' ? '#0EA5E9' : '#F59E0B');
                        setNewPastLang('Inglês');
                        setNewPastBooklet('Tipo A');
                        setNewPastUniRvModel('multiple_choice');
                        setNewFuvestPhaseMode('all');
                        setNewFuvestFormat('v2027');
                        setNewFuvestBooklet('V1');
                        setNewFuvestCareer('');
                        setNewFuvestQCount(80);
                        setNewFuvestDay2Type(1);
                        setNewFuvestDay2Discs({ FUVEST_D2_MAT: 4, FUVEST_D2_FIS: 4, FUVEST_D2_QUI: 4 });
                        setAddPastOpen(true);
                      }}
                      className="px-4 py-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold flex items-center gap-1 whitespace-nowrap"
                    >
                      <Plus className="w-4 h-4" /> Adicionar edição{' '}
                      {pastBoard === 'UNIRV' ? 'UniRV' : pastBoard === 'UFG' ? 'UFG' : 'FUVEST'}
                    </button>
                  )}
                </div>
              </div>

              {pastBoard === 'UNIRV' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
                  {unirvEditions.map((ed) => {
                    const pct = ed.accuracy_percent ?? null;
                    const isVf = ed.exam?.unirv_model === 'true_false';
                    return (
                      <motion.button
                        key={ed.edition}
                        type="button"
                        whileHover={{ y: -2 }}
                        whileTap={{ scale: 0.985 }}
                        transition={IOS_ICON_SPRING}
                        onClick={() => setSelectedUniRvEdition(ed.edition)}
                        className="text-left rounded-[20px] liquid-glass p-4 space-y-3 hover:border-[var(--accent)] transition-colors"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="w-3 h-3 rounded-full" style={{ backgroundColor: ed.color }} />
                            <span className="text-base font-display font-bold">UniRV {ed.edition}</span>
                          </div>
                          <BoardBadge board="UNIRV" />
                        </div>
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between text-[11px]">
                            <span className="font-mono-tabular font-semibold">
                              {pct !== null
                                ? `${ed.total_correct}/${ed.total_questions} ${isVf ? 'itens' : 'acertos'} (${pct}%)`
                                : isVf
                                  ? '0/72 itens V/F (18q)'
                                  : '0/50 questões'}
                            </span>
                            <span className="text-[var(--text-secondary)]">
                              {ed.status === 'complete' ? 'Completa' : ed.status === 'partial' ? 'Parcial' : 'Não feita'}
                            </span>
                          </div>
                          <div className="h-2 rounded-full bg-[var(--surface-3)] overflow-hidden">
                            <div className="h-full rounded-full bg-[#10B981]" style={{ width: `${pct ?? 0}%` }} />
                          </div>
                        </div>
                        <div className="flex items-center justify-between text-xs pt-0.5 text-[var(--text-secondary)]">
                          <span>
                            LE: {ed.exam?.foreign_language || 'Inglês'} · {isVf ? 'V/F (18q)' : 'A–E (50q)'}
                          </span>
                          <span>
                            Redação:{' '}
                            <strong className="font-mono-tabular text-[var(--text-primary)]">
                              {ed.essay_total !== null ? formatEssayScore(ed.essay_total, 8, 'UNIRV') : '—'}
                            </strong>
                          </span>
                        </div>
                      </motion.button>
                    );
                  })}
                </div>
              )}

              {pastBoard === 'UFG' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
                  {ufgEditions.map((ed) => {
                    const pct = ed.accuracy_percent ?? null;
                    const booklet = ed.matutino?.booklet_color || ed.vespertino?.booklet_color || 'Tipo A';
                    const lang = ed.matutino?.foreign_language || ed.vespertino?.foreign_language || 'Inglês';
                    return (
                      <motion.button
                        key={ed.edition}
                        type="button"
                        whileHover={{ y: -2 }}
                        whileTap={{ scale: 0.985 }}
                        transition={IOS_ICON_SPRING}
                        onClick={() => {
                          setSelectedUfgEdition(ed.edition);
                          setSelectedUfgShift('matutino');
                        }}
                        className="text-left rounded-[20px] liquid-glass p-4 space-y-3 hover:border-[var(--accent)] transition-colors"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="w-3 h-3 rounded-full" style={{ backgroundColor: ed.color }} />
                            <span className="text-base font-display font-bold">UFG {ed.edition}</span>
                          </div>
                          <BoardBadge board="UFG" />
                        </div>
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between text-[11px]">
                            <span className="font-mono-tabular font-semibold">
                              {pct !== null ? `${ed.total_correct}/${ed.total_questions} acertos (${pct}%)` : '0/96 questões'}
                            </span>
                            <span className="text-[var(--text-secondary)]">
                              {ed.status === 'complete' ? 'Completa' : ed.status === 'partial' ? 'Parcial' : 'Não feita'}
                            </span>
                          </div>
                          <div className="h-2 rounded-full bg-[var(--surface-3)] overflow-hidden">
                            <div className="h-full rounded-full bg-[#0EA5E9]" style={{ width: `${pct ?? 0}%` }} />
                          </div>
                          <div className="flex items-center justify-between text-[10px] text-[var(--text-tertiary)] font-mono-tabular">
                            <span>
                              Mat {ed.matutino?.total_correct ?? 0}/{ed.matutino?.effective_questions ?? 24} · Vesp{' '}
                              {ed.vespertino?.total_correct ?? 0}/{ed.vespertino?.effective_questions ?? 72}
                            </span>
                            <span>{booklet} · {lang}</span>
                          </div>
                        </div>
                        <div className="flex items-center justify-between text-xs pt-0.5 text-[var(--text-secondary)]">
                          <span>Matutino + Vespertino</span>
                          <span>
                            Redação:{' '}
                            <strong className="font-mono-tabular text-[var(--text-primary)]">
                              {ed.essay_total !== null ? formatEssayScore(ed.essay_total, 24, 'UFG') : '—'}
                            </strong>
                          </span>
                        </div>
                      </motion.button>
                    );
                  })}
                </div>
              )}

              {pastBoard === 'FUVEST' && (
                <div className="space-y-5">
                  {fuvestEditions.length === 0 ? (
                    <div className="rounded-[20px] liquid-glass p-6 flex flex-wrap items-center justify-between gap-4">
                      <div className="space-y-1">
                        <h3 className="text-base font-display font-bold">Nenhuma edição FUVEST registrada</h3>
                        <p className="text-xs text-[var(--text-secondary)]">
                          Adicione a edição desejada (ex.: 2027, 2026, 2028) para registrar 1ª fase, 2ª fase discursiva, redação e nota final /1000.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setNewPastEdition('2027');
                          setNewPastColor('#F59E0B');
                          setNewFuvestPhaseMode('all');
                          setNewFuvestFormat('v2027');
                          setNewFuvestQCount(80);
                          setAddPastOpen(true);
                        }}
                        className="px-4 py-2 rounded-full bg-[#F59E0B] text-slate-950 text-xs font-semibold flex items-center gap-1 whitespace-nowrap"
                      >
                        <Plus className="w-4 h-4" /> Adicionar edição FUVEST
                      </button>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                      {fuvestEditions.map((ed) => {
                        const below30 = ed.fase1_percent !== null && ed.fase1_percent < 30;
                        return (
                          <motion.button
                            key={ed.edition}
                            type="button"
                            whileHover={{ y: -2 }}
                            whileTap={{ scale: 0.985 }}
                            transition={IOS_ICON_SPRING}
                            onClick={() => {
                              setSelectedFuvestEdition(ed.edition);
                              setSelectedFuvestPhase('fase1');
                            }}
                            className="text-left rounded-[20px] liquid-glass p-4 space-y-3 hover:border-[#F59E0B] transition-colors"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-2">
                                <span className="w-3 h-3 rounded-full" style={{ backgroundColor: ed.color }} />
                                <span className="text-base font-display font-bold">FUVEST {ed.edition}</span>
                              </div>
                              <BoardBadge board="FUVEST" />
                            </div>

                            <div className="space-y-1.5">
                              <div className="flex items-center justify-between text-[11px] gap-2">
                                <span className="font-mono-tabular font-semibold">
                                  1ª Fase:{' '}
                                  {ed.fase1_percent !== null
                                    ? `${ed.fase1_correct}/${ed.fase1_questions} (${ed.fase1_percent}%)`
                                    : `0/${ed.fase1_questions} questões`}
                                </span>
                                <span
                                  className={`font-medium ${
                                    below30
                                      ? 'text-[var(--semantic-error)]'
                                      : ed.status === 'complete'
                                        ? 'text-[var(--semantic-success)]'
                                        : 'text-[var(--text-secondary)]'
                                  }`}
                                >
                                  {below30
                                    ? '< 30% (elimina)'
                                    : ed.status === 'complete'
                                      ? 'Completa'
                                      : ed.status === 'partial'
                                        ? 'Parcial'
                                        : 'Não feita'}
                                </span>
                              </div>
                              <div className="h-2 rounded-full bg-[var(--surface-3)] overflow-hidden">
                                <div
                                  className={`h-full rounded-full ${below30 ? 'bg-[var(--semantic-error)]' : 'bg-[#F59E0B]'}`}
                                  style={{ width: `${ed.fase1_percent ?? 0}%` }}
                                />
                              </div>
                            </div>

                            <div className="grid grid-cols-3 gap-2 text-[11px] font-mono-tabular">
                              <div className="rounded-xl bg-[var(--surface-2)] px-2.5 py-1.5">
                                <div className="text-[10px] text-[var(--text-tertiary)]">2ªF Dia 1</div>
                                <div className="font-semibold">
                                  {ed.d1_total !== null ? `${ed.d1_total.toFixed(1).replace('.', ',')}/100` : '—'}
                                </div>
                              </div>
                              <div className="rounded-xl bg-[var(--surface-2)] px-2.5 py-1.5">
                                <div className="text-[10px] text-[var(--text-tertiary)]">2ªF Dia 2</div>
                                <div className="font-semibold">
                                  {ed.d2_total !== null ? `${ed.d2_total.toFixed(1).replace('.', ',')}/100` : '—'}
                                </div>
                              </div>
                              <div className="rounded-xl bg-[var(--surface-2)] px-2.5 py-1.5">
                                <div className="text-[10px] text-[var(--text-tertiary)]">NF (/1000)</div>
                                <div className="font-bold text-[#F59E0B]">
                                  {ed.nota_final_estimada !== null ? ed.nota_final_estimada.toFixed(2).replace('.', ',') : '—'}
                                </div>
                              </div>
                            </div>

                            {ed.eliminations.length > 0 && (
                              <div className="rounded-xl bg-[var(--semantic-error)]/10 border border-[var(--semantic-error)]/30 px-2.5 py-1.5 text-[11px] text-[var(--semantic-error)] flex items-center gap-1.5">
                                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                                <span className="truncate">{ed.eliminations[0]}</span>
                              </div>
                            )}
                          </motion.button>
                        );
                      })}
                    </div>
                  )}

                  <React.Suspense fallback={null}>
                    <FuvestFinalScoreCalculator editions={fuvestEditions} />
                  </React.Suspense>
                </div>
              )}

              {pastBoard === 'CUSTOM' && (
                <React.Suspense fallback={null}>
                  <CustomExamGallery
                    templates={customTemplates}
                    loading={customLoading}
                    mode="past"
                    pastGroups={customPastGroups}
                    showArchived={customShowArchived}
                    onRefreshShowArchived={setCustomShowArchived}
                    onCreateNew={openCustomCreatorNew}
                    onStartFromPreset={openCustomCreatorPreset}
                    onUseTemplate={(tpl) => void handleUseCustomTemplate(tpl, 'past')}
                    onEditTemplate={openCustomCreatorEdit}
                    onDuplicateTemplate={(tpl) => void handleDuplicateCustom(tpl)}
                    onToggleFavorite={(tpl) => void handleToggleFavCustom(tpl)}
                    onToggleArchive={(tpl) => void handleToggleArchiveCustom(tpl)}
                    onDeleteTemplate={(tpl) => void handleDeleteCustom(tpl)}
                    onOpenExam={(examId) => navigate(`/simulados/${examId}`)}
                    onImported={() => void loadCustomTemplates(customShowArchived)}
                    onReviewEditalDraft={(draft) => {
                      openCustomCreatorPreset({
                        id: 'edital_import',
                        title: draft.name || 'Modelo do edital',
                        subtitle: '',
                        badge: 'Edital',
                        color: draft.color,
                        icon: 'landmark',
                        board_name: draft.board_name,
                        blueprint: () => draft.blueprint,
                      });
                    }}
                  />
                  {customCreatorModalNode}
                </React.Suspense>
              )}

              {pastBoard === 'ENEM' && (
                <>

              <AnimatePresence initial={false}>
                {showCompare && (
                  <motion.div
                    key="enem-compare-panel"
                    initial={{ opacity: 0, y: -10, scale: 0.98 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: -8, scale: 0.98 }}
                    transition={{ duration: 0.18, ease: IOS_ROUTE_EASE }}
                    className="rounded-[20px] bg-[var(--surface-1)] border border-[var(--border-hairline)] p-5 space-y-4"
                  >
                <div className="flex flex-wrap items-center gap-3 text-xs">
                  <span>Comparar:</span>
                  <LiquidSelect
                    ariaLabel="Primeira edição para comparar"
                    compact
                    value={cmpA ? getEnemEditionKey(cmpA) : compareEditionA}
                    onChange={(v) => setCompareEditionA(String(v))}
                    options={enemYears.map((y) => ({ value: getEnemEditionKey(y), label: formatEnemEditionTitle(y) }))}
                    className="rounded-xl px-3 py-1.5"
                  />
                  <span>com</span>
                  <LiquidSelect
                    ariaLabel="Segunda edição para comparar"
                    compact
                    value={cmpB ? getEnemEditionKey(cmpB) : compareEditionB}
                    onChange={(v) => setCompareEditionB(String(v))}
                    options={enemYears.map((y) => ({ value: getEnemEditionKey(y), label: formatEnemEditionTitle(y) }))}
                    className="rounded-xl px-3 py-1.5"
                  />
                </div>
                <div className="grid grid-cols-2 gap-4 text-xs">
                  {[cmpA, cmpB].map((item, idx) => (
                    <div key={idx} className="p-4 rounded-2xl bg-[var(--surface-2)] space-y-1.5">
                      <div className="text-sm font-bold">{item ? formatEnemEditionTitle(item) : '—'}</div>
                      <div>Média sem redação: <span className="font-mono-tabular font-semibold">{item?.media_sem_redacao ?? '—'}</span></div>
                      <div>Média com redação: <span className="font-mono-tabular font-semibold">{item?.media_com_redacao ?? '—'}</span></div>
                      <div>Redação: <span className="font-mono-tabular">{item?.essay_total ?? '—'}</span></div>
                    </div>
                  ))}
                </div>
                  </motion.div>
                )}
              </AnimatePresence>

            {chartData.length > 0 && (
              <div className="rounded-[20px] bg-[var(--surface-1)] border border-[var(--border-hairline)] p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold">Evolução TRI e Médias por edição</h3>
                  <div className="flex items-center gap-4 text-xs text-[var(--text-secondary)]">
                    <span className="flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-full bg-[#4DA3FF]" /> Média s/ redação
                    </span>
                    <span className="flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-full bg-[var(--accent)]" /> Média c/ redação
                    </span>
                  </div>
                </div>
                <div className="h-52">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={chartData}>
                      <CartesianGrid stroke="var(--border-hairline)" strokeDasharray="3 3" vertical={false} />
                      <XAxis dataKey="year" tick={{ fill: 'var(--text-tertiary)', fontSize: 11 }} axisLine={false} tickLine={false} />
                      <YAxis domain={[400, 1000]} tick={{ fill: 'var(--text-tertiary)', fontSize: 11 }} axisLine={false} tickLine={false} />
                      <Tooltip contentStyle={{ backgroundColor: 'var(--surface-1)', border: '1px solid var(--border-hairline)', borderRadius: 12, fontSize: 12 }} />
                      <Line type="monotone" dataKey="semRed" name="Média s/ Redação" stroke="#4DA3FF" strokeWidth={2} dot={{ r: 5 }} />
                      <Line type="monotone" dataKey="comRed" name="Média c/ Redação" stroke="var(--accent)" strokeWidth={2.5} dot={{ r: 5 }} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </div>
            )}

            {/* Grade de anos */}
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3.5">
              {enemYears.map((y) => {
                const essayFilesCount = y.day1?.essay?.files?.length ?? 0;
                const d1Booklet = y.day1?.booklet_color;
                const d2Booklet = y.day2?.booklet_color;
                const d1Hex = ENEM_BOOKLET_COLORS.find((c) => c.name === d1Booklet)?.hex;
                const d2Hex = ENEM_BOOKLET_COLORS.find((c) => c.name === d2Booklet)?.hex;
                const accPct = y.accuracy_percent ?? null;
                const totalCorrect = y.total_correct ?? 0;
                const totalQuestions = y.total_questions ?? 180;
                const totalAnnulled = y.total_annulled ?? 0;
                const level = getEnemAccuracyLevel(accPct);
                const levelBarColor =
                  level.tone === 'success'
                    ? 'bg-[var(--semantic-success)]'
                    : level.tone === 'accent'
                      ? 'bg-[var(--accent)]'
                      : level.tone === 'warning'
                        ? 'bg-[var(--semantic-warning)]'
                        : level.tone === 'error'
                          ? 'bg-[var(--semantic-error)]'
                          : 'bg-[var(--text-tertiary)]/30';
                const levelTextClass =
                  level.tone === 'success'
                    ? 'text-[var(--semantic-success)]'
                    : level.tone === 'accent'
                      ? 'text-[var(--accent)]'
                      : level.tone === 'warning'
                        ? 'text-[var(--semantic-warning)]'
                        : level.tone === 'error'
                          ? 'text-[var(--semantic-error)]'
                          : 'text-[var(--text-tertiary)]';

                const edKey = getEnemEditionKey(y);
                const variantLabel = getEnemVariantLabel(y);

                return (
                  <motion.button
                    key={edKey}
                    type="button"
                    whileHover={{ y: -2 }}
                    whileTap={{ scale: 0.985 }}
                    transition={IOS_ICON_SPRING}
                    onClick={() => {
                      setSelectedEnemKey(edKey);
                      setSelectedEnemDay(1);
                    }}
                    className="text-left rounded-[20px] liquid-glass p-4 space-y-3 hover:border-[var(--accent)] transition-colors"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: y.color }} />
                        <span className="text-base font-display font-bold whitespace-nowrap">ENEM {y.year}</span>
                        {variantLabel && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[var(--accent-soft)] text-[var(--accent)] border border-[var(--accent)]/30 truncate max-w-[110px]">
                            {variantLabel}
                          </span>
                        )}
                      </div>
                      <span
                        className={`text-[11px] font-medium shrink-0 ${
                          y.status === 'complete'
                            ? 'text-[var(--semantic-success)]'
                            : y.status === 'partial'
                              ? 'text-[var(--semantic-warning)]'
                              : 'text-[var(--text-tertiary)]'
                        }`}
                      >
                        {y.status === 'complete' ? 'Completa' : y.status === 'partial' ? 'Parcial' : 'Não feito'}
                      </span>
                    </div>

                    {/* Barra de progresso de acertos & nível */}
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="text-[var(--text-secondary)] font-medium">
                          {accPct !== null ? (
                            <span className="font-mono-tabular text-[var(--text-primary)] font-semibold">
                              {totalCorrect}/{totalQuestions} acertos ({accPct}%)
                            </span>
                          ) : (
                            <span>0/180 questões</span>
                          )}
                        </span>
                        <span className={`font-semibold whitespace-nowrap ${levelTextClass}`}>{level.label}</span>
                      </div>
                      <div className="h-2 rounded-full bg-[var(--surface-3)] overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all duration-300 ${levelBarColor}`}
                          style={{ width: `${accPct ?? 0}%` }}
                        />
                      </div>
                      {(y.status !== 'not_done' || totalAnnulled > 0) && (
                        <div className="flex items-center justify-between text-[10px] text-[var(--text-tertiary)] font-mono-tabular">
                          <span>
                            D1 {y.day1_correct ?? 0}/{y.day1_questions ?? 90} · D2 {y.day2_correct ?? 0}/{y.day2_questions ?? 90}
                          </span>
                          {totalAnnulled > 0 && <span>{totalAnnulled} anul.</span>}
                        </div>
                      )}
                    </div>

                    <div className="grid grid-cols-2 gap-2 text-xs">
                      <div className="p-2 rounded-xl bg-[var(--surface-2)]">
                        <div className="text-[10px] text-[var(--text-tertiary)]">Média s/ redação</div>
                        <div className="font-mono-tabular font-semibold">{y.media_sem_redacao !== null ? y.media_sem_redacao.toFixed(1) : '—'}</div>
                      </div>
                      <div className="p-2 rounded-xl bg-[var(--surface-2)]">
                        <div className="text-[10px] text-[var(--text-tertiary)]">Média c/ redação</div>
                        <div className="font-mono-tabular font-semibold text-[var(--accent)]">{y.media_com_redacao !== null ? y.media_com_redacao.toFixed(1) : '—'}</div>
                      </div>
                    </div>

                    {(y.essay_total !== null || essayFilesCount > 0 || d1Booklet || d2Booklet) && (
                      <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11px] text-[var(--text-secondary)] pt-0.5">
                        <div className="flex items-center gap-1.5">
                          {y.essay_total !== null && (
                            <span>Redação: <strong className="font-mono-tabular text-[var(--text-primary)]">{y.essay_total}</strong></span>
                          )}
                          {d1Booklet && (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-[var(--surface-2)] text-[10px]">
                              <span className="w-2 h-2 rounded-full border border-black/20" style={{ backgroundColor: d1Hex || '#888' }} />
                              D1 {d1Booklet}
                            </span>
                          )}
                          {d2Booklet && (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-[var(--surface-2)] text-[10px]">
                              <span className="w-2 h-2 rounded-full border border-black/20" style={{ backgroundColor: d2Hex || '#888' }} />
                              D2 {d2Booklet}
                            </span>
                          )}
                        </div>
                        {essayFilesCount > 0 && (
                          <span className="inline-flex items-center gap-1 text-[var(--accent)]">
                            <ImageIcon className="w-3 h-3" /> {essayFilesCount}
                          </span>
                        )}
                      </div>
                    )}
                  </motion.button>
                );
              })}
            </div>

            <SpringModal
              open={addYearOpen}
              onClose={() => setAddYearOpen(false)}
              ariaLabel="Adicionar edição do ENEM"
              zIndexClass="z-[80]"
              panelClassName="w-full max-w-md rounded-[22px] liquid-modal p-6"
            >
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  const parsedYear = Number(newYearInput.trim());
                  if (!Number.isInteger(parsedYear) || parsedYear < 1998 || parsedYear > 2100) {
                    pushToast({ message: 'Informe um ano válido entre 1998 e 2100.', tone: 'error' });
                    return;
                  }
                  if (newEnemVariant === 'Outros' && newEnemCustomVariant.trim().length < 2) {
                    pushToast({ message: 'Digite o nome/tipo da edição em "Outros" (mín. 2 caracteres).', tone: 'error' });
                    return;
                  }
                  try {
                    const created = await api.post<{ ok: boolean; edition_key?: string }>('/enem/years', {
                      year: parsedYear,
                      application_type: newEnemVariant,
                      custom_type: newEnemVariant === 'Outros' ? newEnemCustomVariant.trim() : undefined,
                      color: newYearColor,
                    });
                    setAddYearOpen(false);
                    bumpData();
                    if (created?.edition_key) {
                      setSelectedEnemKey(created.edition_key);
                      setSelectedEnemDay(1);
                    }
                    playSound('save_item');
                    pushToast({ message: 'Edição do ENEM adicionada!', tone: 'success' });
                  } catch (err) {
                    pushToast({ message: (err as Error).message || 'Não foi possível criar a edição.', tone: 'error' });
                  }
                }}
                className="space-y-4"
              >
                <div className="flex items-center justify-between">
                  <h3 className="text-base font-semibold">Adicionar edição do ENEM</h3>
                  <button type="button" aria-label="Fechar" onClick={() => setAddYearOpen(false)} className="p-1.5 rounded-full hover:bg-[var(--surface-2)]">
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <div>
                  <label className="block text-xs text-[var(--text-secondary)] mb-1">Ano da edição</label>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={4}
                    placeholder="Ex.: 2024"
                    value={newYearInput}
                    onChange={(e) => setNewYearInput(e.target.value.replace(/\D/g, '').slice(0, 4))}
                    className="w-full rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] px-3 py-2 text-sm font-mono-tabular"
                  />
                </div>
                <div className="space-y-2">
                  <span className="block text-xs text-[var(--text-secondary)]">Tipo da aplicação / edição</span>
                  <div className="grid grid-cols-2 gap-2">
                    {ENEM_EDITION_VARIANTS.map((variant) => {
                      const active = newEnemVariant === variant;
                      return (
                        <button
                          key={variant}
                          type="button"
                          onClick={() => setNewEnemVariant(variant)}
                          className={`py-2 px-3 rounded-xl border text-xs font-semibold transition-colors ${
                            active
                              ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--accent)]'
                              : 'bg-[var(--surface-2)] border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                          }`}
                        >
                          {variant}
                        </button>
                      );
                    })}
                  </div>
                  {newEnemVariant === 'Outros' && (
                    <div className="pt-1">
                      <label className="block text-xs text-[var(--text-secondary)] mb-1">Identificação da edição</label>
                      <input
                        type="text"
                        required
                        minLength={2}
                        maxLength={48}
                        placeholder="Ex.: Edição Libras, 2ª Aplicação Digital..."
                        value={newEnemCustomVariant}
                        onChange={(e) => setNewEnemCustomVariant(e.target.value)}
                        className="w-full rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] px-3 py-2 text-sm"
                      />
                    </div>
                  )}
                </div>
                <ColorPicker label="Cor da edição" value={newYearColor} onChange={setNewYearColor} presets={SUBJECT_COLOR_PALETTE.slice(0, 8)} />
                <div className="flex justify-end gap-2">
                  <button type="button" onClick={() => setAddYearOpen(false)} className="px-4 py-2 rounded-full text-xs border border-[var(--border-hairline)]">Cancelar</button>
                  <button type="submit" className="px-4 py-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold">Criar</button>
                </div>
              </form>
            </SpringModal>
                </>
              )}

            <SpringModal
              open={addPastOpen}
              onClose={() => setAddPastOpen(false)}
              ariaLabel="Adicionar edição de vestibular"
              zIndexClass="z-[80]"
              panelClassName={`w-full ${pastBoard === 'FUVEST' ? 'max-w-lg' : 'max-w-sm'} rounded-[22px] liquid-modal p-6 max-h-[90vh] overflow-y-auto`}
            >
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (newPastEdition.trim().length < 2) return;
                  if (pastBoard === 'FUVEST') {
                    if (newFuvestPhaseMode === 'fase2_dia2' && newFuvestFormat === 'v2027') {
                      const entries = Object.entries(newFuvestDay2Discs);
                      const sum = entries.reduce((acc, [, q]) => acc + Number(q || 0), 0);
                      if (entries.length < 2 || entries.length > 4 || sum !== 12) {
                        pushToast({ message: 'Para 2ª fase Dia 2 (v2027), marque de 2 a 4 disciplinas somando 12 questões.', tone: 'error' });
                        return;
                      }
                    }
                    try {
                      await api.post('/vestibular/past', {
                        board: 'FUVEST',
                        edition: newPastEdition.trim(),
                        color: newPastColor,
                        fuvest_format: newFuvestFormat,
                        fuvest_booklet: newFuvestBooklet.trim() || undefined,
                        fuvest_career: newFuvestCareer.trim() || undefined,
                        question_count: newFuvestQCount,
                        ...(newFuvestPhaseMode !== 'all' ? { fuvest_phase: newFuvestPhaseMode } : {}),
                        ...(newFuvestFormat === 'v2028' && newFuvestPhaseMode === 'fase2_dia2'
                          ? { fuvest_day2_type: newFuvestDay2Type }
                          : {}),
                        ...(newFuvestFormat === 'v2027'
                          ? {
                              day2_disciplines: Object.entries(newFuvestDay2Discs).map(([area, questions]) => ({
                                area,
                                questions,
                              })),
                            }
                          : {}),
                      });
                      setAddPastOpen(false);
                      bumpData();
                      pushToast({ message: `Edição FUVEST ${newPastEdition.trim()} adicionada!`, tone: 'success' });
                    } catch (err) {
                      pushToast({ message: (err as Error).message || 'Não foi possível criar edição FUVEST.', tone: 'error' });
                    }
                    return;
                  }
                  const createdBoard = pastBoard === 'UFG' ? 'UFG' : 'UNIRV';
                  await api.post('/vestibular/past', {
                    board: createdBoard,
                    edition: newPastEdition.trim(),
                    color: newPastColor,
                    foreign_language: newPastLang,
                    ...(createdBoard === 'UFG' ? { booklet_color: newPastBooklet } : { unirv_model: newPastUniRvModel }),
                  });
                  setAddPastOpen(false);
                  bumpData();
                  pushToast({ message: `Edição ${createdBoard} ${newPastEdition.trim()} adicionada!`, tone: 'success' });
                }}
                className="space-y-4"
              >
                <div className="flex items-center justify-between">
                  <h3 className="text-base font-semibold">
                    Adicionar edição {pastBoard === 'UFG' ? 'UFG' : pastBoard === 'FUVEST' ? 'FUVEST' : 'UniRV'}
                  </h3>
                  <button type="button" aria-label="Fechar" onClick={() => setAddPastOpen(false)} className="p-1.5 rounded-full hover:bg-[var(--surface-2)]">
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <div>
                  <label className="block text-xs text-[var(--text-secondary)] mb-1">
                    Edição / Ano (ex.: {pastBoard === 'UNIRV' ? '2026/2' : '2027'})
                  </label>
                  <input
                    type="text"
                    required
                    minLength={2}
                    maxLength={32}
                    value={newPastEdition}
                    onChange={(e) => {
                      const val = e.target.value;
                      setNewPastEdition(val);
                      if (pastBoard === 'FUVEST') {
                        const yr = Number(val.match(/\b(20\d{2})\b/)?.[1] || 0);
                        if (yr >= 2028) {
                          setNewFuvestFormat('v2028');
                          setNewFuvestQCount(80);
                        } else if (yr > 0 && yr <= 2026) {
                          setNewFuvestFormat('v2027');
                          setNewFuvestQCount(90);
                        } else if (yr === 2027) {
                          setNewFuvestFormat('v2027');
                          setNewFuvestQCount(80);
                        }
                      }
                    }}
                    className="w-full rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] px-3 py-2 text-sm"
                  />
                </div>
                {pastBoard === 'FUVEST' ? (
                  <div className="space-y-3">
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs text-[var(--text-secondary)] mb-1">Formato das provas</label>
                        <LiquidSelect
                          ariaLabel="Formato FUVEST"
                          value={newFuvestFormat}
                          onChange={(v) => setNewFuvestFormat(v as FuvestFormat)}
                          options={[
                            { value: 'v2027', label: 'Vigente (v2027)' },
                            { value: 'v2028', label: 'v2028 (pressuposto até o guia 2028)' },
                          ]}
                          className="w-full text-xs"
                        />
                      </div>
                      <div>
                        <label className="block text-xs text-[var(--text-secondary)] mb-1">O que registrar</label>
                        <LiquidSelect
                          ariaLabel="Fases FUVEST"
                          value={newFuvestPhaseMode}
                          onChange={(v) => setNewFuvestPhaseMode(v as 'all' | FuvestPhase)}
                          options={[
                            { value: 'all', label: '3 fases principais (1ª + D1 + D2)' },
                            { value: 'fase1', label: 'Somente 1ª Fase' },
                            { value: 'fase2_dia1', label: 'Somente 2ª Fase Dia 1' },
                            { value: 'fase2_dia2', label: 'Somente 2ª Fase Dia 2' },
                            { value: 'competencias_especificas', label: 'Competências Específicas' },
                          ]}
                          className="w-full text-xs"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-2.5 text-xs">
                      <div>
                        <label className="block text-[var(--text-secondary)] mb-1">Questões 1ª Fase</label>
                        <input
                          type="number"
                          min={10}
                          max={120}
                          value={newFuvestQCount}
                          onChange={(e) => setNewFuvestQCount(Math.max(10, Math.min(120, Number(e.target.value) || 80)))}
                          className="w-full rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] px-3 py-2 font-mono-tabular"
                        />
                      </div>
                      <div>
                        <label className="block text-[var(--text-secondary)] mb-1">Caderno / Versão</label>
                        <input
                          type="text"
                          placeholder="Ex.: V1, S1"
                          value={newFuvestBooklet}
                          onChange={(e) => setNewFuvestBooklet(e.target.value)}
                          className="w-full rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] px-3 py-2"
                        />
                      </div>
                      <div>
                        <label className="block text-[var(--text-secondary)] mb-1">Carreira (opcional)</label>
                        <input
                          type="text"
                          placeholder="Ex.: Medicina"
                          value={newFuvestCareer}
                          onChange={(e) => setNewFuvestCareer(e.target.value)}
                          className="w-full rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] px-3 py-2"
                        />
                      </div>
                    </div>

                    {newFuvestFormat === 'v2027' && (newFuvestPhaseMode === 'all' || newFuvestPhaseMode === 'fase2_dia2') && (
                      <div className="rounded-xl bg-[var(--surface-2)]/70 border border-[var(--border-hairline)] p-3 space-y-2 text-xs">
                        <div className="flex items-center justify-between">
                          <span className="font-semibold">2ª Fase Dia 2 — 2 a 4 disciplinas (soma 12 q.)</span>
                          <span className="font-mono-tabular font-bold text-[#F59E0B]">
                            {Object.values(newFuvestDay2Discs).reduce((a, b) => a + b, 0)} / 12 q.
                          </span>
                        </div>
                        <div className="grid grid-cols-2 gap-1.5 max-h-40 overflow-y-auto pr-1">
                          {FUVEST_DAY2_DISCIPLINE_AREAS.map((area) => {
                            const meta = getExamBlockMeta(area);
                            const selected = area in newFuvestDay2Discs;
                            return (
                              <div key={area} className="flex items-center justify-between gap-1 rounded-lg bg-[var(--surface-1)] px-2 py-1">
                                <label className="inline-flex items-center gap-1.5 cursor-pointer truncate">
                                  <input
                                    type="checkbox"
                                    checked={selected}
                                    onChange={(e) => {
                                      setNewFuvestDay2Discs((prev) => {
                                        const next = { ...prev };
                                        if (e.target.checked) {
                                          if (Object.keys(next).length >= 4) return prev;
                                          next[area] = 3;
                                        } else {
                                          delete next[area];
                                        }
                                        return next;
                                      });
                                    }}
                                    className="accent-[#F59E0B]"
                                  />
                                  <span className="truncate">{meta.short.replace('D2 ', '')}</span>
                                </label>
                                {selected && (
                                  <input
                                    type="number"
                                    min={1}
                                    max={10}
                                    value={newFuvestDay2Discs[area]}
                                    onChange={(e) => {
                                      const val = Math.max(1, Math.min(10, Number(e.target.value) || 1));
                                      setNewFuvestDay2Discs((prev) => ({ ...prev, [area]: val }));
                                    }}
                                    className="w-11 rounded bg-[var(--surface-2)] px-1 py-0.5 text-right font-mono-tabular"
                                  />
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {newFuvestFormat === 'v2028' && (newFuvestPhaseMode === 'all' || newFuvestPhaseMode === 'fase2_dia2') && (
                      <div className="space-y-1.5 text-xs">
                        <label className="block text-[var(--text-secondary)]">Tipo de prova Dia 2 (v2028 — escolha manual)</label>
                        <LiquidSelect
                          ariaLabel="Tipo de prova Dia 2 v2028"
                          value={newFuvestDay2Type}
                          onChange={(v) => setNewFuvestDay2Type(Number(v) as FuvestDay2Type)}
                          options={Object.values(FUVEST_DAY2_V2028_TYPES).map((t) => ({
                            value: t.type,
                            label: t.label,
                          }))}
                          className="w-full text-xs"
                        />
                        <p className="text-[11px] text-[var(--text-tertiary)]">
                          Consulte seu curso em fuvest2028-fase2-tipos-prova.pdf · Cálculo v2028 é pressuposto até o guia 2028.
                        </p>
                      </div>
                    )}
                  </div>
                ) : (
                  <>
                    {pastBoard === 'UNIRV' && (
                      <div>
                        <label className="block text-xs text-[var(--text-secondary)] mb-1">Modelo de caderno UniRV</label>
                        <div className="grid grid-cols-2 gap-2">
                          {([
                            ['multiple_choice', 'Múltipla Escolha (50q)'],
                            ['true_false', 'V ou F (18q · 72 itens)'],
                          ] as const).map(([m, lbl]) => (
                            <button
                              key={m}
                              type="button"
                              onClick={() => setNewPastUniRvModel(m)}
                              className={`py-2 px-2.5 rounded-xl border text-[11px] font-semibold transition-colors ${
                                newPastUniRvModel === m
                                  ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--accent)]'
                                  : 'bg-[var(--surface-2)] border-[var(--border-hairline)] text-[var(--text-secondary)]'
                              }`}
                            >
                              {lbl}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs text-[var(--text-secondary)] mb-1">Língua Estrangeira</label>
                        <LiquidSelect
                          ariaLabel="Língua Estrangeira"
                          value={newPastLang}
                          onChange={(v) => setNewPastLang(v as ForeignLanguageChoice)}
                          options={FOREIGN_LANGUAGES.map((l) => ({ value: l, label: l }))}
                          className="w-full text-xs"
                        />
                      </div>
                      {pastBoard === 'UFG' && (
                        <div>
                          <label className="block text-xs text-[var(--text-secondary)] mb-1">Caderno</label>
                          <LiquidSelect
                            ariaLabel="Tipo de caderno UFG"
                            value={newPastBooklet}
                            onChange={(v) => setNewPastBooklet(v as UfgBookletType)}
                            options={UFG_BOOKLET_TYPES.map((t) => ({ value: t, label: t }))}
                            className="w-full text-xs"
                          />
                        </div>
                      )}
                    </div>
                  </>
                )}
                <ColorPicker label="Cor da edição" value={newPastColor} onChange={setNewPastColor} presets={SUBJECT_COLOR_PALETTE.slice(0, 8)} />
                <div className="flex justify-end gap-2">
                  <button type="button" onClick={() => setAddPastOpen(false)} className="px-4 py-2 rounded-full text-xs border border-[var(--border-hairline)]">Cancelar</button>
                  <button type="submit" className="px-4 py-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold">Criar</button>
                </div>
              </form>
            </SpringModal>
          </motion.div>
        )}
        </AnimatePresence>

        {examEssayModal.open && examEssayModal.exam && (
          <React.Suspense fallback={null}>
            <StandardEssayModal
              open={true}
              examContext={examEssayModal.exam}
              editingEssay={examEssayModal.editingEssay}
              graders={graders}
              axes={axes}
              repertoires={repertoires}
              onGraderCreated={(c) => setGraders((prev) => [c, ...prev])}
              onFilesChanged={async () => {
                if (examEssayModal.editingEssay?.id) {
                  try {
                    const updated = await api.get<Essay>(`/essays/${examEssayModal.editingEssay.id}`);
                    setExamEssayModal((prev) => (prev.open ? { ...prev, editingEssay: updated } : prev));
                  } catch {
                    // ignore
                  }
                }
                loadAll();
              }}
              onSaved={async () => {
                if (selectedExam?.id === examEssayModal.exam?.id && examEssayModal.exam?.id) {
                  const refreshed = await api.get<Exam>(`/exams/${examEssayModal.exam.id}`);
                  setSelectedExam(refreshed);
                }
                loadAll();
              }}
              onClose={() => setExamEssayModal({ open: false, exam: null, editingEssay: null })}
            />
          </React.Suspense>
        )}

        <EssayFileLightbox
          file={previewEssayFile}
          zoom={previewZoom}
          rotate={previewRotate}
          onZoomIn={() => setPreviewZoom((z) => Math.min(3, z + 0.25))}
          onZoomOut={() => setPreviewZoom((z) => Math.max(0.5, z - 0.25))}
          onRotate={() => setPreviewRotate((r) => (r + 90) % 360)}
          onClose={() => setPreviewEssayFile(null)}
        />
        {chronoOverlay}
      </div>
    );
  }

  // ---------------- SINGLE EXAM DETAIL VIEW (/simulados/:id) ----------------
  if (selectedExam) {
    if (selectedExam.exam_board === 'CUSTOM') {
      return (
        <React.Suspense
          fallback={
            <div className="space-y-4">
              <div className="h-14 rounded-2xl bg-[var(--surface-2)]/70 animate-pulse" />
              <div className="h-64 rounded-2xl bg-[var(--surface-2)]/60 animate-pulse" />
            </div>
          }
        >
          <CustomExamWorkspace
            examId={selectedExam.id}
            onBack={() => navigate('/simulados')}
            onDataChanged={bumpData}
          />
        </React.Suspense>
      );
    }
    return (
      <>
        <CustomExamDetailView
          exam={selectedExam}
          onBack={() => navigate('/simulados')}
          onSaveBlocks={handleSaveBlocks}
          onDiscursiveSaved={(updated) => {
            setSelectedExam(updated);
            bumpData();
            playSound('save_item');
          }}
          onUpdateExamMeta={handleUpdateExamMeta}
          onStartChrono={() => startExamChrono(selectedExam)}
          onOpenEssay={() => openExamEssayModal(selectedExam)}
          onUploadFile={(files, kind) => handleUploadExamFile(selectedExam.id, files, kind)}
          onDeleteExamFile={(fileId) => handleDeleteExamFile(selectedExam.id, fileId)}
          onUploadEssayFiles={handleUploadEssayFiles}
          onDeleteEssayFile={handleDeleteEssayFile}
          onPreviewEssayFile={openFilePreview}
          onNavigateEssay={(essayId) => navigate(essayId ? `/redacoes?open=${essayId}` : '/redacoes')}
          onSendErrors={async (area, topic) => {
            await api.post('/errors', {
              origin: selectedExam.name,
              exam_id: selectedExam.id,
              board: deriveBoardFromError(area, null, selectedExam.exam_board),
              area,
              topic,
              reason: 'lacuna',
              error_date: selectedExam.date,
            });
            bumpData();
            pushToast({ message: 'Erro registrado na Central de Erros!', tone: 'success' });
          }}
          onSendWrongBatch={async (area, payload) => {
            await api.post('/errors/batch', {
              origin: selectedExam.name,
              exam_id: selectedExam.id,
              board: deriveBoardFromError(area, null, selectedExam.exam_board),
              area,
              error_date: selectedExam.date,
              defaultReason: payload.defaultReason,
              defaultActionPlan: payload.defaultActionPlan,
              items: payload.items,
            });
            bumpData();
            pushToast({ message: `${payload.items.length} erro(s) catalogados na Central de Erros!`, tone: 'success' });
          }}
          onDelete={async () => {
            await api.del(`/exams/${selectedExam.id}`);
            navigate('/simulados');
            bumpData();
            pushToast({ message: 'Simulado movido para a lixeira.', tone: 'info' });
          }}
          examEssayModal={
            examEssayModal.open && examEssayModal.exam ? (
              <React.Suspense fallback={null}>
                <StandardEssayModal
                  open={true}
                  examContext={examEssayModal.exam}
                  editingEssay={examEssayModal.editingEssay}
                  graders={graders}
                  axes={axes}
                  repertoires={repertoires}
                  onGraderCreated={(c) => setGraders((prev) => [c, ...prev])}
                  onFilesChanged={async () => {
                    if (examEssayModal.editingEssay?.id) {
                      try {
                        const updated = await api.get<Essay>(`/essays/${examEssayModal.editingEssay.id}`);
                        setExamEssayModal((prev) => (prev.open ? { ...prev, editingEssay: updated } : prev));
                      } catch {
                        // ignore
                      }
                    }
                    if (selectedExam?.id) {
                      const refreshed = await api.get<Exam>(`/exams/${selectedExam.id}`);
                      setSelectedExam(refreshed);
                    }
                    loadAll();
                  }}
                  onSaved={async () => {
                    if (selectedExam?.id === examEssayModal.exam?.id && examEssayModal.exam?.id) {
                      const refreshed = await api.get<Exam>(`/exams/${examEssayModal.exam.id}`);
                      setSelectedExam(refreshed);
                    }
                    loadAll();
                  }}
                  onClose={() => setExamEssayModal({ open: false, exam: null, editingEssay: null })}
                />
              </React.Suspense>
            ) : null
          }
        />

        <EssayFileLightbox
          file={previewEssayFile}
          zoom={previewZoom}
          rotate={previewRotate}
          onZoomIn={() => setPreviewZoom((z) => Math.min(3, z + 0.25))}
          onZoomOut={() => setPreviewZoom((z) => Math.max(0.5, z - 0.25))}
          onRotate={() => setPreviewRotate((r) => (r + 90) % 360)}
          onClose={() => setPreviewEssayFile(null)}
        />
        {chronoOverlay}
      </>
    );
  }

  // ---------------- SIMULADOS SESSIONS LIST (/simulados — STRICTLY CUSTOM ONLY) ----------------
  const customSessions = sessions.filter((s) => s.kind === 'custom');
  const customExams = exams
    .filter((e) => e.session_kind === 'custom' || (!e.session_kind && e.exam_edition === null))
    .filter((e) => !selectedSessionId || e.session_id === selectedSessionId);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-2xl font-display font-bold">Simulados</h2>
          <p className="text-xs text-[var(--text-secondary)]">Organize sessões temáticas personalizadas, divida por Dia 1/2 ou por área, cronometre e acompanhe sua evolução</p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setSessionModalOpen(true)}
            className="px-4 py-2 rounded-full border border-[var(--border-hairline)] bg-[var(--surface-1)] text-xs font-semibold flex items-center gap-1 whitespace-nowrap"
          >
            <Plus className="w-4 h-4" /> Nova sessão
          </button>
          <button
            type="button"
            onClick={() => openNewExamWizard()}
            className="px-4 py-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold flex items-center gap-1 whitespace-nowrap"
          >
            <Plus className="w-4 h-4" /> Novo simulado
          </button>
        </div>
      </div>

      <ExamDiagnosticsOverview
        diagnostics={diagnostics}
        onOpenExam={(id) => navigate(`/simulados/${id}`)}
      />

      {/* Custom Sessions Cards ONLY (past exams stay exclusively in Provas Anteriores) */}
      {customSessions.length === 0 ? (
        <div className="rounded-[20px] liquid-glass p-6 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <h3 className="text-base font-semibold">Nenhuma sessão de simulados criada ainda</h3>
            <p className="text-xs text-[var(--text-secondary)]">
              Crie uma sessão personalizada (ex.: SAS, Poliedro, Simulados UniRV/UFG) ou comece direto pelo botão + Novo simulado.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setSessionModalOpen(true)}
              className="px-3.5 py-2 rounded-full border border-[var(--border-hairline)] text-xs font-semibold"
            >
              Criar sessão
            </button>
            <button
              type="button"
              onClick={() => openNewExamWizard()}
              className="px-4 py-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold"
            >
              + Novo simulado
            </button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {customSessions.map((s) => {
            const isSelected = selectedSessionId === s.id;
            return (
              <div
                key={s.id}
                className={`rounded-[20px] bg-[var(--surface-1)] border p-5 flex flex-col justify-between gap-4 transition-colors ${
                  isSelected ? 'border-[var(--accent)]' : 'border-[var(--border-hairline)]'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedSessionId(isSelected ? null : s.id)}
                    className="text-left space-y-1 flex-1"
                  >
                    <div className="flex items-center gap-2">
                      <span className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: s.color }} />
                      <h3 className="text-base font-bold">{s.name}</h3>
                    </div>
                    <p className="text-xs text-[var(--text-secondary)]">
                      {s.exam_count ?? 0} simulado(s) · Média {s.avg_percent ?? '—'}%
                    </p>
                  </button>
                </div>

                <div className="flex items-center justify-between pt-2 border-t border-[var(--border-hairline)] text-xs">
                  <button type="button" onClick={() => openNewExamWizard(s.id)} className="text-[var(--accent)] font-semibold flex items-center gap-1">
                    <Plus className="w-3.5 h-3.5" /> Novo simulado
                  </button>
                  <button
                    type="button"
                    aria-label={`Remover sessão ${s.name}`}
                    onClick={async () => {
                      await api.del(`/exam-sessions/${s.id}`);
                      if (selectedSessionId === s.id) setSelectedSessionId(null);
                      bumpData();
                      pushToast({ message: 'Sessão removida (backup preventivo criado).', tone: 'info' });
                    }}
                    className="text-[var(--text-tertiary)] hover:text-[var(--semantic-error)]"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Exams list inside custom sessions */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-base font-semibold">
            {selectedSessionId ? `Simulados em ${customSessions.find((s) => s.id === selectedSessionId)?.name}` : 'Todos os simulados'}
          </h3>
          {selectedSessionId && (
            <button type="button" onClick={() => setSelectedSessionId(null)} className="text-xs text-[var(--accent)] hover:underline">
              Ver todas as sessões
            </button>
          )}
        </div>

        {customExams.length === 0 ? (
          <div className="rounded-[20px] liquid-glass p-8 text-center space-y-2 text-xs text-[var(--text-secondary)]">
            <p>Nenhum simulado personalizado encontrado neste filtro.</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {customExams.map((ex) => (
              <motion.button
                key={ex.id}
                type="button"
                whileHover={{ y: -2 }}
                whileTap={{ scale: 0.985 }}
                transition={IOS_ICON_SPRING}
                onClick={() => navigate(`/simulados/${ex.id}`)}
                className="text-left rounded-[20px] liquid-glass p-4 flex items-center justify-between gap-4 hover:border-[var(--accent)] transition-colors"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-tertiary)]">
                    <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: ex.color }} />
                    <BoardBadge board={ex.exam_board} />
                    <span>{ex.session_name}</span>
                    <span>·</span>
                    <span>{formatDateBR(ex.date)}</span>
                    <span className="inline-flex items-center gap-1 text-[10px] font-medium text-[var(--text-secondary)]">
                      {ex.delivery_mode === 'digital' ? <Monitor className="w-2.5 h-2.5" /> : <Printer className="w-2.5 h-2.5" />}
                      {ex.delivery_mode === 'digital' ? 'Digital' : 'Impresso'}
                    </span>
                    {ex.exam_board === 'UNIRV' && ex.unirv_model === 'true_false' && (
                      <span className="text-[10px] font-medium text-[var(--text-secondary)]">V/F (18q)</span>
                    )}
                    {ex.shift_kind && ex.exam_board === 'UFG' && (
                      <span className="text-[10px] font-medium text-[var(--text-secondary)] capitalize">{ex.shift_kind}</span>
                    )}
                    {ex.booklet_color && (
                      <span className="text-[10px] font-medium text-[var(--text-secondary)]">{ex.booklet_color}</span>
                    )}
                    {ex.foreign_language && (
                      <span className="text-[10px] text-[var(--text-secondary)]">{ex.foreign_language}</span>
                    )}
                  </div>
                  <div className="text-sm font-semibold truncate">{ex.name}</div>
                </div>
                <div className="text-right shrink-0">
                  <div className="text-base font-mono-tabular font-bold">
                    {ex.status === 'done'
                      ? `${ex.total_correct}/${ex.effective_questions ?? ex.total_questions}`
                      : 'Agendado'}
                  </div>
                  <div className="text-xs text-[var(--text-secondary)] font-mono-tabular">
                    {ex.status === 'done'
                      ? `${ex.percent}%${(ex.total_annulled ?? 0) > 0 ? ` · -${ex.total_annulled} anul.` : ''}`
                      : formatHMS(ex.duration_sec)}
                  </div>
                </div>
              </motion.button>
            ))}
          </div>
        )}
      </div>

      {/* Modal: Nova Sessão */}
      <SpringModal
        open={sessionModalOpen}
        onClose={() => setSessionModalOpen(false)}
        ariaLabel="Nova sessão"
        zIndexClass="z-[80]"
        panelClassName="w-full max-w-md rounded-[22px] liquid-modal p-6 max-h-[90vh] overflow-y-auto"
      >
        <form onSubmit={handleCreateSession} className="space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-semibold">Nova sessão de simulados</h3>
            <button type="button" aria-label="Fechar" onClick={() => setSessionModalOpen(false)} className="p-1.5 rounded-full hover:bg-[var(--surface-2)]">
              <X className="w-4 h-4" />
            </button>
          </div>
          <div>
            <label className="block text-xs text-[var(--text-secondary)] mb-1">Nome da sessão</label>
            <input type="text" required placeholder="Ex.: Simulados SAS 2026" value={sessName} onChange={(e) => setSessName(e.target.value)} className="w-full rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] px-3 py-2 text-sm" />
          </div>
          <ColorPicker
            label="Cor da sessão"
            value={sessColor}
            onChange={setSessColor}
            presets={SUBJECT_COLOR_PALETTE.slice(0, 8)}
          />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setSessionModalOpen(false)} className="px-4 py-2 rounded-full text-xs border border-[var(--border-hairline)]">Cancelar</button>
            <button type="submit" className="px-4 py-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold">Criar sessão</button>
          </div>
        </form>
      </SpringModal>

      {/* 3-Step Wizard: Novo Simulado */}
      <SpringModal
        open={wizardOpen}
        onClose={() => setWizardOpen(false)}
        ariaLabel="Novo simulado"
        zIndexClass="z-[80]"
        panelClassName={`w-full ${wizBoard === 'CUSTOM' ? 'max-w-3xl' : 'max-w-lg'} rounded-[24px] liquid-modal p-5 space-y-3.5 max-h-[92vh] overflow-y-auto`}
      >
        <div className="flex items-center justify-between">
          <div>
            <span className="text-[11px] text-[var(--accent)] font-semibold">
              {wizBoard === 'CUSTOM' ? 'Modelos Personalizados' : `Passo ${wizardStep} de 3`}
            </span>
            <h3 className="text-base font-display font-bold leading-tight">Novo simulado</h3>
          </div>
          <button type="button" aria-label="Fechar simulado" onClick={() => setWizardOpen(false)} className="p-1.5 rounded-full hover:bg-[var(--surface-2)]">
            <X className="w-4 h-4" />
          </button>
        </div>

        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={`wiz-step-${wizardStep}`}
            initial={{ opacity: 0, x: 14 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -12 }}
            transition={{ duration: 0.15, ease: IOS_ROUTE_EASE }}
          >
            {wizardStep === 1 && (
              <div className="space-y-2.5">
                <div>
                  <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Banca / Vestibular *</label>
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                    {(['ENEM', 'UNIRV', 'UFG', 'FUVEST', 'CUSTOM'] as ExamBoard[]).map((b) => {
                      const active = wizBoard === b;
                      const meta = EXAM_BOARD_META[b];
                      return (
                        <button
                          key={b}
                          type="button"
                          onClick={() => {
                            setWizBoard(b);
                            setWizSplitMode(b === 'FUVEST' ? 'area' : 'day');
                            if (b === 'ENEM') {
                              setWizAreas(['MT']);
                              setWizColor('#FF7A1F');
                            } else if (b === 'UNIRV') {
                              setWizAreas(UNIRV_DISCIPLINES.map((d) => d.code));
                              setWizColor('#10B981');
                            } else if (b === 'UFG') {
                              setWizAreas(UFG_AREAS.map((a) => a.code));
                              setWizColor('#0EA5E9');
                            } else if (b === 'CUSTOM') {
                              setWizColor('#8B5CF6');
                            } else {
                              setWizFuvestPhase('fase1');
                              setWizFuvestFormat('v2027');
                              setWizFuvestQCount(80);
                              setWizColor('#F59E0B');
                            }
                          }}
                          className={`px-2.5 py-2 rounded-xl border text-left transition-colors ${
                            active
                              ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--accent)]'
                              : 'bg-[var(--surface-2)] border-[var(--border-hairline)] text-[var(--text-secondary)]'
                          }`}
                        >
                          <div className="text-xs font-bold leading-tight truncate">{meta.short}</div>
                          <div className="text-[10px] opacity-80">
                            {b === 'CUSTOM' ? `${customTemplates.length} mod.` : `${meta.objectiveQuestions} q.`}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {wizBoard === 'CUSTOM' && (
                  <React.Suspense fallback={<div className="text-xs text-[var(--text-tertiary)] py-6 text-center">Carregando modelos...</div>}>
                    <CustomExamGallery
                      templates={customTemplates}
                      loading={customLoading}
                      mode="simulados"
                      showArchived={customShowArchived}
                      onRefreshShowArchived={setCustomShowArchived}
                      onCreateNew={openCustomCreatorNew}
                      onStartFromPreset={openCustomCreatorPreset}
                      onUseTemplate={(tpl) => void handleUseCustomTemplate(tpl, 'simulado')}
                      onEditTemplate={openCustomCreatorEdit}
                      onDuplicateTemplate={(tpl) => void handleDuplicateCustom(tpl)}
                      onToggleFavorite={(tpl) => void handleToggleFavCustom(tpl)}
                      onToggleArchive={(tpl) => void handleToggleArchiveCustom(tpl)}
                      onDeleteTemplate={(tpl) => void handleDeleteCustom(tpl)}
                      onImported={() => void loadCustomTemplates(customShowArchived)}
                      onReviewEditalDraft={(draft) => {
                        openCustomCreatorPreset({
                          id: 'edital_import',
                          title: draft.name || 'Modelo do edital',
                          subtitle: '',
                          badge: 'Edital',
                          color: draft.color,
                          icon: 'landmark',
                          board_name: draft.board_name,
                          blueprint: () => draft.blueprint,
                        });
                      }}
                    />
                  </React.Suspense>
                )}

                {wizBoard !== 'CUSTOM' && (
                  <>

                {wizBoard === 'FUVEST' && (
                  <div className="rounded-xl bg-[var(--surface-2)]/70 border border-[var(--border-hairline)] p-2.5 space-y-1.5">
                    <div className="text-[11px] font-semibold text-[var(--text-secondary)]">Modelos prontos FUVEST (preenchimento rápido)</div>
                    <div className="grid grid-cols-1 gap-1 max-h-28 overflow-y-auto no-scrollbar">
                      {([
                        {
                          label: 'FUVEST — 1ª fase (80 questões, 5h)',
                          phase: 'fase1' as FuvestPhase,
                          format: 'v2027' as FuvestFormat,
                          qCount: 80,
                        },
                        {
                          label: 'FUVEST — 2ª fase, dia 1 (10 questões de Português + redação, 4h)',
                          phase: 'fase2_dia1' as FuvestPhase,
                          format: 'v2027' as FuvestFormat,
                        },
                        {
                          label: 'FUVEST — 2ª fase, dia 2 (12 questões, 4h)',
                          phase: 'fase2_dia2' as FuvestPhase,
                          format: 'v2027' as FuvestFormat,
                        },
                        {
                          label: 'FUVEST 2028 — 2ª fase, dia 1 (Linguagens: 8 questões + redação, 4h)',
                          phase: 'fase2_dia1' as FuvestPhase,
                          format: 'v2028' as FuvestFormat,
                        },
                        {
                          label: 'FUVEST 2028 — 2ª fase, dia 2 (10 questões, tipos 1–6, 4h)',
                          phase: 'fase2_dia2' as FuvestPhase,
                          format: 'v2028' as FuvestFormat,
                        },
                      ]).map((tpl, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => {
                            setWizFuvestPhase(tpl.phase);
                            setWizFuvestFormat(tpl.format);
                            if (tpl.qCount) setWizFuvestQCount(tpl.qCount);
                            if (!wizName.trim()) setWizName(tpl.label);
                          }}
                          className="text-left px-2.5 py-1 rounded-lg bg-[var(--surface-1)] border border-[var(--border-hairline)] hover:border-[#F59E0B] text-[11px] font-medium transition-colors"
                        >
                          {tpl.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div>
                  <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Sessão</label>
                  {sessions.some((s) => s.kind === 'custom') ? (
                    <LiquidSelect
                      compact
                      ariaLabel="Sessão de simulados"
                      value={wizSessionId}
                      onChange={(v) => setWizSessionId(Number(v))}
                      options={sessions.filter((s) => s.kind === 'custom').map((s) => ({
                        value: s.id,
                        label: s.name,
                        dotColor: s.color,
                      }))}
                      className="w-full"
                    />
                  ) : (
                    <div className="space-y-1">
                      <input
                        type="text"
                        value={wizNewSessionName}
                        onChange={(e) => setWizNewSessionName(e.target.value)}
                        placeholder="Ex.: Simulados Gerais"
                        className="w-full rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] px-3 py-1.5 text-sm"
                      />
                      <p className="text-[11px] text-[var(--text-tertiary)]">Nenhuma sessão personalizada criada ainda — esta será criada automaticamente.</p>
                    </div>
                  )}
                </div>
                <div>
                  <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Nome do simulado *</label>
                  <input
                    type="text"
                    required
                    minLength={2}
                    maxLength={160}
                    value={wizName}
                    onChange={(e) => setWizName(e.target.value)}
                    placeholder={
                      wizBoard === 'UNIRV'
                        ? 'Ex.: Simulado UniRV Medicina 01'
                        : wizBoard === 'UFG'
                          ? 'Ex.: Simulado UFG Verbena 01'
                          : wizBoard === 'FUVEST'
                            ? 'Ex.: Simulado FUVEST 2027 — 1ª Edição (S1)'
                            : 'Ex.: Simulado Poliedro 04'
                    }
                    className="w-full rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] px-3 py-1.5 text-sm"
                  />
                  {wizName.trim().length === 1 && (
                    <p className="text-[11px] text-[var(--semantic-warning)] mt-1">Digite pelo menos 2 caracteres.</p>
                  )}
                </div>
                <div>
                  <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Data</label>
                  <LiquidDatePicker compact required ariaLabel="Data do simulado" value={wizDate} onChange={(iso) => setWizDate(iso || todayIso)} className="w-full" />
                </div>
                <div>
                  <span className="block text-[11px] text-[var(--text-secondary)] mb-1">Formato de aplicação</span>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setWizDeliveryMode('printed')}
                      className={`py-1.5 px-3 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 ${
                        wizDeliveryMode === 'printed' ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--accent)]' : 'bg-[var(--surface-2)] border-[var(--border-hairline)] text-[var(--text-secondary)]'
                      }`}
                    >
                      <Printer className="w-3.5 h-3.5" /> Prova Impressa
                    </button>
                    <button
                      type="button"
                      onClick={() => setWizDeliveryMode('digital')}
                      className={`py-1.5 px-3 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 ${
                        wizDeliveryMode === 'digital' ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--accent)]' : 'bg-[var(--surface-2)] border-[var(--border-hairline)] text-[var(--text-secondary)]'
                      }`}
                    >
                      <Monitor className="w-3.5 h-3.5" /> Prova Digital
                    </button>
                  </div>
                </div>
                <ColorPicker
                  label="Cor do simulado"
                  value={wizColor}
                  onChange={setWizColor}
                  presets={SUBJECT_COLOR_PALETTE.slice(0, 8)}
                />
                  </>
                )}
              </div>
            )}

            {wizardStep === 2 && (
              <div className="space-y-4">
                {wizBoard === 'FUVEST' ? (
                  <div className="space-y-3">
                    <div>
                      <label className="block text-xs text-[var(--text-secondary)] mb-1.5">Fase do simulado FUVEST</label>
                      <div className="grid grid-cols-2 gap-2">
                        {([
                          ['fase1', '1ª Fase (80q · 5h)'],
                          ['fase2_dia1', '2ª Fase Dia 1 (4h + Redação)'],
                          ['fase2_dia2', '2ª Fase Dia 2 (4h Discursivas)'],
                          ['competencias_especificas', 'Competências Específicas (0–100)'],
                        ] as Array<[FuvestPhase, string]>).map(([ph, lbl]) => (
                          <button
                            key={ph}
                            type="button"
                            onClick={() => setWizFuvestPhase(ph)}
                            className={`p-2.5 rounded-xl border text-xs font-semibold text-left ${
                              wizFuvestPhase === ph
                                ? 'bg-[var(--accent-soft)] border-[#F59E0B] text-[var(--text-primary)]'
                                : 'bg-[var(--surface-2)] border-[var(--border-hairline)] text-[var(--text-secondary)]'
                            }`}
                          >
                            {lbl}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-3 text-xs">
                      <div>
                        <label className="block text-[var(--text-secondary)] mb-1">Formato das questões</label>
                        <LiquidSelect
                          ariaLabel="Formato FUVEST"
                          value={wizFuvestFormat}
                          onChange={(v) => setWizFuvestFormat(v as FuvestFormat)}
                          options={[
                            { value: 'v2027', label: 'Vigente (v2027)' },
                            { value: 'v2028', label: 'v2028 (pressuposto até o guia 2028)' },
                          ]}
                          className="w-full"
                        />
                      </div>
                      <div>
                        <label className="block text-[var(--text-secondary)] mb-1">Caderno / Versão</label>
                        <input
                          type="text"
                          placeholder="Ex.: S1, V1..."
                          value={wizFuvestBooklet}
                          onChange={(e) => setWizFuvestBooklet(e.target.value)}
                          className="w-full rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] px-3 py-2"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-3 text-xs">
                      <div>
                        <label className="block text-[var(--text-secondary)] mb-1">Carreira alvo (opcional)</label>
                        <input
                          type="text"
                          placeholder="Ex.: Medicina, Engenharia..."
                          value={wizFuvestCareer}
                          onChange={(e) => setWizFuvestCareer(e.target.value)}
                          className="w-full rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] px-3 py-2"
                        />
                      </div>
                      <label className="inline-flex items-center gap-2 pt-5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={wizFuvestIsSimulado}
                          onChange={(e) => setWizFuvestIsSimulado(e.target.checked)}
                          className="accent-[#F59E0B] w-4 h-4"
                        />
                        <span>Simulado oficial FUVEST (S1/etc.)</span>
                      </label>
                    </div>

                    {wizFuvestPhase === 'fase2_dia2' && wizFuvestFormat === 'v2027' && (
                      <div className="rounded-xl bg-[var(--surface-2)]/70 border border-[var(--border-hairline)] p-3 space-y-2 text-xs">
                        <div className="flex items-center justify-between">
                          <span className="font-semibold">Selecione 2 a 4 disciplinas (soma 12 q.)</span>
                          <span className="font-mono-tabular font-bold text-[#F59E0B]">
                            {Object.values(wizFuvestDay2Discs).reduce((a, b) => a + b, 0)} / 12 q.
                          </span>
                        </div>
                        <div className="grid grid-cols-2 gap-1.5 max-h-40 overflow-y-auto pr-1">
                          {FUVEST_DAY2_DISCIPLINE_AREAS.map((area) => {
                            const meta = getExamBlockMeta(area);
                            const checked = area in wizFuvestDay2Discs;
                            return (
                              <div key={area} className="flex items-center justify-between gap-1 rounded-lg bg-[var(--surface-1)] px-2 py-1">
                                <label className="inline-flex items-center gap-1.5 cursor-pointer truncate">
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={(e) => {
                                      setWizFuvestDay2Discs((prev) => {
                                        const next = { ...prev };
                                        if (e.target.checked) {
                                          if (Object.keys(next).length >= 4) return prev;
                                          next[area] = 3;
                                        } else {
                                          delete next[area];
                                        }
                                        return next;
                                      });
                                    }}
                                    className="accent-[#F59E0B]"
                                  />
                                  <span className="truncate">{meta.short.replace('D2 ', '')}</span>
                                </label>
                                {checked && (
                                  <input
                                    type="number"
                                    min={1}
                                    max={10}
                                    value={wizFuvestDay2Discs[area]}
                                    onChange={(e) => {
                                      const val = Math.max(1, Math.min(10, Number(e.target.value) || 1));
                                      setWizFuvestDay2Discs((prev) => ({ ...prev, [area]: val }));
                                    }}
                                    className="w-11 rounded bg-[var(--surface-2)] px-1 py-0.5 text-right font-mono-tabular"
                                  />
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {wizFuvestPhase === 'fase2_dia2' && wizFuvestFormat === 'v2028' && (
                      <div className="space-y-1.5 text-xs">
                        <label className="block text-[var(--text-secondary)]">Tipo de prova Dia 2 (v2028 — escolha manual)</label>
                        <LiquidSelect
                          ariaLabel="Tipo de prova Dia 2 v2028"
                          value={wizFuvestDay2Type}
                          onChange={(v) => setWizFuvestDay2Type(Number(v) as FuvestDay2Type)}
                          options={Object.values(FUVEST_DAY2_V2028_TYPES).map((t) => ({
                            value: t.type,
                            label: t.label,
                          }))}
                          className="w-full"
                        />
                        <p className="text-[11px] text-[var(--text-tertiary)]">
                          Baseado em fuvest2028-fase2-tipos-prova.pdf · Normalização proporcional (pressuposto até o guia 2028).
                        </p>
                      </div>
                    )}
                  </div>
                ) : (
                  <>
                <p className="text-xs text-[var(--text-secondary)]">
                  Estrutura do simulado ({EXAM_BOARD_META[wizBoard].name}):
                </p>
                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => setWizSplitMode('day')}
                    className={`p-3.5 rounded-2xl border text-left space-y-1 ${wizSplitMode === 'day' ? 'border-[var(--accent)] bg-[var(--accent-soft)]' : 'border-[var(--border-hairline)] bg-[var(--surface-2)]'}`}
                  >
                    <div className="text-sm font-bold">
                      {wizBoard === 'ENEM'
                        ? 'Por dia (ENEM)'
                        : wizBoard === 'UNIRV'
                          ? wizUniRvModel === 'true_false'
                            ? 'Prova completa V/F (72 itens)'
                            : 'Prova completa (50q)'
                          : 'Por turno / completa'}
                    </div>
                    <div className="text-xs text-[var(--text-secondary)]">
                      {wizBoard === 'ENEM'
                        ? 'Dia 1 (LC+CH+Red) ou Dia 2 (CN+MT)'
                        : wizBoard === 'UNIRV'
                          ? wizUniRvModel === 'true_false'
                            ? '18 questões V/F (72 proposições) + Redação /8,0'
                            : '9 disciplinas oficiais (50q A–E) + Redação /8,0'
                          : 'Matutino (24q+Red), Vespertino (72q) ou 96q'}
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setWizSplitMode('area');
                      if (wizAreas.length === 0) {
                        setWizAreas([wizBoard === 'UNIRV' ? 'UNIRV_BIO' : wizBoard === 'UFG' ? 'UFG_L' : 'MT']);
                      }
                    }}
                    className={`p-3.5 rounded-2xl border text-left space-y-1 ${wizSplitMode === 'area' ? 'border-[var(--accent)] bg-[var(--accent-soft)]' : 'border-[var(--border-hairline)] bg-[var(--surface-2)]'}`}
                  >
                    <div className="text-sm font-bold">
                      {wizBoard === 'UNIRV' ? 'Por disciplina' : 'Por área'}
                    </div>
                    <div className="text-xs text-[var(--text-secondary)]">Escolha disciplinas ou áreas avulsas</div>
                  </button>
                </div>

                {wizBoard === 'UNIRV' && (
                  <div className="space-y-1.5">
                    <span className="block text-[11px] font-semibold text-[var(--text-secondary)]">Modelo de gabarito UniRV</span>
                    <div className="grid grid-cols-2 gap-2">
                      {([
                        ['multiple_choice', 'Múltipla Escolha (A–E)'],
                        ['true_false', 'Verdadeiro ou Falso (V/F · 4 itens)'],
                      ] as const).map(([m, lbl]) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => setWizUniRvModel(m)}
                          className={`py-2 px-2.5 rounded-xl border text-xs font-semibold ${
                            wizUniRvModel === m
                              ? 'bg-[var(--accent)] text-[var(--accent-fg)] border-transparent'
                              : 'border-[var(--border-hairline)] bg-[var(--surface-2)] text-[var(--text-secondary)]'
                          }`}
                        >
                          {lbl}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {wizBoard === 'ENEM' && wizSplitMode === 'day' && (
                  <div className="flex gap-2">
                    {([['1', 'Dia 1'], ['2', 'Dia 2'], ['both', 'Os dois dias']] as const).map(([v, lbl]) => (
                      <button
                        key={v}
                        type="button"
                        onClick={() => setWizDayChoice(v)}
                        className={`flex-1 py-2 rounded-xl border text-xs font-semibold ${wizDayChoice === v ? 'bg-[var(--accent)] text-[var(--accent-fg)] border-transparent' : 'border-[var(--border-hairline)]'}`}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                )}

                {wizBoard === 'UFG' && wizSplitMode === 'day' && (
                  <div className="grid grid-cols-3 gap-2">
                    {([
                      ['matutino', 'Matutino (24q+Red)'],
                      ['vespertino', 'Vespertino (72q)'],
                      ['completo', 'Completa (96q)'],
                    ] as const).map(([v, lbl]) => (
                      <button
                        key={v}
                        type="button"
                        onClick={() => setWizUfgShift(v)}
                        className={`py-2 px-2 rounded-xl border text-[11px] font-semibold ${wizUfgShift === v ? 'bg-[var(--accent)] text-[var(--accent-fg)] border-transparent' : 'border-[var(--border-hairline)]'}`}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                )}

                {(wizBoard === 'UNIRV' || wizBoard === 'UFG') && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-xl bg-[var(--surface-2)]">
                    <div>
                      <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Língua Estrangeira</label>
                      <LiquidSelect
                        ariaLabel="Língua Estrangeira"
                        value={wizForeignLang}
                        onChange={(v) => setWizForeignLang(v as ForeignLanguageChoice)}
                        options={FOREIGN_LANGUAGES.map((l) => ({ value: l, label: l }))}
                        className="w-full text-xs"
                      />
                    </div>
                    {wizBoard === 'UFG' && (
                      <div>
                        <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Tipo de Caderno</label>
                        <LiquidSelect
                          ariaLabel="Tipo de Caderno"
                          value={wizBookletType}
                          onChange={(v) => setWizBookletType(v as UfgBookletType)}
                          options={UFG_BOOKLET_TYPES.map((t) => ({ value: t, label: t }))}
                          className="w-full text-xs"
                        />
                      </div>
                    )}
                  </div>
                )}

                {wizSplitMode === 'area' && (
                  <div className="space-y-2">
                    <div className="grid grid-cols-2 gap-2 max-h-56 overflow-y-auto pr-1">
                      {(wizBoard === 'UNIRV'
                        ? UNIRV_DISCIPLINES.map((d) => d.code)
                        : wizBoard === 'UFG'
                          ? UFG_AREAS.map((a) => a.code)
                          : (['LC', 'CH', 'CN', 'MT'] as ExamArea[])
                      ).map((ar) => {
                        const meta = getExamBlockMeta(ar);
                        const active = wizAreas.includes(ar);
                        return (
                          <button
                            key={ar}
                            type="button"
                            onClick={() => setWizAreas((prev) => (prev.includes(ar) ? prev.filter((x) => x !== ar) : [...prev, ar]))}
                            className={`p-2.5 rounded-xl border text-xs font-semibold text-left ${active ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--accent)]' : 'border-[var(--border-hairline)]'}`}
                          >
                            <div>{meta.name}</div>
                            <div className="text-[10px] opacity-75">
                              {wizBoard === 'UNIRV' && wizUniRvModel === 'true_false'
                                ? '2 questões V/F (8 itens)'
                                : `${meta.defaultQuestions} questões`}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                    {wizAreas.length === 0 && (
                      <p className="text-[11px] text-[var(--semantic-warning)]">Selecione ao menos uma área para continuar.</p>
                    )}
                  </div>
                )}
                  </>
                )}
              </div>
            )}

            {wizardStep === 3 && (
              <div className="space-y-3">
                <p className="text-xs text-[var(--text-secondary)]">
                  {wizBoard === 'UNIRV' && wizUniRvModel === 'true_false'
                    ? 'Caderno UniRV V ou F: 2 questões × 4 proposições (8 itens avaliáveis) por disciplina.'
                    : wizBoard === 'FUVEST'
                      ? `Resumo dos blocos FUVEST (${wizFuvestPhase === 'fase1' ? 'timer 5h' : 'timer 4h'}):`
                      : `Quantidade de questões por bloco (padrão ${EXAM_BOARD_META[wizBoard].short}):`}
                </p>
                <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                  {getWizardTargetAreas().map((ar) => {
                    const meta = getExamBlockMeta(ar);
                    const isUniRvVf = wizBoard === 'UNIRV' && wizUniRvModel === 'true_false';
                    const isFuvestCg = wizBoard === 'FUVEST' && ar === 'FUVEST_CG';
                    const isFuvestLocked = wizBoard === 'FUVEST' && ar !== 'FUVEST_CG';
                    return (
                      <div key={ar} className="flex items-center justify-between p-3 rounded-xl bg-[var(--surface-2)]">
                        <span className="text-xs font-semibold">{meta.name}</span>
                        {isUniRvVf ? (
                          <span className="text-xs font-mono-tabular text-[var(--accent)] font-semibold">8 itens (2q V/F)</span>
                        ) : isFuvestCg ? (
                          <input
                            type="number"
                            min={10}
                            max={120}
                            value={wizFuvestQCount}
                            onChange={(e) => setWizFuvestQCount(Math.max(10, Math.min(120, Number(e.target.value) || 80)))}
                            className="w-20 rounded-lg bg-[var(--surface-1)] border border-[var(--border-hairline)] px-2 py-1 text-xs text-right font-mono-tabular"
                          />
                        ) : isFuvestLocked ? (
                          <span className="text-xs font-mono-tabular font-semibold text-[#F59E0B]">
                            {wizFuvestPhase === 'competencias_especificas'
                              ? 'Nota 0–100'
                              : `${wizFuvestPhase === 'fase2_dia2' && wizFuvestFormat === 'v2027' ? (wizFuvestDay2Discs[ar] ?? 4) : meta.defaultQuestions} q. discursivas`}
                          </span>
                        ) : (
                          <input
                            type="number"
                            min={1}
                            max={180}
                            value={wizQuestions[ar] ?? meta.defaultQuestions}
                            onChange={(e) => {
                              const raw = e.target.value;
                              const num = raw === '' ? 0 : Math.min(180, Math.max(0, Math.round(Number(raw))));
                              setWizQuestions((prev) => ({ ...prev, [ar]: Number.isFinite(num) ? num : meta.defaultQuestions }));
                            }}
                            onBlur={() => {
                              setWizQuestions((prev) => ({
                                ...prev,
                                [ar]: (prev[ar] ?? 0) >= 1 ? Math.min(180, Math.round(prev[ar])) : meta.defaultQuestions,
                              }));
                            }}
                            className="w-20 rounded-lg bg-[var(--surface-1)] border border-[var(--border-hairline)] px-2 py-1 text-xs text-right font-mono-tabular"
                          />
                        )}
                      </div>
                    );
                  })}
                </div>
                <div className="pt-2 border-t border-[var(--border-hairline)] space-y-2">
                  <div className="text-[11px] font-semibold text-[var(--text-secondary)]">
                    Previsão antes da prova (opcional · calibra sua autopercepção)
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[11px] text-[var(--text-tertiary)] mb-1">Acerto previsto (%)</label>
                      <input
                        type="number"
                        min={0}
                        max={100}
                        step="0.5"
                        value={wizPredictedPercent}
                        onChange={(e) => setWizPredictedPercent(e.target.value)}
                        placeholder="Ex.: 75"
                        className="w-full rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] px-3 py-1.5 text-xs font-mono-tabular"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-[var(--text-tertiary)] mb-1">Nota / TRI prevista</label>
                      <input
                        type="number"
                        min={0}
                        max={1100}
                        step="1"
                        value={wizPredictedScore}
                        onChange={(e) => setWizPredictedScore(e.target.value)}
                        placeholder="Ex.: 730"
                        className="w-full rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] px-3 py-1.5 text-xs font-mono-tabular"
                      />
                    </div>
                  </div>
                </div>
              </div>
            )}
          </motion.div>
        </AnimatePresence>

        <div className="flex justify-between pt-2">
          <button
            type="button"
            onClick={() => (wizardStep > 1 && wizBoard !== 'CUSTOM' ? setWizardStep((s) => (s - 1) as 1 | 2 | 3) : setWizardOpen(false))}
            className="px-4 py-2 rounded-full text-xs border border-[var(--border-hairline)]"
          >
            {wizardStep === 1 || wizBoard === 'CUSTOM' ? 'Fechar' : 'Voltar'}
          </button>
          {wizBoard !== 'CUSTOM' && (wizardStep < 3 ? (
            <button
              type="button"
              disabled={
                (wizardStep === 1 && (wizName.trim().length < 2 || !/^\d{4}-\d{2}-\d{2}$/.test(wizDate))) ||
                (wizardStep === 2 && wizSplitMode === 'area' && wizAreas.length === 0)
              }
              onClick={() => setWizardStep((s) => (s + 1) as 1 | 2 | 3)}
              className="px-5 py-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold disabled:opacity-40"
            >
              Próximo
            </button>
          ) : (
            <button
              type="button"
              disabled={wizSubmitting}
              onClick={handleWizardSubmit}
              className="px-5 py-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold disabled:opacity-40"
            >
              {wizSubmitting ? 'Criando...' : 'Criar simulado'}
            </button>
          ))}
        </div>
      </SpringModal>
      {customCreatorModalNode}
      {chronoOverlay}
    </div>
  );
}

// ---------------- REUSABLE CONNECTED ESSAY CARD (WITH PHOTOS & C1-C5 COMMENTS) ----------------
function ConnectedEssayCard({
  title,
  essay,
  addLabel,
  onOpenModal,
  onUploadFiles,
  onDeleteFile,
  onPreviewFile,
  onNavigateEssay,
}: {
  title: string;
  essay: Essay | null | undefined;
  addLabel: string;
  onOpenModal: () => void;
  onUploadFiles: (essayId: number, files: FileList | null) => Promise<void>;
  onDeleteFile: (essayId: number, fileId: number) => Promise<void>;
  onPreviewFile: (file: EssayFile) => void;
  onNavigateEssay: (essayId?: number) => void;
}) {
  const [showComments, setShowComments] = useState(false);

  const compCommentsCount = essay
    ? COMPETENCIES.filter((c) => Boolean(essay[`${c.key}_comment` as CompCommentKey])).length
    : 0;

  const essayBoard: ExamBoard = essay?.exam_board ?? 'ENEM';

  return (
    <div className="space-y-3.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <h4 className="text-sm font-semibold truncate">{title}</h4>
          {essay && <BoardBadge board={essayBoard} />}
        </div>
        {essay && (
          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--semantic-success)] shrink-0">
            <CheckCircle2 className="w-3.5 h-3.5" /> Sincronizada
          </span>
        )}
      </div>

      {essay ? (
        <div className="space-y-3">
          <div className="p-3.5 rounded-2xl bg-[var(--surface-2)] flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="text-xs font-semibold line-clamp-2">{essay.theme}</div>
              <div className="text-[11px] text-[var(--text-secondary)] mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                <span>{formatDateBR(essay.done_date)}</span>
                {essay.grader_name && <span>· {essay.grader_name}</span>}
                {essay.line_count ? <span>· {essay.line_count} linhas</span> : null}
                {essay.axis_name && (
                  <span className="inline-flex items-center gap-1 font-medium text-[var(--text-primary)]">
                    · <span className="w-1.5 h-1.5 rounded-full inline-block" style={{ backgroundColor: essay.axis_color || 'var(--accent)' }} />
                    {essay.axis_name}
                  </span>
                )}
              </div>
              {essay.repertoires && essay.repertoires.length > 0 && (
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[10px] text-[var(--text-secondary)]">
                  <span className="font-semibold text-[var(--accent)]">
                    {essay.repertoires.length} {essay.repertoires.length === 1 ? 'repertório' : 'repertórios'}:
                  </span>
                  <span className="truncate max-w-[260px]">
                    {essay.repertoires.map((r) => r.title || `#${r.repertoire_id}`).join(' · ')}
                  </span>
                </div>
              )}
            </div>
            <div className="text-right shrink-0">
              <div className="text-xl font-mono-tabular font-bold text-[var(--accent)]">
                {essay.total !== null ? formatEssayScore(essay.total, essay.max_score, essayBoard) : '—'}
              </div>
              <div className="text-[10px] text-[var(--text-tertiary)]">
                {essayBoard === 'UNIRV' ? 'escala 0–8,0' : essayBoard === 'UFG' ? 'escala 0–24,0' : 'pontos'}
              </div>
            </div>
          </div>

          {essayBoard === 'ENEM' ? (
            <div className="grid grid-cols-5 gap-1.5">
              {COMPETENCIES.map((c) => {
                const hasComment = Boolean(essay[`${c.key}_comment` as CompCommentKey]);
                return (
                  <div key={c.key} className="p-1.5 rounded-xl bg-[var(--surface-2)] text-center relative">
                    <div className="text-[10px] text-[var(--text-tertiary)] flex items-center justify-center gap-0.5">
                      <span>{c.code}</span>
                      {hasComment && <MessageSquare className="w-2.5 h-2.5 text-[var(--accent)]" />}
                    </div>
                    <div className="text-xs font-mono-tabular font-bold mt-0.5">{essay[c.key] ?? '—'}</div>
                  </div>
                );
              })}
            </div>
          ) : (
            <BoardRubricDetail essay={essay} />
          )}

          {(compCommentsCount > 0 || essay.comment) && (
            <div className="space-y-1.5">
              <button
                type="button"
                onClick={() => setShowComments((v) => !v)}
                className="text-[11px] font-medium text-[var(--accent)] flex items-center gap-1.5 hover:underline"
              >
                <MessageSquare className="w-3.5 h-3.5" />
                {showComments ? 'Ocultar comentários do corretor' : `Ver comentários por competência (${compCommentsCount})`}
              </button>
              {showComments && (
                <div className="space-y-1.5 p-3 rounded-xl bg-[var(--surface-2)] text-xs">
                  {COMPETENCIES.map((c) => {
                    const text = essay[`${c.key}_comment` as CompCommentKey];
                    if (!text) return null;
                    return (
                      <div key={c.key} className="leading-relaxed">
                        <span className="font-bold text-[var(--accent)] mr-1.5">{c.code}:</span>
                        <span className="text-[var(--text-secondary)]">{text}</span>
                      </div>
                    );
                  })}
                  {essay.comment && (
                    <div className="pt-1 border-t border-[var(--border-hairline)] leading-relaxed">
                      <span className="font-semibold text-[var(--text-primary)] mr-1.5">Geral:</span>
                      <span className="text-[var(--text-secondary)]">{essay.comment}</span>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Essay Photos / PDFs Gallery */}
          <div className="space-y-2 pt-1 border-t border-[var(--border-hairline)]">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-[var(--text-secondary)] flex items-center gap-1.5">
                <ImageIcon className="w-3.5 h-3.5" />
                Foto / PDF da redação ({essay.files?.length ?? 0})
              </span>
              <label className="cursor-pointer px-2.5 py-1 rounded-full bg-[var(--surface-2)] hover:bg-[var(--surface-3)] text-[11px] font-medium flex items-center gap-1">
                <Upload className="w-3 h-3" /> Anexar
                <input
                  type="file"
                  accept=".jpg,.jpeg,.png,.pdf"
                  multiple
                  onChange={(e) => onUploadFiles(essay.id, e.target.files)}
                  className="hidden"
                />
              </label>
            </div>

            {(!essay.files || essay.files.length === 0) ? (
              <p className="text-[11px] text-[var(--text-tertiary)]">Nenhuma foto ou PDF da redação anexado ainda.</p>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {essay.files.map((f) => {
                  const isImg = f.mime.startsWith('image/');
                  return (
                    <div
                      key={f.id}
                      className="group relative rounded-xl overflow-hidden border border-[var(--border-hairline)] bg-[var(--surface-2)]"
                    >
                      <button
                        type="button"
                        onClick={() => onPreviewFile(f)}
                        className="block w-full text-left"
                        title={`Visualizar ${f.original_name}`}
                      >
                        {isImg ? (
                          <ApiFileImage
                            apiPath={`/api/files/essay/${f.id}`}
                            alt={f.original_name}
                            className="w-full h-24 object-cover group-hover:scale-105 transition-transform"
                          />
                        ) : (
                          <div className="h-24 flex flex-col items-center justify-center p-2 text-center gap-1">
                            <FileText className="w-6 h-6 text-[var(--accent)]" />
                            <span className="text-[10px] truncate w-full">{f.original_name}</span>
                          </div>
                        )}
                      </button>
                      <button
                        type="button"
                        aria-label={`Excluir ${f.original_name}`}
                        onClick={() => onDeleteFile(essay.id, f.id)}
                        className="absolute top-1.5 right-1.5 p-1 rounded-full bg-black/65 text-white opacity-80 hover:opacity-100"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 gap-2 pt-1">
            <button
              type="button"
              onClick={onOpenModal}
              className="py-2 rounded-full border border-[var(--border-hairline)] text-xs font-medium hover:bg-[var(--surface-2)] flex items-center justify-center gap-1.5"
            >
              <Edit3 className="w-3.5 h-3.5" /> Editar notas
            </button>
            <button
              type="button"
              onClick={() => onNavigateEssay(essay.id)}
              className="py-2 rounded-full border border-[var(--border-hairline)] text-xs font-medium hover:bg-[var(--surface-2)] flex items-center justify-center gap-1.5"
            >
              <ExternalLink className="w-3.5 h-3.5" /> Ver em Redações
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-2.5">
          <p className="text-xs text-[var(--text-secondary)]">
            Registre o tema, notas C1–C5, comentários por competência e anexe a foto/PDF da redação.
          </p>
          <button
            type="button"
            onClick={onOpenModal}
            className="w-full py-2.5 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold flex items-center justify-center gap-1.5"
          >
            <Plus className="w-4 h-4" /> {addLabel}
          </button>
        </div>
      )}
    </div>
  );
}

const QUICK_ERROR_REASON_OPTIONS: Array<{ value: ErrorNote['reason']; label: string }> = [
  { value: 'lacuna', label: 'Lacuna Teórica' },
  { value: 'desatencao', label: 'Desatenção' },
  { value: 'interpretacao', label: 'Interpretação' },
  { value: 'tempo', label: 'Gestão de Tempo' },
];

const QUICK_ERROR_REASON_LABEL: Record<ErrorNote['reason'], string> = {
  desatencao: 'Desatenção',
  lacuna: 'Lacuna Teórica',
  interpretacao: 'Interpretação',
  tempo: 'Tempo',
};

function formatQuestionNoteFromExamQuestion(eq: ExamQuestion, markedChoice?: GabaritoChoice): string {
  const parts: string[] = [];
  const statusBits: string[] = [];
  if (markedChoice) statusBits.push(`Marcada: ${markedChoice}`);
  if (eq.official_answer) statusBits.push(`Gabarito: ${eq.official_answer}`);
  if (eq.is_annulled) statusBits.push('Anulada');
  if (statusBits.length > 0) parts.push(statusBits.join(' · '));
  if (eq.support_text?.trim()) parts.push(eq.support_text.trim());
  if (eq.visual_description?.trim()) parts.push(`[Figura/Gráfico] ${eq.visual_description.trim()}`);
  if (eq.statement?.trim()) parts.push(eq.statement.trim());
  if (eq.alternatives && eq.alternatives.length > 0) {
    parts.push(eq.alternatives.map((a) => `${a.letter}) ${a.text}`).join('\n'));
  }
  return parts.join('\n\n').slice(0, 3900);
}

function QuickBatchErrorsModal({
  open,
  onClose,
  examId,
  area,
  board,
  wrongItems,
  onSubmit,
}: {
  open: boolean;
  onClose: () => void;
  examId?: number;
  area: ExamArea;
  board: ExamBoard;
  wrongItems: Array<{ questionNumber: number; itemLabel?: string; choice?: GabaritoChoice }>;
  onSubmit: (payload: GabaritoWrongBatchPayload) => Promise<void>;
}) {
  const suggestions = useMemo(() => suggestTopicsForArea(area, board), [area, board]);
  const areaMeta = getExamBlockMeta(area);
  const datalistId = `quick-err-topics-${area}-${board}`;
  const [defaultReason, setDefaultReason] = useState<ErrorNote['reason']>('lacuna');
  const [defaultActionPlan, setDefaultActionPlan] = useState('');
  const [expandedNoteKeys, setExpandedNoteKeys] = useState<Record<string, boolean>>({});
  const [rows, setRows] = useState<
    Array<{
      key: string;
      questionNumber: number;
      itemLabel?: string;
      choice?: GabaritoChoice;
      topic: string;
      syllabus_key: string | null;
      reason: ErrorNote['reason'] | '';
      action_plan: string;
      question_id: number | null;
      question_note: string;
      official_answer: string | null;
      hasLinkedStatement: boolean;
    }>
  >([]);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    let active = true;
    setDefaultReason('lacuna');
    setDefaultActionPlan('');
    setExpandedNoteKeys({});
    setRows(
      wrongItems.map((w, idx) => ({
        key: `${w.questionNumber}-${w.itemLabel || idx}`,
        questionNumber: w.questionNumber,
        itemLabel: w.itemLabel,
        choice: w.choice,
        topic: '',
        syllabus_key: null,
        reason: '',
        action_plan: '',
        question_id: null,
        question_note: '',
        official_answer: null,
        hasLinkedStatement: false,
      }))
    );

    if (examId) {
      api
        .get<{ questions?: ExamQuestion[] } | ExamQuestion[]>(`/exams/${examId}/questions`)
        .then((res) => {
          const examQuestions = Array.isArray(res) ? res : (res?.questions ?? []);
          if (!active || !Array.isArray(examQuestions)) return;
          const byNumber = new Map<number, ExamQuestion>();
          for (const eq of examQuestions) {
            if (typeof eq.question_number === 'number' && !byNumber.has(eq.question_number)) {
              byNumber.set(eq.question_number, eq);
            }
          }
          setRows((prev) =>
            prev.map((row) => {
              const matched = byNumber.get(row.questionNumber);
              if (!matched) return row;
              const note = formatQuestionNoteFromExamQuestion(matched, row.choice);
              return {
                ...row,
                question_id: matched.id,
                topic: row.topic || matched.topic_title || '',
                syllabus_key: row.syllabus_key || matched.syllabus_key || null,
                question_note: row.question_note || note,
                official_answer: matched.official_answer ?? null,
                hasLinkedStatement: Boolean(matched.statement?.trim() || matched.support_text?.trim()),
              };
            })
          );
        })
        .catch(() => {
          // Bancos não habilitados ou sem prova anexada ignoram silenciosamente
        });
    }

    return () => {
      active = false;
    };
  }, [open, examId, wrongItems]);

  const linkedCount = useMemo(
    () => rows.filter((r) => r.hasLinkedStatement || Boolean(r.question_note.trim())).length,
    [rows]
  );

  const handleTopicChange = (index: number, nextTopic: string) => {
    const matched = suggestions.find((s) => s.title.toLowerCase() === nextTopic.trim().toLowerCase());
    setRows((prev) =>
      prev.map((row, i) =>
        i === index
          ? {
              ...row,
              topic: nextTopic,
              syllabus_key: matched ? matched.key : null,
            }
          : row
      )
    );
  };

  const handleQuickSendDefault = async () => {
    setSubmitting(true);
    try {
      await onSubmit({
        defaultReason,
        defaultActionPlan: defaultActionPlan.trim() || undefined,
        items: rows.map((r) => ({
          questionNumber: r.questionNumber,
          itemLabel: r.itemLabel,
          choice: r.choice,
          topic: r.topic.trim() || undefined,
          syllabus_key: r.syllabus_key,
          question_id: r.question_id,
          question_note: r.question_note.trim() || null,
          reason: defaultReason,
          action_plan: defaultActionPlan.trim() || null,
        })),
      });
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  const handleSendDetailed = async () => {
    setSubmitting(true);
    try {
      await onSubmit({
        defaultReason,
        defaultActionPlan: defaultActionPlan.trim() || undefined,
        items: rows.map((r) => ({
          questionNumber: r.questionNumber,
          itemLabel: r.itemLabel,
          choice: r.choice,
          topic: r.topic.trim() || undefined,
          syllabus_key: r.syllabus_key,
          question_id: r.question_id,
          question_note: r.question_note.trim() || null,
          reason: r.reason || defaultReason,
          action_plan: r.action_plan.trim() || defaultActionPlan.trim() || null,
        })),
      });
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SpringModal
      open={open}
      onClose={onClose}
      ariaLabel={`Catalogar ${wrongItems.length} erro(s) · ${areaMeta.short} (${board})`}
      zIndexClass="z-[90]"
      panelClassName="w-full max-w-3xl rounded-[24px] liquid-modal p-6 space-y-4 max-h-[90vh] overflow-y-auto"
    >
      <div className="flex items-center justify-between gap-3">
        <div>
          <h3 className="text-base font-display font-bold">
            Catalogar {wrongItems.length} erro(s) · {areaMeta.short} ({board})
          </h3>
          {linkedCount > 0 && (
            <p className="text-[11px] text-[var(--semantic-success)] font-medium mt-0.5 flex items-center gap-1">
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              {linkedCount} de {rows.length} questão(ões) já puxaram enunciado e tópico da prova anexada.
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Fechar modal"
          className="p-1.5 rounded-full hover:bg-[var(--surface-2)] text-[var(--text-secondary)]"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
      <div className="space-y-4">
        <datalist id={datalistId}>
          {suggestions.map((s) => (
            <option key={s.key} value={s.title} />
          ))}
        </datalist>

        <div className="rounded-2xl bg-[var(--surface-2)] border border-[var(--border-hairline)] p-3.5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-xs font-semibold text-[var(--text-primary)]">Padrão rápido para todo o bloco</p>
              <p className="text-[11px] text-[var(--text-secondary)]">
                Envie todos em 1 clique (já levando enunciado e assunto puxados) ou ajuste cada questão abaixo.
              </p>
            </div>
            <button
              type="button"
              disabled={submitting || wrongItems.length === 0}
              onClick={handleQuickSendDefault}
              className="px-3.5 py-1.5 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold hover:opacity-90 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              {submitting ? 'Enviando...' : 'Enviar rápido com padrão'}
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div>
              <label className="block text-[var(--text-secondary)] mb-1">Causa padrão</label>
              <LiquidSelect
                ariaLabel="Causa padrão dos erros"
                compact
                value={defaultReason}
                onChange={(v) => setDefaultReason(v as ErrorNote['reason'])}
                options={QUICK_ERROR_REASON_OPTIONS}
                className="w-full rounded-xl px-3 py-1.5"
              />
            </div>
            <div>
              <label className="block text-[var(--text-secondary)] mb-1">O que melhorar (padrão opcional)</label>
              <input
                type="text"
                value={defaultActionPlan}
                onChange={(e) => setDefaultActionPlan(e.target.value)}
                placeholder="Ex.: Reler comando com atenção e conferir unidades"
                className="w-full rounded-xl bg-[var(--surface-1)] border border-[var(--border-hairline)] px-3 py-1.5 text-xs"
              />
            </div>
          </div>
        </div>

        <div className="max-h-72 overflow-y-auto space-y-2 pr-1">
          {rows.map((r, idx) => {
            const label = r.itemLabel || `Q.${String(r.questionNumber).padStart(2, '0')}`;
            const isNoteExpanded = Boolean(expandedNoteKeys[r.key]);
            return (
              <div
                key={r.key}
                className="rounded-xl bg-[var(--surface-2)]/70 border border-[var(--border-hairline)] p-3 space-y-2 text-xs"
              >
                <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-center">
                  <div className="md:col-span-2 flex flex-wrap items-center gap-1.5 font-mono-tabular">
                    <span className="font-bold text-[var(--text-primary)]">{label}</span>
                    {r.choice && (
                      <span className="text-[11px] text-[var(--semantic-error)] font-semibold">
                        ({r.choice}{r.official_answer ? `→${r.official_answer}` : ''})
                      </span>
                    )}
                  </div>
                  <div className="md:col-span-4">
                    <input
                      type="text"
                      list={datalistId}
                      value={r.topic}
                      onChange={(e) => handleTopicChange(idx, e.target.value)}
                      placeholder="Assunto (sugestões do edital)"
                      aria-label={`Assunto da ${label}`}
                      className="w-full rounded-xl bg-[var(--surface-1)] border border-[var(--border-hairline)] px-2.5 py-1.5 text-xs"
                    />
                  </div>
                  <div className="md:col-span-3">
                    <LiquidSelect
                      compact
                      ariaLabel={`Causa da ${label}`}
                      value={r.reason}
                      onChange={(nextVal) => {
                        const val = nextVal as ErrorNote['reason'] | '';
                        setRows((prev) => prev.map((row, i) => (i === idx ? { ...row, reason: val } : row)));
                      }}
                      options={[
                        { value: '', label: `Usar padrão (${QUICK_ERROR_REASON_LABEL[defaultReason]})` },
                        ...QUICK_ERROR_REASON_OPTIONS.map((opt) => ({ value: opt.value, label: opt.label })),
                      ]}
                      className="w-full rounded-xl bg-[var(--surface-1)] border border-[var(--border-hairline)] px-2.5 py-1.5 text-xs"
                    />
                  </div>
                  <div className="md:col-span-3">
                    <input
                      type="text"
                      value={r.action_plan}
                      onChange={(e) => {
                        const val = e.target.value;
                        setRows((prev) => prev.map((row, i) => (i === idx ? { ...row, action_plan: val } : row)));
                      }}
                      placeholder="Plano de melhoria..."
                      aria-label={`Plano de melhoria da ${label}`}
                      className="w-full rounded-xl bg-[var(--surface-1)] border border-[var(--border-hairline)] px-2.5 py-1.5 text-xs"
                    />
                  </div>
                </div>

                {(r.hasLinkedStatement || r.question_note.trim() || isNoteExpanded) && (
                  <div className="pt-1 border-t border-[var(--border-hairline)]/60">
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedNoteKeys((prev) => ({ ...prev, [r.key]: !prev[r.key] }))
                      }
                      className="text-[11px] font-medium text-[var(--accent)] hover:underline inline-flex items-center gap-1"
                    >
                      <FileText className="w-3 h-3" />
                      {isNoteExpanded
                        ? 'Ocultar enunciado puxado'
                        : r.hasLinkedStatement
                          ? 'Enunciado puxado da prova (ver / editar)'
                          : 'Editar anotação da questão'}
                    </button>
                    {!isNoteExpanded && r.question_note.trim() && (
                      <p className="text-[11px] text-[var(--text-tertiary)] line-clamp-1 mt-0.5">
                        {r.question_note.replace(/\s+/g, ' ')}
                      </p>
                    )}
                    {isNoteExpanded && (
                      <textarea
                        rows={4}
                        value={r.question_note}
                        onChange={(e) => {
                          const val = e.target.value;
                          setRows((prev) =>
                            prev.map((row, i) => (i === idx ? { ...row, question_note: val } : row))
                          );
                        }}
                        aria-label={`Enunciado da ${label}`}
                        className="mt-1.5 w-full rounded-xl bg-[var(--surface-1)] border border-[var(--border-hairline)] px-2.5 py-2 text-[11px] leading-relaxed"
                      />
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--border-hairline)]">
          <button
            type="button"
            onClick={() => {
              onClose();
              window.dispatchEvent(new CustomEvent('nexo:open-mentor-wizard'));
            }}
            className="text-[11px] text-[var(--text-secondary)] hover:text-[var(--accent)] transition-colors"
          >
            Prefere ser guiado? <span className="font-semibold text-[var(--accent)] underline">Corrigir com o Mentor</span>
          </button>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-full border border-[var(--border-hairline)] text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--surface-2)]"
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={submitting || rows.length === 0}
              onClick={handleSendDetailed}
              className="px-4 py-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold hover:opacity-90 disabled:opacity-50"
            >
              {submitting ? 'Catalogando...' : 'Enviar diagnóstico completo'}
            </button>
          </div>
        </div>
      </div>
    </SpringModal>
  );
}

function ExamLinkedErrorsCard({ examId }: { examId: number }) {
  const { dataVersion, navigate } = useAppStore();
  const [linkedErrors, setLinkedErrors] = useState<ErrorNote[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    setLoading(true);
    api
      .get<ErrorNote[]>('/errors')
      .then((all) => {
        if (!active) return;
        setLinkedErrors(all.filter((e) => e.exam_id === examId));
      })
      .catch(() => {
        if (!active) return;
        setLinkedErrors([]);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [examId, dataVersion]);

  const activeCount = linkedErrors.filter((e) => Number(e.resolved ?? 0) !== 1).length;
  const resolvedCount = linkedErrors.length - activeCount;

  return (
    <div className="rounded-[20px] liquid-glass p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <h4 className="text-sm font-semibold flex items-center gap-1.5">
            <AlertCircle className="w-4 h-4 text-[var(--accent)] shrink-0" />
            <span>Erros catalogados</span>
          </h4>
          {!loading && linkedErrors.length > 0 && (
            <p className="text-[11px] text-[var(--text-secondary)] font-mono-tabular mt-0.5">
              {activeCount} {activeCount === 1 ? 'ativo' : 'ativos'} · {resolvedCount}{' '}
              {resolvedCount === 1 ? 'superado' : 'superados'}
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={() => navigate('/erros')}
          className="px-3 py-1 rounded-full bg-[var(--surface-2)] hover:bg-[var(--surface-3)] text-[11px] font-semibold text-[var(--accent)] flex items-center gap-1 whitespace-nowrap shrink-0"
        >
          <span>Central de Erros</span>
          <ExternalLink className="w-3 h-3" />
        </button>
      </div>

      {loading ? (
        <p className="text-xs text-[var(--text-tertiary)]">Carregando diagnóstico...</p>
      ) : linkedErrors.length === 0 ? (
        <p className="text-xs text-[var(--text-tertiary)] leading-relaxed">
          Nenhum erro catalogado para esta prova. Marque os erros no gabarito e envie para acompanhar sua evolução.
        </p>
      ) : (
        <div className="space-y-1.5">
          {linkedErrors.slice(0, 5).map((err) => {
            const isResolved = Number(err.resolved ?? 0) === 1;
            const areaMeta = getExamBlockMeta(err.area);
            return (
              <div
                key={err.id}
                className="flex items-start justify-between gap-2 p-2.5 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] text-xs"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className={`font-medium truncate ${isResolved ? 'line-through text-[var(--text-tertiary)]' : 'text-[var(--text-primary)]'}`}>
                    {err.topic}
                  </div>
                  <div className="text-[11px] text-[var(--text-secondary)] truncate">
                    {areaMeta.short} · {QUICK_ERROR_REASON_LABEL[err.reason]}
                    {isResolved ? ' · Superado' : ''}
                  </div>
                </div>
                {isResolved && (
                  <CheckCircle2 className="w-3.5 h-3.5 text-[var(--semantic-success)] shrink-0 mt-0.5" />
                )}
              </div>
            );
          })}
          {linkedErrors.length > 5 && (
            <button
              type="button"
              onClick={() => navigate('/erros')}
              className="w-full py-1.5 text-[11px] font-medium text-[var(--accent)] hover:underline text-center"
            >
              Ver todos os {linkedErrors.length} erros na Central de Erros
            </button>
          )}
        </div>
      )}
    </div>
  );
}

// ---------------- INTERACTIVE GABARITO SHEET (OPTIONAL PER AREA, WITH FULLSCREEN & MARK MODES) ----------------
type GabaritoMarkMode = 'official' | 'correct' | 'wrong' | 'default';
type GabaritoFilterMode = 'all' | 'blank' | 'wrong' | 'correct' | 'annulled';

function GabaritoSheet({
  examId,
  officialAnswers,
  questionsMetaMap,
  block,
  startQuestion,
  area,
  board = 'ENEM',
  onChange,
  onSendWrongToErrors,
}: {
  examId?: number;
  officialAnswers?: Exam['official_answers'];
  questionsMetaMap?: Record<number, { id: number; difficulty: QuestionDifficulty; topic_title?: string | null }>;
  block: ExamBlock;
  startQuestion: number;
  area?: ExamArea;
  board?: ExamBoard;
  onChange: (nextAnswers: GabaritoMap) => void;
  onSendWrongToErrors?: (payload: GabaritoWrongBatchPayload) => Promise<void>;
}) {
  const endQuestion = startQuestion + block.questions - 1;
  const hasOfficialForBlock = useMemo(() => {
    if (!officialAnswers) return false;
    for (let q = startQuestion; q <= endQuestion; q++) {
      if (officialAnswers[String(q)]) return true;
    }
    return false;
  }, [officialAnswers, startQuestion, endQuestion]);

  const [open, setOpen] = useState(() => Boolean(block.answers && Object.keys(block.answers).length > 0));
  const [fullscreenOpen, setFullscreenOpen] = useState(false);
  const [markMode, setMarkMode] = useState<GabaritoMarkMode>(() => (hasOfficialForBlock ? 'official' : 'correct'));
  const userPickedMarkModeRef = React.useRef(false);
  const [filterMode, setFilterMode] = useState<GabaritoFilterMode>('all');
  const [modalOpen, setModalOpen] = useState(false);
  const clickTimersRef = React.useRef<Record<string, number>>({});
  const answers: GabaritoMap = block.answers ?? {};
  const areaMeta = getExamBlockMeta(area ?? block.area);

  useEffect(() => {
    if (hasOfficialForBlock && !userPickedMarkModeRef.current) {
      setMarkMode('official');
    }
  }, [hasOfficialForBlock]);

  const summary = useMemo(
    () => summarizeGabarito(answers, block.questions, startQuestion, block.annulled ?? 0),
    [answers, block.questions, startQuestion, block.annulled]
  );
  const wrongItems = useMemo(
    () => extractGabaritoWrongQuestions(answers, block.questions, startQuestion),
    [answers, block.questions, startQuestion]
  );

  useEffect(() => {
    return () => {
      for (const t of Object.values(clickTimersRef.current)) {
        window.clearTimeout(t);
      }
    };
  }, []);

  const clearPendingTimer = (qNum: number) => {
    const timerKey = `${qNum}`;
    if (clickTimersRef.current[timerKey]) {
      window.clearTimeout(clickTimersRef.current[timerKey]);
      delete clickTimersRef.current[timerKey];
    }
  };

  const handleSelectMarkMode = (next: GabaritoMarkMode) => {
    userPickedMarkModeRef.current = true;
    setMarkMode(next);
  };

  const handleBubbleClick = (qNum: number, choice: GabaritoChoice) => {
    const entry = answers[String(qNum)];
    if (markMode === 'official') {
      clearPendingTimer(qNum);
      const off = officialAnswers?.[String(qNum)];
      if (off?.is_annulled) {
        onChange(applyGabaritoAction(answers, qNum, null, 'annul'));
        return;
      }
      if (off?.official_answer) {
        if (entry?.choice === choice && entry?.status !== 'annulled') {
          onChange(applyGabaritoAction(answers, qNum, null, 'clear'));
        } else if (choice === off.official_answer) {
          onChange(applyGabaritoAction(answers, qNum, choice, 'double'));
        } else {
          onChange(applyGabaritoAction(answers, qNum, choice, 'single'));
        }
        return;
      }
      // Questão sem gabarito oficial ainda: 1 clique = erro
      onChange(applyGabaritoAction(answers, qNum, choice, 'single'));
      return;
    }
    if (markMode === 'correct') {
      clearPendingTimer(qNum);
      if (entry?.status === 'correct' && entry.choice === choice) {
        onChange(applyGabaritoAction(answers, qNum, null, 'clear'));
      } else {
        onChange(applyGabaritoAction(answers, qNum, choice, 'double'));
      }
      return;
    }
    if (markMode === 'wrong') {
      clearPendingTimer(qNum);
      onChange(applyGabaritoAction(answers, qNum, choice, 'single'));
      return;
    }
    const timerKey = `${qNum}`;
    clearPendingTimer(qNum);
    clickTimersRef.current[timerKey] = window.setTimeout(() => {
      delete clickTimersRef.current[timerKey];
      onChange(applyGabaritoAction(answers, qNum, choice, 'single'));
    }, 220);
  };

  const handleBubbleDoubleClick = (qNum: number, choice: GabaritoChoice) => {
    clearPendingTimer(qNum);
    const off = officialAnswers?.[String(qNum)];
    if (markMode === 'default' || (markMode === 'official' && !off?.official_answer)) {
      onChange(applyGabaritoAction(answers, qNum, choice, 'double'));
    }
  };

  const handleBubbleContextMenu = (e: React.MouseEvent, qNum: number, choice: GabaritoChoice) => {
    e.preventDefault();
    clearPendingTimer(qNum);
    if (markMode === 'wrong') {
      onChange(applyGabaritoAction(answers, qNum, choice, 'double'));
    } else {
      onChange(applyGabaritoAction(answers, qNum, choice, 'single'));
    }
  };

  const handleToggleAnnul = (qNum: number) => {
    clearPendingTimer(qNum);
    onChange(applyGabaritoAction(answers, qNum, null, 'annul'));
  };

  const handleApplyOfficialToBlock = () => {
    if (!officialAnswers) return;
    const next: GabaritoMap = { ...answers };
    for (let q = startQuestion; q <= endQuestion; q++) {
      const off = officialAnswers[String(q)];
      if (!off) continue;
      if (off.is_annulled) {
        next[String(q)] = { status: 'annulled' };
        continue;
      }
      const offLetter = off.official_answer as GabaritoChoice | null;
      if (!offLetter) continue;
      const existing = next[String(q)];
      if (existing?.choice) {
        next[String(q)] = {
          choice: existing.choice,
          status: existing.choice === offLetter ? 'correct' : 'wrong',
        };
      } else if (!existing || !existing.status) {
        next[String(q)] = {
          choice: offLetter,
          status: 'correct',
        };
      }
    }
    onChange(next);
  };

  const allQuestions = useMemo(
    () => Array.from({ length: block.questions }, (_, i) => startQuestion + i),
    [block.questions, startQuestion]
  );

  const visibleQuestions = useMemo(() => {
    if (!fullscreenOpen || filterMode === 'all') return allQuestions;
    return allQuestions.filter((qNum) => {
      const entry = answers[String(qNum)];
      if (filterMode === 'annulled') return entry?.status === 'annulled';
      if (filterMode === 'correct') return entry?.status === 'correct';
      if (filterMode === 'wrong') return entry?.status === 'wrong';
      return !entry || !entry.status;
    });
  }, [allQuestions, answers, filterMode, fullscreenOpen]);

  const renderMarkModeBar = () => (
    <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-full bg-[var(--surface-1)] border border-[var(--border-hairline)] text-[11px]">
      {hasOfficialForBlock && (
        <button
          type="button"
          onClick={() => handleSelectMarkMode('official')}
          title="Compara a sua marcação com o gabarito oficial importado"
          className={`px-2.5 py-1 rounded-full font-semibold transition-all flex items-center gap-1.5 whitespace-nowrap ${
            markMode === 'official'
              ? 'bg-[var(--accent)] text-[var(--accent-fg)] shadow-sm'
              : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
          }`}
        >
          Corrigir c/ Gabarito
        </button>
      )}
      <button
        type="button"
        onClick={() => handleSelectMarkMode('correct')}
        className={`px-2.5 py-1 rounded-full font-semibold transition-all flex items-center gap-1.5 whitespace-nowrap ${
          markMode === 'correct'
            ? 'bg-[#16A34A] text-white shadow-sm'
            : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
        }`}
      >
        <span className={`w-2 h-2 rounded-full ${markMode === 'correct' ? 'bg-white' : 'bg-[#16A34A]'}`} />
        1 clique = Acertei
      </button>
      <button
        type="button"
        onClick={() => handleSelectMarkMode('wrong')}
        className={`px-2.5 py-1 rounded-full font-semibold transition-all flex items-center gap-1.5 whitespace-nowrap ${
          markMode === 'wrong'
            ? 'bg-[#DC2626] text-white shadow-sm'
            : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
        }`}
      >
        <span className={`w-2 h-2 rounded-full ${markMode === 'wrong' ? 'bg-white' : 'bg-[#DC2626]'}`} />
        1 clique = Errei
      </button>
      <button
        type="button"
        onClick={() => handleSelectMarkMode('default')}
        title="1 clique = Errei · 2 cliques = Acertei"
        className={`px-2.5 py-1 rounded-full font-semibold transition-all whitespace-nowrap ${
          markMode === 'default'
            ? 'bg-[var(--accent)] text-[var(--accent-fg)] shadow-sm'
            : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
        }`}
      >
        1× Erro · 2× Acerto
      </button>
    </div>
  );

  const renderQuestionRow = (qNum: number, spacious: boolean) => {
    const entry = answers[String(qNum)];
    const off = officialAnswers?.[String(qNum)];
    const isAnnulled = entry?.status === 'annulled';
    const isCorrectRow = entry?.status === 'correct';
    const isWrongRow = entry?.status === 'wrong';

    const cardSurface = isAnnulled
      ? 'bg-[var(--semantic-warning)]/10 border-[var(--semantic-warning)]/40'
      : isCorrectRow
        ? 'bg-[#16A34A]/10 border-[#16A34A]/45'
        : isWrongRow
          ? 'bg-[#DC2626]/10 border-[#DC2626]/45'
          : 'bg-[var(--surface-1)] border-[var(--border-hairline)] hover:border-[var(--accent)]/45';

    const badgeSurface = isAnnulled
      ? 'bg-[var(--semantic-warning)]/18 text-[var(--semantic-warning)]'
      : isCorrectRow
        ? 'bg-[#16A34A]/18 text-[#16A34A]'
        : isWrongRow
          ? 'bg-[#DC2626]/18 text-[#DC2626]'
          : 'bg-[var(--surface-2)] text-[var(--text-secondary)]';

    return (
      <div
        key={qNum}
        className={`flex items-center justify-between transition-colors border ${
          spacious ? 'rounded-2xl px-3.5 py-2.5 gap-3' : 'rounded-xl px-2.5 py-1.5 gap-2'
        } ${cardSurface}`}
      >
        <div className="flex items-center gap-1.5 shrink-0">
          <span
            title={
              questionsMetaMap?.[qNum]
                ? `${getQuestionDifficultyMeta(questionsMetaMap[qNum].difficulty).label}${
                    questionsMetaMap[qNum].topic_title ? ` · ${questionsMetaMap[qNum].topic_title}` : ''
                  }`
                : undefined
            }
            className={`font-mono-tabular font-bold shrink-0 inline-flex items-center justify-center gap-1 rounded-xl ${
              spacious ? 'w-11 h-8 text-xs' : 'w-8 h-6 text-[11px]'
            } ${badgeSurface} ${isAnnulled ? 'line-through' : ''}`}
          >
            {questionsMetaMap?.[qNum] && (
              <span
                className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                  getQuestionDifficultyMeta(questionsMetaMap[qNum].difficulty).dotClass
                }`}
              />
            )}
            {String(qNum).padStart(2, '0')}
          </span>
          {off && (
            <span
              className="font-mono-tabular text-[10px] font-semibold text-[var(--text-tertiary)] shrink-0"
              title={off.is_annulled ? 'Questão anulada no gabarito oficial' : `Gabarito oficial: ${off.official_answer}`}
            >
              {off.is_annulled ? 'Anul.' : off.official_answer ? `Gab:${off.official_answer}` : ''}
            </span>
          )}
        </div>

        <div className={`flex items-center justify-center flex-1 min-w-0 ${spacious ? 'gap-1.5' : 'gap-1'}`}>
          {GABARITO_CHOICES.map((choice) => {
            const isSelected = !isAnnulled && entry?.choice === choice;
            const isCorrect = isSelected && entry?.status === 'correct';
            const isWrong = isSelected && entry?.status === 'wrong';
            const isOfficialHint = !isAnnulled && !isCorrect && off?.official_answer === choice;
            return (
              <button
                key={choice}
                type="button"
                disabled={isAnnulled}
                aria-label={`Questão ${qNum} alternativa ${choice}`}
                title={
                  markMode === 'official'
                    ? off?.official_answer
                      ? `Gabarito oficial: ${off.official_answer} · Clique na alternativa que você marcou`
                      : 'Sem gabarito oficial nesta questão · 1 clique = Errei · Clique direito = Acertei'
                    : markMode === 'default'
                      ? '1 clique = Errei · 2 cliques = Acertei'
                      : markMode === 'correct'
                        ? 'Clique = Acertei · Clique direito = Errei'
                        : 'Clique = Errei · Clique direito = Acertei'
                }
                onClick={() => handleBubbleClick(qNum, choice)}
                onDoubleClick={(e) => {
                  e.preventDefault();
                  handleBubbleDoubleClick(qNum, choice);
                }}
                onContextMenu={(e) => handleBubbleContextMenu(e, qNum, choice)}
                className={`${
                  spacious ? 'w-8 h-8 text-xs' : 'w-6 h-6 text-[11px]'
                } rounded-full font-bold transition-all flex items-center justify-center border shrink-0 ${
                  isAnnulled
                    ? 'opacity-25 bg-[var(--surface-2)] text-[var(--text-tertiary)] border-[var(--border-hairline)] cursor-not-allowed'
                    : isCorrect
                      ? 'bg-[#16A34A] text-white border-[#16A34A] ring-2 ring-[#16A34A]/35 scale-105 shadow-sm'
                      : isWrong
                        ? 'bg-[#DC2626] text-white border-[#DC2626] ring-2 ring-[#DC2626]/35 scale-105 shadow-sm'
                        : isOfficialHint
                          ? 'bg-[var(--surface-2)] text-[var(--text-primary)] border-[#16A34A]/55 hover:border-[var(--accent)]'
                          : 'bg-[var(--surface-2)] text-[var(--text-secondary)] border-[var(--border-hairline)] hover:border-[var(--accent)] hover:text-[var(--text-primary)]'
                }`}
              >
                {choice}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          aria-label={`Anular questão ${qNum}`}
          aria-pressed={isAnnulled}
          title={isAnnulled ? 'Reativar questão' : 'Marcar questão como anulada'}
          onClick={() => handleToggleAnnul(qNum)}
          className={`px-2 ${
            spacious ? 'h-8 text-[11px] rounded-xl' : 'h-6 text-[10px] rounded-md'
          } font-semibold border transition-colors shrink-0 whitespace-nowrap ${
            isAnnulled
              ? 'bg-[var(--semantic-warning)] text-white border-transparent'
              : 'bg-[var(--surface-2)] text-[var(--text-tertiary)] border-[var(--border-hairline)] hover:text-[var(--semantic-warning)]'
          }`}
        >
          Anul.
        </button>
      </div>
    );
  };

  return (
    <div className="pt-2 border-t border-[var(--border-hairline)] space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            aria-expanded={open}
            className="px-3 py-1.5 rounded-full bg-[var(--surface-2)] hover:bg-[var(--surface-3)] text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap"
          >
            <BookOpen className="w-3.5 h-3.5 text-[var(--accent)]" />
            <span>Gabarito (Q.{startQuestion}–{endQuestion})</span>
            {open ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
          <button
            type="button"
            onClick={() => setFullscreenOpen(true)}
            aria-label={`Expandir gabarito ${areaMeta.short} em tela cheia`}
            className="px-3 py-1.5 rounded-full bg-[var(--accent-soft)] border border-[var(--accent)]/35 text-[var(--accent)] hover:bg-[var(--accent)] hover:text-[var(--accent-fg)] text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap"
          >
            <Maximize2 className="w-3.5 h-3.5" />
            <span>Tela cheia</span>
          </button>
        </div>

        {(summary.marked > 0 || summary.annulled > 0) && (
          <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono-tabular">
            <span className="text-[var(--semantic-success)] font-semibold">
              {summary.correct}/{summary.validQuestions} ({summary.percent}%)
            </span>
            <span className="text-[var(--semantic-error)] font-semibold">
              {summary.wrong} {summary.wrong === 1 ? 'erro' : 'erros'}
            </span>
            {summary.annulled > 0 && (
              <span className="text-[var(--semantic-warning)] font-semibold">
                {summary.annulled} {summary.annulled === 1 ? 'anulada' : 'anuladas'}
              </span>
            )}
            <span className="text-[var(--text-tertiary)]">
              {summary.blank} {summary.blank === 1 ? 'branca' : 'brancas'}
            </span>
          </div>
        )}
      </div>

      {open && (
        <div className="rounded-2xl bg-[var(--surface-2)] border border-[var(--border-hairline)] p-3.5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            {renderMarkModeBar()}

            <div className="flex flex-wrap items-center gap-2">
              {hasOfficialForBlock && (
                <button
                  type="button"
                  onClick={handleApplyOfficialToBlock}
                  title="Reavalia marcações existentes pelo gabarito oficial e preenche as em branco com o gabarito."
                  className="px-2.5 py-1 rounded-full bg-[var(--surface-1)] border border-[#16A34A]/45 text-[11px] font-semibold text-[#16A34A] hover:bg-[#16A34A] hover:text-white transition-colors whitespace-nowrap shrink-0"
                >
                  Preencher c/ Gabarito
                </button>
              )}

              {wrongItems.length > 0 && onSendWrongToErrors && (
                <button
                  type="button"
                  onClick={() => setModalOpen(true)}
                  className="px-2.5 py-1 rounded-full bg-[var(--accent-soft)] border border-[var(--accent)]/40 text-[11px] font-semibold text-[var(--accent)] hover:bg-[var(--accent)] hover:text-[var(--accent-fg)] transition-colors flex items-center gap-1 whitespace-nowrap shrink-0"
                >
                  <AlertCircle className="w-3 h-3" />
                  {`Enviar ${wrongItems.length} erro(s) ao Caderno`}
                </button>
              )}

              {(summary.marked > 0 || summary.annulled > 0) && (
                <button
                  type="button"
                  onClick={() => onChange({})}
                  className="px-2.5 py-1 rounded-full bg-[var(--surface-1)] border border-[var(--border-hairline)] text-[11px] text-[var(--text-secondary)] hover:text-[var(--semantic-error)] flex items-center gap-1 whitespace-nowrap"
                >
                  <RotateCcw className="w-3 h-3" /> Limpar
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-2 max-h-80 overflow-y-auto pr-1">
            {allQuestions.map((qNum) => renderQuestionRow(qNum, false))}
          </div>
        </div>
      )}

      <SpringModal
        open={fullscreenOpen}
        onClose={() => setFullscreenOpen(false)}
        ariaLabel={`Gabarito em tela cheia · ${areaMeta.name}`}
        zIndexClass="z-[84]"
        panelClassName="w-[96vw] max-w-7xl h-[92vh] rounded-[28px] liquid-modal flex flex-col overflow-hidden"
      >
        <div className="shrink-0 p-5 sm:p-6 pb-4 border-b border-[var(--border-hairline)] space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <span className="w-3.5 h-3.5 rounded-full shrink-0" style={{ backgroundColor: areaMeta.color }} />
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-lg font-display font-bold truncate">{areaMeta.name}</h3>
                  <span className="text-xs font-mono-tabular font-semibold text-[var(--text-secondary)]">
                    · Q.{startQuestion}–{endQuestion} ({block.questions} questões)
                  </span>
                </div>
                <p className="text-xs text-[var(--text-secondary)]">
                  Escolha o modo abaixo e clique na alternativa marcada na prova. Clique direito alterna rapidamente entre Acerto e Erro.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <NoiseTriggerButton label="Ruídos" />
              <button
                type="button"
                onClick={() => setFullscreenOpen(false)}
                className="px-3.5 py-1.5 rounded-full bg-[var(--surface-2)] hover:bg-[var(--surface-3)] border border-[var(--border-hairline)] text-xs font-semibold flex items-center gap-1.5 shrink-0"
              >
                <Minimize2 className="w-3.5 h-3.5" /> Minimizar
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="rounded-2xl bg-[var(--surface-2)] border border-[var(--border-hairline)] px-3.5 py-2.5">
              <div className="text-[11px] text-[var(--text-tertiary)]">Acertos</div>
              <div className="text-lg font-mono-tabular font-bold text-[#16A34A]">
                {summary.correct}/{summary.validQuestions} <span className="text-xs font-semibold">({summary.percent}%)</span>
              </div>
            </div>
            <div className="rounded-2xl bg-[var(--surface-2)] border border-[var(--border-hairline)] px-3.5 py-2.5">
              <div className="text-[11px] text-[var(--text-tertiary)]">Erros</div>
              <div className="text-lg font-mono-tabular font-bold text-[#DC2626]">{summary.wrong}</div>
            </div>
            <div className="rounded-2xl bg-[var(--surface-2)] border border-[var(--border-hairline)] px-3.5 py-2.5">
              <div className="text-[11px] text-[var(--text-tertiary)]">Em branco</div>
              <div className="text-lg font-mono-tabular font-bold text-[var(--text-secondary)]">{summary.blank}</div>
            </div>
            <div className="rounded-2xl bg-[var(--surface-2)] border border-[var(--border-hairline)] px-3.5 py-2.5">
              <div className="text-[11px] text-[var(--text-tertiary)]">Anuladas</div>
              <div className="text-lg font-mono-tabular font-bold text-[var(--semantic-warning)]">{summary.annulled}</div>
            </div>
          </div>

          {/* Segmented Visual Progress Bar */}
          {block.questions > 0 && (
            <div className="space-y-1">
              <div className="h-2 w-full rounded-full bg-[var(--surface-2)] overflow-hidden flex">
                <div
                  className="h-full bg-[#16A34A] transition-all duration-300"
                  style={{ width: `${(summary.correct / block.questions) * 100}%` }}
                />
                <div
                  className="h-full bg-[#DC2626] transition-all duration-300"
                  style={{ width: `${(summary.wrong / block.questions) * 100}%` }}
                />
                <div
                  className="h-full bg-[var(--semantic-warning)] transition-all duration-300"
                  style={{ width: `${(summary.annulled / block.questions) * 100}%` }}
                />
              </div>
              <div className="flex items-center justify-between text-[11px] text-[var(--text-tertiary)] font-mono-tabular">
                <span>Preenchidas: {summary.marked + summary.annulled}/{block.questions}</span>
                <span>Verde = Acerto · Vermelho = Erro · Âmbar = Anulada</span>
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2.5">
            {renderMarkModeBar()}

            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              {(
                [
                  { id: 'all', label: `Todas (${block.questions})` },
                  { id: 'blank', label: `Em branco (${summary.blank})` },
                  { id: 'wrong', label: `Erros (${summary.wrong})` },
                  { id: 'correct', label: `Acertos (${summary.correct})` },
                  { id: 'annulled', label: `Anuladas (${summary.annulled})` },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setFilterMode(f.id)}
                  className={`px-2.5 py-1 rounded-full border font-medium transition-colors ${
                    filterMode === f.id
                      ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--accent)]'
                      : 'bg-[var(--surface-1)] border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-5 sm:p-6">
          {visibleQuestions.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center py-12 text-xs text-[var(--text-tertiary)] space-y-2">
              <p>Nenhuma questão corresponde a este filtro.</p>
              <button
                type="button"
                onClick={() => setFilterMode('all')}
                className="px-3 py-1.5 rounded-full bg-[var(--surface-2)] text-[var(--text-primary)] font-semibold"
              >
                Mostrar todas as questões
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
              {visibleQuestions.map((qNum) => renderQuestionRow(qNum, true))}
            </div>
          )}
        </div>

        <div className="shrink-0 px-5 sm:px-6 py-4 border-t border-[var(--border-hairline)] flex flex-wrap items-center justify-between gap-2.5 bg-[var(--surface-1)]/60">
          <div className="flex flex-wrap items-center gap-2">
            {hasOfficialForBlock && (
              <button
                type="button"
                onClick={handleApplyOfficialToBlock}
                title="Reavalia marcações existentes pelo gabarito oficial e preenche as em branco com o gabarito."
                className="px-3.5 py-2 rounded-full bg-[var(--surface-2)] border border-[#16A34A]/45 text-xs font-semibold text-[#16A34A] hover:bg-[#16A34A] hover:text-white transition-colors whitespace-nowrap"
              >
                Preencher c/ Gabarito
              </button>
            )}
            {wrongItems.length > 0 && onSendWrongToErrors && (
              <button
                type="button"
                onClick={() => setModalOpen(true)}
                className="px-3.5 py-2 rounded-full bg-[var(--accent-soft)] border border-[var(--accent)]/40 text-xs font-semibold text-[var(--accent)] hover:bg-[var(--accent)] hover:text-[var(--accent-fg)] transition-colors flex items-center gap-1.5"
              >
                <AlertCircle className="w-3.5 h-3.5" />
                {`Enviar ${wrongItems.length} erro(s) ao Caderno de Erros`}
              </button>
            )}
            {(summary.marked > 0 || summary.annulled > 0) && (
              <button
                type="button"
                onClick={() => onChange({})}
                className="px-3.5 py-2 rounded-full bg-[var(--surface-2)] border border-[var(--border-hairline)] text-xs text-[var(--text-secondary)] hover:text-[var(--semantic-error)] flex items-center gap-1.5"
              >
                <RotateCcw className="w-3.5 h-3.5" /> Limpar gabarito
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={() => setFullscreenOpen(false)}
            className="px-5 py-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold hover:opacity-90"
          >
            Concluir
          </button>
        </div>
      </SpringModal>

      {onSendWrongToErrors && (
        <QuickBatchErrorsModal
          open={modalOpen}
          onClose={() => setModalOpen(false)}
          examId={examId}
          area={area ?? block.area}
          board={board}
          wrongItems={wrongItems}
          onSubmit={onSendWrongToErrors}
        />
      )}
    </div>
  );
}

// ---------------- INTERACTIVE UNIRV V/F GABARITO SHEET (Q.X A–D × V/F + FULLSCREEN) ----------------
function UniRvVfGabaritoSheet({
  block,
  startQuestion,
  questionCount = 2,
  area,
  board = 'UNIRV',
  onChange,
  onSendWrongToErrors,
}: {
  block: ExamBlock;
  startQuestion: number;
  questionCount?: number;
  area?: ExamArea;
  board?: ExamBoard;
  onChange: (nextAnswers: GabaritoMap) => void;
  onSendWrongToErrors?: (payload: GabaritoWrongBatchPayload) => Promise<void>;
}) {
  const [open, setOpen] = useState(() => Boolean(block.answers && Object.keys(block.answers).length > 0));
  const [fullscreenOpen, setFullscreenOpen] = useState(false);
  const [markMode, setMarkMode] = useState<GabaritoMarkMode>('correct');
  const [modalOpen, setModalOpen] = useState(false);
  const clickTimersRef = React.useRef<Record<string, number>>({});
  const answers: GabaritoMap = block.answers ?? {};
  const safeQCount = Math.max(1, questionCount);
  const endQuestion = startQuestion + safeQCount - 1;
  const areaMeta = getExamBlockMeta(area ?? block.area);

  const summary = useMemo(
    () => summarizeUniRvVfGabarito(answers, startQuestion, safeQCount, block.annulled ?? 0),
    [answers, startQuestion, safeQCount, block.annulled]
  );

  const wrongItems = useMemo(() => {
    const list: Array<{ questionNumber: number; itemLabel: string; choice?: GabaritoChoice }> = [];
    for (let q = startQuestion; q <= endQuestion; q++) {
      for (const letter of UNIRV_VF_LETTERS) {
        const entry = answers[`${q}${letter}`];
        if (entry?.status === 'wrong') {
          list.push({
            questionNumber: q,
            itemLabel: `Q.${String(q).padStart(2, '0')}${letter.toLowerCase()}`,
            choice: entry.choice,
          });
        }
      }
    }
    return list;
  }, [answers, startQuestion, endQuestion]);

  useEffect(() => {
    return () => {
      for (const t of Object.values(clickTimersRef.current)) {
        window.clearTimeout(t);
      }
    };
  }, []);

  const clearPendingTimer = (qNum: number, letter: 'A' | 'B' | 'C' | 'D') => {
    const timerKey = `${qNum}${letter}`;
    if (clickTimersRef.current[timerKey]) {
      window.clearTimeout(clickTimersRef.current[timerKey]);
      delete clickTimersRef.current[timerKey];
    }
  };

  const handleVfClick = (qNum: number, letter: 'A' | 'B' | 'C' | 'D', choice: 'V' | 'F') => {
    const entry = answers[`${qNum}${letter}`];
    if (markMode === 'correct') {
      clearPendingTimer(qNum, letter);
      if (entry?.status === 'correct' && entry.choice === choice) {
        onChange(applyUniRvVfAction(answers, qNum, letter, null, 'clear'));
      } else {
        onChange(applyUniRvVfAction(answers, qNum, letter, choice, 'double'));
      }
      return;
    }
    if (markMode === 'wrong') {
      clearPendingTimer(qNum, letter);
      onChange(applyUniRvVfAction(answers, qNum, letter, choice, 'single'));
      return;
    }
    const timerKey = `${qNum}${letter}`;
    clearPendingTimer(qNum, letter);
    clickTimersRef.current[timerKey] = window.setTimeout(() => {
      delete clickTimersRef.current[timerKey];
      onChange(applyUniRvVfAction(answers, qNum, letter, choice, 'single'));
    }, 220);
  };

  const handleVfDoubleClick = (qNum: number, letter: 'A' | 'B' | 'C' | 'D', choice: 'V' | 'F') => {
    clearPendingTimer(qNum, letter);
    if (markMode === 'default') {
      onChange(applyUniRvVfAction(answers, qNum, letter, choice, 'double'));
    }
  };

  const handleVfContextMenu = (e: React.MouseEvent, qNum: number, letter: 'A' | 'B' | 'C' | 'D', choice: 'V' | 'F') => {
    e.preventDefault();
    clearPendingTimer(qNum, letter);
    if (markMode === 'wrong') {
      onChange(applyUniRvVfAction(answers, qNum, letter, choice, 'double'));
    } else {
      onChange(applyUniRvVfAction(answers, qNum, letter, choice, 'single'));
    }
  };

  const handleVfAnnul = (qNum: number, letter: 'A' | 'B' | 'C' | 'D') => {
    clearPendingTimer(qNum, letter);
    onChange(applyUniRvVfAction(answers, qNum, letter, null, 'annul'));
  };

  const renderMarkModeBar = () => (
    <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-full bg-[var(--surface-1)] border border-[var(--border-hairline)] text-[11px]">
      <button
        type="button"
        onClick={() => setMarkMode('correct')}
        className={`px-2.5 py-1 rounded-full font-semibold transition-all flex items-center gap-1.5 ${
          markMode === 'correct'
            ? 'bg-[#16A34A] text-white shadow-sm'
            : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
        }`}
      >
        <span className={`w-2 h-2 rounded-full ${markMode === 'correct' ? 'bg-white' : 'bg-[#16A34A]'}`} />
        1 clique = Acertei
      </button>
      <button
        type="button"
        onClick={() => setMarkMode('wrong')}
        className={`px-2.5 py-1 rounded-full font-semibold transition-all flex items-center gap-1.5 ${
          markMode === 'wrong'
            ? 'bg-[#DC2626] text-white shadow-sm'
            : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
        }`}
      >
        <span className={`w-2 h-2 rounded-full ${markMode === 'wrong' ? 'bg-white' : 'bg-[#DC2626]'}`} />
        1 clique = Errei
      </button>
      <button
        type="button"
        onClick={() => setMarkMode('default')}
        title="1 clique = Errei · 2 cliques = Acertei"
        className={`px-2.5 py-1 rounded-full font-semibold transition-all ${
          markMode === 'default'
            ? 'bg-[var(--accent)] text-[var(--accent-fg)] shadow-sm'
            : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
        }`}
      >
        1× Erro · 2× Acerto
      </button>
    </div>
  );

  const renderQuestionCards = (spacious: boolean) =>
    Array.from({ length: safeQCount }, (_, qi) => {
      const qNum = startQuestion + qi;
      return (
        <div
          key={qNum}
          className={`bg-[var(--surface-1)] border border-[var(--border-hairline)] space-y-2 ${
            spacious ? 'rounded-2xl p-4' : 'rounded-xl p-3'
          }`}
        >
          <div className={`${spacious ? 'text-sm' : 'text-xs'} font-mono-tabular font-bold text-[var(--text-primary)]`}>
            Questão {String(qNum).padStart(2, '0')}
          </div>
          <div className="space-y-1.5">
            {UNIRV_VF_LETTERS.map((letter) => {
              const entry = answers[`${qNum}${letter}`];
              const isAnnulled = entry?.status === 'annulled';
              const isCorrectRow = entry?.status === 'correct';
              const isWrongRow = entry?.status === 'wrong';
              return (
                <div
                  key={letter}
                  className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl border transition-colors ${
                    isAnnulled
                      ? 'bg-[var(--semantic-warning)]/10 border-[var(--semantic-warning)]/35'
                      : isCorrectRow
                        ? 'bg-[#16A34A]/10 border-[#16A34A]/35'
                        : isWrongRow
                          ? 'bg-[#DC2626]/10 border-[#DC2626]/35'
                          : 'bg-[var(--surface-2)]/70 border-[var(--border-hairline)]'
                  }`}
                >
                  <span
                    className={`text-xs font-mono-tabular font-bold w-6 ${
                      isAnnulled ? 'line-through text-[var(--semantic-warning)]' : 'text-[var(--text-secondary)]'
                    }`}
                  >
                    {letter.toLowerCase()})
                  </span>
                  <div className="flex items-center gap-1.5">
                    {(['V', 'F'] as const).map((choice) => {
                      const isSelected = !isAnnulled && entry?.choice === choice;
                      const isCorrect = isSelected && entry?.status === 'correct';
                      const isWrong = isSelected && entry?.status === 'wrong';
                      return (
                        <button
                          key={choice}
                          type="button"
                          disabled={isAnnulled}
                          aria-label={`Questão ${qNum} item ${letter} ${choice}`}
                          onClick={() => handleVfClick(qNum, letter, choice)}
                          onDoubleClick={(e) => {
                            e.preventDefault();
                            handleVfDoubleClick(qNum, letter, choice);
                          }}
                          onContextMenu={(e) => handleVfContextMenu(e, qNum, letter, choice)}
                          className={`${
                            spacious ? 'w-9 h-7 text-xs' : 'w-7 h-6 text-[11px]'
                          } rounded-full font-bold transition-all flex items-center justify-center border shrink-0 ${
                            isAnnulled
                              ? 'opacity-25 bg-[var(--surface-2)] text-[var(--text-tertiary)] border-[var(--border-hairline)] cursor-not-allowed'
                              : isCorrect
                                ? 'bg-[#16A34A] text-white border-[#16A34A] ring-2 ring-[#16A34A]/35 scale-105'
                                : isWrong
                                  ? 'bg-[#DC2626] text-white border-[#DC2626] ring-2 ring-[#DC2626]/35 scale-105'
                                  : 'bg-[var(--surface-1)] text-[var(--text-secondary)] border-[var(--border-hairline)] hover:border-[var(--accent)] hover:text-[var(--text-primary)]'
                          }`}
                        >
                          {choice}
                        </button>
                      );
                    })}
                    <button
                      type="button"
                      aria-label={`Anular item ${letter} da questão ${qNum}`}
                      aria-pressed={isAnnulled}
                      onClick={() => handleVfAnnul(qNum, letter)}
                      className={`px-2 ${
                        spacious ? 'h-7 text-[11px] rounded-lg' : 'h-6 text-[10px] rounded-md'
                      } font-semibold border transition-colors shrink-0 whitespace-nowrap ${
                        isAnnulled
                          ? 'bg-[var(--semantic-warning)] text-white border-transparent'
                          : 'bg-[var(--surface-1)] text-[var(--text-tertiary)] border-[var(--border-hairline)] hover:text-[var(--semantic-warning)]'
                      }`}
                    >
                      Anul.
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      );
    });

  return (
    <div className="pt-2 border-t border-[var(--border-hairline)] space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            aria-expanded={open}
            className="px-3 py-1.5 rounded-full bg-[var(--surface-2)] hover:bg-[var(--surface-3)] text-xs font-semibold flex items-center gap-1.5 transition-colors"
          >
            <BookOpen className="w-3.5 h-3.5 text-[var(--accent)]" />
            <span>
              Gabarito V/F (Q.{String(startQuestion).padStart(2, '0')}–{String(endQuestion).padStart(2, '0')} · {safeQCount * 4} itens)
            </span>
            {open ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
          <button
            type="button"
            onClick={() => setFullscreenOpen(true)}
            aria-label={`Expandir gabarito V/F ${areaMeta.short} em tela cheia`}
            className="px-3 py-1.5 rounded-full bg-[var(--accent-soft)] border border-[var(--accent)]/35 text-[var(--accent)] hover:bg-[var(--accent)] hover:text-[var(--accent-fg)] text-xs font-semibold flex items-center gap-1.5 transition-colors"
          >
            <Maximize2 className="w-3.5 h-3.5" />
            <span>Tela cheia</span>
          </button>
        </div>

        {(summary.marked > 0 || summary.annulled > 0) && (
          <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono-tabular">
            <span className="text-[var(--semantic-success)] font-semibold">
              {summary.correct}/{summary.validQuestions} ({summary.percent}%)
            </span>
            <span className="text-[var(--semantic-error)] font-semibold">
              {summary.wrong} {summary.wrong === 1 ? 'erro' : 'erros'}
            </span>
            {summary.annulled > 0 && (
              <span className="text-[var(--semantic-warning)] font-semibold">
                {summary.annulled} {summary.annulled === 1 ? 'anulado' : 'anulados'}
              </span>
            )}
            <span className="text-[var(--text-tertiary)]">
              {summary.blank} {summary.blank === 1 ? 'branco' : 'brancos'}
            </span>
          </div>
        )}
      </div>

      {open && (
        <div className="rounded-2xl bg-[var(--surface-2)] border border-[var(--border-hairline)] p-3.5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            {renderMarkModeBar()}

            <div className="flex flex-wrap items-center gap-2">
              {wrongItems.length > 0 && onSendWrongToErrors && (
                <button
                  type="button"
                  onClick={() => setModalOpen(true)}
                  className="px-2.5 py-1 rounded-full bg-[var(--accent-soft)] border border-[var(--accent)]/40 text-[11px] font-semibold text-[var(--accent)] hover:bg-[var(--accent)] hover:text-[var(--accent-fg)] transition-colors flex items-center gap-1 whitespace-nowrap shrink-0"
                >
                  <AlertCircle className="w-3 h-3" />
                  {`Enviar ${wrongItems.length} erro(s) ao Caderno`}
                </button>
              )}

              {(summary.marked > 0 || summary.annulled > 0) && (
                <button
                  type="button"
                  onClick={() => onChange({})}
                  className="px-2.5 py-1 rounded-full bg-[var(--surface-1)] border border-[var(--border-hairline)] text-[11px] text-[var(--text-secondary)] hover:text-[var(--semantic-error)] flex items-center gap-1"
                >
                  <RotateCcw className="w-3 h-3" /> Limpar
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">{renderQuestionCards(false)}</div>
        </div>
      )}

      <SpringModal
        open={fullscreenOpen}
        onClose={() => setFullscreenOpen(false)}
        ariaLabel={`Gabarito V/F em tela cheia · ${areaMeta.name}`}
        zIndexClass="z-[84]"
        panelClassName="w-[96vw] max-w-7xl h-[92vh] rounded-[28px] liquid-modal flex flex-col overflow-hidden"
      >
        <div className="shrink-0 p-5 sm:p-6 pb-4 border-b border-[var(--border-hairline)] space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <span className="w-3.5 h-3.5 rounded-full shrink-0" style={{ backgroundColor: areaMeta.color }} />
              <div className="min-w-0">
                <h3 className="text-lg font-display font-bold truncate">
                  {areaMeta.name} · V/F (Q.{String(startQuestion).padStart(2, '0')}–{String(endQuestion).padStart(2, '0')})
                </h3>
                <p className="text-xs text-[var(--text-secondary)]">
                  Clique em V ou F para cada item · Clique direito alterna Acerto/Erro.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <NoiseTriggerButton label="Ruídos" />
              <button
                type="button"
                onClick={() => setFullscreenOpen(false)}
                className="px-3.5 py-1.5 rounded-full bg-[var(--surface-2)] hover:bg-[var(--surface-3)] border border-[var(--border-hairline)] text-xs font-semibold flex items-center gap-1.5 shrink-0"
              >
                <Minimize2 className="w-3.5 h-3.5" /> Minimizar
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="rounded-2xl bg-[var(--surface-2)] border border-[var(--border-hairline)] px-3.5 py-2.5">
              <div className="text-[11px] text-[var(--text-tertiary)]">Itens certos</div>
              <div className="text-lg font-mono-tabular font-bold text-[#16A34A]">
                {summary.correct}/{summary.validQuestions} <span className="text-xs font-semibold">({summary.percent}%)</span>
              </div>
            </div>
            <div className="rounded-2xl bg-[var(--surface-2)] border border-[var(--border-hairline)] px-3.5 py-2.5">
              <div className="text-[11px] text-[var(--text-tertiary)]">Itens errados</div>
              <div className="text-lg font-mono-tabular font-bold text-[#DC2626]">{summary.wrong}</div>
            </div>
            <div className="rounded-2xl bg-[var(--surface-2)] border border-[var(--border-hairline)] px-3.5 py-2.5">
              <div className="text-[11px] text-[var(--text-tertiary)]">Em branco</div>
              <div className="text-lg font-mono-tabular font-bold text-[var(--text-secondary)]">{summary.blank}</div>
            </div>
            <div className="rounded-2xl bg-[var(--surface-2)] border border-[var(--border-hairline)] px-3.5 py-2.5">
              <div className="text-[11px] text-[var(--text-tertiary)]">Anulados</div>
              <div className="text-lg font-mono-tabular font-bold text-[var(--semantic-warning)]">{summary.annulled}</div>
            </div>
          </div>

          {renderMarkModeBar()}
        </div>

        <div className="flex-1 overflow-y-auto p-5 sm:p-6">
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">{renderQuestionCards(true)}</div>
        </div>

        <div className="shrink-0 px-5 sm:px-6 py-4 border-t border-[var(--border-hairline)] flex flex-wrap items-center justify-between gap-2.5 bg-[var(--surface-1)]/60">
          <div className="flex flex-wrap items-center gap-2">
            {wrongItems.length > 0 && onSendWrongToErrors && (
              <button
                type="button"
                onClick={() => setModalOpen(true)}
                className="px-3.5 py-2 rounded-full bg-[var(--accent-soft)] border border-[var(--accent)]/40 text-xs font-semibold text-[var(--accent)] hover:bg-[var(--accent)] hover:text-[var(--accent-fg)] transition-colors flex items-center gap-1.5"
              >
                <AlertCircle className="w-3.5 h-3.5" />
                {`Enviar ${wrongItems.length} erro(s) ao Caderno de Erros`}
              </button>
            )}
            {(summary.marked > 0 || summary.annulled > 0) && (
              <button
                type="button"
                onClick={() => onChange({})}
                className="px-3.5 py-2 rounded-full bg-[var(--surface-2)] border border-[var(--border-hairline)] text-xs text-[var(--text-secondary)] hover:text-[var(--semantic-error)] flex items-center gap-1.5"
              >
                <RotateCcw className="w-3.5 h-3.5" /> Limpar gabarito
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={() => setFullscreenOpen(false)}
            className="px-5 py-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold hover:opacity-90"
          >
            Concluir
          </button>
        </div>
      </SpringModal>

      {onSendWrongToErrors && (
        <QuickBatchErrorsModal
          open={modalOpen}
          onClose={() => setModalOpen(false)}
          area={area ?? block.area}
          board={board}
          wrongItems={wrongItems}
          onSubmit={onSendWrongToErrors}
        />
      )}
    </div>
  );
}

// ---------------- SUB-VIEW: CUSTOM EXAM DETAIL ----------------
function CustomExamDetailView({
  exam,
  onBack,
  onSaveBlocks,
  onDiscursiveSaved,
  onUpdateExamMeta,
  onStartChrono,
  onOpenEssay,
  onUploadFile,
  onDeleteExamFile,
  onUploadEssayFiles,
  onDeleteEssayFile,
  onPreviewEssayFile,
  onNavigateEssay,
  onSendErrors,
  onSendWrongBatch,
  onDelete,
  examEssayModal,
}: {
  exam: Exam;
  onBack: () => void;
  onSaveBlocks: (exam: Exam, blocks: Exam['blocks']) => Promise<void>;
  onDiscursiveSaved: (updated: Exam) => void;
  onUpdateExamMeta: (
    examId: number,
    patch: {
      delivery_mode?: ExamDeliveryMode;
      booklet_color?: string | null;
      foreign_language?: string | null;
      unirv_model?: UniRvModel;
      predicted_percent?: number | null;
      predicted_score?: number | null;
      perceived_fatigue?: number | null;
      calibration_note?: string | null;
    }
  ) => Promise<void>;
  onStartChrono: () => void;
  onOpenEssay: () => void;
  onUploadFile: (files: FileList | null, kind: ExamFile['kind']) => Promise<void>;
  onDeleteExamFile: (fileId: number) => Promise<void>;
  onUploadEssayFiles: (essayId: number, files: FileList | null) => Promise<void>;
  onDeleteEssayFile: (essayId: number, fileId: number) => Promise<void>;
  onPreviewEssayFile: (file: EssayFile) => void;
  onNavigateEssay: (essayId?: number) => void;
  onSendErrors: (area: ExamArea, topic: string) => Promise<void>;
  onSendWrongBatch: (area: ExamArea, payload: GabaritoWrongBatchPayload) => Promise<void>;
  onDelete: () => Promise<void>;
  examEssayModal: React.ReactNode;
}) {
  const { pushToast } = useAppStore();
  const [blocks, setBlocks] = useState(exam.blocks ?? []);
  const [uploadKind, setUploadKind] = useState<ExamFile['kind']>('prova');
  const [ceScoreInput, setCeScoreInput] = useState(() =>
    exam.blocks?.[0]?.tri_score !== null && exam.blocks?.[0]?.tri_score !== undefined
      ? String(exam.blocks[0].tri_score)
      : ''
  );
  useEffect(() => {
    setBlocks(exam.blocks ?? []);
    setCeScoreInput(
      exam.blocks?.[0]?.tri_score !== null && exam.blocks?.[0]?.tri_score !== undefined
        ? String(exam.blocks[0].tri_score)
        : ''
    );
  }, [exam]);

  const examBoard: ExamBoard = exam.exam_board ?? 'ENEM';
  const [autoTranscribeSim, setAutoTranscribeSim] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.localStorage.getItem('eh_qb_autotranscribe_simulados') === '1' : false
  );
  const handleToggleAutoTranscribeSim = (next: boolean) => {
    setAutoTranscribeSim(next);
    try {
      window.localStorage.setItem('eh_qb_autotranscribe_simulados', next ? '1' : '0');
    } catch {
      // ignore storage failures
    }
  };
  const [simBankQuestions, setSimBankQuestions] = useState<ExamQuestion[]>([]);
  const simQuestionsMetaMap = useMemo(() => {
    const map: Record<number, { id: number; difficulty: QuestionDifficulty; topic_title?: string | null }> = {};
    for (const q of simBankQuestions) {
      if (q.question_number && !map[q.question_number]) {
        map[q.question_number] = {
          id: q.id,
          difficulty: q.difficulty,
          topic_title: q.topic_title ?? null,
        };
      }
    }
    return map;
  }, [simBankQuestions]);
  const isQuestionBankSupported = examBoard !== 'UNIRV' && examBoard !== 'UFG' && examBoard !== 'FUVEST';
  const isFuvestDiscursive =
    examBoard === 'FUVEST' && (exam.fuvest_phase === 'fase2_dia1' || exam.fuvest_phase === 'fase2_dia2');
  const isFuvestCe = examBoard === 'FUVEST' && exam.fuvest_phase === 'competencias_especificas';
  const showConnectedEssay =
    blocks.some((b) => b.area === 'LC' || b.area === 'UFG_L' || b.area === 'FUVEST_D1_POR' || b.area === 'FUVEST_D1_LING') ||
    examBoard === 'UNIRV' ||
    (examBoard === 'FUVEST' && exam.fuvest_phase === 'fase2_dia1') ||
    Boolean(exam.essay);
  const totalValidAll = blocks.reduce((acc, b) => acc + computeEffectiveQuestions(b.questions, b.annulled ?? 0), 0);
  const totalCorrectAll = blocks.reduce((acc, b) => acc + b.correct, 0);
  const totalAnnulledAll = blocks.reduce((acc, b) => acc + (b.annulled ?? 0), 0);
  const paceMinPerQ =
    exam.duration_sec > 0 && totalValidAll > 0 ? (exam.duration_sec / 60 / totalValidAll).toFixed(2) : null;
  const paceMetaLabel =
    examBoard === 'UNIRV'
      ? '(meta UniRV: 5,40)'
      : examBoard === 'UFG'
        ? '(meta UFG: 2,50)'
        : examBoard === 'FUVEST'
          ? exam.fuvest_phase === 'fase1'
            ? '(meta FUVEST 1ªF: 3,75)'
            : '(meta FUVEST 2ªF)'
          : '(meta ENEM: 3,00)';

  const fuvestF1Pct =
    examBoard === 'FUVEST' && !isFuvestDiscursive && !isFuvestCe && totalValidAll > 0
      ? Math.round((totalCorrectAll / totalValidAll) * 100)
      : null;

  const radarData = blocks.map((b) => {
    const validQ = computeEffectiveQuestions(b.questions, b.annulled ?? 0);
    return {
      area: getExamBlockMeta(b.area).short,
      pct: validQ > 0 ? Math.round((b.correct / validQ) * 100) : 0,
    };
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <TactileBackButton
            onClick={onBack}
            ariaLabel="Voltar para simulados"
            variant="arrow"
            className="p-2 rounded-full hover:bg-[var(--surface-2)]"
          />
          <div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-secondary)]">
              <BoardBadge board={examBoard} />
              <span>{exam.session_name} · {formatDateBR(exam.date)}</span>
              {examBoard === 'FUVEST' && exam.fuvest_phase && (
                <span>· {exam.fuvest_phase.replace('_', ' ')}</span>
              )}
              {examBoard === 'FUVEST' && exam.fuvest_booklet && (
                <span>· Caderno {exam.fuvest_booklet}</span>
              )}
              {examBoard === 'UFG' && exam.shift_kind && (
                <span className="uppercase">· {exam.shift_kind}</span>
              )}
              {exam.booklet_color && (
                <span>· {exam.booklet_color}</span>
              )}
              {(examBoard === 'UNIRV' || examBoard === 'UFG') && exam.foreign_language && (
                <span>· LE: {exam.foreign_language}</span>
              )}
              <span className="inline-flex items-center gap-1 text-[11px] font-medium">
                {exam.delivery_mode === 'digital' ? <Monitor className="w-3 h-3" /> : <Printer className="w-3 h-3" />}
                {exam.delivery_mode === 'digital' ? 'Digital' : 'Impresso'}
              </span>
              {totalAnnulledAll > 0 && (
                <span className="text-[11px] font-semibold text-[var(--semantic-warning)] font-mono-tabular">
                  · {totalValidAll} questões válidas (-{totalAnnulledAll} anul.)
                </span>
              )}
              {paceMinPerQ && (
                <span className="inline-flex items-center gap-1 text-[11px] font-mono-tabular text-[var(--accent)]">
                  · <Gauge className="w-3 h-3" /> {paceMinPerQ} min/questão {paceMetaLabel}
                </span>
              )}
            </div>
            <h2 className="text-xl font-display font-bold mt-0.5">{exam.name}</h2>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex p-0.5 rounded-full bg-[var(--surface-1)] border border-[var(--border-hairline)] text-xs">
            <button
              type="button"
              onClick={() => onUpdateExamMeta(exam.id, { delivery_mode: 'printed' })}
              className={`px-3 py-1 rounded-full flex items-center gap-1 font-medium ${
                exam.delivery_mode !== 'digital' ? 'bg-[var(--accent)] text-[var(--accent-fg)]' : 'text-[var(--text-secondary)]'
              }`}
            >
              <Printer className="w-3 h-3" /> Impresso
            </button>
            <button
              type="button"
              onClick={() => onUpdateExamMeta(exam.id, { delivery_mode: 'digital' })}
              className={`px-3 py-1 rounded-full flex items-center gap-1 font-medium ${
                exam.delivery_mode === 'digital' ? 'bg-[var(--accent)] text-[var(--accent-fg)]' : 'text-[var(--text-secondary)]'
              }`}
            >
              <Monitor className="w-3 h-3" /> Digital
            </button>
          </div>
          <button type="button" onClick={onStartChrono} className="px-4 py-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap">
            <Play className="w-3.5 h-3.5" /> Iniciar cronômetro
          </button>
          <button type="button" aria-label="Excluir simulado" onClick={onDelete} className="p-2 rounded-full border border-[var(--border-hairline)] text-[var(--text-tertiary)] hover:text-[var(--semantic-error)]">
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Board Metadata Bar (UFG / UniRV) */}
      {(examBoard === 'UFG' || examBoard === 'UNIRV') && (
        <div className="rounded-[20px] liquid-glass px-5 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
          {examBoard === 'UFG' && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[var(--text-secondary)] font-semibold">Caderno:</span>
              <div className="inline-flex p-0.5 rounded-full bg-[var(--surface-2)] border border-[var(--border-hairline)]">
                {UFG_BOOKLET_TYPES.map((bt) => (
                  <button
                    key={bt}
                    type="button"
                    onClick={() => onUpdateExamMeta(exam.id, { booklet_color: bt })}
                    className={`px-3 py-1 rounded-full font-medium transition-colors ${
                      (exam.booklet_color || 'Tipo A') === bt
                        ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                        : 'text-[var(--text-secondary)]'
                    }`}
                  >
                    {bt}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[var(--text-secondary)] font-semibold">Língua Estrangeira:</span>
            <div className="inline-flex p-0.5 rounded-full bg-[var(--surface-2)] border border-[var(--border-hairline)]">
              {FOREIGN_LANGUAGES.map((lang) => (
                <button
                  key={lang}
                  type="button"
                  onClick={() => onUpdateExamMeta(exam.id, { foreign_language: lang })}
                  className={`px-3 py-1 rounded-full font-medium transition-colors ${
                    (exam.foreign_language || 'Inglês') === lang
                      ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                      : 'text-[var(--text-secondary)]'
                  }`}
                >
                  {lang}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Summary Bar */}
      <div className="rounded-[20px] liquid-glass px-5 py-3.5 flex flex-wrap items-center justify-between gap-4 text-xs">
        <div className="flex flex-wrap items-center gap-5">
          {!isFuvestDiscursive && !isFuvestCe && (
            <div>
              <span className="text-[var(--text-secondary)]">Aproveitamento líquido: </span>
              <strong className="font-mono-tabular text-sm">
                {totalCorrectAll}/{totalValidAll} ({totalValidAll > 0 ? Math.round((totalCorrectAll / totalValidAll) * 100) : 0}%)
              </strong>
            </div>
          )}
          {fuvestF1Pct !== null && exam.status === 'done' && fuvestF1Pct < 30 && (
            <span className="text-[var(--semantic-error)] font-semibold flex items-center gap-1">
              <AlertTriangle className="w-3.5 h-3.5" /> Abaixo de 30% na 1ª fase — não convoca para a 2ª fase.
            </span>
          )}
          {totalAnnulledAll > 0 && (
            <div className="text-[var(--semantic-warning)] font-medium font-mono-tabular">
              {totalAnnulledAll} {totalAnnulledAll === 1 ? 'questão anulada' : 'questões anuladas'} descontada(s)
            </div>
          )}
        </div>
        {exam.duration_sec > 0 && (
          <div className="font-mono-tabular text-[var(--text-secondary)] flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5 text-[var(--accent)]" /> {formatHMS(exam.duration_sec)}
            {exam.essay_duration_sec && exam.essay_duration_sec > 0 && (
              <span className="text-[var(--text-tertiary)]">· Redação {formatHMS(exam.essay_duration_sec)}</span>
            )}
          </div>
        )}
      </div>

      {/* Blocks */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-7 space-y-3">
          {isFuvestDiscursive ? (
            <FuvestDiscursiveEditor
              exam={exam}
              onSaved={onDiscursiveSaved}
              onToast={(msg, tone) => pushToast({ message: msg, tone: tone ?? 'info' })}
            />
          ) : isFuvestCe ? (
            <div className="rounded-[20px] liquid-glass p-5 space-y-4">
              <div>
                <h3 className="text-sm font-bold">Competências Específicas (Artes / Música)</h3>
                <p className="text-xs text-[var(--text-secondary)]">Nota única de 0 a 100 · Mínimo de 50 pontos (eliminatória e classificatória).</p>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <input
                  type="number"
                  min={0}
                  max={100}
                  step="0.5"
                  value={ceScoreInput}
                  onChange={(e) => setCeScoreInput(e.target.value)}
                  placeholder="0 a 100"
                  className="w-36 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] px-3 py-2 font-mono-tabular text-sm"
                />
                <button
                  type="button"
                  onClick={() => {
                    const num = ceScoreInput.trim() === '' ? null : Math.max(0, Math.min(100, Number(ceScoreInput)));
                    const updatedBlocks = (blocks.length > 0 ? blocks : [{ id: 0, exam_id: exam.id, area: 'FUVEST_D2_ART' as ExamArea, questions: 0, correct: 0, blank: 0, annulled: 0, tri_score: null, time_sec: 0 }]).map((b, i) =>
                      i === 0 ? { ...b, tri_score: num } : b
                    );
                    onSaveBlocks(exam, updatedBlocks);
                  }}
                  className="px-4 py-2 rounded-full bg-[#F59E0B] text-slate-950 text-xs font-semibold"
                >
                  Salvar nota CE
                </button>
              </div>
              {ceScoreInput !== '' && Number(ceScoreInput) < 50 && (
                <div className="rounded-xl border border-[var(--semantic-error)]/40 bg-[var(--semantic-error)]/10 p-3 text-xs text-[var(--semantic-error)] flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>Nota abaixo de 50 pontos elimina o candidato na carreira com Competências Específicas.</span>
                </div>
              )}
            </div>
          ) : (
            <>
              {blocks.map((b, idx) => {
                const annulled = b.annulled ?? 0;
                const validQ = computeEffectiveQuestions(b.questions, annulled);
                const pct = validQ > 0 ? Math.round((b.correct / validQ) * 100) : 0;
                const errors = Math.max(0, validQ - b.correct - b.blank);
                const isUniRvVf = examBoard === 'UNIRV' && exam.unirv_model === 'true_false';
                const vfMeta = isUniRvVf ? UNIRV_VF_DISCIPLINES.find((d) => d.code === b.area) : undefined;
                const vfStartQ = b.start_question ?? vfMeta?.vfStartQuestion ?? (idx * 2 + 1);
                const vfQCount = Math.max(1, Math.round(b.questions / 4));
                const startQ = isUniRvVf ? vfStartQ : getExamBlockQuestionStart(blocks, idx, exam.enem_year, exam.enem_day);
                const areaMeta = getExamBlockMeta(b.area);
                return (
                  <div key={b.id} className="rounded-[20px] liquid-glass p-4 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-bold flex items-center gap-2">
                        <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: areaMeta.color }} />
                        {areaMeta.name}
                        {isUniRvVf && (
                          <span className="text-[11px] font-mono-tabular font-normal text-[var(--text-tertiary)]">
                            Q.{String(vfStartQ).padStart(2, '0')}–{String(vfStartQ + vfQCount - 1).padStart(2, '0')} ({b.questions} itens)
                          </span>
                        )}
                      </span>
                      <span className="font-mono-tabular text-sm font-bold">
                        {b.correct}/{validQ} ({pct}%)
                        {annulled > 0 && <span className="text-[11px] font-normal text-[var(--semantic-warning)] ml-1">(-{annulled} anul.)</span>}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                      <div>
                        <label className="block text-[var(--text-secondary)] mb-1">Acertos (0–{validQ})</label>
                        <input
                          type="number"
                          min={0}
                          max={validQ}
                          value={b.correct}
                          onChange={(e) => {
                            const val = Math.min(validQ, Math.max(0, Number(e.target.value)));
                            setBlocks((prev) =>
                              prev.map((x, i) =>
                                i === idx ? { ...x, correct: val, blank: Math.min(x.blank, Math.max(0, validQ - val)) } : x
                              )
                            );
                          }}
                          className="w-full rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] px-3 py-1.5 font-mono-tabular"
                        />
                      </div>
                      <div>
                        <label className="block text-[var(--text-secondary)] mb-1">Em branco</label>
                        <input
                          type="number"
                          min={0}
                          max={Math.max(0, validQ - b.correct)}
                          value={b.blank}
                          onChange={(e) => {
                            const val = Math.min(Math.max(0, validQ - b.correct), Math.max(0, Number(e.target.value)));
                            setBlocks((prev) => prev.map((x, i) => (i === idx ? { ...x, blank: val } : x)));
                          }}
                          className="w-full rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] px-3 py-1.5 font-mono-tabular"
                        />
                      </div>
                      <div>
                        <label className="block text-[var(--text-secondary)] mb-1">Anuladas (0–{b.questions})</label>
                        <input
                          type="number"
                          min={0}
                          max={b.questions}
                          value={annulled}
                          onChange={(e) => {
                            const nextAnul = Math.min(b.questions, Math.max(0, Number(e.target.value)));
                            const nextValid = computeEffectiveQuestions(b.questions, nextAnul);
                            setBlocks((prev) =>
                              prev.map((x, i) =>
                                i === idx
                                  ? {
                                      ...x,
                                      annulled: nextAnul,
                                      correct: Math.min(x.correct, nextValid),
                                      blank: Math.min(x.blank, Math.max(0, nextValid - Math.min(x.correct, nextValid))),
                                    }
                                  : x
                              )
                            );
                          }}
                          className="w-full rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] px-3 py-1.5 font-mono-tabular"
                        />
                      </div>
                      <div className="flex flex-col justify-end">
                        <div className="text-[var(--text-tertiary)] mb-1">Erros: {errors}</div>
                        <button
                          type="button"
                          onClick={() => onSendErrors(b.area, `Revisar ${errors} erros de ${areaMeta.short}`)}
                          className="px-2.5 py-1.5 rounded-xl bg-[var(--surface-2)] hover:bg-[var(--surface-3)] text-[11px] flex items-center justify-center gap-1"
                        >
                          <AlertCircle className="w-3 h-3" /> Caderno de Erros
                        </button>
                      </div>
                    </div>

                    {isUniRvVf ? (
                      <UniRvVfGabaritoSheet
                        block={b}
                        startQuestion={vfStartQ}
                        questionCount={vfQCount}
                        area={b.area}
                        board={examBoard}
                        onSendWrongToErrors={(payload) => onSendWrongBatch(b.area, payload)}
                        onChange={(nextAnswers) => {
                          const sum = summarizeUniRvVfGabarito(nextAnswers, vfStartQ, vfQCount);
                          setBlocks((prev) =>
                            prev.map((x, i) =>
                              i === idx
                                ? {
                                    ...x,
                                    answers: nextAnswers,
                                    answers_json: JSON.stringify(nextAnswers),
                                    annulled: sum.annulled,
                                    correct: Math.min(sum.correct, sum.validQuestions),
                                    blank: Math.min(sum.blank, Math.max(0, sum.validQuestions - sum.correct)),
                                  }
                                : x
                            )
                          );
                        }}
                      />
                    ) : (
                      <GabaritoSheet
                        examId={exam.id}
                        officialAnswers={exam.official_answers}
                        questionsMetaMap={isQuestionBankSupported ? simQuestionsMetaMap : undefined}
                        block={b}
                        startQuestion={startQ}
                        area={b.area}
                        board={examBoard}
                        onSendWrongToErrors={(payload) => onSendWrongBatch(b.area, payload)}
                        onChange={(nextAnswers) => {
                          const sum = summarizeGabarito(nextAnswers, b.questions, startQ);
                          setBlocks((prev) =>
                            prev.map((x, i) =>
                              i === idx
                                ? {
                                    ...x,
                                    answers: nextAnswers,
                                    answers_json: JSON.stringify(nextAnswers),
                                    annulled: sum.annulled,
                                    correct: Math.min(sum.correct, sum.validQuestions),
                                    blank: Math.min(sum.blank, Math.max(0, sum.validQuestions - sum.correct)),
                                  }
                                : x
                            )
                          );
                        }}
                      />
                    )}
                  </div>
                );
              })}
              <button
                type="button"
                onClick={() => onSaveBlocks(exam, blocks)}
                className="w-full py-2.5 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold"
              >
                Salvar acertos do simulado
              </button>
            </>
          )}
        </div>

        {/* Side Summary: Radar, Essay Link & PDFs */}
        <div className="lg:col-span-5 space-y-4">
          {!isFuvestDiscursive && !isFuvestCe && radarData.length > 1 && (
            <div className="rounded-[20px] liquid-glass p-4">
              <div className="text-xs font-semibold text-[var(--text-secondary)] mb-2">Percentual válido por área</div>
              <div className="h-44">
                <ResponsiveContainer width="100%" height="100%">
                  <RadarChart data={radarData}>
                    <PolarGrid stroke="var(--border-hairline)" />
                    <PolarAngleAxis dataKey="area" tick={{ fill: 'var(--text-secondary)', fontSize: 11 }} />
                    <Radar dataKey="pct" stroke="var(--accent)" fill="var(--accent)" fillOpacity={0.3} />
                  </RadarChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}

          {showConnectedEssay && (
            <ConnectedEssayCard
              title={
                examBoard === 'UNIRV'
                  ? 'Redação UniRV (0–8,0)'
                  : examBoard === 'UFG'
                    ? 'Redação UFG (0–24,0)'
                    : examBoard === 'FUVEST'
                      ? 'Redação FUVEST (0–50 · estimativa)'
                      : 'Redação deste simulado'
              }
              essay={exam.essay}
              addLabel={
                examBoard === 'UNIRV'
                  ? 'Adicionar redação UniRV'
                  : examBoard === 'UFG'
                    ? 'Adicionar redação UFG'
                    : examBoard === 'FUVEST'
                      ? 'Criar redação desta prova'
                      : 'Adicionar redação e foto/PDF'
              }
              onOpenModal={onOpenEssay}
              onUploadFiles={onUploadEssayFiles}
              onDeleteFile={onDeleteEssayFile}
              onPreviewFile={onPreviewEssayFile}
              onNavigateEssay={onNavigateEssay}
            />
          )}

          <div id="simulado-attachments-box" className="rounded-[20px] liquid-glass p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-semibold">Anexos da prova</span>
              <div className="flex items-center gap-1.5">
                <select
                  aria-label="Tipo de anexo"
                  value={uploadKind}
                  onChange={(e) => setUploadKind(e.target.value as ExamFile['kind'])}
                  className="rounded-lg bg-[var(--surface-2)] border border-[var(--border-hairline)] px-2 py-1 text-[11px]"
                >
                  <option value="prova">Prova</option>
                  <option value="gabarito">Gabarito</option>
                  <option value="grade_resposta">Grade de respostas</option>
                  <option value="resolucao">Minha resolução</option>
                  <option value="comentarios_banca">Comentários da banca</option>
                </select>
                <label className="cursor-pointer px-3 py-1 rounded-full bg-[var(--surface-2)] text-xs font-medium flex items-center gap-1">
                  <Upload className="w-3.5 h-3.5" /> Anexar
                  <input type="file" accept=".pdf,.jpg,.jpeg,.png" multiple onChange={(e) => onUploadFile(e.target.files, uploadKind)} className="hidden" />
                </label>
              </div>
            </div>
            {(exam.files ?? []).length === 0 ? (
              <p className="text-xs text-[var(--text-tertiary)]">Nenhum PDF anexado.</p>
            ) : (
              <div className="space-y-1.5">
                {exam.files!.map((f) => (
                  <div key={f.id} className="flex items-center justify-between gap-2 p-2 rounded-xl bg-[var(--surface-2)] text-xs">
                    <ApiFileAnchor apiPath={`/api/files/exam/${f.id}`} className="flex items-center gap-2 min-w-0 hover:underline">
                      <FileText className="w-4 h-4 text-[var(--accent)] shrink-0" />
                      <span className="truncate">{f.original_name}</span>
                      <span className="text-[10px] text-[var(--text-tertiary)] shrink-0">({f.kind})</span>
                    </ApiFileAnchor>
                    <button type="button" onClick={() => onDeleteExamFile(f.id)} className="p-1 text-[var(--text-tertiary)] hover:text-[var(--semantic-error)] shrink-0">
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {isQuestionBankSupported && (
              <div className="pt-2 border-t border-[var(--border-hairline)] flex items-center justify-between gap-2">
                <span className="text-[11px] text-[var(--text-secondary)]">
                  Navegue pelas questões transcritas logo abaixo
                </span>
                <button
                  type="button"
                  onClick={() =>
                    document.getElementById('simulado-question-bank-section')?.scrollIntoView({
                      behavior: 'smooth',
                      block: 'start',
                    })
                  }
                  className="px-3 py-1 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] text-[11px] font-semibold hover:bg-[var(--accent)] hover:text-[var(--accent-fg)] transition-colors whitespace-nowrap shrink-0"
                >
                  Ir para Navegador de Questões
                </button>
              </div>
            )}
          </div>

          <ExamPostDiagnosticsCard
            exam={exam}
            onSaveMeta={(patch) => onUpdateExamMeta(exam.id, patch)}
          />

          <MentorCorrectionCard exam={exam} />

          <ExamLinkedErrorsCard examId={exam.id} />
        </div>
      </div>

      {isQuestionBankSupported && (
        <React.Suspense fallback={null}>
        <QuestionBankPanel
          sectionId="simulado-question-bank-section"
          examId={exam.id}
          examBoard={examBoard}
          sessionKind={exam.session_kind ?? 'custom'}
          files={exam.files ?? []}
          officialAnswers={exam.official_answers}
          foreignLanguage={exam.foreign_language ?? null}
          bookletColor={exam.booklet_color ?? null}
          autoTranscribeEnabled={autoTranscribeSim}
          onToggleAutoTranscribe={handleToggleAutoTranscribeSim}
          onQuestionsLoaded={setSimBankQuestions}
          onRequestAttachGabarito={() => {
            setUploadKind('gabarito');
            document.getElementById('simulado-attachments-box')?.scrollIntoView({
              behavior: 'smooth',
              block: 'center',
            });
          }}
          title="Banco de Questões deste Simulado"
        />
        </React.Suspense>
      )}

      {examEssayModal}
    </div>
  );
}

// ---------------- SUB-VIEW: ENEM YEAR DETAIL (ORGANIZED DIA 1 + DIA 2 + TRI + ESSAY PHOTO + CADERNO + GABARITO + ANULADAS) ----------------
function EnemYearDetailView({
  yearData,
  activeDay,
  onChangeDay,
  onBack,
  onSaveBlocks,
  onUpdateExamMeta,
  onStartChrono,
  onOpenEssay,
  onUploadFile,
  onDeleteExamFile,
  onUploadEssayFiles,
  onDeleteEssayFile,
  onPreviewEssayFile,
  onUpdateColor,
  onNavigateEssay,
  onSendWrongBatch,
}: {
  yearData: EnemYearSummary;
  activeDay: 1 | 2;
  onChangeDay: (d: 1 | 2) => void;
  onBack: () => void;
  onSaveBlocks: (exam: Exam, blocks: Exam['blocks']) => Promise<void>;
  onUpdateExamMeta: (examId: number, patch: { delivery_mode?: ExamDeliveryMode; booklet_color?: string | null; foreign_language?: string | null }) => Promise<void>;
  onStartChrono: (exam: Exam) => void;
  onOpenEssay: (exam: Exam) => void;
  onUploadFile: (examId: number, files: FileList | null, kind: 'prova' | 'gabarito') => Promise<void>;
  onDeleteExamFile: (examId: number, fileId: number) => Promise<void>;
  onUploadEssayFiles: (essayId: number, files: FileList | null) => Promise<void>;
  onDeleteEssayFile: (essayId: number, fileId: number) => Promise<void>;
  onPreviewEssayFile: (file: EssayFile) => void;
  onUpdateColor: (year: number, color: string, applicationType?: string) => Promise<void>;
  onNavigateEssay: (essayId?: number) => void;
  onSendWrongBatch: (exam: Exam, area: ExamArea, payload: GabaritoWrongBatchPayload) => Promise<void>;
}) {
  const currentExam = activeDay === 1 ? yearData.day1 : yearData.day2;
  const [blocks, setBlocks] = useState(currentExam?.blocks ?? []);
  useEffect(() => setBlocks(currentExam?.blocks ?? []), [currentExam]);
  const [enemFileKind, setEnemFileKind] = useState<'prova' | 'gabarito'>('prova');
  const [autoTranscribeEnem, setAutoTranscribeEnem] = useState<boolean>(() =>
    typeof window !== 'undefined' ? (window.localStorage.getItem('eh_qb_autotranscribe_enem') ?? '1') === '1' : true
  );
  const handleToggleAutoTranscribeEnem = (next: boolean) => {
    setAutoTranscribeEnem(next);
    try {
      window.localStorage.setItem('eh_qb_autotranscribe_enem', next ? '1' : '0');
    } catch {
      // ignore storage failures
    }
  };
  const [enemBankQuestions, setEnemBankQuestions] = useState<ExamQuestion[]>([]);
  const enemQuestionsMetaMap = useMemo(() => {
    const map: Record<number, { id: number; difficulty: QuestionDifficulty; topic_title?: string | null }> = {};
    for (const q of enemBankQuestions) {
      if (q.question_number && !map[q.question_number]) {
        map[q.question_number] = {
          id: q.id,
          difficulty: q.difficulty,
          topic_title: q.topic_title ?? null,
        };
      }
    }
    return map;
  }, [enemBankQuestions]);

  const variantLabel = getEnemVariantLabel(yearData);
  const editionTitle = formatEnemEditionTitle(yearData);
  const hasLinguagens = blocks.some((b) => b.area === 'LC');
  const allBlocks = [...(yearData.day1?.blocks ?? []), ...(yearData.day2?.blocks ?? [])];
  const totalCorrectAll = allBlocks.reduce((acc, b) => acc + b.correct, 0);
  const totalQuestionsAll = allBlocks.reduce((acc, b) => acc + b.questions, 0);
  const totalAnnulledAll = allBlocks.reduce((acc, b) => acc + (b.annulled ?? 0), 0);
  const totalValidAll = allBlocks.reduce((acc, b) => acc + computeEffectiveQuestions(b.questions, b.annulled ?? 0), 0);
  const totalSecAll = (yearData.day1?.duration_sec ?? 0) + (yearData.day2?.duration_sec ?? 0);

  const dayCorrect = blocks.reduce((acc, b) => acc + b.correct, 0);
  const dayAnnulled = blocks.reduce((acc, b) => acc + (b.annulled ?? 0), 0);
  const dayValidQ = blocks.reduce((acc, b) => acc + computeEffectiveQuestions(b.questions, b.annulled ?? 0), 0);
  const dayPace =
    currentExam && currentExam.duration_sec > 0 && dayValidQ > 0
      ? (currentExam.duration_sec / 60 / dayValidQ).toFixed(2)
      : null;

  return (
    <div className="space-y-6">
      {/* Clean Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-2 border-b border-[var(--border-hairline)]">
        <div className="flex items-center gap-3">
          <TactileBackButton
            onClick={onBack}
            ariaLabel="Voltar para edições ENEM"
            variant="arrow"
            className="p-2 rounded-full bg-[var(--surface-1)] border border-[var(--border-hairline)] hover:bg-[var(--surface-2)]"
          />
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: yearData.color }} />
              <GraduationCap className="w-5 h-5 text-[var(--accent)]" />
              <h2 className="text-2xl font-display font-bold">ENEM {yearData.year}</h2>
              {variantLabel && (
                <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--accent-soft)] text-[var(--accent)] border border-[var(--accent)]/30">
                  {variantLabel}
                </span>
              )}
              <span
                className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
                  yearData.status === 'complete'
                    ? 'bg-[var(--semantic-success)]/15 text-[var(--semantic-success)]'
                    : yearData.status === 'partial'
                      ? 'bg-[var(--semantic-warning)]/15 text-[var(--semantic-warning)]'
                      : 'bg-[var(--surface-2)] text-[var(--text-tertiary)]'
                }`}
              >
                {yearData.status === 'complete' ? 'Completa' : yearData.status === 'partial' ? 'Parcial' : 'Não feito'}
              </span>
            </div>
            <p className="text-xs text-[var(--text-secondary)] mt-0.5">
              {yearData.partial ? 'Preencha os dois dias para calcular a média completa das 4 áreas' : 'Edição completa (4 áreas + redação)'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <ColorPicker
            compact
            value={yearData.color}
            onChange={(c) => onUpdateColor(yearData.year, c, yearData.application_type)}
            presets={SUBJECT_COLOR_PALETTE.slice(0, 6)}
          />
          {currentExam && (
            <button
              type="button"
              onClick={() => onStartChrono(currentExam)}
              className="px-4 py-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold flex items-center gap-1.5"
            >
              <Play className="w-3.5 h-3.5" /> Cronometrar {activeDay}º Dia
            </button>
          )}
        </div>
      </div>

      {/* Organized 4-Card Summary Strip (automatically adjusts for annulled questions) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="rounded-[20px] liquid-glass p-4">
          <div className="text-[11px] text-[var(--text-secondary)]">Média s/ redação</div>
          <div className="text-2xl sm:text-3xl font-mono-tabular font-bold mt-1">
            {yearData.media_sem_redacao !== null ? yearData.media_sem_redacao.toFixed(2) : '—'}
          </div>
          <div className="text-[11px] text-[var(--text-tertiary)] mt-0.5">{yearData.partial ? 'Parcial' : '4 áreas TRI'}</div>
        </div>

        <div className="rounded-[20px] liquid-glass p-4">
          <div className="text-[11px] text-[var(--text-secondary)]">Média c/ redação</div>
          <div className="text-2xl sm:text-3xl font-mono-tabular font-bold text-[var(--accent)] mt-1">
            {yearData.media_com_redacao !== null ? yearData.media_com_redacao.toFixed(2) : '—'}
          </div>
          <div className="text-[11px] text-[var(--text-tertiary)] mt-0.5">
            {yearData.essay_total !== null ? 'Com redação' : 'Inclui redação'}
          </div>
        </div>

        <div className="rounded-[20px] liquid-glass p-4">
          <div className="text-[11px] text-[var(--text-secondary)]">Acertos válidos</div>
          <div className="text-2xl sm:text-3xl font-mono-tabular font-bold mt-1">
            {totalCorrectAll}
            <span className="text-sm text-[var(--text-tertiary)] font-normal">/{totalValidAll || 180}</span>
          </div>
          <div className="text-[11px] text-[var(--text-tertiary)] mt-0.5">
            {totalValidAll > 0 ? `${Math.round((totalCorrectAll / totalValidAll) * 100)}%` : '—'}
            {totalAnnulledAll > 0 ? ` · -${totalAnnulledAll} anul. (de ${totalQuestionsAll || 180})` : ' de aproveitamento'}
          </div>
        </div>

        <div className="rounded-[20px] liquid-glass p-4">
          <div className="text-[11px] text-[var(--text-secondary)]">Redação & Tempo</div>
          <div className="text-2xl sm:text-3xl font-mono-tabular font-bold mt-1">
            {yearData.essay_total !== null ? `${yearData.essay_total}` : '—'}
          </div>
          <div className="text-[11px] text-[var(--text-tertiary)] mt-0.5 flex items-center gap-1">
            <Clock className="w-3 h-3" /> {totalSecAll > 0 ? formatHMS(totalSecAll) : 'Sem cronômetro'}
          </div>
        </div>
      </div>

      {/* Day Switcher + Day Summary */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="p-1 rounded-full bg-[var(--surface-1)] border border-[var(--border-hairline)] text-xs">
          <SegmentedPills
            groupId="enem-day-switcher"
            value={activeDay}
            onChange={(d) => onChangeDay(d)}
            buttonClassName="px-5 py-2"
            options={([1, 2] as const).map((d) => {
              const dExam = d === 1 ? yearData.day1 : yearData.day2;
              const dDone = dExam?.status === 'done';
              return {
                value: d,
                label: (
                  <span className="inline-flex items-center gap-2">
                    <span>{d}º Dia · {d === 1 ? 'LC + CH + Redação' : 'CN + MT'}</span>
                    {dDone && <CheckCircle2 className="w-3.5 h-3.5" />}
                  </span>
                ),
              };
            })}
          />
        </div>

        {currentExam && (
          <div className="flex flex-wrap items-center gap-3 text-xs text-[var(--text-secondary)] font-mono-tabular">
            <span>
              {activeDay}º Dia: <strong>{dayCorrect}/{dayValidQ}</strong>
              {dayAnnulled > 0 && <span className="text-[var(--semantic-warning)] ml-1">(-{dayAnnulled} anul.)</span>}
            </span>
            {currentExam.duration_sec > 0 && <span>· {formatHMS(currentExam.duration_sec)}</span>}
            {currentExam.essay_duration_sec && currentExam.essay_duration_sec > 0 && (
              <span>· Redação {formatHMS(currentExam.essay_duration_sec)}</span>
            )}
            {dayPace && <span className="text-[var(--accent)]">· {dayPace} min/q</span>}
          </div>
        )}
      </div>

      {/* Format (Impresso/Digital) + Booklet Color (Cor do Caderno do Dia) + Areas */}
      <AnimatePresence mode="wait" initial={false}>
        {currentExam && (
          <motion.div
            key={`enem-day-${activeDay}`}
            initial={{ opacity: 0, x: activeDay === 2 ? 16 : -16 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: activeDay === 2 ? -16 : 16 }}
            transition={{ duration: 0.16, ease: IOS_ROUTE_EASE }}
            className="space-y-6"
          >
        <div className="rounded-[20px] liquid-glass p-4 flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="text-xs font-semibold text-[var(--text-secondary)]">Cor do caderno ({activeDay}º Dia):</span>
            <div className="flex flex-wrap items-center gap-1.5">
              {ENEM_BOOKLET_COLORS.map((bc) => {
                const active = currentExam.booklet_color === bc.name;
                return (
                  <button
                    key={bc.name}
                    type="button"
                    aria-pressed={active}
                    onClick={() => onUpdateExamMeta(currentExam.id, { booklet_color: active ? null : bc.name })}
                    className={`px-2.5 py-1 rounded-full text-xs font-medium border flex items-center gap-1.5 transition-all ${
                      active
                        ? 'ring-2 ring-[var(--accent)] border-transparent font-semibold'
                        : 'border-[var(--border-hairline)] bg-[var(--surface-2)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                    style={active ? { backgroundColor: bc.hex, color: bc.textHex } : undefined}
                  >
                    <span
                      className="w-2.5 h-2.5 rounded-full border border-black/20 shrink-0"
                      style={{ backgroundColor: bc.hex }}
                    />
                    {bc.name}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold text-[var(--text-secondary)]">Aplicação:</span>
            <div className="inline-flex p-0.5 rounded-full bg-[var(--surface-2)] border border-[var(--border-hairline)] text-xs">
              <button
                type="button"
                onClick={() => onUpdateExamMeta(currentExam.id, { delivery_mode: 'printed' })}
                className={`px-3 py-1 rounded-full flex items-center gap-1 font-medium ${
                  currentExam.delivery_mode !== 'digital' ? 'bg-[var(--accent)] text-[var(--accent-fg)]' : 'text-[var(--text-secondary)]'
                }`}
              >
                <Printer className="w-3 h-3" /> Impresso
              </button>
              <button
                type="button"
                onClick={() => onUpdateExamMeta(currentExam.id, { delivery_mode: 'digital' })}
                className={`px-3 py-1 rounded-full flex items-center gap-1 font-medium ${
                  currentExam.delivery_mode === 'digital' ? 'bg-[var(--accent)] text-[var(--accent-fg)]' : 'text-[var(--text-secondary)]'
                }`}
              >
                <Monitor className="w-3 h-3" /> Digital
              </button>
            </div>
          </div>
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left: Áreas, Gabarito opcional c/ Anuladas & Notas TRI */}
          <div className="lg:col-span-7 space-y-4">
            {blocks.map((b, idx) => {
              const annulled = b.annulled ?? 0;
              const validQ = computeEffectiveQuestions(b.questions, annulled);
              const pct = validQ > 0 ? Math.round((b.correct / validQ) * 100) : 0;
              const areaMeta = getExamBlockMeta(b.area);
              const startQ = getExamBlockQuestionStart(blocks, idx, yearData.year, activeDay);
              return (
                <div key={b.id} className="rounded-[20px] liquid-glass p-5 space-y-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-bold flex items-center gap-2">
                      <span className="w-3 h-3 rounded-full" style={{ backgroundColor: areaMeta.color }} />
                      {areaMeta.name}
                    </span>
                    <span className="font-mono-tabular text-xs font-semibold text-[var(--text-secondary)]">
                      {b.correct}/{validQ} ({pct}%)
                      {annulled > 0 && <span className="text-[var(--semantic-warning)] ml-1">· -{annulled} anul.</span>}
                    </span>
                  </div>

                  {/* Visual progress bar */}
                  <div className="h-1.5 rounded-full bg-[var(--surface-2)] overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all"
                      style={{ width: `${pct}%`, backgroundColor: areaMeta.color }}
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                    <div>
                      <label className="block text-[var(--text-secondary)] mb-1">Acertos (0–{validQ})</label>
                      <input
                        type="number"
                        min={0}
                        max={validQ}
                        value={b.correct}
                        onChange={(e) => {
                          const val = Math.min(validQ, Math.max(0, Number(e.target.value)));
                          setBlocks((prev) =>
                            prev.map((x, i) =>
                              i === idx ? { ...x, correct: val, blank: Math.min(x.blank, Math.max(0, validQ - val)) } : x
                            )
                          );
                        }}
                        className="w-full rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] px-3 py-2 font-mono-tabular"
                      />
                    </div>
                    <div>
                      <label className="block text-[var(--text-secondary)] mb-1">Anuladas (0–{b.questions})</label>
                      <input
                        type="number"
                        min={0}
                        max={b.questions}
                        value={annulled}
                        onChange={(e) => {
                          const nextAnul = Math.min(b.questions, Math.max(0, Number(e.target.value)));
                          const nextValid = computeEffectiveQuestions(b.questions, nextAnul);
                          setBlocks((prev) =>
                            prev.map((x, i) =>
                              i === idx
                                ? {
                                    ...x,
                                    annulled: nextAnul,
                                    correct: Math.min(x.correct, nextValid),
                                    blank: Math.min(x.blank, Math.max(0, nextValid - Math.min(x.correct, nextValid))),
                                  }
                                : x
                            )
                          );
                        }}
                        className="w-full rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] px-3 py-2 font-mono-tabular"
                      />
                    </div>
                    <div>
                      <label className="block text-[var(--text-secondary)] mb-1">Nota TRI (ex.: 742.3)</label>
                      <input
                        type="number"
                        step="0.1"
                        min={0}
                        max={1100}
                        placeholder="Ex.: 742.3"
                        value={b.tri_score ?? ''}
                        onChange={(e) => {
                          const val = e.target.value === '' ? null : Number(e.target.value);
                          setBlocks((prev) => prev.map((x, i) => (i === idx ? { ...x, tri_score: val } : x)));
                        }}
                        className="w-full rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] px-3 py-2 font-mono-tabular"
                      />
                    </div>
                  </div>

                  <GabaritoSheet
                    examId={currentExam.id}
                    officialAnswers={currentExam.official_answers}
                    questionsMetaMap={enemQuestionsMetaMap}
                    block={b}
                    startQuestion={startQ}
                    area={b.area}
                    board="ENEM"
                    onSendWrongToErrors={(payload) => onSendWrongBatch(currentExam, b.area, payload)}
                    onChange={(nextAnswers) => {
                      const sum = summarizeGabarito(nextAnswers, b.questions, startQ);
                      setBlocks((prev) =>
                        prev.map((x, i) =>
                          i === idx
                            ? {
                                ...x,
                                answers: nextAnswers,
                                answers_json: JSON.stringify(nextAnswers),
                                annulled: sum.annulled,
                                correct: Math.min(sum.correct, sum.validQuestions),
                                blank: Math.min(sum.blank, Math.max(0, sum.validQuestions - sum.correct)),
                              }
                            : x
                        )
                      );
                    }}
                  />
                </div>
              );
            })}

            <button
              type="button"
              onClick={() => onSaveBlocks(currentExam, blocks)}
              className="w-full py-3 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold hover:opacity-90"
            >
              Salvar acertos e notas TRI ({activeDay}º Dia)
            </button>
          </div>

          {/* Right: Redação + Foto/PDF & Cadernos de Prova */}
          <div className="lg:col-span-5 space-y-4">
            {hasLinguagens && (
              <ConnectedEssayCard
                title={`Redação ${editionTitle}`}
                essay={currentExam.essay}
                addLabel={`Adicionar redação ${editionTitle}`}
                onOpenModal={() => onOpenEssay(currentExam)}
                onUploadFiles={onUploadEssayFiles}
                onDeleteFile={onDeleteEssayFile}
                onPreviewFile={onPreviewEssayFile}
                onNavigateEssay={onNavigateEssay}
              />
            )}

            <div id="enem-attachments-box" className="rounded-[20px] liquid-glass p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm font-semibold">Caderno de prova & gabarito</span>
                <div className="flex items-center gap-1.5">
                  <select
                    aria-label="Tipo de anexo ENEM"
                    value={enemFileKind}
                    onChange={(e) => setEnemFileKind(e.target.value as 'prova' | 'gabarito')}
                    className="rounded-lg bg-[var(--surface-2)] border border-[var(--border-hairline)] px-2 py-1 text-[11px]"
                  >
                    <option value="prova">Caderno (Prova)</option>
                    <option value="gabarito">Gabarito</option>
                  </select>
                  <label className="cursor-pointer px-3 py-1 rounded-full bg-[var(--surface-2)] hover:bg-[var(--surface-3)] text-xs font-medium flex items-center gap-1 shrink-0">
                    <Upload className="w-3.5 h-3.5" /> Anexar PDF
                    <input
                      type="file"
                      accept=".pdf,.jpg,.jpeg,.png"
                      multiple
                      onChange={(e) => onUploadFile(currentExam.id, e.target.files, enemFileKind)}
                      className="hidden"
                    />
                  </label>
                </div>
              </div>
              {(currentExam.files ?? []).length === 0 ? (
                <p className="text-xs text-[var(--text-tertiary)]">Nenhum caderno ou gabarito anexado para este dia.</p>
              ) : (
                <div className="space-y-1.5">
                  {currentExam.files!.map((f) => (
                    <div key={f.id} className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-[var(--surface-2)] text-xs">
                      <ApiFileAnchor apiPath={`/api/files/exam/${f.id}`} className="flex items-center gap-2 min-w-0 hover:underline">
                        <FileText className="w-4 h-4 text-[var(--accent)] shrink-0" />
                        <span className="truncate">{f.original_name}</span>
                        <span className="text-[10px] text-[var(--text-tertiary)] shrink-0">({f.kind})</span>
                      </ApiFileAnchor>
                      <button
                        type="button"
                        aria-label={`Remover ${f.original_name}`}
                        onClick={() => onDeleteExamFile(currentExam.id, f.id)}
                        className="p-1 text-[var(--text-tertiary)] hover:text-[var(--semantic-error)] shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <div className="pt-2 border-t border-[var(--border-hairline)] flex items-center justify-between gap-2">
                <span className="text-[11px] text-[var(--text-secondary)]">
                  Navegue pelas questões 1, 2, 3... no painel abaixo
                </span>
                <button
                  type="button"
                  onClick={() =>
                    document.getElementById('enem-question-bank-section')?.scrollIntoView({
                      behavior: 'smooth',
                      block: 'start',
                    })
                  }
                  className="px-3 py-1 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] text-[11px] font-semibold hover:bg-[var(--accent)] hover:text-[var(--accent-fg)] transition-colors whitespace-nowrap shrink-0"
                >
                  Ir para Navegador de Questões
                </button>
              </div>
            </div>

            <MentorCorrectionCard exam={currentExam} />

            <ExamLinkedErrorsCard examId={currentExam.id} />
          </div>
          </div>

          <React.Suspense fallback={null}>
          <QuestionBankPanel
            sectionId="enem-question-bank-section"
            examId={currentExam.id}
            examBoard="ENEM"
            sessionKind="enem_past"
            files={currentExam.files ?? []}
            officialAnswers={currentExam.official_answers}
            foreignLanguage={currentExam.foreign_language ?? null}
            bookletColor={currentExam.booklet_color ?? null}
            autoTranscribeEnabled={autoTranscribeEnem}
            onToggleAutoTranscribe={handleToggleAutoTranscribeEnem}
            onQuestionsLoaded={setEnemBankQuestions}
            onRequestAttachGabarito={() => {
              setEnemFileKind('gabarito');
              document.getElementById('enem-attachments-box')?.scrollIntoView({
                behavior: 'smooth',
                block: 'center',
              });
            }}
            title={`Banco de Questões · ${editionTitle} · Dia ${activeDay}`}
          />
          </React.Suspense>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

// ---------------- SUB-VIEW: UNIRV EDITION DETAIL (9 DISCIPLINES Q1-Q50 + ANEXO III ESSAY /8,0) ----------------
function UniRvEditionDetailView({
  editionData,
  onBack,
  onSaveBlocks,
  onUpdateExamMeta,
  onStartChrono,
  onOpenEssay,
  onUploadFile,
  onDeleteExamFile,
  onUploadEssayFiles,
  onDeleteEssayFile,
  onPreviewEssayFile,
  onNavigateEssay,
  onSendWrongBatch,
}: {
  editionData: UniRvPastEdition;
  onBack: () => void;
  onSaveBlocks: (exam: Exam, blocks: Exam['blocks']) => Promise<void>;
  onUpdateExamMeta: (
    examId: number,
    patch: { delivery_mode?: ExamDeliveryMode; booklet_color?: string | null; foreign_language?: string | null; unirv_model?: UniRvModel }
  ) => Promise<void>;
  onStartChrono: (exam: Exam) => void;
  onOpenEssay: (exam: Exam) => void;
  onUploadFile: (examId: number, files: FileList | null, kind: 'prova' | 'gabarito') => Promise<void>;
  onDeleteExamFile: (examId: number, fileId: number) => Promise<void>;
  onUploadEssayFiles: (essayId: number, files: FileList | null) => Promise<void>;
  onDeleteEssayFile: (essayId: number, fileId: number) => Promise<void>;
  onPreviewEssayFile: (file: EssayFile) => void;
  onNavigateEssay: (essayId?: number) => void;
  onSendWrongBatch: (exam: Exam, area: ExamArea, payload: GabaritoWrongBatchPayload) => Promise<void>;
}) {
  const exam = editionData.exam;
  const [blocks, setBlocks] = useState(exam?.blocks ?? []);
  useEffect(() => setBlocks(exam?.blocks ?? []), [exam]);

  if (!exam) {
    return (
      <div className="space-y-4">
        <TactileBackButton onClick={onBack} ariaLabel="Voltar para provas UniRV" variant="arrow" className="p-2 rounded-full bg-[var(--surface-1)] border border-[var(--border-hairline)]" />
        <div className="rounded-[20px] liquid-glass p-6 text-sm text-[var(--text-secondary)]">
          Caderno da edição UniRV {editionData.edition} ainda não inicializado.
        </div>
      </div>
    );
  }

  const isVfModel = exam.unirv_model === 'true_false';
  const hasBlockActivity = blocks.some(
    (b) => (b.correct ?? 0) > 0 || (b.blank ?? 0) > 0 || (b.annulled ?? 0) > 0 || Boolean(b.answers_json && b.answers_json !== '{}')
  );

  const totalCorrect = blocks.reduce((acc, b) => acc + b.correct, 0);
  const totalAnnulled = blocks.reduce((acc, b) => acc + (b.annulled ?? 0), 0);
  const totalValid = blocks.reduce((acc, b) => acc + computeEffectiveQuestions(b.questions, b.annulled ?? 0), 0);
  const accuracyPct = totalValid > 0 ? Math.round((totalCorrect / totalValid) * 100) : null;

  const cnBlocks = blocks.filter((b) => b.area === 'UNIRV_BIO' || b.area === 'UNIRV_QUI' || b.area === 'UNIRV_FIS');
  const cnCorrect = cnBlocks.reduce((acc, b) => acc + b.correct, 0);
  const cnValid = cnBlocks.reduce((acc, b) => acc + computeEffectiveQuestions(b.questions, b.annulled ?? 0), 0);

  const otherBlocks = blocks.filter((b) => b.area !== 'UNIRV_BIO' && b.area !== 'UNIRV_QUI' && b.area !== 'UNIRV_FIS');
  const otherCorrect = otherBlocks.reduce((acc, b) => acc + b.correct, 0);
  const otherValid = otherBlocks.reduce((acc, b) => acc + computeEffectiveQuestions(b.questions, b.annulled ?? 0), 0);

  const pace =
    exam.duration_sec > 0 && totalValid > 0 ? (exam.duration_sec / 60 / totalValid).toFixed(2) : null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 pb-2 border-b border-[var(--border-hairline)]">
        <div className="flex items-center gap-3">
          <TactileBackButton
            onClick={onBack}
            ariaLabel="Voltar para edições UniRV"
            variant="arrow"
            className="p-2 rounded-full bg-[var(--surface-1)] border border-[var(--border-hairline)] hover:bg-[var(--surface-2)]"
          />
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: editionData.color }} />
              <h2 className="text-2xl font-display font-bold">UniRV {editionData.edition}</h2>
              <BoardBadge board="UNIRV" />
              <span
                className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
                  editionData.status === 'complete'
                    ? 'bg-[var(--semantic-success)]/15 text-[var(--semantic-success)]'
                    : editionData.status === 'partial'
                      ? 'bg-[var(--semantic-warning)]/15 text-[var(--semantic-warning)]'
                      : 'bg-[var(--surface-2)] text-[var(--text-tertiary)]'
                }`}
              >
                {editionData.status === 'complete' ? 'Completa' : editionData.status === 'partial' ? 'Parcial' : 'Não feita'}
              </span>
            </div>
            <p className="text-xs text-[var(--text-secondary)] mt-0.5">
              {isVfModel
                ? 'Caderno V ou F (18 questões × 4 itens A–D = 72 itens em 9 disciplinas · Q1–Q18) + Redação ANEXO III (20–25 linhas · /8,0)'
                : 'Prova objetiva (50 questões em 9 disciplinas · Q1–Q50) + Redação ANEXO III (20–25 linhas · /8,0)'}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => onStartChrono(exam)}
          className="px-4 py-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold flex items-center gap-1.5"
        >
          <Play className="w-3.5 h-3.5" /> Cronometrar UniRV
        </button>
      </div>

      {/* 4 Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="rounded-[20px] liquid-glass p-4">
          <div className="text-[11px] text-[var(--text-secondary)]">{isVfModel ? 'Itens Corretos (V/F)' : 'Acertos Totais'}</div>
          <div className="text-2xl sm:text-3xl font-mono-tabular font-bold mt-1">
            {totalCorrect}
            <span className="text-sm text-[var(--text-tertiary)] font-normal">/{totalValid || (isVfModel ? 72 : 50)}</span>
          </div>
          <div className="text-[11px] text-[var(--text-tertiary)] mt-0.5">
            {accuracyPct !== null ? `${accuracyPct}% de acertos` : 'Sem registro'}
            {totalAnnulled > 0 ? ` · -${totalAnnulled} anul.` : ''}
          </div>
        </div>

        <div className="rounded-[20px] liquid-glass p-4">
          <div className="text-[11px] text-[var(--text-secondary)]">Ciências da Natureza</div>
          <div className="text-2xl sm:text-3xl font-mono-tabular font-bold text-[#10B981] mt-1">
            {cnCorrect}
            <span className="text-sm text-[var(--text-tertiary)] font-normal">/{cnValid || 24}</span>
          </div>
          <div className="text-[11px] text-[var(--text-tertiary)] mt-0.5">
            BIO + QUI + FIS ({cnValid > 0 ? Math.round((cnCorrect / cnValid) * 100) : 0}%)
          </div>
        </div>

        <div className="rounded-[20px] liquid-glass p-4">
          <div className="text-[11px] text-[var(--text-secondary)]">Port / Lit / Mat / LE / Hum</div>
          <div className="text-2xl sm:text-3xl font-mono-tabular font-bold mt-1">
            {otherCorrect}
            <span className="text-sm text-[var(--text-tertiary)] font-normal">/{otherValid || (isVfModel ? 48 : 26)}</span>
          </div>
          <div className="text-[11px] text-[var(--text-tertiary)] mt-0.5">
            Demais 6 disciplinas ({otherValid > 0 ? Math.round((otherCorrect / otherValid) * 100) : 0}%)
          </div>
        </div>

        <div className="rounded-[20px] liquid-glass p-4">
          <div className="text-[11px] text-[var(--text-secondary)]">Redação & Tempo</div>
          <div className="text-2xl sm:text-3xl font-mono-tabular font-bold text-[var(--accent)] mt-1">
            {editionData.essay_total !== null ? formatEssayScore(editionData.essay_total, 8, 'UNIRV') : '—'}
          </div>
          <div className="text-[11px] text-[var(--text-tertiary)] mt-0.5 flex items-center gap-1 flex-wrap">
            <Clock className="w-3 h-3" />{' '}
            {exam.duration_sec > 0
              ? `${formatHMS(exam.duration_sec)}${pace ? ` · ${pace}m/${isVfModel ? 'item' : 'q'}` : ''}${
                  exam.essay_duration_sec && exam.essay_duration_sec > 0
                    ? ` · Red. ${formatHMS(exam.essay_duration_sec)}`
                    : ''
                }`
              : 'Sem cronômetro'}
          </div>
        </div>
      </div>

      {/* Meta Toolbar: Modelo + Língua Estrangeira + Aplicação */}
      <div className="rounded-[20px] liquid-glass p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="text-xs font-semibold text-[var(--text-secondary)]">Modelo:</span>
          <div className="inline-flex p-0.5 rounded-full bg-[var(--surface-2)] border border-[var(--border-hairline)] text-xs">
            {([
              ['multiple_choice', 'Múltipla Escolha (50q)'],
              ['true_false', 'V ou F (18q · 72 itens)'],
            ] as const).map(([m, lbl]) => (
              <button
                key={m}
                type="button"
                disabled={hasBlockActivity && (exam.unirv_model || 'multiple_choice') !== m}
                title={hasBlockActivity ? 'Limpe os acertos para alternar o modelo de prova' : undefined}
                onClick={() => onUpdateExamMeta(exam.id, { unirv_model: m })}
                className={`px-3 py-1 rounded-full font-medium transition-colors disabled:opacity-45 ${
                  (exam.unirv_model || 'multiple_choice') === m
                    ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                    : 'text-[var(--text-secondary)]'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <span className="text-xs font-semibold text-[var(--text-secondary)]">Língua Estrangeira:</span>
          <div className="inline-flex p-0.5 rounded-full bg-[var(--surface-2)] border border-[var(--border-hairline)] text-xs">
            {FOREIGN_LANGUAGES.map((lang) => (
              <button
                key={lang}
                type="button"
                onClick={() => onUpdateExamMeta(exam.id, { foreign_language: lang })}
                className={`px-3 py-1 rounded-full font-medium transition-colors ${
                  (exam.foreign_language || 'Inglês') === lang
                    ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                    : 'text-[var(--text-secondary)]'
                }`}
              >
                {lang}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold text-[var(--text-secondary)]">Aplicação:</span>
          <div className="inline-flex p-0.5 rounded-full bg-[var(--surface-2)] border border-[var(--border-hairline)] text-xs">
            <button
              type="button"
              onClick={() => onUpdateExamMeta(exam.id, { delivery_mode: 'printed' })}
              className={`px-3 py-1 rounded-full flex items-center gap-1 font-medium ${
                exam.delivery_mode !== 'digital' ? 'bg-[var(--accent)] text-[var(--accent-fg)]' : 'text-[var(--text-secondary)]'
              }`}
            >
              <Printer className="w-3 h-3" /> Impresso
            </button>
            <button
              type="button"
              onClick={() => onUpdateExamMeta(exam.id, { delivery_mode: 'digital' })}
              className={`px-3 py-1 rounded-full flex items-center gap-1 font-medium ${
                exam.delivery_mode === 'digital' ? 'bg-[var(--accent)] text-[var(--accent-fg)]' : 'text-[var(--text-secondary)]'
              }`}
            >
              <Monitor className="w-3 h-3" /> Digital
            </button>
          </div>
        </div>
      </div>

      {/* Main Split: 9 Disciplines + Redação & Cadernos */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <div className="lg:col-span-7 space-y-3.5">
          {blocks.map((b, idx) => {
            const annulled = b.annulled ?? 0;
            const validQ = computeEffectiveQuestions(b.questions, annulled);
            const pct = validQ > 0 ? Math.round((b.correct / validQ) * 100) : 0;
            const areaMeta = getExamBlockMeta(b.area);
            const vfMeta = isVfModel ? UNIRV_VF_DISCIPLINES.find((d) => d.code === b.area) : undefined;
            const vfStartQ = b.start_question ?? vfMeta?.vfStartQuestion ?? (idx * 2 + 1);
            const vfQCount = Math.max(1, Math.round(b.questions / 4));
            const startQ = isVfModel ? vfStartQ : getExamBlockQuestionStart(blocks, idx, null, null);
            const endQ = isVfModel ? vfStartQ + vfQCount - 1 : startQ + b.questions - 1;
            const displayName =
              b.area === 'UNIRV_ING' && exam.foreign_language
                ? `Língua Estrangeira (${exam.foreign_language})`
                : areaMeta.name;
            return (
              <div key={b.id} className="rounded-[20px] liquid-glass p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-bold flex items-center gap-2">
                    <span className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: areaMeta.color }} />
                    <span>{displayName}</span>
                    <span className="text-[11px] font-mono-tabular font-normal text-[var(--text-tertiary)]">
                      Q.{String(startQ).padStart(2, '0')}–{String(endQ).padStart(2, '0')}
                      {isVfModel ? ` (${b.questions} itens)` : ''}
                    </span>
                  </span>
                  <span className="font-mono-tabular text-xs font-semibold text-[var(--text-secondary)]">
                    {b.correct}/{validQ} ({pct}%)
                    {annulled > 0 && <span className="text-[var(--semantic-warning)] ml-1">· -{annulled} anul.</span>}
                  </span>
                </div>

                <div className="h-1.5 rounded-full bg-[var(--surface-2)] overflow-hidden">
                  <div className="h-full rounded-full transition-all" style={{ width: `${pct}%`, backgroundColor: areaMeta.color }} />
                </div>

                <div className="grid grid-cols-3 gap-3 text-xs">
                  <div>
                    <label className="block text-[var(--text-secondary)] mb-1">
                      {isVfModel ? `Itens corretos (0–${validQ})` : `Acertos (0–${validQ})`}
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={validQ}
                      value={b.correct}
                      onChange={(e) => {
                        const val = Math.min(validQ, Math.max(0, Number(e.target.value)));
                        setBlocks((prev) =>
                          prev.map((x, i) =>
                            i === idx ? { ...x, correct: val, blank: Math.min(x.blank, Math.max(0, validQ - val)) } : x
                          )
                        );
                      }}
                      className="w-full rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] px-3 py-1.5 font-mono-tabular"
                    />
                  </div>
                  <div>
                    <label className="block text-[var(--text-secondary)] mb-1">Em branco</label>
                    <input
                      type="number"
                      min={0}
                      max={Math.max(0, validQ - b.correct)}
                      value={b.blank}
                      onChange={(e) => {
                        const val = Math.min(Math.max(0, validQ - b.correct), Math.max(0, Number(e.target.value)));
                        setBlocks((prev) => prev.map((x, i) => (i === idx ? { ...x, blank: val } : x)));
                      }}
                      className="w-full rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] px-3 py-1.5 font-mono-tabular"
                    />
                  </div>
                  <div>
                    <label className="block text-[var(--text-secondary)] mb-1">Anuladas (0–{b.questions})</label>
                    <input
                      type="number"
                      min={0}
                      max={b.questions}
                      value={annulled}
                      onChange={(e) => {
                        const nextAnul = Math.min(b.questions, Math.max(0, Number(e.target.value)));
                        const nextValid = computeEffectiveQuestions(b.questions, nextAnul);
                        setBlocks((prev) =>
                          prev.map((x, i) =>
                            i === idx
                              ? {
                                  ...x,
                                  annulled: nextAnul,
                                  correct: Math.min(x.correct, nextValid),
                                  blank: Math.min(x.blank, Math.max(0, nextValid - Math.min(x.correct, nextValid))),
                                }
                              : x
                          )
                        );
                      }}
                      className="w-full rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] px-3 py-1.5 font-mono-tabular"
                    />
                  </div>
                </div>

                {isVfModel ? (
                  <UniRvVfGabaritoSheet
                    block={b}
                    startQuestion={vfStartQ}
                    questionCount={vfQCount}
                    area={b.area}
                    board="UNIRV"
                    onSendWrongToErrors={(payload) => onSendWrongBatch(exam, b.area, payload)}
                    onChange={(nextAnswers) => {
                      const sum = summarizeUniRvVfGabarito(nextAnswers, vfStartQ, vfQCount);
                      setBlocks((prev) =>
                        prev.map((x, i) =>
                          i === idx
                            ? {
                                ...x,
                                answers: nextAnswers,
                                answers_json: JSON.stringify(nextAnswers),
                                annulled: sum.annulled,
                                correct: Math.min(sum.correct, sum.validQuestions),
                                blank: Math.min(sum.blank, Math.max(0, sum.validQuestions - sum.correct)),
                              }
                            : x
                        )
                      );
                    }}
                  />
                ) : (
                  <GabaritoSheet
                    block={b}
                    startQuestion={startQ}
                    area={b.area}
                    board="UNIRV"
                    onSendWrongToErrors={(payload) => onSendWrongBatch(exam, b.area, payload)}
                    onChange={(nextAnswers) => {
                      const sum = summarizeGabarito(nextAnswers, b.questions, startQ);
                      setBlocks((prev) =>
                        prev.map((x, i) =>
                          i === idx
                            ? {
                                ...x,
                                answers: nextAnswers,
                                answers_json: JSON.stringify(nextAnswers),
                                annulled: sum.annulled,
                                correct: Math.min(sum.correct, sum.validQuestions),
                                blank: Math.min(sum.blank, Math.max(0, sum.validQuestions - sum.correct)),
                              }
                            : x
                        )
                      );
                    }}
                  />
                )}
              </div>
            );
          })}

          <button
            type="button"
            onClick={() => onSaveBlocks(exam, blocks)}
            className="w-full py-3 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold hover:opacity-90"
          >
            Salvar acertos e gabarito (UniRV)
          </button>
        </div>

        <div className="lg:col-span-5 space-y-4">
          <ConnectedEssayCard
            title={`Redação UniRV ${editionData.edition}`}
            essay={exam.essay}
            addLabel={`Registrar redação UniRV (0–8,0)`}
            onOpenModal={() => onOpenEssay(exam)}
            onUploadFiles={onUploadEssayFiles}
            onDeleteFile={onDeleteEssayFile}
            onPreviewFile={onPreviewEssayFile}
            onNavigateEssay={onNavigateEssay}
          />

          <div className="rounded-[20px] liquid-glass p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-semibold">Caderno de prova & gabarito</span>
              <label className="cursor-pointer px-3 py-1 rounded-full bg-[var(--surface-2)] hover:bg-[var(--surface-3)] text-xs font-medium flex items-center gap-1 shrink-0">
                <Upload className="w-3.5 h-3.5" /> Anexar PDF
                <input
                  type="file"
                  accept=".pdf,.jpg,.jpeg,.png"
                  multiple
                  onChange={(e) => onUploadFile(exam.id, e.target.files, 'prova')}
                  className="hidden"
                />
              </label>
            </div>
            {(exam.files ?? []).length === 0 ? (
              <p className="text-xs text-[var(--text-tertiary)]">Nenhum caderno ou gabarito anexado.</p>
            ) : (
              <div className="space-y-1.5">
                {exam.files!.map((f) => (
                  <div key={f.id} className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-[var(--surface-2)] text-xs">
                    <ApiFileAnchor apiPath={`/api/files/exam/${f.id}`} className="flex items-center gap-2 min-w-0 hover:underline">
                      <FileText className="w-4 h-4 text-[var(--accent)] shrink-0" />
                      <span className="truncate">{f.original_name}</span>
                    </ApiFileAnchor>
                    <button
                      type="button"
                      aria-label={`Remover ${f.original_name}`}
                      onClick={() => onDeleteExamFile(exam.id, f.id)}
                      className="p-1 text-[var(--text-tertiary)] hover:text-[var(--semantic-error)] shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <MentorCorrectionCard exam={exam} />

          <ExamLinkedErrorsCard examId={exam.id} />
        </div>
      </div>
    </div>
  );
}

// ---------------- SUB-VIEW: UFG EDITION DETAIL (MATUTINO Q1-Q24 + RED /24,0 & VESPERTINO Q25-Q96) ----------------
function UfgEditionDetailView({
  editionData,
  activeShift,
  onChangeShift,
  onBack,
  onSaveBlocks,
  onUpdateExamMeta,
  onStartChrono,
  onOpenEssay,
  onUploadFile,
  onDeleteExamFile,
  onUploadEssayFiles,
  onDeleteEssayFile,
  onPreviewEssayFile,
  onNavigateEssay,
  onSendWrongBatch,
}: {
  editionData: UfgPastEdition;
  activeShift: 'matutino' | 'vespertino';
  onChangeShift: (s: 'matutino' | 'vespertino') => void;
  onBack: () => void;
  onSaveBlocks: (exam: Exam, blocks: Exam['blocks']) => Promise<void>;
  onUpdateExamMeta: (examId: number, patch: { delivery_mode?: ExamDeliveryMode; booklet_color?: string | null; foreign_language?: string | null }) => Promise<void>;
  onStartChrono: (exam: Exam) => void;
  onOpenEssay: (exam: Exam) => void;
  onUploadFile: (examId: number, files: FileList | null, kind: 'prova' | 'gabarito') => Promise<void>;
  onDeleteExamFile: (examId: number, fileId: number) => Promise<void>;
  onUploadEssayFiles: (essayId: number, files: FileList | null) => Promise<void>;
  onDeleteEssayFile: (essayId: number, fileId: number) => Promise<void>;
  onPreviewEssayFile: (file: EssayFile) => void;
  onNavigateEssay: (essayId?: number) => void;
  onSendWrongBatch: (exam: Exam, area: ExamArea, payload: GabaritoWrongBatchPayload) => Promise<void>;
}) {
  const currentExam = activeShift === 'matutino' ? editionData.matutino : editionData.vespertino;
  const [blocks, setBlocks] = useState(currentExam?.blocks ?? []);
  useEffect(() => setBlocks(currentExam?.blocks ?? []), [currentExam]);

  const matBlocks = editionData.matutino?.blocks ?? [];
  const vespBlocks = editionData.vespertino?.blocks ?? [];
  const matCorrect = matBlocks.reduce((acc, b) => acc + b.correct, 0);
  const matValid = matBlocks.reduce((acc, b) => acc + computeEffectiveQuestions(b.questions, b.annulled ?? 0), 0);
  const vespCorrect = vespBlocks.reduce((acc, b) => acc + b.correct, 0);
  const vespValid = vespBlocks.reduce((acc, b) => acc + computeEffectiveQuestions(b.questions, b.annulled ?? 0), 0);

  const totalCorrectAll = matCorrect + vespCorrect;
  const totalValidAll = matValid + vespValid;
  const totalPctAll = totalValidAll > 0 ? Math.round((totalCorrectAll / totalValidAll) * 100) : null;

  const shiftCorrect = blocks.reduce((acc, b) => acc + b.correct, 0);
  const shiftAnnulled = blocks.reduce((acc, b) => acc + (b.annulled ?? 0), 0);
  const shiftValidQ = blocks.reduce((acc, b) => acc + computeEffectiveQuestions(b.questions, b.annulled ?? 0), 0);
  const shiftPace =
    currentExam && currentExam.duration_sec > 0 && shiftValidQ > 0
      ? (currentExam.duration_sec / 60 / shiftValidQ).toFixed(2)
      : null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 pb-2 border-b border-[var(--border-hairline)]">
        <div className="flex items-center gap-3">
          <TactileBackButton
            onClick={onBack}
            ariaLabel="Voltar para edições UFG"
            variant="arrow"
            className="p-2 rounded-full bg-[var(--surface-1)] border border-[var(--border-hairline)] hover:bg-[var(--surface-2)]"
          />
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: editionData.color }} />
              <h2 className="text-2xl font-display font-bold">UFG {editionData.edition}</h2>
              <BoardBadge board="UFG" />
              <span
                className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
                  editionData.status === 'complete'
                    ? 'bg-[var(--semantic-success)]/15 text-[var(--semantic-success)]'
                    : editionData.status === 'partial'
                      ? 'bg-[var(--semantic-warning)]/15 text-[var(--semantic-warning)]'
                      : 'bg-[var(--surface-2)] text-[var(--text-tertiary)]'
                }`}
              >
                {editionData.status === 'complete' ? 'Completa' : editionData.status === 'partial' ? 'Parcial' : 'Não feita'}
              </span>
            </div>
            <p className="text-xs text-[var(--text-secondary)] mt-0.5">
              Instituto Verbena · Matutino (24q Linguagens + Redação /24,0) & Vespertino (72q Mat + Nat + Hum)
            </p>
          </div>
        </div>

        {currentExam && (
          <button
            type="button"
            onClick={() => onStartChrono(currentExam)}
            className="px-4 py-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold flex items-center gap-1.5"
          >
            <Play className="w-3.5 h-3.5" /> Cronometrar {activeShift === 'matutino' ? 'Matutino' : 'Vespertino'}
          </button>
        )}
      </div>

      {/* 4 Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="rounded-[20px] liquid-glass p-4">
          <div className="text-[11px] text-[var(--text-secondary)]">Total Geral (96q)</div>
          <div className="text-2xl sm:text-3xl font-mono-tabular font-bold mt-1">
            {totalCorrectAll}
            <span className="text-sm text-[var(--text-tertiary)] font-normal">/{totalValidAll || 96}</span>
          </div>
          <div className="text-[11px] text-[var(--text-tertiary)] mt-0.5">
            {totalPctAll !== null ? `${totalPctAll}% aproveitamento` : 'Sem acertos lançados'}
          </div>
        </div>

        <div className="rounded-[20px] liquid-glass p-4">
          <div className="text-[11px] text-[var(--text-secondary)]">Matutino (Linguagens)</div>
          <div className="text-2xl sm:text-3xl font-mono-tabular font-bold text-[#0EA5E9] mt-1">
            {matCorrect}
            <span className="text-sm text-[var(--text-tertiary)] font-normal">/{matValid || 24}</span>
          </div>
          <div className="text-[11px] text-[var(--text-tertiary)] mt-0.5">
            Q.01–24 ({matValid > 0 ? Math.round((matCorrect / matValid) * 100) : 0}%)
          </div>
        </div>

        <div className="rounded-[20px] liquid-glass p-4">
          <div className="text-[11px] text-[var(--text-secondary)]">Vespertino (MT + CN + CH)</div>
          <div className="text-2xl sm:text-3xl font-mono-tabular font-bold mt-1">
            {vespCorrect}
            <span className="text-sm text-[var(--text-tertiary)] font-normal">/{vespValid || 72}</span>
          </div>
          <div className="text-[11px] text-[var(--text-tertiary)] mt-0.5">
            Q.25–96 ({vespValid > 0 ? Math.round((vespCorrect / vespValid) * 100) : 0}%)
          </div>
        </div>

        <div className="rounded-[20px] liquid-glass p-4">
          <div className="text-[11px] text-[var(--text-secondary)]">Redação UFG (Mín. 10,0)</div>
          <div className="text-2xl sm:text-3xl font-mono-tabular font-bold text-[var(--accent)] mt-1">
            {editionData.essay_total !== null ? formatEssayScore(editionData.essay_total, 24, 'UFG') : '—'}
          </div>
          <div className="text-[11px] text-[var(--text-tertiary)] mt-0.5">
            {editionData.matutino?.essay?.line_count ? `${editionData.matutino.essay.line_count} linhas` : 'Caderno Matutino'}
          </div>
        </div>
      </div>

      {/* Shift Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="p-1 rounded-full bg-[var(--surface-1)] border border-[var(--border-hairline)] text-xs">
          <SegmentedPills
            groupId="ufg-shift-switcher"
            value={activeShift}
            onChange={(s) => onChangeShift(s)}
            buttonClassName="px-5 py-2"
            options={[
              {
                value: 'matutino' as const,
                label: (
                  <span className="inline-flex items-center gap-2">
                    <span>Matutino · 24q Linguagens + Redação</span>
                    {editionData.matutino?.status === 'done' && <CheckCircle2 className="w-3.5 h-3.5" />}
                  </span>
                ),
              },
              {
                value: 'vespertino' as const,
                label: (
                  <span className="inline-flex items-center gap-2">
                    <span>Vespertino · 72q Mat + Nat + Hum</span>
                    {editionData.vespertino?.status === 'done' && <CheckCircle2 className="w-3.5 h-3.5" />}
                  </span>
                ),
              },
            ]}
          />
        </div>

        {currentExam && (
          <div className="flex flex-wrap items-center gap-3 text-xs text-[var(--text-secondary)] font-mono-tabular">
            <span>
              {activeShift === 'matutino' ? 'Matutino' : 'Vespertino'}: <strong>{shiftCorrect}/{shiftValidQ}</strong>
              {shiftAnnulled > 0 && <span className="text-[var(--semantic-warning)] ml-1">(-{shiftAnnulled} anul.)</span>}
            </span>
            {currentExam.duration_sec > 0 && <span>· {formatHMS(currentExam.duration_sec)}</span>}
            {currentExam.essay_duration_sec && currentExam.essay_duration_sec > 0 && (
              <span>· Redação {formatHMS(currentExam.essay_duration_sec)}</span>
            )}
            {shiftPace && <span className="text-[var(--accent)]">· {shiftPace} min/q</span>}
          </div>
        )}
      </div>

      <AnimatePresence mode="wait" initial={false}>
        {currentExam && (
          <motion.div
            key={`ufg-shift-${activeShift}`}
            initial={{ opacity: 0, x: activeShift === 'vespertino' ? 16 : -16 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: activeShift === 'vespertino' ? -16 : 16 }}
            transition={{ duration: 0.16, ease: IOS_ROUTE_EASE }}
            className="space-y-6"
          >
            {/* Tipo de Caderno + Língua Estrangeira + Aplicação */}
            <div className="rounded-[20px] liquid-glass p-4 flex flex-wrap items-center justify-between gap-4">
              <div className="flex flex-wrap items-center gap-3">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold text-[var(--text-secondary)]">Caderno:</span>
                  <div className="inline-flex p-0.5 rounded-full bg-[var(--surface-2)] border border-[var(--border-hairline)] text-xs">
                    {UFG_BOOKLET_TYPES.map((bt) => (
                      <button
                        key={bt}
                        type="button"
                        onClick={() => onUpdateExamMeta(currentExam.id, { booklet_color: bt })}
                        className={`px-3 py-1 rounded-full font-medium transition-colors ${
                          (currentExam.booklet_color || 'Tipo A') === bt
                            ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                            : 'text-[var(--text-secondary)]'
                        }`}
                      >
                        {bt}
                      </button>
                    ))}
                  </div>
                </div>

                {activeShift === 'matutino' && (
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold text-[var(--text-secondary)]">Língua Estrangeira:</span>
                    <div className="inline-flex p-0.5 rounded-full bg-[var(--surface-2)] border border-[var(--border-hairline)] text-xs">
                      {FOREIGN_LANGUAGES.map((lang) => (
                        <button
                          key={lang}
                          type="button"
                          onClick={() => onUpdateExamMeta(currentExam.id, { foreign_language: lang })}
                          className={`px-3 py-1 rounded-full font-medium transition-colors ${
                            (currentExam.foreign_language || 'Inglês') === lang
                              ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                              : 'text-[var(--text-secondary)]'
                          }`}
                        >
                          {lang}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-[var(--text-secondary)]">Aplicação:</span>
                <div className="inline-flex p-0.5 rounded-full bg-[var(--surface-2)] border border-[var(--border-hairline)] text-xs">
                  <button
                    type="button"
                    onClick={() => onUpdateExamMeta(currentExam.id, { delivery_mode: 'printed' })}
                    className={`px-3 py-1 rounded-full flex items-center gap-1 font-medium ${
                      currentExam.delivery_mode !== 'digital' ? 'bg-[var(--accent)] text-[var(--accent-fg)]' : 'text-[var(--text-secondary)]'
                    }`}
                  >
                    <Printer className="w-3 h-3" /> Impresso
                  </button>
                  <button
                    type="button"
                    onClick={() => onUpdateExamMeta(currentExam.id, { delivery_mode: 'digital' })}
                    className={`px-3 py-1 rounded-full flex items-center gap-1 font-medium ${
                      currentExam.delivery_mode === 'digital' ? 'bg-[var(--accent)] text-[var(--accent-fg)]' : 'text-[var(--text-secondary)]'
                    }`}
                  >
                    <Monitor className="w-3 h-3" /> Digital
                  </button>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              <div className="lg:col-span-7 space-y-4">
                {blocks.map((b, idx) => {
                  const annulled = b.annulled ?? 0;
                  const validQ = computeEffectiveQuestions(b.questions, annulled);
                  const pct = validQ > 0 ? Math.round((b.correct / validQ) * 100) : 0;
                  const areaMeta = getExamBlockMeta(b.area);
                  const startQ = getExamBlockQuestionStart(blocks, idx, null, null);
                  const endQ = startQ + b.questions - 1;
                  return (
                    <div key={b.id} className="rounded-[20px] liquid-glass p-5 space-y-3.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-bold flex items-center gap-2">
                          <span className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: areaMeta.color }} />
                          <span>{areaMeta.name}</span>
                          <span className="text-[11px] font-mono-tabular font-normal text-[var(--text-tertiary)]">
                            Q.{String(startQ).padStart(2, '0')}–{String(endQ).padStart(2, '0')}
                          </span>
                        </span>
                        <span className="font-mono-tabular text-xs font-semibold text-[var(--text-secondary)]">
                          {b.correct}/{validQ} ({pct}%)
                          {annulled > 0 && <span className="text-[var(--semantic-warning)] ml-1">· -{annulled} anul.</span>}
                        </span>
                      </div>

                      <div className="h-1.5 rounded-full bg-[var(--surface-2)] overflow-hidden">
                        <div className="h-full rounded-full transition-all" style={{ width: `${pct}%`, backgroundColor: areaMeta.color }} />
                      </div>

                      <div className="grid grid-cols-3 gap-3 text-xs">
                        <div>
                          <label className="block text-[var(--text-secondary)] mb-1">Acertos (0–{validQ})</label>
                          <input
                            type="number"
                            min={0}
                            max={validQ}
                            value={b.correct}
                            onChange={(e) => {
                              const val = Math.min(validQ, Math.max(0, Number(e.target.value)));
                              setBlocks((prev) =>
                                prev.map((x, i) =>
                                  i === idx ? { ...x, correct: val, blank: Math.min(x.blank, Math.max(0, validQ - val)) } : x
                                )
                              );
                            }}
                            className="w-full rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] px-3 py-2 font-mono-tabular"
                          />
                        </div>
                        <div>
                          <label className="block text-[var(--text-secondary)] mb-1">Em branco</label>
                          <input
                            type="number"
                            min={0}
                            max={Math.max(0, validQ - b.correct)}
                            value={b.blank}
                            onChange={(e) => {
                              const val = Math.min(Math.max(0, validQ - b.correct), Math.max(0, Number(e.target.value)));
                              setBlocks((prev) => prev.map((x, i) => (i === idx ? { ...x, blank: val } : x)));
                            }}
                            className="w-full rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] px-3 py-2 font-mono-tabular"
                          />
                        </div>
                        <div>
                          <label className="block text-[var(--text-secondary)] mb-1">Anuladas (0–{b.questions})</label>
                          <input
                            type="number"
                            min={0}
                            max={b.questions}
                            value={annulled}
                            onChange={(e) => {
                              const nextAnul = Math.min(b.questions, Math.max(0, Number(e.target.value)));
                              const nextValid = computeEffectiveQuestions(b.questions, nextAnul);
                              setBlocks((prev) =>
                                prev.map((x, i) =>
                                  i === idx
                                    ? {
                                        ...x,
                                        annulled: nextAnul,
                                        correct: Math.min(x.correct, nextValid),
                                        blank: Math.min(x.blank, Math.max(0, nextValid - Math.min(x.correct, nextValid))),
                                      }
                                    : x
                                )
                              );
                            }}
                            className="w-full rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] px-3 py-2 font-mono-tabular"
                          />
                        </div>
                      </div>

                      <GabaritoSheet
                        block={b}
                        startQuestion={startQ}
                        area={b.area}
                        board="UFG"
                        onSendWrongToErrors={(payload) => onSendWrongBatch(currentExam, b.area, payload)}
                        onChange={(nextAnswers) => {
                          const sum = summarizeGabarito(nextAnswers, b.questions, startQ);
                          setBlocks((prev) =>
                            prev.map((x, i) =>
                              i === idx
                                ? {
                                    ...x,
                                    answers: nextAnswers,
                                    answers_json: JSON.stringify(nextAnswers),
                                    annulled: sum.annulled,
                                    correct: Math.min(sum.correct, sum.validQuestions),
                                    blank: Math.min(sum.blank, Math.max(0, sum.validQuestions - sum.correct)),
                                  }
                                : x
                            )
                          );
                        }}
                      />
                    </div>
                  );
                })}

                <button
                  type="button"
                  onClick={() => onSaveBlocks(currentExam, blocks)}
                  className="w-full py-3 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold hover:opacity-90"
                >
                  Salvar acertos e gabarito ({activeShift === 'matutino' ? 'Matutino' : 'Vespertino'})
                </button>
              </div>

              <div className="lg:col-span-5 space-y-4">
                {activeShift === 'matutino' ? (
                  <ConnectedEssayCard
                    title={`Redação UFG ${editionData.edition}`}
                    essay={currentExam.essay}
                    addLabel="Registrar redação UFG (0–24,0)"
                    onOpenModal={() => onOpenEssay(currentExam)}
                    onUploadFiles={onUploadEssayFiles}
                    onDeleteFile={onDeleteEssayFile}
                    onPreviewFile={onPreviewEssayFile}
                    onNavigateEssay={onNavigateEssay}
                  />
                ) : (
                  <div className="rounded-[20px] liquid-glass p-5 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold">Redação UFG (Matutino)</span>
                      <BoardBadge board="UFG" />
                    </div>
                    <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                      Na UFG (Instituto Verbena), a prova de Redação é aplicada junto ao caderno <strong>Matutino</strong> de Linguagens.
                    </p>
                    {editionData.matutino?.essay && (
                      <div className="rounded-xl bg-[var(--surface-2)] p-3 flex items-center justify-between text-xs">
                        <span className="truncate font-medium">{editionData.matutino.essay.theme}</span>
                        <strong className="font-mono-tabular text-[var(--accent)] shrink-0 ml-2">
                          {formatEssayScore(editionData.matutino.essay.total, 24, 'UFG')}
                        </strong>
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={() => onChangeShift('matutino')}
                      className="w-full py-2 rounded-full border border-[var(--border-hairline)] hover:bg-[var(--surface-2)] text-xs font-semibold"
                    >
                      Ir para o caderno Matutino
                    </button>
                  </div>
                )}

                <div className="rounded-[20px] liquid-glass p-5 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold">Caderno de prova & gabarito</span>
                    <label className="cursor-pointer px-3 py-1 rounded-full bg-[var(--surface-2)] hover:bg-[var(--surface-3)] text-xs font-medium flex items-center gap-1 shrink-0">
                      <Upload className="w-3.5 h-3.5" /> Anexar PDF
                      <input
                        type="file"
                        accept=".pdf,.jpg,.jpeg,.png"
                        multiple
                        onChange={(e) => onUploadFile(currentExam.id, e.target.files, 'prova')}
                        className="hidden"
                      />
                    </label>
                  </div>
                  {(currentExam.files ?? []).length === 0 ? (
                    <p className="text-xs text-[var(--text-tertiary)]">Nenhum caderno ou gabarito anexado para este turno.</p>
                  ) : (
                    <div className="space-y-1.5">
                      {currentExam.files!.map((f) => (
                        <div key={f.id} className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-[var(--surface-2)] text-xs">
                          <ApiFileAnchor apiPath={`/api/files/exam/${f.id}`} className="flex items-center gap-2 min-w-0 hover:underline">
                            <FileText className="w-4 h-4 text-[var(--accent)] shrink-0" />
                            <span className="truncate">{f.original_name}</span>
                          </ApiFileAnchor>
                          <button
                            type="button"
                            aria-label={`Remover ${f.original_name}`}
                            onClick={() => onDeleteExamFile(currentExam.id, f.id)}
                            className="p-1 text-[var(--text-tertiary)] hover:text-[var(--semantic-error)] shrink-0"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <MentorCorrectionCard exam={currentExam} />

                <ExamLinkedErrorsCard examId={currentExam.id} />
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

// ---------------- SUB-VIEW: FUVEST EDITION DETAIL (1ª FASE + 2ª FASE D1/D2 + COMPETÊNCIAS ESPECÍFICAS) ----------------
function FuvestEditionDetailView({
  editionData,
  activePhase,
  onChangePhase,
  onBack,
  onSaveBlocks,
  onDiscursiveSaved,
  onUpdateExamMeta,
  onStartChrono,
  onOpenEssay,
  onUploadFile,
  onDeleteExamFile,
  onUploadEssayFiles,
  onDeleteEssayFile,
  onPreviewEssayFile,
  onNavigateEssay,
  onSendWrongBatch,
  onAddMissingPhase,
  onToast,
}: {
  editionData: FuvestPastEdition;
  activePhase: FuvestPhase;
  onChangePhase: (p: FuvestPhase) => void;
  onBack: () => void;
  onSaveBlocks: (exam: Exam, blocks: Exam['blocks']) => Promise<void>;
  onDiscursiveSaved: (updated: Exam) => void;
  onUpdateExamMeta: (
    examId: number,
    patch: {
      delivery_mode?: ExamDeliveryMode;
      fuvest_format?: FuvestFormat;
      fuvest_booklet?: string | null;
      fuvest_career?: string | null;
      fuvest_day2_type?: FuvestDay2Type | null;
    }
  ) => Promise<void>;
  onStartChrono: (exam: Exam) => void;
  onOpenEssay: (exam: Exam) => void;
  onUploadFile: (examId: number, files: FileList | null, kind: ExamFile['kind']) => Promise<void>;
  onDeleteExamFile: (examId: number, fileId: number) => Promise<void>;
  onUploadEssayFiles: (essayId: number, files: FileList | null) => Promise<void>;
  onDeleteEssayFile: (essayId: number, fileId: number) => Promise<void>;
  onPreviewEssayFile: (file: EssayFile) => void;
  onNavigateEssay: (essayId?: number) => void;
  onSendWrongBatch: (exam: Exam, area: ExamArea, payload: GabaritoWrongBatchPayload) => Promise<void>;
  onAddMissingPhase: (phase: FuvestPhase) => Promise<void>;
  onToast: (msg: string, tone?: 'success' | 'error' | 'info') => void;
}) {
  const examByPhase: Record<FuvestPhase, Exam | null> = {
    fase1: editionData.fase1,
    fase2_dia1: editionData.fase2_dia1,
    fase2_dia2: editionData.fase2_dia2,
    competencias_especificas: editionData.competencias,
  };
  const currentExam = examByPhase[activePhase];
  const [blocks, setBlocks] = useState(currentExam?.blocks ?? []);
  const [uploadKind, setUploadKind] = useState<ExamFile['kind']>('prova');
  const [ceInput, setCeInput] = useState('');
  const [bookletInput, setBookletInput] = useState('');
  const [careerInput, setCareerInput] = useState('');

  useEffect(() => {
    setBlocks(currentExam?.blocks ?? []);
    setCeInput(
      currentExam?.blocks?.[0]?.tri_score !== null && currentExam?.blocks?.[0]?.tri_score !== undefined
        ? String(currentExam.blocks[0].tri_score)
        : ''
    );
    setBookletInput(currentExam?.fuvest_booklet || '');
    setCareerInput(currentExam?.fuvest_career || '');
  }, [currentExam]);

  const phaseMetaList: Array<{ key: FuvestPhase; label: string }> = [
    { key: 'fase1', label: '1ª Fase' },
    { key: 'fase2_dia1', label: '2ª Fase · Dia 1' },
    { key: 'fase2_dia2', label: '2ª Fase · Dia 2' },
    { key: 'competencias_especificas', label: 'Competências Específicas' },
  ];

  const f1Score = computeFuvestPhase1Score(blocks);
  const f1Pace =
    currentExam && activePhase === 'fase1' && currentExam.duration_sec > 0 && f1Score.validQuestions > 0
      ? (currentExam.duration_sec / 60 / f1Score.validQuestions).toFixed(2)
      : null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 pb-2 border-b border-[var(--border-hairline)]">
        <div className="flex items-center gap-3">
          <TactileBackButton
            onClick={onBack}
            ariaLabel="Voltar para edições FUVEST"
            variant="arrow"
            className="p-2 rounded-full bg-[var(--surface-1)] border border-[var(--border-hairline)] hover:bg-[var(--surface-2)]"
          />
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: editionData.color }} />
              <h2 className="text-2xl font-display font-bold">FUVEST {editionData.edition}</h2>
              <BoardBadge board="FUVEST" />
              <span className="text-xs font-medium text-[var(--text-secondary)]">
                {editionData.status === 'complete' ? 'Completa' : editionData.status === 'partial' ? 'Parcial' : 'Não feita'}
              </span>
            </div>
            <p className="text-xs text-[var(--text-secondary)] mt-0.5">
              1ª Fase (80/90q · até 5h) · 2ª Fase Dia 1 (discursivas + redação /50 · 4h) · Dia 2 (discursivas · 4h)
            </p>
          </div>
        </div>

        {currentExam && (
          <button
            type="button"
            onClick={() => onStartChrono(currentExam)}
            className="px-4 py-2 rounded-full bg-[#F59E0B] text-slate-950 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap"
          >
            <Play className="w-3.5 h-3.5" /> Cronometrar {activePhase === 'fase1' ? '1ª Fase (5h)' : 'Fase (4h)'}
          </button>
        )}
      </div>

      {/* 4 Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="rounded-[20px] liquid-glass p-4">
          <div className="text-[11px] text-[var(--text-secondary)]">1ª Fase (mín. 30%)</div>
          <div
            className={`text-2xl sm:text-3xl font-mono-tabular font-bold mt-1 ${
              editionData.fase1_percent !== null && editionData.fase1_percent < 30 ? 'text-[var(--semantic-error)]' : ''
            }`}
          >
            {editionData.fase1_percent !== null ? `${editionData.fase1_percent}%` : '—'}
          </div>
          <div className="text-[11px] text-[var(--text-tertiary)] font-mono-tabular mt-0.5">
            {editionData.fase1_correct}/{editionData.fase1_questions} questões
          </div>
        </div>

        <div className="rounded-[20px] liquid-glass p-4">
          <div className="text-[11px] text-[var(--text-secondary)]">2ª Fase Dia 1</div>
          <div className="text-2xl sm:text-3xl font-mono-tabular font-bold mt-1">
            {editionData.d1_total !== null ? editionData.d1_total.toFixed(1).replace('.', ',') : '—'}
            <span className="text-sm text-[var(--text-tertiary)] font-normal">/100</span>
          </div>
          <div className="text-[11px] text-[var(--text-tertiary)] font-mono-tabular mt-0.5">
            Q: {editionData.d1_questions_score ?? '—'}/50 · Red: {editionData.d1_essay_score ?? '—'}/50
          </div>
        </div>

        <div className="rounded-[20px] liquid-glass p-4">
          <div className="text-[11px] text-[var(--text-secondary)]">2ª Fase Dia 2</div>
          <div className="text-2xl sm:text-3xl font-mono-tabular font-bold mt-1">
            {editionData.d2_total !== null ? editionData.d2_total.toFixed(1).replace('.', ',') : '—'}
            <span className="text-sm text-[var(--text-tertiary)] font-normal">/100</span>
          </div>
          <div className="text-[11px] text-[var(--text-tertiary)] font-mono-tabular mt-0.5">
            {editionData.d2_raw_points !== null && editionData.d2_max_points
              ? `${editionData.d2_raw_points.toFixed(1).replace('.', ',')}/${editionData.d2_max_points} pts brutos`
              : 'Sem registro'}
          </div>
        </div>

        <div className="rounded-[20px] liquid-glass p-4">
          <div className="text-[11px] text-[var(--text-secondary)]">Nota Final Estimada</div>
          <div className="text-2xl sm:text-3xl font-mono-tabular font-bold text-[#F59E0B] mt-1">
            {editionData.nota_final_estimada !== null ? editionData.nota_final_estimada.toFixed(2).replace('.', ',') : '—'}
          </div>
          <div className="text-[11px] text-[var(--text-tertiary)] font-mono-tabular mt-0.5">
            {editionData.ce_score !== null ? `Inclui CE: ${editionData.ce_score}/100 (peso 2)` : 'Escala /1000 pontos'}
          </div>
        </div>
      </div>

      {editionData.eliminations.length > 0 && (
        <div className="rounded-[20px] border border-[var(--semantic-error)]/40 bg-[var(--semantic-error)]/10 p-4 space-y-1">
          {editionData.eliminations.map((el, i) => (
            <div key={i} className="flex items-center gap-2 text-xs text-[var(--semantic-error)] font-medium">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{el}</span>
            </div>
          ))}
        </div>
      )}

      {/* Phase Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="p-1 rounded-full bg-[var(--surface-1)] border border-[var(--border-hairline)] text-xs">
          <SegmentedPills
            groupId="fuvest-phase-switcher"
            value={activePhase}
            onChange={(p) => onChangePhase(p)}
            buttonClassName="px-4 py-1.5"
            options={phaseMetaList.map((pm) => {
              const ex = examByPhase[pm.key];
              return {
                value: pm.key,
                label: (
                  <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                    <span>{pm.label}</span>
                    {ex?.status === 'done' && <CheckCircle2 className="w-3.5 h-3.5 text-[var(--semantic-success)]" />}
                  </span>
                ),
              };
            })}
          />
        </div>

        {currentExam && activePhase === 'fase1' && f1Pace && (
          <div className="text-xs font-mono-tabular text-[var(--text-secondary)]">
            Ritmo 1ª Fase: <strong className="text-[#F59E0B]">{f1Pace} min/q</strong> (meta: 3,75)
          </div>
        )}
      </div>

      {!currentExam ? (
        <div className="rounded-[20px] liquid-glass p-6 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h3 className="text-base font-bold">Fase não criada nesta edição</h3>
            <p className="text-xs text-[var(--text-secondary)]">
              {activePhase === 'competencias_especificas'
                ? 'Competências Específicas só são necessárias para carreiras de Artes Cênicas, Artes Visuais e Música.'
                : 'Crie esta fase para registrar acertos, notas discursivas e anexos desta edição.'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onAddMissingPhase(activePhase)}
            className="px-4 py-2 rounded-full bg-[#F59E0B] text-slate-950 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap"
          >
            <Plus className="w-4 h-4" /> Adicionar {phaseMetaList.find((x) => x.key === activePhase)?.label}
          </button>
        </div>
      ) : (
        <div className="space-y-6">
          {/* Meta Toolbar */}
          <div className="rounded-[20px] liquid-glass p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-1.5">
                <span className="font-semibold text-[var(--text-secondary)]">Formato:</span>
                <div className="inline-flex p-0.5 rounded-full bg-[var(--surface-2)] border border-[var(--border-hairline)]">
                  {(['v2027', 'v2028'] as FuvestFormat[]).map((fmt) => (
                    <button
                      key={fmt}
                      type="button"
                      onClick={() => onUpdateExamMeta(currentExam.id, { fuvest_format: fmt })}
                      className={`px-3 py-1 rounded-full font-medium transition-colors ${
                        (currentExam.fuvest_format || 'v2027') === fmt
                          ? 'bg-[#F59E0B] text-slate-950'
                          : 'text-[var(--text-secondary)]'
                      }`}
                    >
                      {fmt === 'v2028' ? 'v2028 (pressuposto)' : 'v2027'}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                <span className="font-semibold text-[var(--text-secondary)]">Caderno:</span>
                <input
                  type="text"
                  value={bookletInput}
                  onChange={(e) => setBookletInput(e.target.value)}
                  onBlur={() => {
                    if (bookletInput !== (currentExam.fuvest_booklet || '')) {
                      onUpdateExamMeta(currentExam.id, { fuvest_booklet: bookletInput.trim() || null });
                    }
                  }}
                  placeholder="V1, S1..."
                  className="w-20 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] px-2.5 py-1"
                />
              </div>

              <div className="flex items-center gap-1.5">
                <span className="font-semibold text-[var(--text-secondary)]">Carreira:</span>
                <input
                  type="text"
                  value={careerInput}
                  onChange={(e) => setCareerInput(e.target.value)}
                  onBlur={() => {
                    if (careerInput !== (currentExam.fuvest_career || '')) {
                      onUpdateExamMeta(currentExam.id, { fuvest_career: careerInput.trim() || null });
                    }
                  }}
                  placeholder="Opcional"
                  className="w-32 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] px-2.5 py-1"
                />
              </div>
            </div>

            <div className="inline-flex p-0.5 rounded-full bg-[var(--surface-2)] border border-[var(--border-hairline)]">
              <button
                type="button"
                onClick={() => onUpdateExamMeta(currentExam.id, { delivery_mode: 'printed' })}
                className={`px-3 py-1 rounded-full flex items-center gap-1 font-medium ${
                  currentExam.delivery_mode !== 'digital' ? 'bg-[var(--accent)] text-[var(--accent-fg)]' : 'text-[var(--text-secondary)]'
                }`}
              >
                <Printer className="w-3 h-3" /> Impresso
              </button>
              <button
                type="button"
                onClick={() => onUpdateExamMeta(currentExam.id, { delivery_mode: 'digital' })}
                className={`px-3 py-1 rounded-full flex items-center gap-1 font-medium ${
                  currentExam.delivery_mode === 'digital' ? 'bg-[var(--accent)] text-[var(--accent-fg)]' : 'text-[var(--text-secondary)]'
                }`}
              >
                <Monitor className="w-3 h-3" /> Digital
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            <div className="lg:col-span-7 space-y-4">
              {activePhase === 'fase1' &&
                blocks.map((b, idx) => {
                  const annulled = b.annulled ?? 0;
                  const validQ = computeEffectiveQuestions(b.questions, annulled);
                  const pct = validQ > 0 ? Math.round((b.correct / validQ) * 100) : 0;
                  return (
                    <div key={b.id} className="rounded-[20px] liquid-glass p-5 space-y-4">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-bold">1ª Fase — Conhecimentos Gerais (Q.01–{b.questions})</span>
                        <span className={`font-mono-tabular text-xs font-bold ${pct < 30 ? 'text-[var(--semantic-error)]' : 'text-[#F59E0B]'}`}>
                          {b.correct}/{validQ} ({pct}%)
                        </span>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                        <div>
                          <label className="block text-[var(--text-secondary)] mb-1">Nº de questões (80/90)</label>
                          <input
                            type="number"
                            min={10}
                            max={120}
                            value={b.questions}
                            onChange={(e) => {
                              const nextQ = Math.max(10, Math.min(120, Number(e.target.value) || 80));
                              const nextValid = computeEffectiveQuestions(nextQ, b.annulled ?? 0);
                              setBlocks((prev) =>
                                prev.map((x, i) =>
                                  i === idx ? { ...x, questions: nextQ, correct: Math.min(x.correct, nextValid) } : x
                                )
                              );
                            }}
                            className="w-full rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] px-3 py-2 font-mono-tabular"
                          />
                        </div>
                        <div>
                          <label className="block text-[var(--text-secondary)] mb-1">Acertos (0–{validQ})</label>
                          <input
                            type="number"
                            min={0}
                            max={validQ}
                            value={b.correct}
                            onChange={(e) => {
                              const val = Math.min(validQ, Math.max(0, Number(e.target.value)));
                              setBlocks((prev) => prev.map((x, i) => (i === idx ? { ...x, correct: val } : x)));
                            }}
                            className="w-full rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] px-3 py-2 font-mono-tabular"
                          />
                        </div>
                        <div>
                          <label className="block text-[var(--text-secondary)] mb-1">Em branco</label>
                          <input
                            type="number"
                            min={0}
                            max={Math.max(0, validQ - b.correct)}
                            value={b.blank}
                            onChange={(e) => {
                              const val = Math.min(Math.max(0, validQ - b.correct), Math.max(0, Number(e.target.value)));
                              setBlocks((prev) => prev.map((x, i) => (i === idx ? { ...x, blank: val } : x)));
                            }}
                            className="w-full rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] px-3 py-2 font-mono-tabular"
                          />
                        </div>
                        <div>
                          <label className="block text-[var(--text-secondary)] mb-1">Anuladas</label>
                          <input
                            type="number"
                            min={0}
                            max={b.questions}
                            value={annulled}
                            onChange={(e) => {
                              const nextAnul = Math.min(b.questions, Math.max(0, Number(e.target.value)));
                              const nextValid = computeEffectiveQuestions(b.questions, nextAnul);
                              setBlocks((prev) =>
                                prev.map((x, i) =>
                                  i === idx ? { ...x, annulled: nextAnul, correct: Math.min(x.correct, nextValid) } : x
                                )
                              );
                            }}
                            className="w-full rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] px-3 py-2 font-mono-tabular"
                          />
                        </div>
                      </div>

                      <GabaritoSheet
                        block={b}
                        startQuestion={1}
                        area={b.area}
                        board="FUVEST"
                        onSendWrongToErrors={(payload) => onSendWrongBatch(currentExam, b.area, payload)}
                        onChange={(nextAnswers) => {
                          const sum = summarizeGabarito(nextAnswers, b.questions, 1);
                          setBlocks((prev) =>
                            prev.map((x, i) =>
                              i === idx
                                ? {
                                    ...x,
                                    answers: nextAnswers,
                                    answers_json: JSON.stringify(nextAnswers),
                                    annulled: sum.annulled,
                                    correct: Math.min(sum.correct, sum.validQuestions),
                                    blank: Math.min(sum.blank, Math.max(0, sum.validQuestions - sum.correct)),
                                  }
                                : x
                            )
                          );
                        }}
                      />

                      <button
                        type="button"
                        onClick={() => onSaveBlocks(currentExam, blocks)}
                        className="w-full py-3 rounded-full bg-[#F59E0B] text-slate-950 text-xs font-semibold hover:opacity-90"
                      >
                        Salvar acertos e gabarito da 1ª Fase
                      </button>
                    </div>
                  );
                })}

              {(activePhase === 'fase2_dia1' || activePhase === 'fase2_dia2') && (
                <FuvestDiscursiveEditor
                  exam={currentExam}
                  onSaved={onDiscursiveSaved}
                  onToast={onToast}
                />
              )}

              {activePhase === 'competencias_especificas' && (
                <div className="rounded-[20px] liquid-glass p-5 space-y-4">
                  <div>
                    <h3 className="text-sm font-bold">Competências Específicas (Artes Cênicas, Visuais e Música)</h3>
                    <p className="text-xs text-[var(--text-secondary)]">
                      Nota única de 0 a 100 · Eliminatória abaixo de 50 pontos · Entra com peso 2 na Nota Final.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    <input
                      type="number"
                      min={0}
                      max={100}
                      step="0.5"
                      value={ceInput}
                      onChange={(e) => setCeInput(e.target.value)}
                      placeholder="Nota 0–100"
                      className="w-36 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] px-3 py-2 font-mono-tabular text-sm"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const val = ceInput.trim() === '' ? null : Math.max(0, Math.min(100, Number(ceInput)));
                        const nextBlocks = blocks.map((b, i) => (i === 0 ? { ...b, tri_score: val } : b));
                        onSaveBlocks(currentExam, nextBlocks);
                      }}
                      className="px-4 py-2 rounded-full bg-[#F59E0B] text-slate-950 text-xs font-semibold"
                    >
                      Salvar Competências Específicas
                    </button>
                  </div>
                  {ceInput !== '' && Number(ceInput) < 50 && (
                    <div className="rounded-xl border border-[var(--semantic-error)]/40 bg-[var(--semantic-error)]/10 p-3 text-xs text-[var(--semantic-error)] flex items-center gap-2">
                      <AlertTriangle className="w-4 h-4 shrink-0" />
                      <span>Nota inferior a 50 pontos elimina o candidato em Competências Específicas.</span>
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="lg:col-span-5 space-y-4">
              {activePhase === 'fase2_dia1' && (
                <ConnectedEssayCard
                  title={`Redação FUVEST ${editionData.edition} (0–50 · estimativa)`}
                  essay={currentExam.essay}
                  addLabel="Criar redação desta prova"
                  onOpenModal={() => onOpenEssay(currentExam)}
                  onUploadFiles={onUploadEssayFiles}
                  onDeleteFile={onDeleteEssayFile}
                  onPreviewFile={onPreviewEssayFile}
                  onNavigateEssay={onNavigateEssay}
                />
              )}

              <div className="rounded-[20px] liquid-glass p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-sm font-semibold">Anexos desta fase</span>
                  <div className="flex items-center gap-1.5">
                    <select
                      aria-label="Tipo de anexo FUVEST"
                      value={uploadKind}
                      onChange={(e) => setUploadKind(e.target.value as ExamFile['kind'])}
                      className="rounded-lg bg-[var(--surface-2)] border border-[var(--border-hairline)] px-2 py-1 text-[11px]"
                    >
                      <option value="prova">Prova</option>
                      <option value="gabarito">Gabarito</option>
                      <option value="grade_resposta">Grade de respostas</option>
                      <option value="resolucao">Minha resolução</option>
                      <option value="comentarios_banca">Comentários da banca</option>
                    </select>
                    <label className="cursor-pointer px-3 py-1 rounded-full bg-[var(--surface-2)] hover:bg-[var(--surface-3)] text-xs font-medium flex items-center gap-1 shrink-0">
                      <Upload className="w-3.5 h-3.5" /> Anexar
                      <input
                        type="file"
                        accept=".pdf,.jpg,.jpeg,.png"
                        multiple
                        onChange={(e) => onUploadFile(currentExam.id, e.target.files, uploadKind)}
                        className="hidden"
                      />
                    </label>
                  </div>
                </div>
                {(currentExam.files ?? []).length === 0 ? (
                  <p className="text-xs text-[var(--text-tertiary)]">Nenhum caderno, grade ou resolução anexada para esta fase.</p>
                ) : (
                  <div className="space-y-1.5">
                    {currentExam.files!.map((f) => (
                      <div key={f.id} className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-[var(--surface-2)] text-xs">
                        <ApiFileAnchor apiPath={`/api/files/exam/${f.id}`} className="flex items-center gap-2 min-w-0 hover:underline">
                          <FileText className="w-4 h-4 text-[#F59E0B] shrink-0" />
                          <span className="truncate">{f.original_name}</span>
                          <span className="text-[10px] text-[var(--text-tertiary)] shrink-0">({f.kind})</span>
                        </ApiFileAnchor>
                        <button
                          type="button"
                          aria-label={`Remover ${f.original_name}`}
                          onClick={() => onDeleteExamFile(currentExam.id, f.id)}
                          className="p-1 text-[var(--text-tertiary)] hover:text-[var(--semantic-error)] shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <MentorCorrectionCard exam={currentExam} />

              <ExamLinkedErrorsCard examId={currentExam.id} />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}


// ---------------- LIGHTBOX: PREVIEW ESSAY PHOTO OR PDF ----------------
function EssayFileLightbox({
  file,
  zoom,
  rotate,
  onZoomIn,
  onZoomOut,
  onRotate,
  onClose,
}: {
  file: EssayFile | null;
  zoom: number;
  rotate: number;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onRotate: () => void;
  onClose: () => void;
}) {
  const isPdf = file?.mime === 'application/pdf';
  return (
    <SpringModal
      open={Boolean(file)}
      onClose={onClose}
      ariaLabel="Visualizar anexo da redação"
      zIndexClass="z-[85]"
      panelClassName="w-full max-w-4xl h-[86vh] rounded-[24px] liquid-modal flex flex-col overflow-hidden"
    >
      {file && (
        <div className="flex flex-col flex-1 min-h-0 overflow-hidden">
          <div className="px-5 py-3 border-b border-[var(--border-hairline)] flex items-center justify-between gap-3 text-xs shrink-0">
            <span className="font-semibold truncate">{file.original_name}</span>
            <div className="flex items-center gap-1.5 shrink-0">
              {!isPdf && (
                <>
                  <button type="button" onClick={onZoomOut} className="p-1.5 rounded-full hover:bg-[var(--surface-2)]"><ZoomOut className="w-4 h-4" /></button>
                  <button type="button" onClick={onZoomIn} className="p-1.5 rounded-full hover:bg-[var(--surface-2)]"><ZoomIn className="w-4 h-4" /></button>
                  <button type="button" onClick={onRotate} className="p-1.5 rounded-full hover:bg-[var(--surface-2)]"><RotateCw className="w-4 h-4" /></button>
                </>
              )}
              <ApiFileAnchor
                apiPath={`/api/files/essay/${file.id}?download=1`}
                download
                downloadFilename={file.original_name}
                className="p-1.5 rounded-full hover:bg-[var(--surface-2)]"
                title="Baixar"
              >
                <Download className="w-4 h-4" />
              </ApiFileAnchor>
              <button type="button" aria-label="Fechar anexo" onClick={onClose} className="p-1.5 rounded-full hover:bg-[var(--surface-2)]">
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
          <div className="flex-1 overflow-auto flex items-center justify-center bg-[var(--bg-base)] p-4">
            {isPdf ? (
              <ApiFileIframe title={file.original_name} apiPath={`/api/files/essay/${file.id}`} className="w-full h-full rounded-xl border-0" />
            ) : (
              <ApiFileImage
                apiPath={`/api/files/essay/${file.id}`}
                alt={file.original_name}
                style={{ transform: `scale(${zoom}) rotate(${rotate}deg)` }}
                className="max-w-full max-h-full object-contain transition-transform"
              />
            )}
          </div>
        </div>
      )}
    </SpringModal>
  );
}
