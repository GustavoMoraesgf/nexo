import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  BookOpen,
  Check,
  CheckCheck,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Columns,
  Edit3,
  Eye,
  FileText,
  Globe,
  Layers,
  LayoutList,
  PenLine,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Send,
  Sparkles,
  Strikethrough,
  Trash2,
  X,
} from 'lucide-react';
import { api, ApiError } from '../lib/api';
import { useApiBinaryUrl } from '../lib/localFiles';
import { getQuestionDifficultyMeta, getQuestionPedagogicalLabel } from '../shared/rules';
import type {
  Exam,
  ExamFile,
  ExamQuestion,
  ExamQuestionJob,
  FlashcardDeck,
  GabaritoChoice,
  PracticeFile,
  QuestionAlternative,
  QuestionBankStats,
  QuestionDifficulty,
  QuestionLanguage,
  QuestionTranscriptionStatus,
} from '../shared/types';
import { useAppStore } from '../stores/useAppStore';
import { SpringModal } from './MotionPrimitives';
import { LiquidSelect } from './LiquidSelect';
import { TopicSelector } from './TopicSelector';
import { QuestionTrainModal } from './QuestionTrainModal';
import { CroppedQuestionVisual, QuestionContentView } from './QuestionContentView';

const UNSUPPORTED_BOARDS = new Set(['UNIRV', 'UFG', 'FUVEST']);
const UNSUPPORTED_SESSION_KINDS = new Set(['unirv_past', 'ufg_past', 'fuvest_past']);

const GEMINI_NOTICE_STORAGE_KEY = 'eh_qb_gemini_notice_dismissed';

// Referências constantes para evitar loops infinitos de useEffect quando props opcionais não são passadas
const EMPTY_EXAM_FILES: ExamFile[] = [];
const EMPTY_PRACTICE_FILES: PracticeFile[] = [];

const SOURCE_LABELS: Record<string, string> = {
  estimada: 'Estimada',
  ia: 'IA',
  historico: 'Histórico',
  manual: 'Manual',
};

const LETTERS: Array<'A' | 'B' | 'C' | 'D' | 'E'> = ['A', 'B', 'C', 'D', 'E'];

interface QuestionBankPanelProps {
  examId?: number;
  examBoard?: string | null;
  sessionKind?: string | null;
  files?: ExamFile[];
  officialAnswers?: Exam['official_answers'];
  practiceFileId?: number;
  practiceFiles?: PracticeFile[];
  syllabusKey?: string;
  foreignLanguage?: string | null;
  bookletColor?: string | null;
  autoTranscribeEnabled?: boolean;
  onToggleAutoTranscribe?: (value: boolean) => void;
  onForeignLanguageChanged?: (lang: 'Inglês' | 'Espanhol') => void;
  onQuestionsChanged?: () => void;
  onQuestionsLoaded?: (questions: ExamQuestion[]) => void;
  onRequestAttachGabarito?: () => void;
  title?: string;
  compact?: boolean;
  sectionId?: string;
}

function FileViewerFrame({
  apiPath,
  pageNumber,
  title,
  mime,
  tall = false,
}: {
  apiPath: string;
  pageNumber?: number | null;
  title: string;
  mime?: string | null;
  tall?: boolean;
}) {
  const baseUrl = useApiBinaryUrl(apiPath);
  const heightCls = tall ? 'h-[72vh]' : 'h-[65vh]';
  if (!baseUrl) {
    return (
      <div
        className={`w-full ${heightCls} rounded-xl bg-[var(--surface-2)] flex items-center justify-center text-xs text-[var(--text-tertiary)]`}
      >
        Carregando arquivo...
      </div>
    );
  }
  if (mime && mime.startsWith('image/')) {
    return (
      <div
        className={`w-full ${heightCls} overflow-auto rounded-xl border border-[var(--border-hairline)] bg-black/40 p-2 flex items-center justify-center`}
      >
        <img src={baseUrl} alt={title} className="max-w-full max-h-full rounded-lg object-contain" />
      </div>
    );
  }
  const src = pageNumber && pageNumber > 0 ? `${baseUrl}#page=${pageNumber}` : baseUrl;
  return (
    <iframe
      title={title}
      src={src}
      className={`w-full ${heightCls} rounded-xl border border-[var(--border-hairline)] bg-white`}
    />
  );
}

export function QuestionBankPanel({
  examId,
  examBoard = null,
  sessionKind = null,
  files = EMPTY_EXAM_FILES,
  officialAnswers,
  practiceFileId,
  practiceFiles = EMPTY_PRACTICE_FILES,
  syllabusKey,
  foreignLanguage = null,
  bookletColor = null,
  autoTranscribeEnabled,
  onToggleAutoTranscribe,
  onForeignLanguageChanged,
  onQuestionsChanged,
  onQuestionsLoaded,
  onRequestAttachGabarito,
  title = 'Banco de Questões · IA',
  compact = false,
  sectionId,
}: QuestionBankPanelProps) {
  const isUnsupported =
    (examBoard && UNSUPPORTED_BOARDS.has(examBoard.toUpperCase())) ||
    (sessionKind && UNSUPPORTED_SESSION_KINDS.has(sessionKind.toLowerCase()));

  const { pushToast, bumpData, dataVersion } = useAppStore();

  const [questions, setQuestions] = useState<ExamQuestion[]>([]);
  const [jobs, setJobs] = useState<ExamQuestionJob[]>([]);
  const [stats, setStats] = useState<QuestionBankStats | null>(null);
  const [dailyGeminiCalls, setDailyGeminiCalls] = useState<number | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [transcribing, setTranscribing] = useState<boolean>(false);
  const [retryingMissing, setRetryingMissing] = useState<boolean>(false);
  const [swappingLanguage, setSwappingLanguage] = useState<boolean>(false);

  // First-time disclosure banner
  const [noticeDismissed, setNoticeDismissed] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(GEMINI_NOTICE_STORAGE_KEY) === '1';
    } catch {
      return false;
    }
  });

  // Navigation & view mode
  const [viewMode, setViewMode] = useState<'single' | 'list'>('single');
  const [activeIndex, setActiveIndex] = useState<number>(0);
  const [listPage, setListPage] = useState<number>(0);
  const [showAllNavNums, setShowAllNavNums] = useState<boolean>(false);

  // Filters
  const [filterDiff, setFilterDiff] = useState<'' | QuestionDifficulty>('');
  const [filterArea, setFilterArea] = useState<string>('');
  const [filterLanguage, setFilterLanguage] = useState<'' | QuestionLanguage>('');
  const [filterStatus, setFilterStatus] = useState<
    'all' | 'needs_review' | 'conferida' | 'wrong' | 'unanswered'
  >('all');
  const [searchQuery, setSearchQuery] = useState<string>('');

  // File target selection
  const eligibleExamFiles = useMemo(
    () => files.filter((f) => f.kind === 'prova' || f.kind === 'gabarito'),
    [files]
  );
  const [selectedTargetFileId, setSelectedTargetFileId] = useState<string>('');
  const selectedTargetRef = useRef<string>('');
  selectedTargetRef.current = selectedTargetFileId;

  const practiceFilesKey = useMemo(
    () => practiceFiles.map((pf) => `${pf.id}:${pf.updated_at}`).join(','),
    [practiceFiles]
  );
  const practiceFilesRef = useRef<PracticeFile[]>(practiceFiles);
  practiceFilesRef.current = practiceFiles;

  // Card states
  const [expandedSupportIds, setExpandedSupportIds] = useState<Record<number, boolean>>({});
  const [selectedIds, setSelectedIds] = useState<Record<number, boolean>>({});
  const [bulkSending, setBulkSending] = useState<boolean>(false);

  // Portal Mode: Consultar / Gabarito (default) vs Responder Prova (interactive)
  const [portalMode, setPortalMode] = useState<'gabarito' | 'solve'>('gabarito');
  const solveStorageKey = useMemo(
    () =>
      examId
        ? `eh_qb_solve_exam_${examId}`
        : practiceFileId
          ? `eh_qb_solve_pf_${practiceFileId}`
          : null,
    [examId, practiceFileId]
  );
  const [draftChoices, setDraftChoices] = useState<Record<number, GabaritoChoice>>({});
  const [confirmedAnswers, setConfirmedAnswers] = useState<
    Record<number, { choice: GabaritoChoice; isGuess: boolean }>
  >({});
  const [strikedAlternatives, setStrikedAlternatives] = useState<Record<number, GabaritoChoice[]>>({});
  const [strikedStatements, setStrikedStatements] = useState<Record<number, boolean>>({});
  const [solveGuessFlags, setSolveGuessFlags] = useState<Record<number, boolean>>({});
  const [solvePhase, setSolvePhase] = useState<'answering' | 'reviewed'>('answering');
  const [solveNavFilter, setSolveNavFilter] = useState<'all' | 'pending' | 'confirmed' | 'wrong' | 'correct'>('all');
  const [submittingExamAnswers, setSubmittingExamAnswers] = useState<boolean>(false);
  const [solveResultSummary, setSolveResultSummary] = useState<{
    submitted: number;
    correct: number;
    wrong: number;
    annulled: number;
    ungraded: number;
    accuracyPct: number | null;
  } | null>(null);
  const notifiedJobStateRef = useRef<Set<string>>(new Set());

  // Hydrate / reset solve draft when switching exam
  useEffect(() => {
    if (!solveStorageKey) {
      setDraftChoices({});
      setConfirmedAnswers({});
      setStrikedAlternatives({});
      setStrikedStatements({});
      setSolveGuessFlags({});
      setSolvePhase('answering');
      setSolveResultSummary(null);
      return;
    }
    try {
      const raw = window.localStorage.getItem(solveStorageKey);
      if (raw) {
        const parsed = JSON.parse(raw) as {
          draftChoices?: Record<number, GabaritoChoice>;
          confirmedAnswers?: Record<number, { choice: GabaritoChoice; isGuess: boolean }>;
          strikedAlternatives?: Record<number, GabaritoChoice[]>;
          strikedStatements?: Record<number, boolean>;
          solveGuessFlags?: Record<number, boolean>;
          solvePhase?: 'answering' | 'reviewed';
          solveResultSummary?: typeof solveResultSummary;
        };
        setDraftChoices(parsed.draftChoices ?? {});
        setConfirmedAnswers(parsed.confirmedAnswers ?? {});
        setStrikedAlternatives(parsed.strikedAlternatives ?? {});
        setStrikedStatements(parsed.strikedStatements ?? {});
        setSolveGuessFlags(parsed.solveGuessFlags ?? {});
        setSolvePhase(parsed.solvePhase === 'reviewed' ? 'reviewed' : 'answering');
        setSolveResultSummary(parsed.solveResultSummary ?? null);
        return;
      }
    } catch {
      // ignore corrupt storage
    }
    setDraftChoices({});
    setConfirmedAnswers({});
    setStrikedAlternatives({});
    setStrikedStatements({});
    setSolveGuessFlags({});
    setSolvePhase('answering');
    setSolveResultSummary(null);
  }, [solveStorageKey]);

  // Persist solve session progress locally
  useEffect(() => {
    if (!solveStorageKey) return;
    try {
      window.localStorage.setItem(
        solveStorageKey,
        JSON.stringify({
          draftChoices,
          confirmedAnswers,
          strikedAlternatives,
          strikedStatements,
          solveGuessFlags,
          solvePhase,
          solveResultSummary,
        })
      );
    } catch {
      // ignore quota failures
    }
  }, [
    solveStorageKey,
    draftChoices,
    confirmedAnswers,
    strikedAlternatives,
    strikedStatements,
    solveGuessFlags,
    solvePhase,
    solveResultSummary,
  ]);

  // Inline quick editor
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editDraft, setEditDraft] = useState<{
    question_number: string;
    official_answer: '' | 'A' | 'B' | 'C' | 'D' | 'E';
    language: '' | QuestionLanguage;
    statement: string;
    support_text: string;
    visual_description: string;
  }>({
    question_number: '',
    official_answer: '',
    language: '',
    statement: '',
    support_text: '',
    visual_description: '',
  });
  const [savingEdit, setSavingEdit] = useState<boolean>(false);

  // Foreign language prompt before transcribing ENEM Day 1 / dual-language files
  const [languagePromptReprocess, setLanguagePromptReprocess] = useState<boolean | null>(null);
  const [activeForeignLanguage, setActiveForeignLanguage] = useState<string | null>(foreignLanguage);

  useEffect(() => {
    setActiveForeignLanguage(foreignLanguage);
  }, [foreignLanguage]);

  // "Modo conferir" side-by-side verification modal
  const [verifyIndex, setVerifyIndex] = useState<number | null>(null);
  const [verifyDraft, setVerifyDraft] = useState<{
    question_number: string;
    official_answer: '' | 'A' | 'B' | 'C' | 'D' | 'E';
    language: '' | QuestionLanguage;
    difficulty: QuestionDifficulty;
    syllabus_key: string | null;
    support_text: string;
    statement: string;
    visual_description: string;
    alternatives: QuestionAlternative[];
  } | null>(null);
  const [savingVerify, setSavingVerify] = useState<boolean>(false);

  // Manual question creation modal (fallback when Gemini key missing / user wants manual entry)
  const [manualModalOpen, setManualModalOpen] = useState<boolean>(false);
  const [manualDraft, setManualDraft] = useState<{
    question_number: string;
    area: string;
    language: '' | QuestionLanguage;
    difficulty: QuestionDifficulty;
    official_answer: '' | 'A' | 'B' | 'C' | 'D' | 'E';
    syllabus_key: string | null;
    support_text: string;
    statement: string;
    alternatives: Array<{ letter: 'A' | 'B' | 'C' | 'D' | 'E'; text: string }>;
  }>({
    question_number: '',
    area: '',
    language: '',
    difficulty: 'media',
    official_answer: '',
    syllabus_key: syllabusKey ?? null,
    support_text: '',
    statement: '',
    alternatives: LETTERS.map((letter) => ({ letter, text: '' })),
  });
  const [savingManual, setSavingManual] = useState<boolean>(false);

  // Custom Flashcard modal
  const [flashcardQuestion, setFlashcardQuestion] = useState<ExamQuestion | null>(null);
  const [flashcardDecks, setFlashcardDecks] = useState<FlashcardDeck[]>([]);
  const [flashcardDeckId, setFlashcardDeckId] = useState<string>('');
  const [flashcardFront, setFlashcardFront] = useState<string>('');
  const [flashcardBack, setFlashcardBack] = useState<string>('');
  const [flashcardExplanation, setFlashcardExplanation] = useState<string>('');
  const [savingFlashcard, setSavingFlashcard] = useState<boolean>(false);

  // Modals: Training & File Preview
  const [trainOpen, setTrainOpen] = useState<boolean>(false);
  const [trainInitialQuestionId, setTrainInitialQuestionId] = useState<number | null>(null);
  const [previewTarget, setPreviewTarget] = useState<{
    apiPath: string;
    page?: number | null;
    title: string;
    mime?: string | null;
  } | null>(null);

  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // Sync default selected file safely without triggering reload loops
  useEffect(() => {
    if (examId) {
      if (eligibleExamFiles.length === 0) {
        if (selectedTargetFileId !== '') setSelectedTargetFileId('');
        return;
      }
      const stillExists = eligibleExamFiles.some((f) => String(f.id) === selectedTargetFileId);
      if (!stillExists) {
        const preferProva = eligibleExamFiles.find((f) => f.kind === 'prova') ?? eligibleExamFiles[0];
        setSelectedTargetFileId(String(preferProva.id));
      }
    } else if (practiceFileId) {
      const next = String(practiceFileId);
      if (selectedTargetFileId !== next) setSelectedTargetFileId(next);
    } else if (practiceFiles.length > 0) {
      const stillExists = practiceFiles.some((f) => String(f.id) === selectedTargetFileId);
      if (!stillExists) {
        setSelectedTargetFileId(String(practiceFiles[0].id));
      }
    } else if (selectedTargetFileId !== '') {
      setSelectedTargetFileId('');
    }
  }, [examId, eligibleExamFiles, practiceFileId, practiceFiles, selectedTargetFileId]);

  const onQuestionsLoadedRef = useRef(onQuestionsLoaded);
  onQuestionsLoadedRef.current = onQuestionsLoaded;

  const loadQuestions = useCallback(async () => {
    if (isUnsupported) return;
    setLoading(true);
    try {
      if (examId) {
        const res = await api.get<{
          questions: ExamQuestion[];
          jobs: ExamQuestionJob[];
          stats: QuestionBankStats;
          dailyGeminiCalls?: number;
        }>(`/exams/${examId}/questions`);
        if (!mountedRef.current) return;
        const list = Array.isArray(res.questions) ? res.questions : [];
        setQuestions(list);
        onQuestionsLoadedRef.current?.(list);
        setJobs(Array.isArray(res.jobs) ? res.jobs : []);
        setStats(res.stats ?? null);
        if (typeof res.dailyGeminiCalls === 'number') {
          setDailyGeminiCalls(res.dailyGeminiCalls);
        } else if (typeof res.stats?.dailyGeminiCalls === 'number') {
          setDailyGeminiCalls(res.stats.dailyGeminiCalls);
        }
      } else {
        const params = new URLSearchParams();
        if (practiceFileId) params.set('practice_file_id', String(practiceFileId));
        else if (syllabusKey) params.set('syllabus_key', syllabusKey);
        else params.set('source_kind', 'practice');
        const list = await api.get<ExamQuestion[]>(`/questions?${params.toString()}`);
        if (!mountedRef.current) return;
        const safeList = Array.isArray(list) ? list : [];
        setQuestions(safeList);
        onQuestionsLoadedRef.current?.(safeList);

        const targetId = practiceFileId ?? Number(selectedTargetRef.current || 0);
        if (Number.isFinite(targetId) && targetId > 0) {
          const st = await api
            .get<{ job: ExamQuestionJob | null; dailyGeminiCalls?: number }>(
              `/question-transcribe/status/${targetId}?kind=practice_file`
            )
            .catch(() => ({ job: null, dailyGeminiCalls: undefined }));
          if (mountedRef.current) {
            setJobs(st.job ? [st.job] : []);
            if (typeof st.dailyGeminiCalls === 'number') {
              setDailyGeminiCalls(st.dailyGeminiCalls);
            }
          }
        } else {
          setJobs(
            practiceFilesRef.current.map((pf) => pf.job).filter((j): j is ExamQuestionJob => Boolean(j))
          );
        }
      }
    } catch {
      // keep calm on transient read failures
    } finally {
      if (mountedRef.current) {
        setLoading(false);
      }
    }
  }, [isUnsupported, examId, practiceFileId, syllabusKey, practiceFilesKey]);

  // Refresh strictly on mount / key entity change / dataVersion bump (zero idle background polling)
  useEffect(() => {
    void loadQuestions();
  }, [loadQuestions, dataVersion]);

  const notifyJobOutcomeOnce = useCallback(
    (job: ExamQuestionJob) => {
      const key = `${job.target_kind}:${job.target_id}:${job.status}:${job.updated_at}`;
      if (notifiedJobStateRef.current.has(key)) return;
      notifiedJobStateRef.current.add(key);
      if (job.status === 'error') {
        pushToast({
          message: job.error_message || 'Não foi possível concluir a transcrição com Gemini.',
          tone: 'error',
        });
      } else if (job.status === 'done') {
        pushToast({
          message:
            job.detected_kind === 'gabarito_oficial'
              ? `Gabarito extraído: ${job.questions_extracted} resposta(s) aplicada(s).`
              : `Transcrição concluída: ${job.questions_extracted} questão(ões) processada(s).`,
          tone: 'success',
        });
      }
    },
    [pushToast]
  );

  // Automatic real-time progress watcher ONLY while at least one job is queued/processing
  const runningJobsKey = useMemo(
    () =>
      jobs
        .filter((j) => j.status === 'queued' || j.status === 'processing')
        .map((j) => `${j.target_kind}:${j.target_id}`)
        .join(','),
    [jobs]
  );

  useEffect(() => {
    if (!runningJobsKey || isUnsupported) return;
    const targets = runningJobsKey.split(',').map((entry) => {
      const [tk, tid] = entry.split(':');
      return { kind: tk as 'exam_file' | 'practice_file', id: Number(tid) };
    });

    let cancelled = false;
    let lastExtractedSum = jobs.reduce((acc, j) => acc + (j.questions_extracted ?? 0), 0);

    const tick = async () => {
      if (cancelled || !mountedRef.current) return;
      let anyUpdated = false;
      let anyFinished = false;
      let nextExtractedSum = 0;

      for (const t of targets) {
        if (!t.id || cancelled) continue;
        try {
          const st = await api.get<{
            job: ExamQuestionJob | null;
            dailyGeminiCalls?: number;
          }>(`/question-transcribe/status/${t.id}?kind=${t.kind}`);
          if (cancelled || !mountedRef.current) return;
          if (typeof st.dailyGeminiCalls === 'number') {
            setDailyGeminiCalls(st.dailyGeminiCalls);
          }
          if (st.job) {
            nextExtractedSum += st.job.questions_extracted ?? 0;
            setJobs((prev) => {
              const rest = prev.filter((j) => !(j.target_kind === t.kind && j.target_id === t.id));
              return [st.job!, ...rest];
            });
            anyUpdated = true;
            if (st.job.status === 'done' || st.job.status === 'error') {
              anyFinished = true;
              notifyJobOutcomeOnce(st.job);
            }
          }
        } catch {
          // ignore transient poll glitch
        }
      }

      if (cancelled || !mountedRef.current) return;
      if (anyFinished || (anyUpdated && nextExtractedSum > lastExtractedSum)) {
        lastExtractedSum = nextExtractedSum;
        await loadQuestions();
        if (anyFinished) {
          onQuestionsChanged?.();
          bumpData();
        }
      }
    };

    const intervalId = window.setInterval(() => {
      void tick();
    }, 1200);

    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
    };
  }, [runningJobsKey, isUnsupported, loadQuestions, onQuestionsChanged, bumpData, notifyJobOutcomeOnce]);

  // Bounded wait ONLY after user manually clicks a transcription button so results appear smoothly
  const waitBrieflyForJob = useCallback(
    async (kind: 'exam_file' | 'practice_file', targetId: number) => {
      let lastExtracted = -1;
      for (let attempt = 0; attempt < 120; attempt++) {
        await new Promise((r) => setTimeout(r, 1200));
        if (!mountedRef.current) return;
        try {
          const st = await api.get<{
            job: ExamQuestionJob | null;
            dailyGeminiCalls?: number;
          }>(`/question-transcribe/status/${targetId}?kind=${kind}`);
          if (!mountedRef.current) return;
          if (typeof st.dailyGeminiCalls === 'number') {
            setDailyGeminiCalls(st.dailyGeminiCalls);
          }
          if (st.job) {
            setJobs((prev) => {
              const rest = prev.filter((j) => !(j.target_kind === kind && j.target_id === targetId));
              return [st.job!, ...rest];
            });
            if (st.job.questions_extracted !== lastExtracted && st.job.questions_extracted > 0) {
              lastExtracted = st.job.questions_extracted;
              await loadQuestions();
            }
          }
          if (!st.job || st.job.status === 'done' || st.job.status === 'error') {
            await loadQuestions();
            bumpData();
            onQuestionsChanged?.();
            if (st.job) {
              notifyJobOutcomeOnce(st.job);
            }
            return;
          }
        } catch {
          return;
        }
      }
    },
    [loadQuestions, bumpData, onQuestionsChanged, notifyJobOutcomeOnce]
  );

  const executeTranscribe = async (reprocess: boolean, overrideLang?: string | null) => {
    const kind = examId ? 'exam_file' : 'practice_file';
    const targetId = Number(selectedTargetFileId || practiceFileId || 0);
    if (!targetId) {
      pushToast({ message: 'Anexe ou selecione um arquivo PDF ou imagem primeiro.', tone: 'warning' });
      return;
    }

    setTranscribing(true);
    try {
      const res = await api.post<{ status?: string; skippedCache?: boolean }>(
        `/question-transcribe/${kind}/${targetId}`,
        {
          reprocess,
          foreign_language: overrideLang !== undefined ? overrideLang : activeForeignLanguage ?? null,
        }
      );
      if (res?.skippedCache) {
        pushToast({ message: 'Arquivo já transcrito pelo Gemini (cache ativo).', tone: 'info' });
        await loadQuestions();
        onQuestionsChanged?.();
      } else {
        pushToast({
          message: reprocess
            ? 'Retranscrição com Gemini iniciada...'
            : 'Transcrição com Gemini iniciada...',
          tone: 'success',
        });
        await waitBrieflyForJob(kind, targetId);
      }
    } catch (err) {
      pushToast({
        message: err instanceof ApiError ? err.message : 'Não foi possível iniciar a transcrição.',
        tone: 'error',
      });
    } finally {
      if (mountedRef.current) {
        setTranscribing(false);
      }
    }
  };

  const handleTranscribe = async (reprocess = false) => {
    const targetId = Number(selectedTargetFileId || practiceFileId || 0);
    if (!targetId) {
      pushToast({ message: 'Anexe ou selecione um arquivo PDF ou imagem primeiro.', tone: 'warning' });
      return;
    }

    const isEnemExam = Boolean(examId && (examBoard?.toUpperCase() === 'ENEM' || sessionKind === 'enem_past'));
    if (isEnemExam && !activeForeignLanguage) {
      setLanguagePromptReprocess(reprocess);
      return;
    }

    await executeTranscribe(reprocess);
  };

  const handleConfirmLanguageAndTranscribe = async (chosen: 'Inglês' | 'Espanhol') => {
    const reprocess = languagePromptReprocess ?? false;
    setLanguagePromptReprocess(null);
    setActiveForeignLanguage(chosen);
    if (examId) {
      try {
        await api.put(`/exams/${examId}/foreign-language`, {
          foreign_language: chosen,
          reprocess_questions: false,
        });
        onForeignLanguageChanged?.(chosen);
      } catch {
        // non-blocking, proceed with overrideLang directly
      }
    }
    await executeTranscribe(reprocess, chosen);
  };

  const handleSwapForeignLanguage = async (chosen: 'Inglês' | 'Espanhol') => {
    if (!examId || swappingLanguage) return;
    setSwappingLanguage(true);
    try {
      const res = await api.put<{
        ok: boolean;
        foreign_language: string;
        job?: { jobId: number; status: string } | null;
      }>(`/exams/${examId}/foreign-language`, {
        foreign_language: chosen,
        reprocess_questions: true,
      });
      setActiveForeignLanguage(chosen);
      onForeignLanguageChanged?.(chosen);
      pushToast({
        message: `Idioma definido para ${chosen}. Questões 1–5 atualizadas.`,
        tone: 'success',
      });
      if (res.job?.jobId) {
        const provaFile = eligibleExamFiles.find((f) => f.kind === 'prova') ?? eligibleExamFiles[0];
        if (provaFile) {
          await waitBrieflyForJob('exam_file', provaFile.id);
        }
      }
      await loadQuestions();
      bumpData();
      onQuestionsChanged?.();
    } catch (err) {
      pushToast({
        message: err instanceof ApiError ? err.message : 'Erro ao trocar idioma estrangeiro.',
        tone: 'error',
      });
    } finally {
      if (mountedRef.current) setSwappingLanguage(false);
    }
  };

  const handleRetryMissing = async (targetFileId: number, targetKind: 'exam_file' | 'practice_file') => {
    if (retryingMissing) return;
    setRetryingMissing(true);
    try {
      const res = await api.post<{ only_numbers?: number[]; skippedCache?: boolean }>(
        `/question-transcribe/${targetFileId}/retry-missing`,
        {
          kind: targetKind,
          foreign_language: activeForeignLanguage ?? null,
        }
      );
      if (res.skippedCache || !res.only_numbers || res.only_numbers.length === 0) {
        pushToast({ message: 'Nenhuma questão pendente para retranscrever.', tone: 'info' });
      } else {
        pushToast({
          message: `Retranscrevendo ${res.only_numbers.length} questão(ões) faltantes/incompletas...`,
          tone: 'success',
        });
        await waitBrieflyForJob(targetKind, targetFileId);
      }
    } catch (err) {
      pushToast({
        message: err instanceof ApiError ? err.message : 'Falha ao retranscrever questões faltantes.',
        tone: 'error',
      });
    } finally {
      if (mountedRef.current) setRetryingMissing(false);
    }
  };

  const handleManualRefreshStatus = async () => {
    const kind = examId ? 'exam_file' : 'practice_file';
    const targetId = Number(selectedTargetFileId || practiceFileId || 0);
    if (targetId > 0) {
      try {
        const st = await api.get<{ dailyGeminiCalls?: number }>(
          `/question-transcribe/status/${targetId}?kind=${kind}`
        );
        if (typeof st.dailyGeminiCalls === 'number') {
          setDailyGeminiCalls(st.dailyGeminiCalls);
        }
      } catch {
        // ignore
      }
    }
    await loadQuestions();
  };

  const handlePatchQuestion = async (
    q: ExamQuestion,
    patch: Partial<{
      question_number: number | null;
      area: string | null;
      language: QuestionLanguage | null;
      statement: string;
      support_text: string | null;
      visual_description: string | null;
      alternatives: QuestionAlternative[];
      difficulty: QuestionDifficulty;
      syllabus_key: string | null;
      official_answer: 'A' | 'B' | 'C' | 'D' | 'E' | null;
      my_answer: 'A' | 'B' | 'C' | 'D' | 'E' | null;
      is_correct: 0 | 1 | null;
      is_guess: boolean | number;
      sync_exam_block: boolean;
      status: QuestionTranscriptionStatus;
    }>
  ) => {
    try {
      const updated = await api.patch<ExamQuestion>(`/questions/${q.id}`, patch);
      setQuestions((prev) => {
        const next = prev.map((item) => (item.id === q.id ? updated : item));
        onQuestionsLoadedRef.current?.(next);
        return next;
      });
      bumpData();
      onQuestionsChanged?.();
      return updated;
    } catch (err) {
      pushToast({
        message: err instanceof ApiError ? err.message : 'Erro ao atualizar questão.',
        tone: 'error',
      });
      return null;
    }
  };

  const startEditingQuestion = (q: ExamQuestion) => {
    setEditingId(q.id);
    setEditDraft({
      question_number: q.question_number ? String(q.question_number) : '',
      official_answer: (q.official_answer ?? '') as '' | 'A' | 'B' | 'C' | 'D' | 'E',
      language: (q.language ?? '') as '' | QuestionLanguage,
      statement: q.statement,
      support_text: q.support_text ?? '',
      visual_description: q.visual_description ?? '',
    });
  };

  const saveEditingQuestion = async (q: ExamQuestion) => {
    if (editDraft.statement.trim().length < 5) {
      pushToast({ message: 'O enunciado precisa ter pelo menos 5 caracteres.', tone: 'warning' });
      return;
    }
    setSavingEdit(true);
    try {
      const parsedNum = editDraft.question_number.trim() ? Number(editDraft.question_number.trim()) : null;
      const updated = await handlePatchQuestion(q, {
        question_number: parsedNum && Number.isInteger(parsedNum) && parsedNum > 0 ? parsedNum : null,
        official_answer: editDraft.official_answer || null,
        language: editDraft.language || null,
        statement: editDraft.statement.trim(),
        support_text: editDraft.support_text.trim() || null,
        visual_description: editDraft.visual_description.trim() || null,
        status: 'ok',
      });
      if (updated) {
        setEditingId(null);
        pushToast({ message: 'Questão atualizada!', tone: 'success' });
      }
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDeleteQuestion = async (q: ExamQuestion) => {
    try {
      await api.del(`/questions/${q.id}`);
      setQuestions((prev) => {
        const next = prev.filter((item) => item.id !== q.id);
        onQuestionsLoadedRef.current?.(next);
        return next;
      });
      bumpData();
      onQuestionsChanged?.();
      pushToast({
        message: `Questão ${q.question_number ? `Q.${q.question_number}` : `#${q.id}`} movida para a lixeira.`,
        durationMs: 5000,
        undoAction: async () => {
          await api.post(`/trash/exam_questions/${q.id}/restore`);
          await loadQuestions();
          bumpData();
        },
      });
    } catch {
      pushToast({ message: 'Falha ao mover questão para a lixeira.', tone: 'error' });
    }
  };

  const handleSendToErrors = async (q: ExamQuestion) => {
    try {
      const res = await api.post<{ error_id: number }>(`/questions/${q.id}/to-errors`);
      setQuestions((prev) => prev.map((item) => (item.id === q.id ? { ...item, error_id: res.error_id } : item)));
      bumpData();
      pushToast({ message: 'Enviada ao Caderno de Erros!', tone: 'success' });
    } catch (err) {
      pushToast({
        message: err instanceof ApiError ? err.message : 'Não foi possível enviar ao Caderno de Erros.',
        tone: 'error',
      });
    }
  };

  const openFlashcardModal = async (q: ExamQuestion) => {
    setFlashcardQuestion(q);
    const qNumLabel = q.question_number ? `Q.${q.question_number} · ` : '';
    setFlashcardFront(`${qNumLabel}${q.statement.slice(0, 700)}`);
    const offAlt = q.official_answer ? q.alternatives.find((a) => a.letter === q.official_answer) : undefined;
    const defaultBack = q.official_answer
      ? `Gabarito: ${q.official_answer}${offAlt ? ` — ${offAlt.text}` : ''}`
      : q.topic_title
        ? `Tópico: ${q.topic_title}`
        : '';
    setFlashcardBack(defaultBack);
    setFlashcardExplanation('');
    setFlashcardDeckId('');
    try {
      const decks = await api.get<FlashcardDeck[]>('/flashcards/decks');
      if (mountedRef.current && Array.isArray(decks)) {
        setFlashcardDecks(decks);
      }
    } catch {
      // fallback: automatic deck creation server-side
    }
  };

  const handleCreateFlashcardSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!flashcardQuestion || savingFlashcard) return;
    setSavingFlashcard(true);
    try {
      await api.post(`/questions/${flashcardQuestion.id}/to-flashcard`, {
        deck_id: flashcardDeckId ? Number(flashcardDeckId) : null,
        front: flashcardFront.trim(),
        back: flashcardBack.trim(),
        explanation: flashcardExplanation.trim(),
      });
      bumpData();
      setFlashcardQuestion(null);
      pushToast({ message: 'Flashcard criado na aba de Revisões!', tone: 'success' });
    } catch (err) {
      pushToast({
        message: err instanceof ApiError ? err.message : 'Não foi possível criar flashcard.',
        tone: 'error',
      });
    } finally {
      if (mountedRef.current) setSavingFlashcard(false);
    }
  };

  const handleCreateManualQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (manualDraft.statement.trim().length < 5) {
      pushToast({ message: 'Informe um enunciado com pelo menos 5 caracteres.', tone: 'warning' });
      return;
    }
    setSavingManual(true);
    try {
      const num = manualDraft.question_number.trim() ? Number(manualDraft.question_number.trim()) : null;
      const alts = manualDraft.alternatives
        .map((a) => ({ letter: a.letter, text: a.text.trim() }))
        .filter((a) => a.text.length > 0);
      const selectedFileNum = Number(selectedTargetFileId || practiceFileId || 0) || null;
      await api.post<ExamQuestion>('/questions', {
        exam_id: examId ?? null,
        file_id: examId ? selectedFileNum : null,
        practice_file_id: !examId ? selectedFileNum : null,
        question_number: num && Number.isInteger(num) && num > 0 ? num : null,
        area: manualDraft.area || null,
        language: manualDraft.language || null,
        difficulty: manualDraft.difficulty,
        official_answer: manualDraft.official_answer || null,
        syllabus_key: manualDraft.syllabus_key || null,
        support_text: manualDraft.support_text.trim() || null,
        statement: manualDraft.statement.trim(),
        alternatives: alts,
      });
      setManualModalOpen(false);
      setManualDraft({
        question_number: '',
        area: '',
        language: '',
        difficulty: 'media',
        official_answer: '',
        syllabus_key: syllabusKey ?? null,
        support_text: '',
        statement: '',
        alternatives: LETTERS.map((letter) => ({ letter, text: '' })),
      });
      await loadQuestions();
      bumpData();
      onQuestionsChanged?.();
      pushToast({ message: 'Questão adicionada ao Banco de Questões!', tone: 'success' });
    } catch (err) {
      pushToast({
        message: err instanceof ApiError ? err.message : 'Erro ao cadastrar questão.',
        tone: 'error',
      });
    } finally {
      if (mountedRef.current) setSavingManual(false);
    }
  };

  const selectedList = useMemo(
    () => Object.entries(selectedIds).filter(([, checked]) => checked).map(([id]) => Number(id)),
    [selectedIds]
  );

  const handleBulkToErrors = async () => {
    if (selectedList.length === 0 || bulkSending) return;
    setBulkSending(true);
    try {
      const res = await api.post<{ created_count: number }>('/questions/to-errors/bulk', {
        question_ids: selectedList,
      });
      setSelectedIds({});
      await loadQuestions();
      bumpData();
      pushToast({
        message: `${res.created_count} questão(ões) enviadas ao Caderno de Erros.`,
        tone: 'success',
      });
    } catch (err) {
      pushToast({
        message: err instanceof ApiError ? err.message : 'Erro ao enviar em lote.',
        tone: 'error',
      });
    } finally {
      setBulkSending(false);
    }
  };

  // Official answer lookup merging question.official_answer + exam-level official_answers
  const getEffectiveOfficialAnswer = useCallback(
    (q: ExamQuestion): { official_answer: GabaritoChoice | null; is_annulled: boolean } => {
      if (q.is_annulled === 1) return { official_answer: null, is_annulled: true };
      if (q.official_answer) return { official_answer: q.official_answer, is_annulled: false };
      if (q.question_number && officialAnswers) {
        const off = officialAnswers[String(q.question_number)];
        if (off) {
          return {
            official_answer: (off.official_answer as GabaritoChoice | null) ?? null,
            is_annulled: Boolean(off.is_annulled),
          };
        }
      }
      return { official_answer: null, is_annulled: false };
    },
    [officialAnswers]
  );

  const hasOfficialGabarito = useMemo(() => {
    if (questions.some((q) => Boolean(q.official_answer) || q.is_annulled === 1)) return true;
    if (officialAnswers && Object.keys(officialAnswers).length > 0) return true;
    return false;
  }, [questions, officialAnswers]);

  const hasGabaritoFileExtracting = useMemo(
    () =>
      eligibleExamFiles.some(
        (f) =>
          f.kind === 'gabarito' &&
          jobs.some((j) => j.target_id === f.id && (j.status === 'queued' || j.status === 'processing'))
      ),
    [eligibleExamFiles, jobs]
  );

  const confirmedCountInSolve = useMemo(
    () => questions.filter((q) => Boolean(confirmedAnswers[q.id])).length,
    [questions, confirmedAnswers]
  );

  const handleConfirmQuestionAnswer = (q: ExamQuestion, advanceNext: boolean) => {
    const selected = draftChoices[q.id] ?? confirmedAnswers[q.id]?.choice;
    if (!selected) {
      pushToast({ message: 'Selecione uma alternativa (A–E) antes de confirmar.', tone: 'warning' });
      return;
    }
    const isGuess = Boolean(solveGuessFlags[q.id] ?? confirmedAnswers[q.id]?.isGuess);
    const nextConfirmed = {
      ...confirmedAnswers,
      [q.id]: { choice: selected, isGuess },
    };
    setConfirmedAnswers(nextConfirmed);
    setDraftChoices((prev) => ({ ...prev, [q.id]: selected }));

    if (advanceNext && filteredQuestions.length > 1) {
      const nextUnconfirmedIdx = filteredQuestions.findIndex(
        (item, idx) => idx > activeIndex && !nextConfirmed[item.id]
      );
      if (nextUnconfirmedIdx >= 0) {
        setActiveIndex(nextUnconfirmedIdx);
      } else if (activeIndex < filteredQuestions.length - 1) {
        setActiveIndex(activeIndex + 1);
      }
    }
  };

  const handleSubmitExamAnswers = async () => {
    if (!examId || submittingExamAnswers) return;
    // Include confirmed answers plus any current unconfirmed draft if user hasn't clicked confirm yet? No, adhere to explicit confirmation flow!
    const entries = Object.entries(confirmedAnswers).map(([qidStr, val]) => ({
      question_id: Number(qidStr),
      my_answer: val.choice,
      is_guess: Boolean(val.isGuess),
    }));
    if (entries.length === 0) {
      pushToast({
        message: 'Confirme ao menos uma questão antes de finalizar e enviar para o gabarito.',
        tone: 'warning',
      });
      return;
    }

    setSubmittingExamAnswers(true);
    try {
      const res = await api.post<{
        ok: boolean;
        questions: ExamQuestion[];
        stats: QuestionBankStats;
        summary: {
          submitted: number;
          correct: number;
          wrong: number;
          annulled: number;
          ungraded: number;
          accuracyPct: number | null;
        };
      }>(`/exams/${examId}/submit-question-answers`, { answers: entries });

      if (!mountedRef.current) return;
      setQuestions(res.questions);
      onQuestionsLoadedRef.current?.(res.questions);
      setStats(res.stats);
      setSolveResultSummary(res.summary);
      setSolvePhase('reviewed');
      setSolveNavFilter('all');
      setDraftChoices({});
      setConfirmedAnswers({});
      bumpData();
      onQuestionsChanged?.();

      pushToast({
        message: `Gabarito atualizado! ${res.summary.correct} acerto(s) e ${res.summary.wrong} erro(s) contabilizados.`,
        tone: 'success',
      });
    } catch (err) {
      pushToast({
        message: err instanceof ApiError ? err.message : 'Não foi possível enviar respostas para o gabarito.',
        tone: 'error',
      });
    } finally {
      if (mountedRef.current) setSubmittingExamAnswers(false);
    }
  };

  const handleRestartSolveAttempt = () => {
    setDraftChoices({});
    setConfirmedAnswers({});
    setStrikedAlternatives({});
    setStrikedStatements({});
    setSolveGuessFlags({});
    setSolveResultSummary(null);
    setSolveNavFilter('all');
    setSolvePhase('answering');
    setActiveIndex(0);
  };

  const toggleStrikeAlternative = (qId: number, letter: GabaritoChoice) => {
    setStrikedAlternatives((prev) => {
      const cur = prev[qId] ?? [];
      const exists = cur.includes(letter);
      const nextList = exists ? cur.filter((l) => l !== letter) : [...cur, letter];
      return { ...prev, [qId]: nextList };
    });
    setDraftChoices((prev) => {
      if (prev[qId] === letter) {
        const copy = { ...prev };
        delete copy[qId];
        return copy;
      }
      return prev;
    });
  };

  const filteredQuestions = useMemo(() => {
    const qLower = searchQuery.trim().toLowerCase();
    return questions
      .filter((q) => {
        if (filterDiff && q.difficulty !== filterDiff) return false;
        if (filterArea && q.area !== filterArea) return false;
        if (filterLanguage && q.language !== filterLanguage) return false;
        if (portalMode === 'solve') {
          if (solvePhase === 'answering') {
            if (solveNavFilter === 'confirmed' && !confirmedAnswers[q.id]) return false;
            if (solveNavFilter === 'pending' && confirmedAnswers[q.id]) return false;
          } else {
            if (solveNavFilter === 'wrong' && q.is_correct !== 0) return false;
            if (solveNavFilter === 'correct' && q.is_correct !== 1) return false;
          }
        } else {
          if (filterStatus === 'needs_review' && q.status !== 'needs_review') return false;
          if (filterStatus === 'conferida' && q.status !== 'conferida') return false;
          if (filterStatus === 'wrong' && q.is_correct !== 0) return false;
          if (filterStatus === 'unanswered' && q.my_answer !== null) return false;
        }
        if (qLower) {
          const hay = `${q.statement} ${q.support_text ?? ''} ${q.topic_title ?? ''} ${q.question_number ?? ''}`.toLowerCase();
          if (!hay.includes(qLower)) return false;
        }
        return true;
      })
      .sort((a, b) => (a.question_number ?? 9999) - (b.question_number ?? 9999) || a.id - b.id);
  }, [
    questions,
    filterDiff,
    filterArea,
    filterLanguage,
    filterStatus,
    searchQuery,
    portalMode,
    solvePhase,
    solveNavFilter,
    confirmedAnswers,
  ]);

  // Clamp activeIndex, listPage & verifyIndex when filter results shrink
  useEffect(() => {
    if (filteredQuestions.length === 0) {
      setActiveIndex(0);
      setListPage(0);
      setVerifyIndex(null);
      return;
    }
    if (activeIndex >= filteredQuestions.length) {
      setActiveIndex(0);
    }
    const maxPage = Math.max(0, Math.ceil(filteredQuestions.length / 8) - 1);
    if (listPage > maxPage) {
      setListPage(0);
    }
    if (verifyIndex !== null && verifyIndex >= filteredQuestions.length) {
      setVerifyIndex(0);
    }
  }, [filteredQuestions.length, activeIndex, listPage, verifyIndex]);

  const verifyQuestion = verifyIndex !== null ? filteredQuestions[verifyIndex] ?? null : null;

  useEffect(() => {
    if (!verifyQuestion) {
      setVerifyDraft(null);
      return;
    }
    const altsByLetter = new Map(verifyQuestion.alternatives.map((a) => [a.letter, a.text]));
    setVerifyDraft({
      question_number: verifyQuestion.question_number ? String(verifyQuestion.question_number) : '',
      official_answer: (verifyQuestion.official_answer ?? '') as '' | 'A' | 'B' | 'C' | 'D' | 'E',
      language: (verifyQuestion.language ?? '') as '' | QuestionLanguage,
      difficulty: verifyQuestion.difficulty,
      syllabus_key: verifyQuestion.syllabus_key,
      support_text: verifyQuestion.support_text ?? '',
      statement: verifyQuestion.statement,
      visual_description: verifyQuestion.visual_description ?? '',
      alternatives: LETTERS.map((letter) => ({
        letter,
        text: altsByLetter.get(letter) ?? '',
      })),
    });
  }, [verifyQuestion]);

  const handleSaveVerify = async (markConferida: boolean, advanceNext: boolean) => {
    if (!verifyQuestion || !verifyDraft || savingVerify) return;
    if (verifyDraft.statement.trim().length < 5) {
      pushToast({ message: 'O enunciado precisa ter pelo menos 5 caracteres.', tone: 'warning' });
      return;
    }
    setSavingVerify(true);
    try {
      const parsedNum = verifyDraft.question_number.trim()
        ? Number(verifyDraft.question_number.trim())
        : null;
      const cleanedAlts = verifyDraft.alternatives
        .map((a) => ({ letter: a.letter, text: a.text.trim() }))
        .filter((a) => a.text.length > 0);
      const updated = await handlePatchQuestion(verifyQuestion, {
        question_number: parsedNum && Number.isInteger(parsedNum) && parsedNum > 0 ? parsedNum : null,
        official_answer: verifyDraft.official_answer || null,
        language: verifyDraft.language || null,
        difficulty: verifyDraft.difficulty,
        syllabus_key: verifyDraft.syllabus_key || null,
        support_text: verifyDraft.support_text.trim() || null,
        statement: verifyDraft.statement.trim(),
        visual_description: verifyDraft.visual_description.trim() || null,
        alternatives: cleanedAlts,
        status: markConferida ? 'conferida' : 'ok',
      });
      if (updated) {
        pushToast({
          message: markConferida ? 'Questão marcada como conferida!' : 'Alterações salvas!',
          tone: 'success',
        });
        if (advanceNext && verifyIndex !== null && verifyIndex + 1 < filteredQuestions.length) {
          setVerifyIndex(verifyIndex + 1);
        }
      }
    } finally {
      if (mountedRef.current) setSavingVerify(false);
    }
  };

  const availableAreas = useMemo(
    () => Array.from(new Set(questions.map((q) => q.area).filter((a): a is string => Boolean(a)))),
    [questions]
  );

  const availableLanguages = useMemo(
    () => Array.from(new Set(questions.map((q) => q.language).filter((l): l is QuestionLanguage => Boolean(l)))),
    [questions]
  );

  const activeJob = useMemo(() => {
    const targetId = Number(selectedTargetFileId || 0);
    if (targetId > 0) {
      return jobs.find((j) => j.target_id === targetId) ?? jobs[0] ?? null;
    }
    return jobs[0] ?? null;
  }, [jobs, selectedTargetFileId]);

  const computedSummary = useMemo(() => {
    if (stats) return stats;
    const total = questions.length;
    const facil = questions.filter((q) => q.difficulty === 'facil').length;
    const media = questions.filter((q) => q.difficulty === 'media').length;
    const dificil = questions.filter((q) => q.difficulty === 'dificil').length;
    const wrong = questions.filter((q) => q.is_correct === 0).length;
    const answered = questions.filter((q) => q.is_correct !== null).length;
    const correct = questions.filter((q) => q.is_correct === 1).length;
    return {
      total,
      answered,
      correct,
      wrong,
      accuracyPct: answered > 0 ? Math.round((correct / answered) * 100) : null,
      needsReviewCount: questions.filter((q) => q.status === 'needs_review').length,
      conferidaCount: questions.filter((q) => q.status === 'conferida').length,
      withGabaritoCount: questions.filter((q) => Boolean(q.official_answer)).length,
      byDifficulty: {
        facil: { total: facil, answered: 0, correct: 0, wrong: 0, accuracyPct: null },
        media: { total: media, answered: 0, correct: 0, wrong: 0, accuracyPct: null },
        dificil: { total: dificil, answered: 0, correct: 0, wrong: 0, accuracyPct: null },
      },
      baseErrorsCount: questions.filter((q) => q.difficulty === 'facil' && q.is_correct === 0).length,
      fragileHitsCount: questions.filter((q) => q.is_correct === 1 && q.is_guess === 1).length,
      topWeakTopics: [],
    } satisfies QuestionBankStats;
  }, [stats, questions]);

  if (isUnsupported) return null;

  const showLanguageSwitcher =
    Boolean(examId && (examBoard?.toUpperCase() === 'ENEM' || sessionKind === 'enem_past')) ||
    availableLanguages.length > 0 ||
    activeJob?.has_foreign_language_choice === 1;

  const fileChoices = examId
    ? eligibleExamFiles.map((f) => ({
        value: String(f.id),
        label: `${f.kind === 'gabarito' ? '[Gabarito]' : '[Prova]'} ${f.original_name}`,
      }))
    : practiceFiles.map((pf) => ({
        value: String(pf.id),
        label: `${pf.kind === 'gabarito' ? '[Gabarito]' : '[Lista/Prova]'} ${pf.title || pf.original_name}`,
      }));

  const PAGE_SIZE = 8;
  const totalListPages = Math.max(1, Math.ceil(filteredQuestions.length / PAGE_SIZE));
  const displayedQuestions =
    viewMode === 'single'
      ? filteredQuestions[activeIndex]
        ? [filteredQuestions[activeIndex]]
        : []
      : filteredQuestions.slice(listPage * PAGE_SIZE, (listPage + 1) * PAGE_SIZE);

  const navButtonsLimit = showAllNavNums ? filteredQuestions.length : 45;
  const visibleNavItems = filteredQuestions.slice(0, navButtonsLimit);

  const expectedTotalFromJob = (() => {
    const transcribed = computedSummary.total;
    const missing = activeJob?.missing_numbers?.length ?? 0;
    const jobExpected = activeJob?.expected_questions ?? 0;
    return Math.max(jobExpected, transcribed + missing);
  })();

  const runningJob =
    jobs.find((j) => j.status === 'queued' || j.status === 'processing') ?? null;
  const progressJob = runningJob ?? activeJob;
  const transcriptionProgressPct = (() => {
    if (!progressJob) return 0;
    if (progressJob.status === 'done') return 100;
    if (typeof progressJob.progress_pct === 'number' && progressJob.progress_pct > 0) {
      return Math.max(0, Math.min(99, Math.round(progressJob.progress_pct)));
    }
    if (expectedTotalFromJob > 0) {
      return Math.max(0, Math.min(99, Math.round((computedSummary.total / expectedTotalFromJob) * 100)));
    }
    return progressJob.status === 'processing' ? 15 : 5;
  })();

  const hasRetryableIssues =
    Boolean(activeJob && activeJob.target_id > 0) &&
    ((activeJob?.missing_numbers?.length ?? 0) > 0 || computedSummary.needsReviewCount > 0);

  const solvedWrongPendingIds = questions
    .filter((q) => q.is_correct === 0 && !q.error_id)
    .map((q) => q.id);

  const handleSendSolvedWrongToErrors = async () => {
    if (solvedWrongPendingIds.length === 0 || bulkSending) return;
    setBulkSending(true);
    try {
      const res = await api.post<{ created_count: number }>('/questions/to-errors/bulk', {
        question_ids: solvedWrongPendingIds,
      });
      await loadQuestions();
      bumpData();
      pushToast({
        message: `${res.created_count} erro(s) enviado(s) ao Caderno de Erros.`,
        tone: 'success',
      });
    } catch (err) {
      pushToast({
        message: err instanceof ApiError ? err.message : 'Não foi possível enviar erros ao Caderno.',
        tone: 'error',
      });
    } finally {
      if (mountedRef.current) setBulkSending(false);
    }
  };

  const renderQuestionCard = (q: ExamQuestion, cardIdx: number) => {
    const diffMeta = getQuestionDifficultyMeta(q.difficulty);
    const ped = getQuestionPedagogicalLabel({
      difficulty: q.difficulty,
      isCorrect: q.is_correct,
      isGuess: q.is_guess,
    });
    const tooltipText =
      q.difficulty_reasons && q.difficulty_reasons.length > 0
        ? `${diffMeta.rangeHint}\n${q.difficulty_reasons.join(' • ')}`
        : diffMeta.rangeHint;
    const fileApiPath = q.file_id
      ? `/api/files/exam/${q.file_id}`
      : q.practice_file_id
        ? `/api/files/practice/${q.practice_file_id}`
        : null;
    const fileMime = q.file_mime ?? q.practice_file_mime ?? null;
    const isExpandedSupport = Boolean(expandedSupportIds[q.id]);
    const isEditing = editingId === q.id;
    const globalFilteredIdx = filteredQuestions.findIndex((item) => item.id === q.id);
    const effectiveOff = getEffectiveOfficialAnswer(q);

    const isSolveMode = portalMode === 'solve';
    const isAnswering = isSolveMode && solvePhase === 'answering';
    const isReviewed = isSolveMode && solvePhase === 'reviewed';
    const confirmedEntry = confirmedAnswers[q.id];
    const currentDraftChoice = draftChoices[q.id] ?? confirmedEntry?.choice ?? null;
    const currentGuessFlag = Boolean(solveGuessFlags[q.id] ?? confirmedEntry?.isGuess);
    const strikedAltsForQ = strikedAlternatives[q.id] ?? [];
    const isStatementStriked = Boolean(strikedStatements[q.id]);

    const alternativesList: QuestionAlternative[] =
      q.alternatives.length > 0
        ? q.alternatives
        : isSolveMode
          ? LETTERS.map((letter) => ({ letter, text: `Alternativa ${letter}` }))
          : [];

    return (
      <div
        key={q.id}
        className="rounded-2xl bg-[var(--surface-1)]/80 border border-[var(--border-hairline)] p-4 sm:p-5 space-y-3.5 transition-colors"
      >
        {/* Top Metadata Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 pb-2.5 border-b border-[var(--border-hairline)]/70">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            {!isSolveMode && (
              <input
                type="checkbox"
                aria-label={`Selecionar questão ${q.question_number ?? q.id}`}
                checked={Boolean(selectedIds[q.id])}
                onChange={(e) => setSelectedIds((prev) => ({ ...prev, [q.id]: e.target.checked }))}
                className="accent-[var(--accent)] w-3.5 h-3.5 shrink-0"
              />
            )}
            <span className="font-mono-tabular font-bold text-sm text-[var(--text-primary)]">
              {q.question_number ? `Questão ${String(q.question_number).padStart(2, '0')}` : `Questão #${q.id}`}
            </span>
            {q.area && (
              <span className="text-xs text-[var(--text-secondary)] font-mono-tabular">
                · {q.area}
              </span>
            )}
            {q.language && (
              <span className="text-xs text-[var(--text-secondary)]">
                · {q.language === 'ingles' ? 'Inglês' : 'Espanhol'}
              </span>
            )}
            {q.page_number && (
              <span className="text-xs text-[var(--text-tertiary)] font-mono-tabular">
                · Pág. {q.page_number}
              </span>
            )}
            {!isAnswering && q.status === 'needs_review' && (
              <span className="text-xs font-medium text-amber-400">· Revisar transcrição</span>
            )}
            {!isAnswering && q.status === 'conferida' && (
              <span className="text-xs font-medium text-emerald-400">· Conferida</span>
            )}
            {!isAnswering && q.edited_manually === 1 && q.status !== 'conferida' && (
              <span className="text-xs text-[var(--text-tertiary)]">· Editada</span>
            )}
            {!isAnswering && effectiveOff.is_annulled && (
              <span className="text-xs font-semibold text-red-400">· Anulada</span>
            )}
            {isAnswering && confirmedEntry && (
              <span className="text-xs font-semibold text-sky-400 font-mono-tabular">
                · Confirmada: {confirmedEntry.choice}
              </span>
            )}
            {isAnswering && !confirmedEntry && currentDraftChoice && (
              <span className="text-xs text-[var(--text-secondary)] font-mono-tabular">
                · Selecionada: {currentDraftChoice} (falta confirmar)
              </span>
            )}
            {isReviewed && (
              <span
                className={`text-xs font-semibold ${
                  effectiveOff.is_annulled
                    ? 'text-[var(--text-tertiary)]'
                    : q.is_correct === 1
                      ? 'text-emerald-400'
                      : q.is_correct === 0
                        ? 'text-red-400'
                        : 'text-[var(--text-tertiary)]'
                }`}
              >
                {effectiveOff.is_annulled
                  ? '· Anulada'
                  : q.is_correct === 1
                    ? '· Acerto'
                    : q.is_correct === 0
                      ? '· Erro'
                      : '· Sem marcação'}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isSolveMode && (
              <button
                type="button"
                onClick={() =>
                  setStrikedStatements((prev) => ({ ...prev, [q.id]: !prev[q.id] }))
                }
                aria-pressed={isStatementStriked}
                title="Riscar ou restaurar enunciado da questão"
                className={`px-2.5 py-1 rounded-lg border text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                  isStatementStriked
                    ? 'bg-amber-500/10 border-amber-500/35 text-amber-300'
                    : 'bg-[var(--surface-2)] border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Strikethrough className="w-3.5 h-3.5" />
                <span>{isStatementStriked ? 'Restaurar enunciado' : 'Riscar enunciado'}</span>
              </button>
            )}

            {!isAnswering && ped.label && (
              <span
                title={ped.hint}
                className={`text-xs font-semibold ${
                  ped.tone === 'error'
                    ? 'text-red-400'
                    : ped.tone === 'warning'
                      ? 'text-amber-400'
                      : ped.tone === 'success'
                        ? 'text-emerald-400'
                        : 'text-sky-400'
                }`}
              >
                {ped.label}
              </span>
            )}

            {/* Highlighted Interactive Difficulty Selector */}
            <div
              title={tooltipText}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-semibold tabular-nums ${diffMeta.badgeClass}`}
            >
              <span className={`w-2 h-2 rounded-full shrink-0 ${diffMeta.dotClass}`} />
              <select
                aria-label={`Dificuldade da questão ${q.question_number ?? q.id}`}
                value={q.difficulty}
                onChange={(e) =>
                  handlePatchQuestion(q, {
                    difficulty: e.target.value as QuestionDifficulty,
                  })
                }
                className="bg-transparent font-semibold focus:outline-none cursor-pointer"
              >
                <option value="facil" className="bg-[var(--surface-1)] text-[var(--text-primary)]">
                  Fácil
                </option>
                <option value="media" className="bg-[var(--surface-1)] text-[var(--text-primary)]">
                  Média
                </option>
                <option value="dificil" className="bg-[var(--surface-1)] text-[var(--text-primary)]">
                  Difícil
                </option>
              </select>
              <span className="opacity-75 font-mono-tabular text-[11px]">
                {Math.round(q.difficulty_score)} · {SOURCE_LABELS[q.difficulty_source] ?? 'Est.'}
              </span>
            </div>
          </div>
        </div>

        {/* Topic & Answer Key Row (hidden spoilers while active answering) */}
        {!isAnswering && (
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex-1 min-w-[210px] max-w-md">
              <TopicSelector
                compact
                value={q.syllabus_key}
                preferredArea={q.area}
                placeholder={q.topic_title || 'Classificar tópico do edital...'}
                onChange={(key) => handlePatchQuestion(q, { syllabus_key: key })}
              />
            </div>

            <div className="flex flex-wrap items-center gap-2.5 text-xs font-mono-tabular text-[var(--text-secondary)]">
              <span>
                Gabarito:{' '}
                <strong className="text-[var(--text-primary)]">
                  {effectiveOff.is_annulled ? 'ANULADA' : effectiveOff.official_answer ?? '—'}
                </strong>
              </span>
              <span aria-hidden="true" className="text-[var(--text-tertiary)]">
                ·
              </span>
              <span>
                Minha resposta:{' '}
                <strong
                  className={
                    q.is_correct === 1
                      ? 'text-emerald-400'
                      : q.is_correct === 0
                        ? 'text-red-400'
                        : 'text-[var(--text-primary)]'
                  }
                >
                  {q.my_answer ?? '—'}
                </strong>
              </span>

              {examId && (
                <>
                  <span aria-hidden="true" className="text-[var(--text-tertiary)]">
                    ·
                  </span>
                  <div className="inline-flex items-center gap-1 font-sans">
                    <button
                      type="button"
                      onClick={() =>
                        void handlePatchQuestion(q, {
                          is_correct: q.is_correct === 1 ? null : 1,
                          sync_exam_block: true,
                        })
                      }
                      aria-pressed={q.is_correct === 1}
                      className={`px-2 py-0.5 rounded-md border text-[11px] font-medium flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 ${
                        q.is_correct === 1
                          ? 'bg-emerald-500/12 border-emerald-500/35 text-emerald-300'
                          : 'bg-[var(--surface-2)]/60 border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-emerald-300'
                      }`}
                    >
                      <Check className="w-3 h-3" /> Certo
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void handlePatchQuestion(q, {
                          is_correct: q.is_correct === 0 ? null : 0,
                          sync_exam_block: true,
                        })
                      }
                      aria-pressed={q.is_correct === 0}
                      className={`px-2 py-0.5 rounded-md border text-[11px] font-medium flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 ${
                        q.is_correct === 0
                          ? 'bg-red-500/12 border-red-500/35 text-red-300'
                          : 'bg-[var(--surface-2)]/60 border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-red-300'
                      }`}
                    >
                      <X className="w-3 h-3" /> Errado
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        )}

        {/* Inline Edit Form OR Rich QuestionContentView */}
        {isEditing && !isAnswering ? (
          <div className="rounded-xl bg-[var(--surface-2)]/70 border border-[var(--border-hairline)] p-3.5 space-y-3">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
              <div>
                <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Nº da Questão</label>
                <input
                  type="number"
                  min={1}
                  max={300}
                  value={editDraft.question_number}
                  onChange={(e) => setEditDraft((d) => ({ ...d, question_number: e.target.value }))}
                  className="w-full rounded-lg bg-[var(--surface-1)] border border-[var(--border-hairline)] px-2.5 py-1.5 font-mono-tabular"
                />
              </div>
              <div>
                <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Gabarito Oficial</label>
                <select
                  value={editDraft.official_answer}
                  onChange={(e) =>
                    setEditDraft((d) => ({
                      ...d,
                      official_answer: e.target.value as '' | 'A' | 'B' | 'C' | 'D' | 'E',
                    }))
                  }
                  className="w-full rounded-lg bg-[var(--surface-1)] border border-[var(--border-hairline)] px-2.5 py-1.5"
                >
                  <option value="">Sem gabarito</option>
                  {LETTERS.map((l) => (
                    <option key={l} value={l}>
                      {l}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Idioma (Q1–5)</label>
                <select
                  value={editDraft.language}
                  onChange={(e) =>
                    setEditDraft((d) => ({
                      ...d,
                      language: e.target.value as '' | QuestionLanguage,
                    }))
                  }
                  className="w-full rounded-lg bg-[var(--surface-1)] border border-[var(--border-hairline)] px-2.5 py-1.5"
                >
                  <option value="">Geral / Português</option>
                  <option value="ingles">Inglês</option>
                  <option value="espanhol">Espanhol</option>
                </select>
              </div>
            </div>

            <div className="text-xs">
              <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Texto de apoio (opcional)</label>
              <textarea
                rows={2}
                value={editDraft.support_text}
                onChange={(e) => setEditDraft((d) => ({ ...d, support_text: e.target.value }))}
                className="w-full rounded-lg bg-[var(--surface-1)] border border-[var(--border-hairline)] p-2.5 text-xs"
              />
            </div>

            <div className="text-xs">
              <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Descrição visual / gráfico (opcional)</label>
              <input
                type="text"
                value={editDraft.visual_description}
                onChange={(e) => setEditDraft((d) => ({ ...d, visual_description: e.target.value }))}
                className="w-full rounded-lg bg-[var(--surface-1)] border border-[var(--border-hairline)] px-2.5 py-1.5 text-xs"
              />
            </div>

            <div className="text-xs">
              <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Enunciado</label>
              <textarea
                rows={4}
                value={editDraft.statement}
                onChange={(e) => setEditDraft((d) => ({ ...d, statement: e.target.value }))}
                className="w-full rounded-lg bg-[var(--surface-1)] border border-[var(--border-hairline)] p-2.5 text-xs"
              />
            </div>

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingId(null)}
                className="px-3 py-1.5 rounded-lg border border-[var(--border-hairline)] text-xs text-[var(--text-secondary)]"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={savingEdit}
                onClick={() => saveEditingQuestion(q)}
                className="px-3.5 py-1.5 rounded-lg bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold flex items-center gap-1.5"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{savingEdit ? 'Salvando...' : 'Salvar ajustes'}</span>
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className={isStatementStriked ? 'line-through opacity-45 transition-opacity' : ''}>
              <QuestionContentView
                question={q}
                showSupportExpanded={isExpandedSupport}
                onToggleSupport={() =>
                  setExpandedSupportIds((prev) => ({ ...prev, [q.id]: !prev[q.id] }))
                }
                onOpenFile={(apiPath, page, fTitle, mime) =>
                  setPreviewTarget({
                    apiPath,
                    page,
                    title: fTitle || 'Visualizar arquivo',
                    mime,
                  })
                }
              />
            </div>

            {/* Alternatives */}
            {alternativesList.length > 0 && (
              <div className="grid grid-cols-1 gap-1.5 pt-1">
                {alternativesList.map((alt) => {
                  const isAltStriked = strikedAltsForQ.includes(alt.letter);

                  if (isAnswering) {
                    const isSelectedDraft = currentDraftChoice === alt.letter;
                    const isConfirmedAlt = confirmedEntry?.choice === alt.letter;
                    return (
                      <div
                        key={alt.letter}
                        className={`text-xs rounded-xl border flex items-stretch transition-colors ${
                          isSelectedDraft
                            ? 'bg-[var(--accent-soft)] border-[var(--accent)]/60 text-[var(--text-primary)]'
                            : 'bg-[var(--surface-2)]/45 border-[var(--border-hairline)] text-[var(--text-secondary)] hover:border-[var(--accent)]/35 hover:text-[var(--text-primary)]'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            if (isAltStriked) {
                              toggleStrikeAlternative(q.id, alt.letter);
                            }
                            setDraftChoices((prev) => ({ ...prev, [q.id]: alt.letter }));
                          }}
                          className="flex-1 px-3 py-2 flex items-start gap-2.5 text-left min-w-0"
                        >
                          <span
                            className={`font-mono-tabular font-bold shrink-0 ${
                              isSelectedDraft ? 'text-[var(--accent)]' : ''
                            }`}
                          >
                            {alt.letter})
                          </span>
                          <span
                            className={`flex-1 leading-relaxed ${
                              isAltStriked ? 'line-through opacity-40' : ''
                            }`}
                          >
                            {alt.text}
                          </span>
                          {isConfirmedAlt && (
                            <span className="text-[11px] font-semibold text-sky-400 shrink-0 whitespace-nowrap">
                              Confirmada
                            </span>
                          )}
                          {!isConfirmedAlt && isSelectedDraft && (
                            <span className="text-[11px] font-medium text-[var(--accent)] shrink-0 whitespace-nowrap">
                              Selecionada
                            </span>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleStrikeAlternative(q.id, alt.letter);
                          }}
                          aria-pressed={isAltStriked}
                          title={isAltStriked ? `Restaurar alternativa ${alt.letter}` : `Riscar alternativa ${alt.letter}`}
                          className={`px-2.5 border-l border-[var(--border-hairline)]/60 flex items-center justify-center rounded-r-xl transition-colors shrink-0 ${
                            isAltStriked
                              ? 'text-amber-300 bg-amber-500/10'
                              : 'text-[var(--text-tertiary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-2)]'
                          }`}
                        >
                          <Strikethrough className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    );
                  }

                  const isOff = effectiveOff.official_answer === alt.letter;
                  const isMyCorrect = q.my_answer === alt.letter && q.is_correct === 1;
                  const isMyWrong = q.my_answer === alt.letter && q.is_correct === 0;
                  return (
                    <div
                      key={alt.letter}
                      className={`text-xs px-3 py-2 rounded-xl border flex items-start gap-2.5 transition-colors ${
                        isOff
                          ? 'bg-emerald-500/8 border-emerald-500/30 text-[var(--text-primary)]'
                          : isMyWrong
                            ? 'bg-red-500/8 border-red-500/30 text-[var(--text-primary)]'
                            : 'bg-[var(--surface-2)]/45 border-[var(--border-hairline)] text-[var(--text-secondary)]'
                      }`}
                    >
                      <span className="font-mono-tabular font-bold shrink-0">{alt.letter})</span>
                      <span
                        className={`flex-1 leading-relaxed ${
                          isAltStriked ? 'line-through opacity-40' : ''
                        }`}
                      >
                        {alt.text}
                      </span>
                      {isMyCorrect && (
                        <span className="text-[11px] font-medium text-emerald-400 shrink-0 whitespace-nowrap">
                          Acertou · Gabarito
                        </span>
                      )}
                      {isOff && !isMyCorrect && (
                        <span className="text-[11px] font-medium text-emerald-400/90 shrink-0 whitespace-nowrap">
                          Gabarito
                        </span>
                      )}
                      {isMyWrong && (
                        <span className="text-[11px] font-medium text-red-400/90 shrink-0 whitespace-nowrap">
                          Sua resposta
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}

        {/* Footer Actions */}
        {isAnswering ? (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--border-hairline)]/60">
            <div className="flex flex-wrap items-center gap-2.5">
              <label className="inline-flex items-center gap-1.5 text-xs text-[var(--text-secondary)] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={currentGuessFlag}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setSolveGuessFlags((prev) => ({ ...prev, [q.id]: checked }));
                    if (confirmedAnswers[q.id]) {
                      setConfirmedAnswers((prev) => ({
                        ...prev,
                        [q.id]: { ...prev[q.id], isGuess: checked },
                      }));
                    }
                  }}
                  className="accent-[var(--accent)] w-3.5 h-3.5"
                />
                <span>Dúvida / chute</span>
              </label>

              {fileApiPath && (
                <button
                  type="button"
                  onClick={() =>
                    setPreviewTarget({
                      apiPath: fileApiPath,
                      page: q.page_number,
                      title: q.question_number
                        ? `Q.${q.question_number} · ${q.file_name || q.practice_file_title || 'Arquivo'}`
                        : 'Visualizar arquivo',
                      mime: fileMime,
                    })
                  }
                  className="px-2.5 py-1.5 rounded-lg bg-[var(--surface-2)] border border-[var(--border-hairline)] text-xs font-medium flex items-center gap-1 hover:bg-[var(--surface-3)] whitespace-nowrap shrink-0"
                >
                  <Eye className="w-3.5 h-3.5" />
                  {q.page_number ? `Ver na prova (pág. ${q.page_number})` : 'Ver na prova'}
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {(currentDraftChoice || confirmedEntry) && (
                <button
                  type="button"
                  onClick={() => {
                    setDraftChoices((prev) => {
                      const next = { ...prev };
                      delete next[q.id];
                      return next;
                    });
                    setConfirmedAnswers((prev) => {
                      const next = { ...prev };
                      delete next[q.id];
                      return next;
                    });
                  }}
                  className="px-2.5 py-1.5 rounded-lg border border-[var(--border-hairline)] text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] whitespace-nowrap shrink-0"
                >
                  Limpar
                </button>
              )}

              <button
                type="button"
                disabled={!currentDraftChoice}
                onClick={() => handleConfirmQuestionAnswer(q, false)}
                className="px-3 py-1.5 rounded-lg bg-[var(--surface-2)] hover:bg-[var(--surface-3)] border border-[var(--border-hairline)] text-xs font-semibold flex items-center gap-1.5 disabled:opacity-40 whitespace-nowrap shrink-0"
              >
                <Check className="w-3.5 h-3.5" />
                <span>{confirmedEntry ? 'Atualizar marcação' : 'Confirmar resposta'}</span>
              </button>

              {filteredQuestions.length > 1 && (
                <button
                  type="button"
                  disabled={!currentDraftChoice}
                  onClick={() => handleConfirmQuestionAnswer(q, true)}
                  className="px-3 py-1.5 rounded-lg bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold flex items-center gap-1.5 disabled:opacity-40 whitespace-nowrap shrink-0"
                >
                  <CheckCheck className="w-3.5 h-3.5" />
                  <span>Confirmar e próxima</span>
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--border-hairline)]/60">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setTrainInitialQuestionId(q.id);
                  setTrainOpen(true);
                }}
                className="px-3 py-1.5 rounded-lg bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <Play className="w-3.5 h-3.5" /> Treinar
              </button>

              {fileApiPath && (
                <button
                  type="button"
                  onClick={() =>
                    setPreviewTarget({
                      apiPath: fileApiPath,
                      page: q.page_number,
                      title: q.question_number
                        ? `Q.${q.question_number} · ${q.file_name || q.practice_file_title || 'Arquivo'}`
                        : 'Visualizar arquivo',
                      mime: fileMime,
                    })
                  }
                  className="px-2.5 py-1.5 rounded-lg bg-[var(--surface-2)] border border-[var(--border-hairline)] text-xs font-medium flex items-center gap-1 hover:bg-[var(--surface-3)] whitespace-nowrap shrink-0"
                >
                  <Eye className="w-3.5 h-3.5" />
                  {q.page_number ? `Ver na prova (pág. ${q.page_number})` : 'Ver na prova'}
                </button>
              )}

              <button
                type="button"
                onClick={() => handleSendToErrors(q)}
                className="px-2.5 py-1.5 rounded-lg bg-[var(--surface-2)] border border-[var(--border-hairline)] text-xs font-medium flex items-center gap-1 hover:text-red-400 whitespace-nowrap shrink-0"
              >
                <AlertCircle className="w-3.5 h-3.5" />
                {q.error_id ? 'No Caderno' : 'Enviar p/ Erros'}
              </button>

              <button
                type="button"
                onClick={() => void openFlashcardModal(q)}
                className="px-2.5 py-1.5 rounded-lg bg-[var(--surface-2)] border border-[var(--border-hairline)] text-xs font-medium flex items-center gap-1 hover:text-[var(--accent)] whitespace-nowrap shrink-0"
              >
                <Layers className="w-3.5 h-3.5" /> Flashcard
              </button>

              <button
                type="button"
                onClick={() => setVerifyIndex(globalFilteredIdx >= 0 ? globalFilteredIdx : cardIdx)}
                className="px-2.5 py-1.5 rounded-lg bg-[var(--surface-2)] border border-[var(--border-hairline)] text-xs font-medium flex items-center gap-1 hover:text-[var(--accent)] whitespace-nowrap shrink-0"
              >
                <Columns className="w-3.5 h-3.5" /> Conferir
              </button>

              {!isEditing && (
                <button
                  type="button"
                  onClick={() => startEditingQuestion(q)}
                  className="px-2.5 py-1.5 rounded-lg bg-[var(--surface-2)] border border-[var(--border-hairline)] text-xs font-medium flex items-center gap-1 hover:text-[var(--text-primary)] whitespace-nowrap shrink-0"
                >
                  <Edit3 className="w-3.5 h-3.5" /> Editar
                </button>
              )}
            </div>

            <div className="flex items-center gap-1.5">
              {q.status !== 'conferida' && (
                <button
                  type="button"
                  onClick={() => handlePatchQuestion(q, { status: 'conferida' })}
                  title="Marcar questão como conferida"
                  className="px-2.5 py-1.5 rounded-lg text-xs text-emerald-400 hover:bg-emerald-500/10 flex items-center gap-1 whitespace-nowrap shrink-0"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" /> Conferida
                </button>
              )}
              <button
                type="button"
                aria-label="Excluir questão"
                onClick={() => handleDeleteQuestion(q)}
                className="p-1.5 rounded-lg text-[var(--text-tertiary)] hover:text-[var(--semantic-error)]"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <div id={sectionId} className="rounded-[24px] liquid-glass p-5 sm:p-6 space-y-4">
      {/* Header + Action Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h4 className="text-base font-display font-bold flex items-center gap-2">
            <BookOpen className="w-4 h-4 text-[var(--accent)] shrink-0" />
            <span>{title}</span>
            {computedSummary.total > 0 && (
              <span className="text-xs font-mono-tabular text-[var(--text-tertiary)] font-normal">
                · {computedSummary.total} {computedSummary.total === 1 ? 'questão' : 'questões'}
              </span>
            )}
          </h4>
          <p className="text-xs text-[var(--text-secondary)] mt-0.5">
            Transcrição fiel com Gemini, classificação de dificuldade, modo conferir lado a lado e envio para Erros e Flashcards.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {dailyGeminiCalls !== null && (
            <span
              title="Chamadas ao Gemini realizadas hoje"
              className="text-[11px] font-mono-tabular text-[var(--text-tertiary)] px-2.5 py-1 rounded-lg bg-[var(--surface-2)]/70 border border-[var(--border-hairline)] whitespace-nowrap shrink-0"
            >
              {dailyGeminiCalls} {dailyGeminiCalls === 1 ? 'chamada IA hoje' : 'chamadas IA hoje'}
            </span>
          )}

          {typeof autoTranscribeEnabled === 'boolean' && onToggleAutoTranscribe && (
            <label className="inline-flex items-center gap-1.5 text-xs text-[var(--text-secondary)] cursor-pointer select-none px-3 py-1.5 rounded-lg bg-[var(--surface-2)] border border-[var(--border-hairline)] whitespace-nowrap shrink-0">
              <input
                type="checkbox"
                checked={autoTranscribeEnabled}
                onChange={(e) => onToggleAutoTranscribe(e.target.checked)}
                className="accent-[var(--accent)] w-3.5 h-3.5"
              />
              <span>Transcrever ao anexar</span>
            </label>
          )}

          <button
            type="button"
            onClick={() => setManualModalOpen(true)}
            className="px-3 py-1.5 rounded-lg bg-[var(--surface-2)] hover:bg-[var(--surface-3)] border border-[var(--border-hairline)] text-xs font-medium flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Nova questão</span>
          </button>

          <button
            type="button"
            onClick={handleManualRefreshStatus}
            disabled={loading}
            title="Atualizar status da fila e lista de questões"
            className="px-3 py-1.5 rounded-lg bg-[var(--surface-2)] hover:bg-[var(--surface-3)] border border-[var(--border-hairline)] text-xs font-medium flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Atualizar</span>
          </button>

          {filteredQuestions.length > 0 && (
            <button
              type="button"
              onClick={() => setVerifyIndex(activeIndex)}
              className="px-3 py-1.5 rounded-lg bg-[var(--surface-2)] hover:bg-[var(--surface-3)] border border-[var(--border-hairline)] text-xs font-medium flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <Columns className="w-3.5 h-3.5" />
              <span>Modo conferir</span>
            </button>
          )}

          {filteredQuestions.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setTrainInitialQuestionId(null);
                setTrainOpen(true);
              }}
              className="px-3.5 py-1.5 rounded-lg bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <Play className="w-3.5 h-3.5" />
              <span>Treinar filtradas ({filteredQuestions.length})</span>
            </button>
          )}
        </div>
      </div>

      {/* First-time Gemini privacy disclosure */}
      {!noticeDismissed && (
        <div className="rounded-xl bg-sky-500/8 border border-sky-500/25 px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs text-[var(--text-secondary)]">
          <div className="flex items-center gap-2 min-w-0">
            <Sparkles className="w-3.5 h-3.5 text-sky-400 shrink-0" />
            <span>Os arquivos são enviados ao Google para transcrição.</span>
          </div>
          <button
            type="button"
            onClick={() => {
              setNoticeDismissed(true);
              try {
                window.localStorage.setItem(GEMINI_NOTICE_STORAGE_KEY, '1');
              } catch {
                // ignore
              }
            }}
            className="text-xs font-semibold text-sky-400 hover:underline whitespace-nowrap shrink-0"
          >
            Entendi
          </button>
        </div>
      )}

      {/* File Selector, Language Switcher, Progress Bar & Transcribe Trigger */}
      {(fileChoices.length > 0 || practiceFileId || showLanguageSwitcher) && (
        <div className="rounded-xl bg-[var(--surface-2)]/60 border border-[var(--border-hairline)] p-3.5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[220px]">
              {fileChoices.length > 0 && !practiceFileId && (
                <LiquidSelect
                  compact
                  ariaLabel="Selecionar arquivo para transcrever"
                  value={selectedTargetFileId}
                  onChange={setSelectedTargetFileId}
                  options={fileChoices}
                  className="min-w-[220px] max-w-full text-xs"
                />
              )}
              {(fileChoices.length > 0 || practiceFileId) && (
                <>
                  <button
                    type="button"
                    disabled={transcribing || !selectedTargetFileId}
                    onClick={() => handleTranscribe(false)}
                    className="px-3.5 py-1.5 rounded-lg bg-[var(--accent-soft)] text-[var(--accent)] border border-[var(--accent)]/30 text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>{transcribing ? 'Transcrevendo...' : 'Transcrever questões'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={transcribing || !selectedTargetFileId}
                    onClick={() => handleTranscribe(true)}
                    className="px-3 py-1.5 rounded-lg bg-[var(--surface-1)] hover:bg-[var(--surface-3)] border border-[var(--border-hairline)] text-xs font-medium whitespace-nowrap shrink-0"
                  >
                    Reprocessar
                  </button>
                </>
              )}

              {showLanguageSwitcher && examId && (
                <div className="inline-flex items-center gap-1 rounded-lg bg-[var(--surface-1)] border border-[var(--border-hairline)] px-2 py-1 text-xs">
                  <Globe className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
                  <span className="text-[11px] text-[var(--text-tertiary)] mr-1">Idioma:</span>
                  {(['Inglês', 'Espanhol'] as const).map((lang) => {
                    const isActive = activeForeignLanguage === lang;
                    return (
                      <button
                        key={lang}
                        type="button"
                        disabled={swappingLanguage}
                        onClick={() => void handleSwapForeignLanguage(lang)}
                        className={`px-2 py-0.5 rounded-md font-semibold transition-colors whitespace-nowrap ${
                          isActive
                            ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                            : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        {lang}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {progressJob && (
              <div className="text-xs font-mono-tabular text-[var(--text-secondary)] flex items-center gap-2">
                <span
                  className={`w-2 h-2 rounded-full shrink-0 ${
                    progressJob.status === 'done'
                      ? 'bg-emerald-400'
                      : progressJob.status === 'error'
                        ? 'bg-red-400'
                        : 'bg-amber-400'
                  }`}
                />
                <span>
                  {progressJob.status === 'queued' && 'Na fila de transcrição'}
                  {progressJob.status === 'processing' &&
                    `Transcrevendo${progressJob.range_label ? ` (${progressJob.range_label})` : ''} · ${progressJob.questions_extracted} extraída(s)`}
                  {progressJob.status === 'done' &&
                    `Concluído: ${progressJob.questions_extracted} questão(ões)${
                      progressJob.range_label ? ` (${progressJob.range_label})` : ''
                    }`}
                  {progressJob.status === 'error' && `Falha: ${progressJob.error_message || 'erro ao processar'}`}
                </span>
              </div>
            )}
          </div>

          {/* Live Transcription Progress Bar */}
          {progressJob && (progressJob.status === 'queued' || progressJob.status === 'processing' || (progressJob.status === 'done' && computedSummary.total > 0)) && (
            <div className="space-y-1.5 pt-1">
              <div className="flex items-center justify-between gap-2 text-[11px] font-mono-tabular text-[var(--text-secondary)]">
                <span>
                  {progressJob.status === 'done'
                    ? 'Progresso da transcrição'
                    : progressJob.status === 'queued'
                      ? 'Preparando leitura da prova...'
                      : `Transcrevendo prova automaticamente${progressJob.range_label ? ` · ${progressJob.range_label}` : ''}`}
                </span>
                <span className="font-semibold text-[var(--text-primary)]">
                  {expectedTotalFromJob > 0
                    ? `${Math.min(computedSummary.total, expectedTotalFromJob)}/${expectedTotalFromJob} questões · `
                    : ''}
                  {transcriptionProgressPct}%
                </span>
              </div>
              <div className="h-2 w-full rounded-full bg-[var(--surface-1)] border border-[var(--border-hairline)]/60 overflow-hidden">
                <div
                  className={`h-full rounded-full transition-[width] duration-300 ${
                    progressJob.status === 'done'
                      ? 'bg-emerald-400'
                      : 'bg-[var(--accent)]'
                  }`}
                  style={{ width: `${transcriptionProgressPct}%` }}
                />
              </div>
            </div>
          )}

          {/* Job Warnings & Mismatch Alerts */}
          {activeJob?.warnings && activeJob.warnings.length > 0 && (
            <div className="rounded-lg bg-amber-500/10 border border-amber-500/30 px-3 py-2 space-y-1 text-xs text-amber-200">
              {activeJob.warnings.map((w, idx) => (
                <div key={idx} className="flex items-start gap-2">
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
                  <span>{w}</span>
                </div>
              ))}
              {bookletColor &&
                activeJob.detected_booklet_color &&
                bookletColor.toLowerCase() !== activeJob.detected_booklet_color.toLowerCase() &&
                examId && (
                  <div className="pt-1 flex items-center gap-2">
                    <span className="text-[11px] text-amber-300">
                      Deseja atualizar a cor do caderno para {activeJob.detected_booklet_color}?
                    </span>
                    <button
                      type="button"
                      onClick={async () => {
                        await api.patch(`/exams/${examId}`, {
                          booklet_color: activeJob.detected_booklet_color,
                        });
                        bumpData();
                        pushToast({ message: 'Cor do caderno atualizada!', tone: 'success' });
                      }}
                      className="px-2 py-0.5 rounded bg-amber-500/20 border border-amber-500/40 text-[11px] font-semibold hover:bg-amber-500/30"
                    >
                      Atualizar cor
                    </button>
                  </div>
                )}
            </div>
          )}

          {/* Error fallback banner when Gemini is unconfigured or fails */}
          {activeJob?.status === 'error' && (
            <div className="rounded-lg bg-red-500/10 border border-red-500/30 px-3 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-red-200">
              <span>{activeJob.error_message || 'Não foi possível concluir a transcrição automática.'}</span>
              <button
                type="button"
                onClick={() => setManualModalOpen(true)}
                className="px-3 py-1 rounded-lg bg-[var(--surface-1)] border border-[var(--border-hairline)] text-xs font-semibold text-[var(--text-primary)] whitespace-nowrap shrink-0"
              >
                Adicionar questão manualmente
              </button>
            </div>
          )}

          {/* Verification Summary + Retry Missing */}
          {(computedSummary.total > 0 || hasRetryableIssues) && (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--border-hairline)]/60 text-xs">
              <div className="flex flex-wrap items-center gap-2 font-mono-tabular text-[var(--text-secondary)]">
                <span>
                  <strong className="text-[var(--text-primary)]">{computedSummary.total}</strong> de{' '}
                  <strong className="text-[var(--text-primary)]">{expectedTotalFromJob}</strong> questões transcritas
                </span>
                <span>·</span>
                <span className={computedSummary.needsReviewCount > 0 ? 'text-amber-400 font-semibold' : ''}>
                  {computedSummary.needsReviewCount} para revisar
                </span>
                <span>·</span>
                <span className="text-emerald-400">
                  {computedSummary.conferidaCount ?? 0} conferidas
                </span>
                {activeJob?.missing_numbers && activeJob.missing_numbers.length > 0 && (
                  <>
                    <span>·</span>
                    <span className="text-red-400">
                      Faltando: {activeJob.missing_numbers.slice(0, 12).map((n) => `Q.${n}`).join(', ')}
                      {activeJob.missing_numbers.length > 12
                        ? ` (+${activeJob.missing_numbers.length - 12})`
                        : ''}
                    </span>
                  </>
                )}
              </div>

              {hasRetryableIssues && activeJob && (
                <button
                  type="button"
                  disabled={retryingMissing}
                  onClick={() => void handleRetryMissing(activeJob.target_id, activeJob.target_kind)}
                  className="px-3 py-1 rounded-lg bg-amber-500/15 border border-amber-500/35 text-amber-300 text-xs font-semibold flex items-center gap-1.5 hover:bg-amber-500/25 disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>{retryingMissing ? 'Retranscrevendo...' : 'Retranscrever só estas'}</span>
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/* Mandatory Gabarito Notice when Exam has questions but no official gabarito yet */}
      {examId && questions.length > 0 && !hasOfficialGabarito && (
        <div className="rounded-xl bg-amber-500/8 border border-amber-500/30 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5 text-xs">
          <div className="flex items-start gap-2 min-w-0 text-amber-200">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            <span>
              <strong className="text-amber-300">Gabarito obrigatório:</strong>{' '}
              {hasGabaritoFileExtracting
                ? 'Estamos extraindo o gabarito oficial anexado. Assim que concluir, ele aparecerá automaticamente aqui e liberará o modo Responder Prova.'
                : 'Anexe o arquivo de gabarito oficial acima para exibir o gabarito nas questões e liberar a correção no modo Responder Prova.'}
            </span>
          </div>
          {onRequestAttachGabarito && !hasGabaritoFileExtracting && (
            <button
              type="button"
              onClick={onRequestAttachGabarito}
              className="px-3 py-1 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-200 font-semibold whitespace-nowrap shrink-0"
            >
              Anexar gabarito
            </button>
          )}
        </div>
      )}

      {/* Difficulty & Metrics Summary Strip */}
      {computedSummary.total > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-xs">
          <div className="rounded-xl bg-[var(--surface-2)]/55 border border-[var(--border-hairline)]/60 p-3">
            <div className="text-[11px] text-[var(--text-tertiary)]">Fáceis (0–33)</div>
            <div className="text-base font-mono-tabular font-bold text-emerald-400 mt-0.5">
              {computedSummary.byDifficulty.facil.total}
            </div>
          </div>
          <div className="rounded-xl bg-[var(--surface-2)]/55 border border-[var(--border-hairline)]/60 p-3">
            <div className="text-[11px] text-[var(--text-tertiary)]">Médias (34–66)</div>
            <div className="text-base font-mono-tabular font-bold text-amber-400 mt-0.5">
              {computedSummary.byDifficulty.media.total}
            </div>
          </div>
          <div className="rounded-xl bg-[var(--surface-2)]/55 border border-[var(--border-hairline)]/60 p-3">
            <div className="text-[11px] text-[var(--text-tertiary)]">Difíceis (67–100)</div>
            <div className="text-base font-mono-tabular font-bold text-red-400 mt-0.5">
              {computedSummary.byDifficulty.dificil.total}
            </div>
          </div>
          <div className="rounded-xl bg-[var(--surface-2)]/55 border border-[var(--border-hairline)]/60 p-3">
            <div className="text-[11px] text-[var(--text-tertiary)]">Erros de base</div>
            <div className="text-base font-mono-tabular font-bold text-red-400 mt-0.5">
              {computedSummary.baseErrorsCount}
            </div>
          </div>
          <div className="rounded-xl bg-[var(--surface-2)]/55 border border-[var(--border-hairline)]/60 p-3">
            <div className="text-[11px] text-[var(--text-tertiary)]">Com gabarito</div>
            <div className="text-base font-mono-tabular font-bold mt-0.5">
              {computedSummary.withGabaritoCount}/{computedSummary.total}
            </div>
          </div>
        </div>
      )}

      {/* Portal Mode Switch + Solve Action Bar (for Simulados & ENEM) */}
      {examId && questions.length > 0 && (
        <div className="rounded-xl bg-[var(--surface-2)]/55 border border-[var(--border-hairline)] p-3 flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex items-center p-0.5 rounded-lg bg-[var(--surface-1)] border border-[var(--border-hairline)] text-xs">
            <button
              type="button"
              onClick={() => {
                setPortalMode('gabarito');
                setActiveIndex(0);
              }}
              className={`px-3 py-1.5 rounded-md font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                portalMode === 'gabarito'
                  ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Eye className="w-3.5 h-3.5" />
              <span>Ver Gabarito</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setPortalMode('solve');
                setEditingId(null);
                setActiveIndex(0);
              }}
              className={`px-3 py-1.5 rounded-md font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                portalMode === 'solve'
                  ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <PenLine className="w-3.5 h-3.5" />
              <span>Responder Prova</span>
            </button>
          </div>

          {portalMode === 'solve' && hasOfficialGabarito && (
            <div className="flex flex-wrap items-center gap-2.5 text-xs">
              {solvePhase === 'answering' ? (
                <>
                  <span className="font-mono-tabular text-[var(--text-secondary)]">
                    Confirmadas:{' '}
                    <strong className="text-[var(--text-primary)]">{confirmedCountInSolve}</strong> de{' '}
                    <strong className="text-[var(--text-primary)]">{questions.length}</strong>
                  </span>
                  <button
                    type="button"
                    disabled={submittingExamAnswers || confirmedCountInSolve === 0}
                    onClick={() => void handleSubmitExamAnswers()}
                    className="px-3.5 py-1.5 rounded-lg bg-emerald-500 text-white text-xs font-semibold flex items-center gap-1.5 hover:opacity-95 disabled:opacity-45 whitespace-nowrap shrink-0"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>
                      {submittingExamAnswers ? 'Enviando...' : 'Finalizar e enviar para o gabarito'}
                    </span>
                  </button>
                </>
              ) : (
                <>
                  {solveResultSummary && (
                    <span className="font-mono-tabular text-[var(--text-secondary)]">
                      Resultado:{' '}
                      <strong className="text-emerald-400">{solveResultSummary.correct} acertos</strong>
                      {' · '}
                      <strong className="text-red-400">{solveResultSummary.wrong} erros</strong>
                      {solveResultSummary.accuracyPct !== null
                        ? ` (${solveResultSummary.accuracyPct}%)`
                        : ''}
                    </span>
                  )}
                  {solvedWrongPendingIds.length > 0 && (
                    <button
                      type="button"
                      disabled={bulkSending}
                      onClick={() => void handleSendSolvedWrongToErrors()}
                      className="px-3 py-1.5 rounded-lg bg-red-500/12 border border-red-500/35 text-red-300 text-xs font-semibold flex items-center gap-1.5 hover:bg-red-500/20 disabled:opacity-50 whitespace-nowrap shrink-0"
                    >
                      <AlertCircle className="w-3.5 h-3.5" />
                      <span>Enviar {solvedWrongPendingIds.length} erro(s) ao Caderno</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleRestartSolveAttempt}
                    className="px-3 py-1.5 rounded-lg bg-[var(--surface-1)] border border-[var(--border-hairline)] text-xs font-medium flex items-center gap-1.5 hover:bg-[var(--surface-3)] whitespace-nowrap shrink-0"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Responder novamente</span>
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      )}

      {/* Search, Filters & View Mode Switch */}
      {questions.length > 0 && !(portalMode === 'solve' && !hasOfficialGabarito) && (
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[260px]">
            <div className="relative flex-1 min-w-[190px] max-w-sm">
              <Search className="w-3.5 h-3.5 text-[var(--text-tertiary)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscar no enunciado, tópico ou nº..."
                className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-[var(--surface-2)] border border-[var(--border-hairline)] text-xs focus:outline-none focus:border-[var(--accent)]"
              />
            </div>

            {portalMode === 'solve' ? (
              <div className="inline-flex items-center p-0.5 rounded-lg bg-[var(--surface-2)] border border-[var(--border-hairline)] text-xs">
                {(solvePhase === 'answering'
                  ? [
                      { value: 'all', label: 'Todas' },
                      { value: 'pending', label: 'Sem confirmar' },
                      { value: 'confirmed', label: 'Confirmadas' },
                    ]
                  : [
                      { value: 'all', label: 'Todas' },
                      { value: 'correct', label: 'Acertos' },
                      { value: 'wrong', label: 'Erros' },
                    ]
                ).map((tab) => (
                  <button
                    key={tab.value}
                    type="button"
                    onClick={() => {
                      setSolveNavFilter(tab.value as typeof solveNavFilter);
                      setActiveIndex(0);
                    }}
                    className={`px-2.5 py-1 rounded-md font-medium transition-colors whitespace-nowrap shrink-0 ${
                      solveNavFilter === tab.value
                        ? 'bg-[var(--surface-1)] text-[var(--text-primary)] shadow-sm'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            ) : (
              <>
                <LiquidSelect
                  compact
                  ariaLabel="Filtrar dificuldade"
                  value={filterDiff}
                  onChange={(v) => setFilterDiff(v as '' | QuestionDifficulty)}
                  options={[
                    { value: '', label: 'Dificuldade: Todas' },
                    { value: 'facil', label: 'Fácil' },
                    { value: 'media', label: 'Média' },
                    { value: 'dificil', label: 'Difícil' },
                  ]}
                />

                {availableAreas.length > 1 && (
                  <LiquidSelect
                    compact
                    ariaLabel="Filtrar área"
                    value={filterArea}
                    onChange={setFilterArea}
                    options={[
                      { value: '', label: 'Área: Todas' },
                      ...availableAreas.map((a) => ({ value: a, label: a })),
                    ]}
                  />
                )}

                {availableLanguages.length > 0 && (
                  <LiquidSelect
                    compact
                    ariaLabel="Filtrar idioma"
                    value={filterLanguage}
                    onChange={(v) => setFilterLanguage(v as '' | QuestionLanguage)}
                    options={[
                      { value: '', label: 'Idioma: Todos' },
                      { value: 'ingles', label: 'Inglês' },
                      { value: 'espanhol', label: 'Espanhol' },
                    ]}
                  />
                )}

                <LiquidSelect
                  compact
                  ariaLabel="Filtrar status"
                  value={filterStatus}
                  onChange={(v) => setFilterStatus(v as typeof filterStatus)}
                  options={[
                    { value: 'all', label: 'Situação: Todas' },
                    { value: 'needs_review', label: 'Para revisar' },
                    { value: 'conferida', label: 'Conferidas' },
                    { value: 'wrong', label: 'Erradas' },
                    { value: 'unanswered', label: 'Sem resposta' },
                  ]}
                />
              </>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {portalMode === 'gabarito' && selectedList.length > 0 && (
              <button
                type="button"
                disabled={bulkSending}
                onClick={handleBulkToErrors}
                className="px-3 py-1.5 rounded-lg bg-red-500/15 border border-red-500/35 text-red-400 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <AlertCircle className="w-3.5 h-3.5" />
                <span>Enviar selecionadas ao Caderno ({selectedList.length})</span>
              </button>
            )}

            <div className="inline-flex items-center p-0.5 rounded-lg bg-[var(--surface-2)] border border-[var(--border-hairline)] text-xs">
              <button
                type="button"
                onClick={() => setViewMode('single')}
                className={`px-2.5 py-1 rounded-md font-medium transition-colors whitespace-nowrap shrink-0 ${
                  viewMode === 'single'
                    ? 'bg-[var(--surface-1)] text-[var(--text-primary)] shadow-sm'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                Navegar 1 a 1
              </button>
              <button
                type="button"
                onClick={() => setViewMode('list')}
                className={`px-2.5 py-1 rounded-md font-medium flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 ${
                  viewMode === 'list'
                    ? 'bg-[var(--surface-1)] text-[var(--text-primary)] shadow-sm'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <LayoutList className="w-3 h-3" /> Lista
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Question Navigator Menu (1, 2, 3...) + Single/Paginated Question View OR Mandatory Gabarito Gate */}
      {questions.length === 0 ? (
        <div className="rounded-xl bg-[var(--surface-2)]/40 border border-dashed border-[var(--border-hairline)] p-6 text-center space-y-2">
          <p className="text-xs font-medium text-[var(--text-secondary)]">
            Nenhuma questão transcrita ainda.
          </p>
          <p className="text-xs text-[var(--text-tertiary)]">
            Anexe o PDF ou imagens da prova/lista e clique em{' '}
            <strong className="text-[var(--text-secondary)]">Transcrever questões</strong>, ou adicione manualmente.
          </p>
        </div>
      ) : portalMode === 'solve' && !hasOfficialGabarito ? (
        <div className="rounded-2xl bg-[var(--surface-2)]/50 border border-amber-500/30 p-6 text-center space-y-3">
          <div className="w-10 h-10 rounded-full bg-amber-500/12 border border-amber-500/30 text-amber-400 flex items-center justify-center mx-auto">
            <AlertTriangle className="w-5 h-5" />
          </div>
          <div className="space-y-1 max-w-md mx-auto">
            <p className="text-sm font-display font-bold text-[var(--text-primary)]">
              Anexe o gabarito oficial para responder por aqui
            </p>
            <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
              O modo Responder Prova corrige suas respostas automaticamente e atualiza o cartão lá em cima. Anexe o PDF ou imagem do gabarito oficial primeiro.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            {onRequestAttachGabarito && (
              <button
                type="button"
                onClick={onRequestAttachGabarito}
                className="px-4 py-2 rounded-xl bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold whitespace-nowrap shrink-0"
              >
                Anexar gabarito oficial
              </button>
            )}
            <button
              type="button"
              onClick={() => setPortalMode('gabarito')}
              className="px-3.5 py-2 rounded-xl bg-[var(--surface-1)] border border-[var(--border-hairline)] text-xs font-medium whitespace-nowrap shrink-0"
            >
              Voltar para Ver Gabarito
            </button>
          </div>
        </div>
      ) : filteredQuestions.length === 0 ? (
        <p className="text-xs text-[var(--text-tertiary)] py-6 text-center">
          Nenhuma questão encontrada para esses filtros.
        </p>
      ) : (
        <div className="space-y-4">
          {viewMode === 'single' && (
            <div className="rounded-2xl bg-[var(--surface-2)]/55 border border-[var(--border-hairline)] p-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs text-[var(--text-secondary)] font-mono-tabular flex items-center gap-2">
                  <span className="font-semibold text-[var(--text-primary)]">
                    Navegador de Questões
                  </span>
                  <span>·</span>
                  <span>
                    {activeIndex + 1} de {filteredQuestions.length}
                  </span>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={activeIndex <= 0}
                    onClick={() => setActiveIndex((i) => Math.max(0, i - 1))}
                    className="px-2.5 py-1 rounded-lg bg-[var(--surface-1)] border border-[var(--border-hairline)] text-xs font-medium flex items-center gap-1 disabled:opacity-40 whitespace-nowrap shrink-0"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" /> Anterior
                  </button>
                  <button
                    type="button"
                    disabled={activeIndex >= filteredQuestions.length - 1}
                    onClick={() => setActiveIndex((i) => Math.min(filteredQuestions.length - 1, i + 1))}
                    className="px-2.5 py-1 rounded-lg bg-[var(--surface-1)] border border-[var(--border-hairline)] text-xs font-medium flex items-center gap-1 disabled:opacity-40 whitespace-nowrap shrink-0"
                  >
                    Próxima <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {visibleNavItems.map((qItem, idx) => {
                  const isCurrent = idx === activeIndex;
                  const label = qItem.question_number
                    ? String(qItem.question_number).padStart(2, '0')
                    : `#${idx + 1}`;
                  const isAnsweringSolve = portalMode === 'solve' && solvePhase === 'answering';
                  const isConfirmedInSolve = Boolean(confirmedAnswers[qItem.id]);
                  const hasDraftInSolve = Boolean(draftChoices[qItem.id]);
                  const isRight = !isAnsweringSolve && qItem.is_correct === 1;
                  const isWrong = !isAnsweringSolve && qItem.is_correct === 0;
                  const isReview = !isAnsweringSolve && qItem.status === 'needs_review';
                  const isConferida = !isAnsweringSolve && qItem.status === 'conferida';
                  return (
                    <button
                      key={qItem.id}
                      type="button"
                      onClick={() => {
                        setActiveIndex(idx);
                        setEditingId(null);
                      }}
                      title={
                        qItem.topic_title && !isAnsweringSolve
                          ? `${qItem.question_number ? `Q.${qItem.question_number}` : ''} · ${qItem.topic_title}`
                          : undefined
                      }
                      className={`h-8 min-w-[38px] px-2 rounded-lg text-xs font-mono-tabular font-semibold border transition-colors flex items-center justify-center gap-1 ${
                        isCurrent
                          ? 'bg-[var(--accent)] text-[var(--accent-fg)] border-transparent shadow-sm'
                          : isAnsweringSolve
                            ? isConfirmedInSolve
                              ? 'bg-sky-500/12 border-sky-500/35 text-sky-300 hover:bg-sky-500/20'
                              : hasDraftInSolve
                                ? 'bg-[var(--surface-2)] border-[var(--accent)]/45 text-[var(--text-primary)]'
                                : 'bg-[var(--surface-1)] border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--accent)]/50'
                            : isRight
                              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300 hover:bg-emerald-500/20'
                              : isWrong
                                ? 'bg-red-500/10 border-red-500/30 text-red-300 hover:bg-red-500/20'
                                : isReview
                                  ? 'bg-amber-500/10 border-amber-500/35 text-amber-300 hover:bg-amber-500/20'
                                  : isConferida
                                    ? 'bg-sky-500/10 border-sky-500/35 text-sky-300 hover:bg-sky-500/20'
                                    : 'bg-[var(--surface-1)] border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--accent)]/50'
                      }`}
                    >
                      <span>{label}</span>
                      {((isAnsweringSolve && isConfirmedInSolve) || isRight) && !isCurrent && (
                        <Check className="w-2.5 h-2.5" />
                      )}
                    </button>
                  );
                })}

                {filteredQuestions.length > 45 && (
                  <button
                    type="button"
                    onClick={() => setShowAllNavNums((v) => !v)}
                    className="h-8 px-2.5 rounded-lg bg-[var(--surface-1)] border border-[var(--border-hairline)] text-xs font-medium text-[var(--accent)] hover:underline whitespace-nowrap"
                  >
                    {showAllNavNums
                      ? 'Mostrar menos'
                      : `Ver todas (${filteredQuestions.length})`}
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Question Cards */}
          <div className={`space-y-3 ${compact && viewMode === 'list' ? 'max-h-[420px] overflow-y-auto pr-1' : ''}`}>
            {displayedQuestions.map(renderQuestionCard)}
          </div>

          {/* List Mode Pagination */}
          {viewMode === 'list' && totalListPages > 1 && (
            <div className="flex items-center justify-between pt-2 border-t border-[var(--border-hairline)]/60 text-xs">
              <span className="font-mono-tabular text-[var(--text-tertiary)]">
                Página {listPage + 1} de {totalListPages}
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={listPage <= 0}
                  onClick={() => setListPage((p) => Math.max(0, p - 1))}
                  className="px-2.5 py-1 rounded-lg bg-[var(--surface-2)] border border-[var(--border-hairline)] disabled:opacity-40"
                >
                  Anterior
                </button>
                <button
                  type="button"
                  disabled={listPage >= totalListPages - 1}
                  onClick={() => setListPage((p) => Math.min(totalListPages - 1, p + 1))}
                  className="px-2.5 py-1 rounded-lg bg-[var(--surface-2)] border border-[var(--border-hairline)] disabled:opacity-40"
                >
                  Próxima
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Interactive Training Modal */}
      <QuestionTrainModal
        open={trainOpen}
        onClose={() => setTrainOpen(false)}
        questions={filteredQuestions}
        initialQuestionId={trainInitialQuestionId}
        title={title}
        onAnswered={() => {
          void loadQuestions();
          onQuestionsChanged?.();
        }}
      />

      {/* Foreign Language Selection Modal before ENEM Transcription */}
      <SpringModal
        open={languagePromptReprocess !== null}
        onClose={() => setLanguagePromptReprocess(null)}
        ariaLabel="Escolher língua estrangeira"
        zIndexClass="z-[96]"
        panelClassName="w-full max-w-md rounded-[24px] liquid-modal p-6 space-y-4"
      >
        <div className="flex items-start justify-between gap-2">
          <div>
            <h4 className="text-base font-display font-bold flex items-center gap-2">
              <Globe className="w-4 h-4 text-[var(--accent)]" />
              Qual língua estrangeira você fez?
            </h4>
            <p className="text-xs text-[var(--text-secondary)] mt-1">
              O ENEM Dia 1 contém questões 1 a 5 de Inglês e Espanhol. Vamos transcrever somente a sua opção.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setLanguagePromptReprocess(null)}
            className="p-1.5 rounded-full hover:bg-[var(--surface-2)] text-[var(--text-tertiary)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => void handleConfirmLanguageAndTranscribe('Inglês')}
            className="p-4 rounded-2xl bg-[var(--surface-2)] hover:bg-[var(--accent-soft)] border border-[var(--border-hairline)] hover:border-[var(--accent)] text-sm font-semibold transition-colors"
          >
            Inglês
          </button>
          <button
            type="button"
            onClick={() => void handleConfirmLanguageAndTranscribe('Espanhol')}
            className="p-4 rounded-2xl bg-[var(--surface-2)] hover:bg-[var(--accent-soft)] border border-[var(--border-hairline)] hover:border-[var(--accent)] text-sm font-semibold transition-colors"
          >
            Espanhol
          </button>
        </div>
      </SpringModal>

      {/* "Modo Conferir" Side-by-Side Modal */}
      <SpringModal
        open={Boolean(verifyQuestion && verifyDraft)}
        onClose={() => setVerifyIndex(null)}
        ariaLabel="Modo conferir transcrição"
        zIndexClass="z-[95]"
        panelClassName="w-full max-w-6xl rounded-[24px] liquid-modal p-5 max-h-[92vh] overflow-y-auto space-y-4"
      >
        {verifyQuestion && verifyDraft && (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[var(--border-hairline)]">
              <div className="flex items-center gap-2">
                <Columns className="w-4 h-4 text-[var(--accent)]" />
                <h4 className="text-sm font-display font-bold">
                  Modo Conferir ·{' '}
                  {verifyQuestion.question_number
                    ? `Questão ${verifyQuestion.question_number}`
                    : `#${verifyQuestion.id}`}
                </h4>
                <span className="text-xs font-mono-tabular text-[var(--text-tertiary)]">
                  ({(verifyIndex ?? 0) + 1} de {filteredQuestions.length})
                </span>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={!verifyIndex || verifyIndex <= 0}
                  onClick={() => setVerifyIndex((i) => (i !== null ? Math.max(0, i - 1) : 0))}
                  className="px-2.5 py-1 rounded-lg bg-[var(--surface-2)] border border-[var(--border-hairline)] text-xs font-medium disabled:opacity-40 flex items-center gap-1"
                >
                  <ChevronLeft className="w-3.5 h-3.5" /> Anterior
                </button>
                <button
                  type="button"
                  disabled={verifyIndex === null || verifyIndex >= filteredQuestions.length - 1}
                  onClick={() =>
                    setVerifyIndex((i) =>
                      i !== null ? Math.min(filteredQuestions.length - 1, i + 1) : 0
                    )
                  }
                  className="px-2.5 py-1 rounded-lg bg-[var(--surface-2)] border border-[var(--border-hairline)] text-xs font-medium disabled:opacity-40 flex items-center gap-1"
                >
                  Próxima <ChevronRight className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setVerifyIndex(null)}
                  aria-label="Fechar modo conferir"
                  className="p-1.5 rounded-full hover:bg-[var(--surface-2)] text-[var(--text-tertiary)]"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
              {/* Left: Original Source Document / Image Crop */}
              <div className="space-y-2">
                {(() => {
                  const apiPath = verifyQuestion.file_id
                    ? `/api/files/exam/${verifyQuestion.file_id}`
                    : verifyQuestion.practice_file_id
                      ? `/api/files/practice/${verifyQuestion.practice_file_id}`
                      : null;
                  const mime = verifyQuestion.file_mime ?? verifyQuestion.practice_file_mime ?? null;
                  if (!apiPath) {
                    return (
                      <div className="h-[55vh] rounded-xl bg-[var(--surface-2)]/50 border border-dashed border-[var(--border-hairline)] flex items-center justify-center text-xs text-[var(--text-tertiary)]">
                        Questão cadastrada manualmente (sem arquivo anexado).
                      </div>
                    );
                  }
                  if (mime?.startsWith('image/') && verifyQuestion.visual_bbox) {
                    return (
                      <div className="space-y-3">
                        <CroppedQuestionVisual
                          apiPath={apiPath}
                          bbox={verifyQuestion.visual_bbox}
                          alt="Recorte da questão"
                          pageNumber={verifyQuestion.page_number}
                        />
                        <FileViewerFrame
                          apiPath={apiPath}
                          pageNumber={verifyQuestion.page_number}
                          title="Original completo"
                          mime={mime}
                        />
                      </div>
                    );
                  }
                  return (
                    <FileViewerFrame
                      apiPath={apiPath}
                      pageNumber={verifyQuestion.page_number}
                      title={
                        verifyQuestion.question_number
                          ? `Original Q.${verifyQuestion.question_number}`
                          : 'Arquivo original'
                      }
                      mime={mime}
                      tall
                    />
                  );
                })()}
              </div>

              {/* Right: Structured Verification Editor */}
              <div className="space-y-3 text-xs">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <div>
                    <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Nº</label>
                    <input
                      type="number"
                      min={1}
                      max={300}
                      value={verifyDraft.question_number}
                      onChange={(e) =>
                        setVerifyDraft((d) => (d ? { ...d, question_number: e.target.value } : d))
                      }
                      className="w-full rounded-lg bg-[var(--surface-2)] border border-[var(--border-hairline)] px-2.5 py-1.5 font-mono-tabular"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Gabarito</label>
                    <select
                      value={verifyDraft.official_answer}
                      onChange={(e) =>
                        setVerifyDraft((d) =>
                          d
                            ? {
                                ...d,
                                official_answer: e.target.value as '' | 'A' | 'B' | 'C' | 'D' | 'E',
                              }
                            : d
                        )
                      }
                      className="w-full rounded-lg bg-[var(--surface-2)] border border-[var(--border-hairline)] px-2.5 py-1.5"
                    >
                      <option value="">Sem</option>
                      {LETTERS.map((l) => (
                        <option key={l} value={l}>
                          {l}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Dificuldade</label>
                    <select
                      value={verifyDraft.difficulty}
                      onChange={(e) =>
                        setVerifyDraft((d) =>
                          d ? { ...d, difficulty: e.target.value as QuestionDifficulty } : d
                        )
                      }
                      className="w-full rounded-lg bg-[var(--surface-2)] border border-[var(--border-hairline)] px-2.5 py-1.5"
                    >
                      <option value="facil">Fácil</option>
                      <option value="media">Média</option>
                      <option value="dificil">Difícil</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Idioma</label>
                    <select
                      value={verifyDraft.language}
                      onChange={(e) =>
                        setVerifyDraft((d) =>
                          d ? { ...d, language: e.target.value as '' | QuestionLanguage } : d
                        )
                      }
                      className="w-full rounded-lg bg-[var(--surface-2)] border border-[var(--border-hairline)] px-2.5 py-1.5"
                    >
                      <option value="">Geral</option>
                      <option value="ingles">Inglês</option>
                      <option value="espanhol">Espanhol</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Tópico do Edital</label>
                  <TopicSelector
                    compact
                    value={verifyDraft.syllabus_key}
                    preferredArea={verifyQuestion.area}
                    placeholder="Selecionar tópico..."
                    onChange={(key) =>
                      setVerifyDraft((d) => (d ? { ...d, syllabus_key: key } : d))
                    }
                  />
                </div>

                <div>
                  <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Texto de apoio</label>
                  <textarea
                    rows={3}
                    value={verifyDraft.support_text}
                    onChange={(e) =>
                      setVerifyDraft((d) => (d ? { ...d, support_text: e.target.value } : d))
                    }
                    className="w-full rounded-lg bg-[var(--surface-2)] border border-[var(--border-hairline)] p-2.5 text-xs"
                  />
                </div>

                <div>
                  <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Enunciado</label>
                  <textarea
                    rows={4}
                    value={verifyDraft.statement}
                    onChange={(e) =>
                      setVerifyDraft((d) => (d ? { ...d, statement: e.target.value } : d))
                    }
                    className="w-full rounded-lg bg-[var(--surface-2)] border border-[var(--border-hairline)] p-2.5 text-xs"
                  />
                </div>

                <div>
                  <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Descrição visual</label>
                  <input
                    type="text"
                    value={verifyDraft.visual_description}
                    onChange={(e) =>
                      setVerifyDraft((d) => (d ? { ...d, visual_description: e.target.value } : d))
                    }
                    className="w-full rounded-lg bg-[var(--surface-2)] border border-[var(--border-hairline)] px-2.5 py-1.5 text-xs"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="block text-[11px] text-[var(--text-secondary)]">Alternativas</label>
                  {verifyDraft.alternatives.map((alt, idx) => (
                    <div key={alt.letter} className="flex items-center gap-2">
                      <span className="font-mono-tabular font-bold w-5 text-center shrink-0">
                        {alt.letter})
                      </span>
                      <input
                        type="text"
                        value={alt.text}
                        onChange={(e) => {
                          const val = e.target.value;
                          setVerifyDraft((d) => {
                            if (!d) return d;
                            const next = d.alternatives.map((item, i) =>
                              i === idx ? { ...item, text: val } : item
                            );
                            return { ...d, alternatives: next };
                          });
                        }}
                        className="flex-1 rounded-lg bg-[var(--surface-2)] border border-[var(--border-hairline)] px-2.5 py-1 text-xs"
                      />
                    </div>
                  ))}
                </div>

                <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-[var(--border-hairline)]">
                  <button
                    type="button"
                    disabled={savingVerify}
                    onClick={() => void handleSaveVerify(false, false)}
                    className="px-3.5 py-2 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <Save className="w-3.5 h-3.5" /> Salvar rascunho
                  </button>
                  <button
                    type="button"
                    disabled={savingVerify}
                    onClick={() => void handleSaveVerify(true, true)}
                    className="px-4 py-2 rounded-xl bg-emerald-500 text-white text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    {verifyIndex !== null && verifyIndex + 1 < filteredQuestions.length
                      ? 'Conferida e próxima'
                      : 'Marcar como Conferida'}
                  </button>
                </div>
              </div>
            </div>
          </>
        )}
      </SpringModal>

      {/* Manual Question Creation Modal */}
      <SpringModal
        open={manualModalOpen}
        onClose={() => setManualModalOpen(false)}
        ariaLabel="Adicionar questão manualmente"
        zIndexClass="z-[96]"
        panelClassName="w-full max-w-2xl rounded-[24px] liquid-modal p-5 sm:p-6 max-h-[90vh] overflow-y-auto"
      >
        <form onSubmit={handleCreateManualQuestion} className="space-y-3.5 text-xs">
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-[var(--border-hairline)]">
            <h4 className="text-base font-display font-bold flex items-center gap-2">
              <Plus className="w-4 h-4 text-[var(--accent)]" />
              Adicionar questão manualmente
            </h4>
            <button
              type="button"
              onClick={() => setManualModalOpen(false)}
              className="p-1.5 rounded-full hover:bg-[var(--surface-2)] text-[var(--text-tertiary)]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div>
              <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Nº da questão</label>
              <input
                type="number"
                min={1}
                max={300}
                value={manualDraft.question_number}
                onChange={(e) => setManualDraft((d) => ({ ...d, question_number: e.target.value }))}
                className="w-full rounded-lg bg-[var(--surface-2)] border border-[var(--border-hairline)] px-2.5 py-1.5 font-mono-tabular"
              />
            </div>
            <div>
              <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Área</label>
              <select
                value={manualDraft.area}
                onChange={(e) => setManualDraft((d) => ({ ...d, area: e.target.value }))}
                className="w-full rounded-lg bg-[var(--surface-2)] border border-[var(--border-hairline)] px-2.5 py-1.5"
              >
                <option value="">Automática</option>
                <option value="LC">Linguagens</option>
                <option value="CH">Humanas</option>
                <option value="CN">Natureza</option>
                <option value="MT">Matemática</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Dificuldade</label>
              <select
                value={manualDraft.difficulty}
                onChange={(e) =>
                  setManualDraft((d) => ({ ...d, difficulty: e.target.value as QuestionDifficulty }))
                }
                className="w-full rounded-lg bg-[var(--surface-2)] border border-[var(--border-hairline)] px-2.5 py-1.5"
              >
                <option value="facil">Fácil</option>
                <option value="media">Média</option>
                <option value="dificil">Difícil</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Gabarito</label>
              <select
                value={manualDraft.official_answer}
                onChange={(e) =>
                  setManualDraft((d) => ({
                    ...d,
                    official_answer: e.target.value as '' | 'A' | 'B' | 'C' | 'D' | 'E',
                  }))
                }
                className="w-full rounded-lg bg-[var(--surface-2)] border border-[var(--border-hairline)] px-2.5 py-1.5"
              >
                <option value="">Sem gabarito</option>
                {LETTERS.map((l) => (
                  <option key={l} value={l}>
                    {l}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Tópico do edital</label>
            <TopicSelector
              compact
              value={manualDraft.syllabus_key}
              preferredArea={manualDraft.area || null}
              placeholder="Vincular tópico (opcional)..."
              onChange={(key) => setManualDraft((d) => ({ ...d, syllabus_key: key }))}
            />
          </div>

          <div>
            <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Texto de apoio (opcional)</label>
            <textarea
              rows={2}
              value={manualDraft.support_text}
              onChange={(e) => setManualDraft((d) => ({ ...d, support_text: e.target.value }))}
              className="w-full rounded-lg bg-[var(--surface-2)] border border-[var(--border-hairline)] p-2.5"
            />
          </div>

          <div>
            <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Enunciado *</label>
            <textarea
              rows={4}
              required
              value={manualDraft.statement}
              onChange={(e) => setManualDraft((d) => ({ ...d, statement: e.target.value }))}
              className="w-full rounded-lg bg-[var(--surface-2)] border border-[var(--border-hairline)] p-2.5"
            />
          </div>

          <div className="space-y-1.5">
            <label className="block text-[11px] text-[var(--text-secondary)]">Alternativas (opcional)</label>
            {manualDraft.alternatives.map((alt, idx) => (
              <div key={alt.letter} className="flex items-center gap-2">
                <span className="font-mono-tabular font-bold w-5 text-center shrink-0">{alt.letter})</span>
                <input
                  type="text"
                  value={alt.text}
                  onChange={(e) => {
                    const val = e.target.value;
                    setManualDraft((d) => ({
                      ...d,
                      alternatives: d.alternatives.map((item, i) =>
                        i === idx ? { ...item, text: val } : item
                      ),
                    }));
                  }}
                  className="flex-1 rounded-lg bg-[var(--surface-2)] border border-[var(--border-hairline)] px-2.5 py-1"
                />
              </div>
            ))}
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setManualModalOpen(false)}
              className="px-3.5 py-2 rounded-xl border border-[var(--border-hairline)] text-xs font-medium"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={savingManual}
              className="px-4 py-2 rounded-xl bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold"
            >
              {savingManual ? 'Salvando...' : 'Adicionar questão'}
            </button>
          </div>
        </form>
      </SpringModal>

      {/* Custom Flashcard Creation Modal */}
      <SpringModal
        open={Boolean(flashcardQuestion)}
        onClose={() => setFlashcardQuestion(null)}
        ariaLabel="Criar flashcard da questão"
        zIndexClass="z-[96]"
        panelClassName="w-full max-w-lg rounded-[24px] liquid-modal p-5 sm:p-6"
      >
        {flashcardQuestion && (
          <form onSubmit={handleCreateFlashcardSubmit} className="space-y-3.5 text-xs">
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-[var(--border-hairline)]">
              <h4 className="text-base font-display font-bold flex items-center gap-2">
                <Layers className="w-4 h-4 text-[var(--accent)]" />
                Criar Flashcard
              </h4>
              <button
                type="button"
                onClick={() => setFlashcardQuestion(null)}
                className="p-1.5 rounded-full hover:bg-[var(--surface-2)] text-[var(--text-tertiary)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div>
              <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Baralho</label>
              <select
                value={flashcardDeckId}
                onChange={(e) => setFlashcardDeckId(e.target.value)}
                className="w-full rounded-lg bg-[var(--surface-2)] border border-[var(--border-hairline)] px-2.5 py-1.5"
              >
                <option value="">Automático por área ({flashcardQuestion.area || 'Geral'})</option>
                {flashcardDecks.map((deck) => (
                  <option key={deck.id} value={String(deck.id)}>
                    {deck.title}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Frente (Pergunta)</label>
              <textarea
                rows={4}
                required
                value={flashcardFront}
                onChange={(e) => setFlashcardFront(e.target.value)}
                className="w-full rounded-lg bg-[var(--surface-2)] border border-[var(--border-hairline)] p-2.5"
              />
            </div>

            <div>
              <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Verso (Resposta)</label>
              <textarea
                rows={2}
                required
                value={flashcardBack}
                onChange={(e) => setFlashcardBack(e.target.value)}
                className="w-full rounded-lg bg-[var(--surface-2)] border border-[var(--border-hairline)] p-2.5"
              />
            </div>

            <div>
              <label className="block text-[11px] text-[var(--text-secondary)] mb-1">
                Sua explicação / macete (opcional)
              </label>
              <textarea
                rows={2}
                value={flashcardExplanation}
                onChange={(e) => setFlashcardExplanation(e.target.value)}
                placeholder="Ex: Atenção à pegadinha do gráfico em escala logarítmica..."
                className="w-full rounded-lg bg-[var(--surface-2)] border border-[var(--border-hairline)] p-2.5"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setFlashcardQuestion(null)}
                className="px-3.5 py-2 rounded-xl border border-[var(--border-hairline)] text-xs font-medium"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={savingFlashcard}
                className="px-4 py-2 rounded-xl bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold"
              >
                {savingFlashcard ? 'Salvando...' : 'Salvar flashcard'}
              </button>
            </div>
          </form>
        )}
      </SpringModal>

      {/* Internal File Preview Modal (no window.open) */}
      <SpringModal
        open={Boolean(previewTarget)}
        onClose={() => setPreviewTarget(null)}
        ariaLabel={previewTarget?.title || 'Visualização de arquivo'}
        zIndexClass="z-[95]"
        panelClassName="w-full max-w-4xl rounded-[24px] liquid-modal p-5 space-y-3"
      >
        {previewTarget && (
          <>
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-sm font-display font-bold flex items-center gap-2 truncate">
                <FileText className="w-4 h-4 text-[var(--accent)] shrink-0" />
                <span className="truncate">{previewTarget.title}</span>
              </h4>
              <button
                type="button"
                onClick={() => setPreviewTarget(null)}
                aria-label="Fechar pré-visualização"
                className="p-1.5 rounded-full hover:bg-[var(--surface-2)] text-[var(--text-tertiary)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <FileViewerFrame
              apiPath={previewTarget.apiPath}
              pageNumber={previewTarget.page}
              title={previewTarget.title}
              mime={previewTarget.mime}
            />
          </>
        )}
      </SpringModal>
    </div>
  );
}
