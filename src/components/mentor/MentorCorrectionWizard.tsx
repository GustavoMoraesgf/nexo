import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Award,
  BookOpen,
  CalendarClock,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Compass,
  ImagePlus,
  Layers,
  Pause,
  Play,
  ShieldCheck,
  Sparkles,
  Target,
  TrendingDown,
  TrendingUp,
  Upload,
  X,
  Zap,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { api, ApiError } from '../../lib/api';
import { ApiFileImage } from '../../lib/localFiles';
import {
  MENTOR_REASON_META,
  MENTOR_SUB_REASONS,
  buildCorrectionSummary,
  buildProtocol,
  computeRetestDates,
  diagnoseFromAnswers,
  type DiagnoseAnswersInput,
} from '../../shared/mentor';
import { getExamBlockMeta } from '../../shared/rules';
import { ALL_SYLLABUS_TOPICS, suggestTopicsForArea } from '../../shared/syllabusData';
import type {
  ErrorFile,
  ErrorNote,
  Exam,
  ExamArea,
  MentorCorrectionDetailPayload,
  MentorCorrectionSummary,
  MentorProtocol,
  MentorReason,
  MentorRedoResult,
} from '../../shared/types';
import { useAppStore } from '../../stores/useAppStore';
import { LiquidSelect } from '../LiquidSelect';
import { SpringModal } from '../MotionPrimitives';
import { MentorProtocolCard } from './MentorProtocolCard';

interface MentorCorrectionWizardProps {
  open: boolean;
  examId: number | null;
  onClose: () => void;
}

interface WizardWrongDraft {
  candidateKey: string;
  errorId: number | null;
  kind: 'gabarito' | 'discursive' | 'error_only';
  area: ExamArea;
  question_number: number;
  item_label: string;
  choice?: string;
  points?: number | null;
  max_points?: number | null;
  discount_reason?: string | null;
  topic: string;
  syllabus_key: string | null;
  redo_result: MentorRedoResult | null;
  whatHappenedInExam?: DiagnoseAnswersInput['whatHappenedInExam'];
  afterReadingSolution?: DiagnoseAnswersInput['afterReadingSolution'];
  reason: MentorReason;
  sub_reason: string;
  manualOverride: boolean;
  why_wrong: string;
  key_insight: string;
  solve_time_sec: number;
  files: ErrorFile[];
  diagnosed: boolean;
}

interface WizardFragileDraft {
  key: string;
  area: ExamArea;
  question_number: number;
  item_label: string;
  choice?: string;
  confidence: 'certeza' | 'duvida' | 'chute';
  topic: string;
  syllabus_key: string | null;
}

const STEP_LABELS = [
  { id: 0, title: 'Preparação', short: '1. Preparar' },
  { id: 1, title: 'Acertos frágeis', short: '2. Frágeis' },
  { id: 2, title: 'Refazer sem olhar', short: '3. Refazer' },
  { id: 3, title: 'Diagnóstico guiado', short: '4. Diagnosticar' },
  { id: 4, title: 'Plano de ação', short: '5. Agir' },
  { id: 5, title: 'Fechamento', short: '6. Fechar' },
];

const WHAT_HAPPENED_OPTIONS: Array<{
  id: NonNullable<DiagnoseAnswersInput['whatHappenedInExam']>;
  label: string;
  hint: string;
}> = [
  { id: 'comando', label: 'Li errado o comando', hint: 'Pedia INCORRETA, EXCETO, NÃO...' },
  { id: 'conta', label: 'Errei a conta ou sinal', hint: 'Tropeço numérico / fórmula aplicada' },
  { id: 'unidade', label: 'Unidade ou escala errada', hint: 'Conversão, prefixo ou ordem de grandeza' },
  { id: 'marcacao', label: 'Marquei a letra errada', hint: 'Erro ao passar para o gabarito' },
  { id: 'pressa', label: 'Pressa sem conferir', hint: 'Parecia fácil demais e não chequei' },
  { id: 'chute_tempo', label: 'Faltou tempo / chutei', hint: 'Relógio apertou no final' },
  { id: 'preso', label: 'Fiquei preso demais', hint: 'Perdi minutos travado nesta questão' },
  { id: 'texto_base', label: 'Entendi errado o texto', hint: 'Perdi a ideia central do enunciado' },
  { id: 'grafico_tabela', label: 'Li errado gráfico/tabela', hint: 'Eixos, legendas ou valores visuais' },
  { id: 'distrator', label: 'Caí no distrator', hint: 'Fiquei entre duas e escolhi a "quase certa"' },
  { id: 'extrapolei', label: 'Extrapolei do texto', hint: 'Usei conhecimento externo sem base no texto' },
  { id: 'ordem', label: 'Má ordem de prova', hint: 'Ataquei quando já estava desgastado' },
  { id: 'cansaco', label: 'Cansaço no fim', hint: 'Queda de foco nas últimas horas' },
];

const AFTER_SOLUTION_OPTIONS: Array<{
  id: NonNullable<DiagnoseAnswersInput['afterReadingSolution']>;
  label: string;
  hint: string;
}> = [
  { id: 'nao_estudado', label: 'Entendi, mas não conhecia o conteúdo', hint: 'Tema novo que falta construir a base' },
  { id: 'esqueci', label: 'Já estudei, mas esqueci a fórmula/conceito', hint: 'Faltou memória rápida na hora H' },
  { id: 'nao_apliquei', label: 'Conhecia a teoria, mas não soube usar aqui', hint: 'Precisa treinar reconhecimento do padrão' },
  { id: 'base_fraca', label: 'Travei numa parte básica', hint: 'Faltou um pré-requisito anterior' },
  { id: 'texto_base', label: 'Sabia a matéria; errei a leitura do enunciado', hint: 'Texto-base me confundiu' },
  { id: 'grafico_tabela', label: 'Sabia a matéria; errei gráfico/tabela', hint: 'Leitura visual derrubou a questão' },
  { id: 'distrator', label: 'Fiquei na dúvida entre duas muito parecidas', hint: 'Faltou diferenciar a alternativa certa' },
  { id: 'extrapolei', label: 'Fui além do que o texto realmente dizia', hint: 'Distrator plausível fora do enunciado' },
];

export function MentorCorrectionWizard({ open, examId, onClose }: MentorCorrectionWizardProps) {
  const { pushToast, bumpData, playSound, navigate, settings } = useAppStore();
  const rolloverHour = Number(settings.rolloverHour ?? 5);

  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [detail, setDetail] = useState<MentorCorrectionDetailPayload | null>(null);
  const [allHistoryErrors, setAllHistoryErrors] = useState<ErrorNote[]>([]);

  const [step, setStep] = useState(0);
  const [checklist, setChecklist] = useState<Record<string, boolean>>({});
  const [fragileDrafts, setFragileDrafts] = useState<WizardFragileDraft[]>([]);
  const [wrongDrafts, setWrongDrafts] = useState<WizardWrongDraft[]>([]);
  const [diagIndex, setDiagIndex] = useState(0);
  const [runningTimerKey, setRunningTimerKey] = useState<string | null>(null);
  const [filterHitsMode, setFilterHitsMode] = useState<'all' | 'fragile'>('all');
  const [activeFragileKey, setActiveFragileKey] = useState<string | null>(null);
  const [oneClickBusy, setOneClickBusy] = useState(false);
  const [oneClickDone, setOneClickDone] = useState(false);
  const [createdRuleStats, setCreatedRuleStats] = useState({ newRules: 0, reinforcedRules: 0 });
  const [goals, setGoals] = useState<string[]>(['', '', '']);
  const [justFinishedCelebration, setJustFinishedCelebration] = useState(false);
  const [finishing, setFinishing] = useState(false);

  // Quick post-diagnostics inline editor inside Step 1
  const [diagEditorOpen, setDiagEditorOpen] = useState(false);
  const [predPctInput, setPredPctInput] = useState('');
  const [fatigueInput, setFatigueInput] = useState<number>(3);
  const [calNoteInput, setCalNoteInput] = useState('');

  // Topic autocomplete dropdown state in Step 4
  const [topicFocused, setTopicFocused] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const loadCorrection = useCallback(async () => {
    if (!open || !examId) return;
    setLoading(true);
    setJustFinishedCelebration(false);
    try {
      const [corrRes, errsRes] = await Promise.all([
        api.get<MentorCorrectionDetailPayload>(`/mentor/corrections/${examId}`),
        api.get<ErrorNote[]>('/errors').catch(() => [] as ErrorNote[]),
      ]);
      setDetail(corrRes);
      setAllHistoryErrors(Array.isArray(errsRes) ? errsRes : []);

      const corr = corrRes.correction;
      setChecklist(corr.checklist ?? {});
      setStep(corr.status === 'done' ? 5 : Math.min(5, Math.max(0, corr.current_step ?? 0)));

      setPredPctInput(
        corrRes.exam.predicted_percent !== null && corrRes.exam.predicted_percent !== undefined
          ? String(corrRes.exam.predicted_percent)
          : ''
      );
      setFatigueInput(Number(corrRes.exam.perceived_fatigue ?? 3));
      setCalNoteInput(corrRes.exam.calibration_note ?? '');

      setFragileDrafts(
        corrRes.correctHits.map((h) => ({
          key: h.key,
          area: h.area,
          question_number: h.question_number,
          item_label: h.item_label,
          choice: h.choice,
          confidence: h.confidence,
          topic: h.fragileHit?.topic ?? '',
          syllabus_key: h.fragileHit?.syllabus_key ?? null,
        }))
      );

      setWrongDrafts(
        corrRes.wrongItems.map((w) => {
          const existing = w.error;
          const areaShort = getExamBlockMeta(w.area).short;
          const fallbackTopic = existing?.topic || (w.discount_reason ? `${areaShort} · ${w.discount_reason}` : `Questão ${w.item_label} (${areaShort})`);
          const reason: MentorReason = existing?.reason ?? 'lacuna';
          const subReason = existing?.sub_reason || (MENTOR_SUB_REASONS[reason][0]?.id ?? 'nao_apliquei');
          return {
            candidateKey: w.key,
            errorId: existing?.id ?? null,
            kind: w.kind,
            area: w.area,
            question_number: w.question_number,
            item_label: w.item_label,
            choice: w.choice,
            points: w.points,
            max_points: w.max_points,
            discount_reason: w.discount_reason,
            topic: fallbackTopic,
            syllabus_key: existing?.syllabus_key ?? null,
            redo_result: existing?.redo_result ?? null,
            reason,
            sub_reason: subReason,
            manualOverride: Boolean(existing?.sub_reason),
            why_wrong: existing?.why_wrong ?? '',
            key_insight: existing?.key_insight ?? '',
            solve_time_sec: Number(existing?.solve_time_sec ?? 0),
            files: existing?.files ?? [],
            diagnosed: Boolean(existing && (existing.sub_reason || existing.correction_id === corr.id)),
          };
        })
      );

      const initialGoals =
        corr.goals && corr.goals.length > 0
          ? [...corr.goals, '', '', ''].slice(0, 3)
          : ['', '', ''];
      setGoals(initialGoals);
      setDiagIndex(0);
      setOneClickDone(false);
    } catch (err) {
      pushToast({
        message: err instanceof ApiError ? err.message : 'Erro ao abrir a correção guiada.',
        tone: 'error',
      });
      onClose();
    } finally {
      setLoading(false);
    }
  }, [open, examId, pushToast, onClose]);

  useEffect(() => {
    void loadCorrection();
  }, [loadCorrection]);

  // Per-question active redo timer tick in Step 3
  useEffect(() => {
    if (!open || !runningTimerKey) return;
    const id = window.setInterval(() => {
      setWrongDrafts((prev) =>
        prev.map((d) =>
          d.candidateKey === runningTimerKey ? { ...d, solve_time_sec: d.solve_time_sec + 1 } : d
        )
      );
    }, 1000);
    return () => window.clearInterval(id);
  }, [open, runningTimerKey]);

  // Stop timer on closing
  useEffect(() => {
    if (!open) setRunningTimerKey(null);
  }, [open]);

  const currentWrong = wrongDrafts[diagIndex] ?? null;

  // Keyboard navigation (arrows in Step 4 when not typing)
  useEffect(() => {
    if (!open || step !== 3) return;
    const handleKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) {
        return;
      }
      if (e.key === 'ArrowRight' && diagIndex < wrongDrafts.length - 1) {
        e.preventDefault();
        setDiagIndex((i) => Math.min(wrongDrafts.length - 1, i + 1));
      } else if (e.key === 'ArrowLeft' && diagIndex > 0) {
        e.preventDefault();
        setDiagIndex((i) => Math.max(0, i - 1));
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, step, diagIndex, wrongDrafts.length]);

  const persistProgress = async (nextStep: number, nextChecklist = checklist) => {
    if (!detail) return;
    try {
      await api.patch(`/mentor/corrections/${detail.correction.id}`, {
        current_step: nextStep,
        checklist: nextChecklist,
      });
    } catch {
      // silent autosave
    }
  };

  const persistFragileHits = async (drafts = fragileDrafts) => {
    if (!detail) return;
    const changedOrFragile = drafts.filter((h) => h.confidence !== 'certeza' || detail.fragileHits.some((fh) => fh.area === h.area && fh.question_number === h.question_number));
    if (changedOrFragile.length === 0) return;
    await api.post(`/mentor/corrections/${detail.correction.id}/fragile-hits`, {
      items: changedOrFragile.map((h) => ({
        area: h.area,
        question_number: h.question_number,
        item_label: h.item_label,
        confidence: h.confidence,
        topic: h.topic.trim() || null,
        syllabus_key: h.syllabus_key,
      })),
    });
  };

  const persistWrongItems = async (drafts = wrongDrafts): Promise<ErrorNote[]> => {
    if (!detail || drafts.length === 0) return [];
    const res = await api.post<{ ok: boolean; items: ErrorNote[] }>(
      `/mentor/corrections/${detail.correction.id}/items`,
      {
        items: drafts.map((d) => ({
          error_id: d.errorId,
          area: d.area,
          question_number: d.question_number > 0 ? d.question_number : null,
          item_label: d.item_label,
          topic: d.topic.trim() || `Questão ${d.item_label}`,
          syllabus_key: d.syllabus_key,
          reason: d.reason,
          sub_reason: d.sub_reason,
          redo_result: d.redo_result,
          why_wrong: d.why_wrong.trim() || null,
          key_insight: d.key_insight.trim() || null,
          solve_time_sec: d.solve_time_sec > 0 ? d.solve_time_sec : null,
        })),
      }
    );
    const saved = res.items || [];
    setWrongDrafts((prev) =>
      prev.map((d, idx) => {
        const matched = saved[idx] ?? saved.find((s) => s.id === d.errorId);
        return matched
          ? {
              ...d,
              errorId: matched.id,
              files: matched.files ?? d.files,
              diagnosed: true,
            }
          : d;
      })
    );
    bumpData();
    return saved;
  };

  const handleGoToStep = async (targetStep: number) => {
    if (!detail) return;
    setRunningTimerKey(null);
    setSaving(true);
    try {
      if (step === 1) {
        await persistFragileHits();
      } else if (step === 2 || step === 3 || targetStep >= 4) {
        if (wrongDrafts.length > 0 && (step === 3 || targetStep >= 4)) {
          await persistWrongItems();
        }
      }
      await persistProgress(targetStep);
      setStep(targetStep);
    } catch (err) {
      pushToast({
        message: err instanceof ApiError ? err.message : 'Erro ao salvar progresso da etapa.',
        tone: 'error',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleSaveInlineDiagnostics = async () => {
    if (!detail) return;
    setSaving(true);
    try {
      const updated = await api.patch<Exam>(`/exams/${detail.exam.id}`, {
        predicted_percent: predPctInput.trim() !== '' && Number.isFinite(Number(predPctInput)) ? Number(predPctInput) : null,
        perceived_fatigue: fatigueInput,
        calibration_note: calNoteInput.trim() || null,
      });
      setDetail((prev) => (prev ? { ...prev, exam: updated } : prev));
      setChecklist((prev) => {
        const next = { ...prev, diagnostics: true };
        void persistProgress(step, next);
        return next;
      });
      setDiagEditorOpen(false);
      bumpData();
      playSound('save_item');
      pushToast({ message: 'Calibração e cansaço salvos!', tone: 'success' });
    } catch (err) {
      pushToast({ message: (err as Error).message, tone: 'error' });
    } finally {
      setSaving(false);
    }
  };

  const handleApplyDiagnosisTree = (
    draftIndex: number,
    patch: Partial<Pick<WizardWrongDraft, 'redo_result' | 'whatHappenedInExam' | 'afterReadingSolution'>>
  ) => {
    setWrongDrafts((prev) =>
      prev.map((d, i) => {
        if (i !== draftIndex) return d;
        const merged = { ...d, ...patch };
        if (merged.redo_result) {
          const sug = diagnoseFromAnswers({
            redoResult: merged.redo_result,
            whatHappenedInExam: merged.whatHappenedInExam,
            afterReadingSolution: merged.afterReadingSolution,
          });
          return {
            ...merged,
            reason: sug.reason,
            sub_reason: sug.sub_reason,
            manualOverride: false,
            diagnosed: true,
          };
        }
        return merged;
      })
    );
  };

  const handleApplySameCauseToRemaining = () => {
    if (!currentWrong) return;
    setWrongDrafts((prev) =>
      prev.map((d, idx) =>
        idx > diagIndex
          ? {
              ...d,
              reason: currentWrong.reason,
              sub_reason: currentWrong.sub_reason,
              redo_result: d.redo_result ?? currentWrong.redo_result,
              diagnosed: true,
            }
          : d
      )
    );
    playSound('save_item');
    pushToast({
      message: `Causa "${MENTOR_REASON_META[currentWrong.reason].short}" aplicada às ${Math.max(0, wrongDrafts.length - 1 - diagIndex)} questão(ões) restantes.`,
      tone: 'success',
    });
  };

  const handleUploadQuestionPhoto = async (files: FileList | null) => {
    if (!files || files.length === 0 || !currentWrong) return;
    setUploadingPhoto(true);
    try {
      let targetErrorId = currentWrong.errorId;
      if (!targetErrorId) {
        const saved = await persistWrongItems();
        targetErrorId = saved[diagIndex]?.id ?? null;
      }
      if (!targetErrorId) {
        pushToast({ message: 'Salve a questão antes de anexar o print.', tone: 'warning' });
        return;
      }
      const fd = new FormData();
      Array.from(files).forEach((f) => fd.append('files', f));
      await api.upload(`/errors/${targetErrorId}/files`, fd);
      const updatedErr = await api.get<ErrorNote[]>('/errors');
      const matched = updatedErr.find((e) => e.id === targetErrorId);
      if (matched) {
        setWrongDrafts((prev) =>
          prev.map((d, idx) => (idx === diagIndex ? { ...d, errorId: matched.id, files: matched.files ?? [] } : d))
        );
      }
      bumpData();
      playSound('save_item');
      pushToast({ message: 'Print da questão anexado!', tone: 'success' });
    } catch (err) {
      pushToast({
        message: err instanceof ApiError ? err.message : 'Erro ao enviar imagem da questão.',
        tone: 'error',
      });
    } finally {
      setUploadingPhoto(false);
    }
  };

  // Protocols computed cleanly for Step 5
  const computedProtocols = useMemo(() => {
    const retests = detail?.retests ?? [];
    return wrongDrafts
      .map((d, idx) => {
        const protocol = buildProtocol(
          {
            id: d.errorId ?? undefined,
            area: d.area,
            topic: d.topic,
            syllabus_key: d.syllabus_key,
            reason: d.reason,
            sub_reason: d.sub_reason,
          },
          allHistoryErrors,
          retests
        );
        return { draft: d, idx, protocol };
      })
      .sort((a, b) => b.protocol.level - a.protocol.level || a.idx - b.idx);
  }, [wrongDrafts, allHistoryErrors, detail?.retests]);

  const handleApplyEssentialOneClick = async () => {
    if (computedProtocols.length === 0) return;
    setOneClickBusy(true);
    try {
      // Ensure errors exist in DB first
      const savedList = await persistWrongItems();
      let flashcardsCreated = 0;
      let reviewsCreated = 0;
      let newRules = 0;
      let reinforcedRules = 0;
      const seenReviewKeys = new Set<string>();
      const seenRuleKey = new Set<string>();

      for (const { draft, idx, protocol } of computedProtocols) {
        const errorId = draft.errorId ?? savedList[idx]?.id ?? null;

        // 1. Flashcard for esqueci / comando / distrator (or step kind === 'flashcard')
        if (errorId && protocol.steps.some((s) => s.kind === 'flashcard')) {
          try {
            const fcRes = await api.post<{ created: boolean }>(`/flashcards/from-error/${errorId}`, {});
            if (fcRes.created) flashcardsCreated += 1;
          } catch {
            // continue batch
          }
        }

        // 2. Spaced content review for lacuna topics with syllabus_key
        if (draft.reason === 'lacuna' && draft.syllabus_key && !seenReviewKeys.has(draft.syllabus_key)) {
          seenReviewKeys.add(draft.syllabus_key);
          try {
            await api.post('/content-reviews', {
              syllabus_key: draft.syllabus_key,
              board: detail?.exam.exam_board ?? undefined,
              area: draft.area,
              total_questions: 10,
              correct_questions: 5,
              feeling: 'bom',
              sync_schedule: true,
            });
            reviewsCreated += 1;
          } catch {
            // continue batch
          }
        }

        // 3. Rules of exam
        for (const st of protocol.steps) {
          if (st.kind === 'rule') {
            const rKey = `${protocol.reason}:${protocol.sub_reason || st.id}`;
            if (seenRuleKey.has(rKey)) continue;
            seenRuleKey.add(rKey);
            try {
              const rRes = await api.post<{ reinforced?: boolean }>('/mentor/rules', {
                text: st.suggestedRuleText || st.label,
                reason: protocol.reason,
                sub_reason: protocol.sub_reason ?? null,
                area: draft.area,
                source_error_id: errorId,
              });
              if (rRes.reinforced) reinforcedRules += 1;
              else newRules += 1;
            } catch {
              // continue batch
            }
          }
        }
      }

      setCreatedRuleStats((prev) => ({
        newRules: prev.newRules + newRules,
        reinforcedRules: prev.reinforcedRules + reinforcedRules,
      }));
      setOneClickDone(true);
      bumpData();
      playSound('save_item');
      pushToast({
        message: `Essencial aplicado: ${flashcardsCreated} flashcard(s), ${reviewsCreated} revisão(ões) e ${newRules + reinforcedRules} regra(s)!`,
        tone: 'success',
      });
    } finally {
      setOneClickBusy(false);
    }
  };

  // Summary for Step 6 (uses saved summary after done or live preview before finishing)
  const previewSummary: MentorCorrectionSummary | null = useMemo(() => {
    if (!detail) return null;
    if (detail.correction.status === 'done' && detail.correction.summary && !justFinishedCelebration) {
      return detail.correction.summary;
    }
    const syntheticErrors: ErrorNote[] = wrongDrafts.map((d, i) => ({
      id: d.errorId ?? -(i + 1),
      origin: detail.exam.name,
      exam_id: detail.exam.id,
      board: detail.exam.exam_board,
      area: d.area,
      subject_id: null,
      topic: d.topic,
      question_number: d.question_number,
      syllabus_key: d.syllabus_key,
      reason: d.reason,
      sub_reason: d.sub_reason,
      redo_result: d.redo_result,
      correction_id: detail.correction.id,
      mentor_level: null,
      why_wrong: d.why_wrong,
      key_insight: d.key_insight,
      question_note: null,
      action_plan: null,
      resolution: null,
      error_date: detail.exam.date,
      resolved: 0,
      triage_status: 'actionable',
      is_careless_easy: 0,
      solve_time_sec: d.solve_time_sec,
      reviewed: 0,
      last_reviewed_at: null,
      next_review_date: null,
      review_interval_days: 1,
      ease_factor: 2.5,
      repetitions: 0,
      lapses: 0,
      deleted_at: null,
      created_at: Date.now(),
      updated_at: Date.now(),
    }));
    const fragileList = fragileDrafts
      .filter((f) => f.confidence !== 'certeza')
      .map((f, i) => ({
        id: -(i + 1),
        exam_id: detail.exam.id,
        correction_id: detail.correction.id,
        area: f.area,
        question_number: f.question_number,
        item_label: f.item_label,
        confidence: f.confidence as 'duvida' | 'chute',
        topic: f.topic || null,
        syllabus_key: f.syllabus_key,
        note: null,
        reviewed: 0,
        deleted_at: null,
        created_at: Date.now(),
        updated_at: Date.now(),
      }));

    return buildCorrectionSummary(
      detail.exam,
      syntheticErrors,
      fragileList,
      allHistoryErrors,
      ALL_SYLLABUS_TOPICS,
      {
        newRulesCount: createdRuleStats.newRules,
        reinforcedRulesCount: createdRuleStats.reinforcedRules,
        retestsScheduledCount:
          wrongDrafts.filter((d) => !(d.reason === 'desatencao' && d.sub_reason === 'marcacao')).length * 3,
        retests: detail.retests,
      }
    );
  }, [detail, wrongDrafts, fragileDrafts, allHistoryErrors, createdRuleStats, justFinishedCelebration]);

  useEffect(() => {
    if (!previewSummary) return;
    if (goals.every((g) => !g.trim()) && previewSummary.suggestedGoals.length > 0) {
      setGoals([...previewSummary.suggestedGoals, '', '', ''].slice(0, 3));
    }
  }, [previewSummary, goals]);

  const handleFinishCorrection = async () => {
    if (!detail) return;
    setFinishing(true);
    try {
      await persistFragileHits();
      if (wrongDrafts.length > 0) {
        await persistWrongItems();
      }
      const res = await api.post<{
        correction: MentorCorrectionDetailPayload['correction'];
        retestsScheduledCount: number;
      }>(`/mentor/corrections/${detail.correction.id}/finish`, {
        goals: goals.map((g) => g.trim()).filter(Boolean),
        newRulesCount: createdRuleStats.newRules || undefined,
        reinforcedRulesCount: createdRuleStats.reinforcedRules || undefined,
      });

      setDetail((prev) => (prev ? { ...prev, correction: res.correction } : prev));
      setJustFinishedCelebration(true);
      bumpData();
      playSound('task_done');
      pushToast({
        message: `Correção concluída! ${res.retestsScheduledCount} reteste(s) agendados em D+3, D+10 e D+30.`,
        tone: 'success',
      });
    } catch (err) {
      pushToast({
        message: err instanceof ApiError ? err.message : 'Erro ao concluir correção.',
        tone: 'error',
      });
    } finally {
      setFinishing(false);
    }
  };

  const retestPreviewDates = useMemo(() => computeRetestDates(), []);

  const currentSuggestions = useMemo(() => {
    if (!currentWrong || !detail) return [];
    const list = suggestTopicsForArea(currentWrong.area, detail.exam.exam_board);
    const q = currentWrong.topic.trim().toLowerCase();
    if (!q || currentWrong.syllabus_key) return list.slice(0, 12);
    return list
      .filter((t) => t.title.toLowerCase().includes(q) || t.discipline.toLowerCase().includes(q))
      .slice(0, 12);
  }, [currentWrong, detail]);

  const fragileSuggestions = useMemo(() => {
    const active = fragileDrafts.find((f) => f.key === activeFragileKey);
    if (!active || !detail) return [];
    return suggestTopicsForArea(active.area, detail.exam.exam_board).slice(0, 20);
  }, [activeFragileKey, fragileDrafts, detail]);

  return (
    <SpringModal
      open={open}
      onClose={onClose}
      ariaLabel="Mentor de Correção — Correção Guiada"
      zIndexClass="z-[92]"
      panelClassName="w-full sm:w-[96vw] sm:max-w-5xl h-[100dvh] sm:h-[90vh] sm:rounded-[28px] rounded-none liquid-modal flex flex-col overflow-hidden"
    >
      {/* Top Header + Stepper */}
      <div className="shrink-0 p-4 sm:p-5 pb-3.5 border-b border-[var(--border-hairline)] space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[var(--accent-soft)] border border-[var(--accent)]/35 flex items-center justify-center shrink-0">
              <Compass className="w-5 h-5 text-[var(--accent)]" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-display font-bold truncate">
                Mentor de Correção {detail ? `· ${detail.exam.name}` : ''}
              </h2>
              <p className="text-[11px] sm:text-xs text-[var(--text-secondary)] truncate">
                Vamos transformar cada erro deste simulado em ponto na próxima prova.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar Mentor de Correção"
            className="p-2 rounded-full hover:bg-[var(--surface-2)] text-[var(--text-secondary)] shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 6-step bar */}
        <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
          {STEP_LABELS.map((s) => {
            const isCurrent = step === s.id;
            const isPast = step > s.id || detail?.correction.status === 'done';
            return (
              <button
                key={s.id}
                type="button"
                disabled={loading || saving}
                onClick={() => void handleGoToStep(s.id)}
                className={`px-2.5 py-1.5 rounded-xl text-[11px] font-semibold transition-all flex items-center justify-center gap-1 border truncate ${
                  isCurrent
                    ? 'bg-[var(--accent)] text-[var(--accent-fg)] border-[var(--accent)] shadow-sm'
                    : isPast
                      ? 'bg-[var(--accent-soft)] text-[var(--accent)] border-[var(--accent)]/30 hover:opacity-90'
                      : 'bg-[var(--surface-2)] text-[var(--text-secondary)] border-[var(--border-hairline)] hover:text-[var(--text-primary)]'
                }`}
              >
                {isPast && !isCurrent && <Check className="w-3 h-3 shrink-0" />}
                <span className="truncate">{s.short}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto no-scrollbar p-4 sm:p-6">
        {loading || !detail ? (
          <div className="h-full flex flex-col items-center justify-center text-sm text-[var(--text-secondary)] gap-2 py-16">
            <Compass className="w-8 h-8 text-[var(--accent)] animate-spin" />
            <span>Montando seu roteiro de correção...</span>
          </div>
        ) : step === 0 ? (
          /* ================= ETAPA 1 — PREPARAÇÃO ================= */
          <div className="max-w-3xl mx-auto space-y-5">
            <div className="rounded-2xl bg-[var(--accent-soft)] border border-[var(--accent)]/30 p-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm sm:text-base font-display font-bold text-[var(--text-primary)]">
                  Antes de começar: prepare o terreno
                </h3>
                <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                  Correção ativa leva um pouco mais de tempo, mas é o único jeito de não repetir o mesmo erro mês que vem.
                </p>
              </div>
              <div className="px-3.5 py-2 rounded-xl bg-[var(--surface-1)] border border-[var(--border-hairline)] text-xs font-mono-tabular">
                <span className="text-[var(--text-tertiary)]">Tempo estimado: </span>
                <span className="font-bold text-[var(--accent)]">~{detail.estimatedMinutes} min</span>
                <span className="text-[var(--text-tertiary)]"> ({wrongDrafts.length} questões × 3 min)</span>
              </div>
            </div>

            <div className="space-y-2.5">
              {[
                {
                  id: '48h',
                  title: 'Corrija em até 48 h após o simulado',
                  why: 'Por quê: a memória de como você pensou cada alternativa ainda está fresca.',
                },
                {
                  id: 'blank_sheet',
                  title: 'Separe folha em branco e o caderno de prova — NÃO abra a resolução comentada ainda',
                  why: 'Por quê: refazer antes de ler o gabarito comentado força seu cérebro a recuperar o caminho, criando aprendizado real.',
                },
                {
                  id: 'diagnostics',
                  title: 'Registre nota prevista × real e nível de cansaço',
                  why: 'Por quê: separa o que foi falta de conteúdo do que foi queda física ou erro de ritmo.',
                  hasDiagnosticsAction: true,
                },
                {
                  id: 'time_budget',
                  title: `Reserve cerca de ${detail.estimatedMinutes} minutos (~3 min por questão errada)`,
                  why: 'Por quê: sem pressa você descobre a subcausa exata em vez de chutar "desatenção" para tudo.',
                },
              ].map((item) => {
                const checked = Boolean(checklist[item.id]);
                return (
                  <div
                    key={item.id}
                    className={`rounded-2xl border p-3.5 sm:p-4 transition-colors ${
                      checked
                        ? 'bg-[var(--semantic-success)]/8 border-[var(--semantic-success)]/35'
                        : 'bg-[var(--surface-2)]/70 border-[var(--border-hairline)]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <button
                        type="button"
                        onClick={() => {
                          const next = { ...checklist, [item.id]: !checked };
                          setChecklist(next);
                          void persistProgress(0, next);
                        }}
                        className="flex items-start gap-3 text-left flex-1"
                      >
                        <span
                          className={`mt-0.5 w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition-colors ${
                            checked
                              ? 'bg-[var(--semantic-success)] border-[var(--semantic-success)] text-white'
                              : 'bg-[var(--surface-1)] border-[var(--border-hairline)] text-transparent'
                          }`}
                        >
                          <Check className="w-3.5 h-3.5" />
                        </span>
                        <div>
                          <div className={`text-xs sm:text-sm font-semibold ${checked ? 'line-through text-[var(--text-tertiary)]' : 'text-[var(--text-primary)]'}`}>
                            {item.title}
                          </div>
                          <p className="text-[11px] text-[var(--text-secondary)] mt-0.5">{item.why}</p>
                        </div>
                      </button>

                      {item.hasDiagnosticsAction && (
                        <button
                          type="button"
                          onClick={() => setDiagEditorOpen((v) => !v)}
                          className="px-3 py-1.5 rounded-full bg-[var(--surface-1)] border border-[var(--border-hairline)] hover:border-[var(--accent)] text-[11px] font-semibold text-[var(--accent)] shrink-0"
                        >
                          {detail.exam.predicted_percent !== null || detail.exam.perceived_fatigue !== null
                            ? 'Editar calibração'
                            : 'Preencher agora'}
                        </button>
                      )}
                    </div>

                    {item.hasDiagnosticsAction && diagEditorOpen && (
                      <div className="mt-3 pt-3 border-t border-[var(--border-hairline)] grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                        <div>
                          <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Nota prevista (%)</label>
                          <input
                            type="number"
                            min={0}
                            max={100}
                            value={predPctInput}
                            onChange={(e) => setPredPctInput(e.target.value)}
                            placeholder="Ex.: 72"
                            className="w-full rounded-xl bg-[var(--surface-1)] border border-[var(--border-hairline)] px-3 py-1.5"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Cansaço (1 a 5)</label>
                          <LiquidSelect
                            compact
                            ariaLabel="Nível de cansaço na prova"
                            value={String(fatigueInput)}
                            onChange={(v) => setFatigueInput(Number(v))}
                            options={[
                              { value: '1', label: '1 · Bem descansado' },
                              { value: '2', label: '2 · Cansaço leve' },
                              { value: '3', label: '3 · Moderado' },
                              { value: '4', label: '4 · Pesado no final' },
                              { value: '5', label: '5 · Exausto' },
                            ]}
                            className="w-full"
                          />
                        </div>
                        <div className="flex items-end gap-2">
                          <input
                            type="text"
                            value={calNoteInput}
                            onChange={(e) => setCalNoteInput(e.target.value)}
                            placeholder="Obs. rápida..."
                            className="flex-1 rounded-xl bg-[var(--surface-1)] border border-[var(--border-hairline)] px-3 py-1.5"
                          />
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => void handleSaveInlineDiagnostics()}
                            className="px-3 py-1.5 rounded-xl bg-[var(--accent)] text-[var(--accent-fg)] font-semibold shrink-0"
                          >
                            Salvar
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        ) : step === 1 ? (
          /* ================= ETAPA 2 — ACERTOS FRÁGEIS ================= */
          <div className="max-w-4xl mx-auto space-y-4">
            <div className="rounded-2xl bg-[#F59E0B]/10 border border-[#F59E0B]/35 p-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm sm:text-base font-display font-bold text-[var(--text-primary)]">
                  Acerto no chute é um erro que ainda não apareceu
                </h3>
                <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                  Toque nas questões certas em que você marcou com <strong>Dúvida</strong> ou no <strong>Chute</strong>. Elas serão salvas à parte para revisão sem poluir sua taxa de erro.
                </p>
              </div>
              <div className="flex items-center gap-1.5 text-xs">
                <button
                  type="button"
                  onClick={() => setFilterHitsMode('all')}
                  className={`px-3 py-1 rounded-full border font-semibold ${
                    filterHitsMode === 'all'
                      ? 'bg-[var(--accent)] text-[var(--accent-fg)] border-[var(--accent)]'
                      : 'bg-[var(--surface-1)] border-[var(--border-hairline)] text-[var(--text-secondary)]'
                  }`}
                >
                  Todas certas ({fragileDrafts.length})
                </button>
                <button
                  type="button"
                  onClick={() => setFilterHitsMode('fragile')}
                  className={`px-3 py-1 rounded-full border font-semibold ${
                    filterHitsMode === 'fragile'
                      ? 'bg-[#F59E0B] text-white border-[#F59E0B]'
                      : 'bg-[var(--surface-1)] border-[var(--border-hairline)] text-[var(--text-secondary)]'
                  }`}
                >
                  Frágeis ({fragileDrafts.filter((f) => f.confidence !== 'certeza').length})
                </button>
              </div>
            </div>

            {fragileDrafts.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-[var(--border-hairline)] p-8 text-center text-xs text-[var(--text-secondary)]">
                Nenhuma questão objetiva marcada como certa no gabarito desta prova. Você já pode avançar para refazer os erros.
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5 gap-2.5">
                {fragileDrafts
                  .filter((h) => (filterHitsMode === 'fragile' ? h.confidence !== 'certeza' : true))
                  .map((h) => {
                    const isChute = h.confidence === 'chute';
                    const isDuvida = h.confidence === 'duvida';
                    const areaShort = getExamBlockMeta(h.area).short;
                    const cycleConfidence = () => {
                      const nextConf: WizardFragileDraft['confidence'] =
                        h.confidence === 'certeza' ? 'duvida' : h.confidence === 'duvida' ? 'chute' : 'certeza';
                      setFragileDrafts((prev) =>
                        prev.map((item) => (item.key === h.key ? { ...item, confidence: nextConf } : item))
                      );
                      setActiveFragileKey(nextConf !== 'certeza' ? h.key : null);
                    };

                    return (
                      <button
                        key={h.key}
                        type="button"
                        onClick={cycleConfidence}
                        className={`rounded-2xl border p-3 text-left transition-all ${
                          isChute
                            ? 'bg-[#DC2626]/12 border-[#DC2626]/45 ring-1 ring-[#DC2626]/30'
                            : isDuvida
                              ? 'bg-[#F59E0B]/15 border-[#F59E0B]/45 ring-1 ring-[#F59E0B]/30'
                              : 'bg-[var(--surface-2)]/70 border-[var(--border-hairline)] hover:border-[var(--accent)]/40'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="font-mono-tabular font-bold text-xs text-[var(--text-primary)]">
                            {h.item_label}
                          </span>
                          <span className="text-[10px] text-[var(--text-tertiary)]">{areaShort}</span>
                        </div>
                        <div className="mt-1.5">
                          <span
                            className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                              isChute
                                ? 'bg-[#DC2626] text-white'
                                : isDuvida
                                  ? 'bg-[#F59E0B] text-white'
                                  : 'bg-[var(--surface-1)] text-[var(--text-secondary)]'
                            }`}
                          >
                            {isChute ? 'Chute' : isDuvida ? 'Dúvida' : 'Certeza'}
                          </span>
                        </div>
                        {h.topic && (
                          <div className="text-[10px] text-[var(--text-secondary)] truncate mt-1">{h.topic}</div>
                        )}
                      </button>
                    );
                  })}
              </div>
            )}

            {activeFragileKey && (
              <div className="rounded-2xl bg-[var(--surface-2)] border border-[var(--border-hairline)] p-4 space-y-2.5 text-xs">
                {(() => {
                  const target = fragileDrafts.find((f) => f.key === activeFragileKey);
                  if (!target) return null;
                  return (
                    <>
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-[var(--text-primary)]">
                          Qual assunto gerou insegurança em {target.item_label}? (opcional)
                        </span>
                        <button
                          type="button"
                          onClick={() => setActiveFragileKey(null)}
                          className="text-[11px] text-[var(--text-tertiary)] hover:text-[var(--text-primary)]"
                        >
                          Fechar
                        </button>
                      </div>
                      <datalist id="fragile-topic-suggestions">
                        {fragileSuggestions.map((s) => (
                          <option key={s.key} value={s.title} />
                        ))}
                      </datalist>
                      <input
                        type="text"
                        list="fragile-topic-suggestions"
                        value={target.topic}
                        onChange={(e) => {
                          const val = e.target.value;
                          const matched = fragileSuggestions.find((s) => s.title.toLowerCase() === val.trim().toLowerCase());
                          setFragileDrafts((prev) =>
                            prev.map((f) =>
                              f.key === target.key
                                ? { ...f, topic: val, syllabus_key: matched?.key ?? null }
                                : f
                            )
                          );
                        }}
                        placeholder="Digite ou escolha o assunto do edital..."
                        className="w-full rounded-xl bg-[var(--surface-1)] border border-[var(--border-hairline)] px-3 py-2"
                      />
                    </>
                  );
                })()}
              </div>
            )}
          </div>
        ) : step === 2 ? (
          /* ================= ETAPA 3 — REFAZER SEM OLHAR ================= */
          <div className="max-w-4xl mx-auto space-y-4">
            <div className="rounded-2xl bg-[var(--surface-2)] border border-[var(--border-hairline)] p-4">
              <h3 className="text-sm sm:text-base font-display font-bold text-[var(--text-primary)]">
                Refaça antes de ler a resolução comentada
              </h3>
              <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                Pegue o caderno de prova e tente de novo com calma. O resultado desta etapa guia automaticamente o diagnóstico do Mentor.
              </p>
            </div>

            {wrongDrafts.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-[var(--border-hairline)] p-8 text-center text-xs text-[var(--text-secondary)]">
                Não há questões erradas registradas nesta prova. Você pode revisar seus acertos frágeis ou concluir a correção.
              </div>
            ) : (
              <div className="space-y-2.5">
                {wrongDrafts.map((w, idx) => {
                  const isRunning = runningTimerKey === w.candidateKey;
                  const mins = Math.floor(w.solve_time_sec / 60);
                  const secs = w.solve_time_sec % 60;
                  return (
                    <div
                      key={w.candidateKey}
                      className="rounded-2xl bg-[var(--surface-2)]/70 border border-[var(--border-hairline)] p-3.5 sm:p-4 flex flex-col md:flex-row md:items-center justify-between gap-3"
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono-tabular font-bold text-xs px-2.5 py-0.5 rounded-lg bg-[#DC2626]/15 text-[#DC2626]">
                            {w.item_label}
                          </span>
                          <span className="text-xs font-semibold text-[var(--text-primary)]">
                            {getExamBlockMeta(w.area).short}
                          </span>
                          {w.choice && (
                            <span className="text-[11px] text-[var(--text-tertiary)]">
                              Marcada: {w.choice}
                            </span>
                          )}
                          {w.kind === 'discursive' && (
                            <span className="text-[11px] font-mono-tabular text-[#D97706] font-semibold">
                              Nota {w.points}/{w.max_points} {w.discount_reason ? `· ${w.discount_reason}` : ''}
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-[var(--text-secondary)] truncate">{w.topic}</p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => setRunningTimerKey(isRunning ? null : w.candidateKey)}
                          className={`px-2.5 py-1.5 rounded-full border text-[11px] font-mono-tabular font-semibold inline-flex items-center gap-1 ${
                            isRunning
                              ? 'bg-[var(--accent)] text-[var(--accent-fg)] border-[var(--accent)]'
                              : 'bg-[var(--surface-1)] border-[var(--border-hairline)] text-[var(--text-secondary)]'
                          }`}
                          title="Cronômetro opcional ao refazer"
                        >
                          {isRunning ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                          <span>{String(mins).padStart(2, '0')}:{String(secs).padStart(2, '0')}</span>
                        </button>

                        {(
                          [
                            { id: 'acertei_sozinho', label: 'Acertei sozinho', activeClass: 'bg-[#16A34A] text-white border-[#16A34A]' },
                            { id: 'acertei_com_dica', label: 'Com uma dica', activeClass: 'bg-[#F59E0B] text-white border-[#F59E0B]' },
                            { id: 'nao_consegui', label: 'Não consegui', activeClass: 'bg-[#DC2626] text-white border-[#DC2626]' },
                          ] as const
                        ).map((opt) => {
                          const active = w.redo_result === opt.id;
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => handleApplyDiagnosisTree(idx, { redo_result: opt.id })}
                              className={`px-3 py-1.5 rounded-full border text-[11px] font-semibold transition-all ${
                                active
                                  ? opt.activeClass
                                  : 'bg-[var(--surface-1)] border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                              }`}
                            >
                              {opt.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        ) : step === 3 ? (
          /* ================= ETAPA 4 — DIAGNÓSTICO GUIADO (1 QUESTÃO POR VEZ) ================= */
          !currentWrong ? (
            <div className="max-w-3xl mx-auto rounded-2xl border border-dashed border-[var(--border-hairline)] p-8 text-center text-xs text-[var(--text-secondary)]">
              Nenhuma questão errada para diagnosticar. Avance para o fechamento.
            </div>
          ) : (
            <div className="max-w-3xl mx-auto space-y-4">
              {/* Top Question Navigator */}
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex items-center gap-2">
                  <span className="font-mono-tabular font-bold text-sm px-3 py-1 rounded-xl bg-[#DC2626]/15 text-[#DC2626]">
                    {currentWrong.item_label}
                  </span>
                  <span className="text-xs font-semibold text-[var(--text-secondary)]">
                    {getExamBlockMeta(currentWrong.area).name} · Questão {diagIndex + 1} de {wrongDrafts.length}
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  {diagIndex < wrongDrafts.length - 1 && (
                    <button
                      type="button"
                      onClick={handleApplySameCauseToRemaining}
                      className="px-3 py-1.5 rounded-full bg-[var(--surface-2)] hover:bg-[var(--surface-3)] border border-[var(--border-hairline)] text-[11px] font-semibold text-[var(--text-secondary)] inline-flex items-center gap-1"
                    >
                      <Zap className="w-3 h-3 text-[var(--accent)]" />
                      Aplicar mesma causa às restantes
                    </button>
                  )}
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={diagIndex === 0}
                      aria-label="Questão anterior"
                      onClick={() => setDiagIndex((i) => Math.max(0, i - 1))}
                      className="p-1.5 rounded-full bg-[var(--surface-2)] border border-[var(--border-hairline)] disabled:opacity-35"
                    >
                      <ArrowLeft className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      disabled={diagIndex >= wrongDrafts.length - 1}
                      aria-label="Próxima questão"
                      onClick={() => setDiagIndex((i) => Math.min(wrongDrafts.length - 1, i + 1))}
                      className="p-1.5 rounded-full bg-[var(--surface-2)] border border-[var(--border-hairline)] disabled:opacity-35"
                    >
                      <ArrowRight className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>

              {/* Topic Autocomplete from Edital */}
              <div className="rounded-2xl bg-[var(--surface-2)]/70 border border-[var(--border-hairline)] p-4 space-y-2 relative">
                <label className="block text-xs font-semibold text-[var(--text-primary)]">
                  Qual foi o assunto da questão? (autocomplete do edital)
                </label>
                <input
                  type="text"
                  value={currentWrong.topic}
                  onFocus={() => setTopicFocused(true)}
                  onBlur={() => window.setTimeout(() => setTopicFocused(false), 180)}
                  onChange={(e) => {
                    const val = e.target.value;
                    setWrongDrafts((prev) =>
                      prev.map((d, i) => (i === diagIndex ? { ...d, topic: val, syllabus_key: null } : d))
                    );
                    setTopicFocused(true);
                  }}
                  placeholder="Digite para buscar no edital ou descreva o assunto..."
                  className="w-full rounded-xl bg-[var(--surface-1)] border border-[var(--border-hairline)] px-3.5 py-2 text-xs sm:text-sm"
                />
                {currentWrong.syllabus_key && (
                  <div className="text-[11px] text-[var(--semantic-success)] font-medium flex items-center gap-1">
                    <CheckCircle2 className="w-3.5 h-3.5" /> Vinculado ao edital oficial ({currentWrong.syllabus_key})
                  </div>
                )}
                {topicFocused && currentSuggestions.length > 0 && (
                  <div className="rounded-xl bg-[var(--surface-1)] border border-[var(--border-hairline)] shadow-lg max-h-44 overflow-y-auto no-scrollbar divide-y divide-[var(--border-hairline)]">
                    {currentSuggestions.map((s) => (
                      <button
                        key={s.key}
                        type="button"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          setWrongDrafts((prev) =>
                            prev.map((d, i) =>
                              i === diagIndex ? { ...d, topic: s.title, syllabus_key: s.key } : d
                            )
                          );
                          setTopicFocused(false);
                        }}
                        className="w-full px-3 py-2 text-left hover:bg-[var(--accent-soft)] flex items-center justify-between gap-2 text-xs"
                      >
                        <span className="font-medium text-[var(--text-primary)] truncate">{s.title}</span>
                        <span className="text-[10px] text-[var(--text-tertiary)] shrink-0">{s.discipline}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Decision Tree Questions */}
              <div className="rounded-2xl bg-[var(--surface-2)]/70 border border-[var(--border-hairline)] p-4 space-y-3.5">
                <div>
                  <div className="text-xs font-semibold text-[var(--text-primary)] mb-2">
                    1. Refazendo agora com calma e SEM olhar a resolução, você acertou?
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    {(
                      [
                        { id: 'acertei_sozinho', label: 'Sim, acertei sozinho' },
                        { id: 'acertei_com_dica', label: 'Só com dica / fórmula' },
                        { id: 'nao_consegui', label: 'Não consegui' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => handleApplyDiagnosisTree(diagIndex, { redo_result: opt.id })}
                        className={`px-3 py-2.5 rounded-xl border text-xs font-semibold transition-all text-left ${
                          currentWrong.redo_result === opt.id
                            ? 'bg-[var(--accent)] text-[var(--accent-fg)] border-[var(--accent)] shadow-sm'
                            : 'bg-[var(--surface-1)] border-[var(--border-hairline)] text-[var(--text-primary)] hover:border-[var(--accent)]/50'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                {currentWrong.redo_result === 'acertei_sozinho' && (
                  <div className="pt-2 border-t border-[var(--border-hairline)]">
                    <div className="text-xs font-semibold text-[var(--text-primary)] mb-2">
                      2. O conteúdo já é seu! Então o que aconteceu na prova?
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {WHAT_HAPPENED_OPTIONS.map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => handleApplyDiagnosisTree(diagIndex, { whatHappenedInExam: opt.id })}
                          className={`px-3 py-2 rounded-xl border text-left transition-all ${
                            currentWrong.whatHappenedInExam === opt.id
                              ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--text-primary)]'
                              : 'bg-[var(--surface-1)] border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                          }`}
                        >
                          <div className="text-xs font-semibold">{opt.label}</div>
                          <div className="text-[10px] text-[var(--text-tertiary)]">{opt.hint}</div>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {(currentWrong.redo_result === 'nao_consegui' || currentWrong.redo_result === null) && (
                  <div className="pt-2 border-t border-[var(--border-hairline)]">
                    <div className="text-xs font-semibold text-[var(--text-primary)] mb-2">
                      {currentWrong.redo_result === 'nao_consegui'
                        ? '3. Agora leia a resolução comentada. O que você percebeu?'
                        : 'Ou vá direto para o que aconteceu ao ler a resolução:'}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {AFTER_SOLUTION_OPTIONS.map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() =>
                            handleApplyDiagnosisTree(diagIndex, {
                              redo_result: currentWrong.redo_result ?? 'nao_consegui',
                              afterReadingSolution: opt.id,
                            })
                          }
                          className={`px-3 py-2 rounded-xl border text-left transition-all ${
                            currentWrong.afterReadingSolution === opt.id
                              ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--text-primary)]'
                              : 'bg-[var(--surface-1)] border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                          }`}
                        >
                          <div className="text-xs font-semibold">{opt.label}</div>
                          <div className="text-[10px] text-[var(--text-tertiary)]">{opt.hint}</div>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Mentor Suggestion + Manual Override */}
                <div className="pt-3 border-t border-[var(--border-hairline)] space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs">
                      <span className="text-[var(--text-secondary)]">Diagnóstico do Mentor:</span>
                      <span
                        className="px-2.5 py-0.5 rounded-full font-semibold"
                        style={{
                          backgroundColor: `${MENTOR_REASON_META[currentWrong.reason].color}18`,
                          color: MENTOR_REASON_META[currentWrong.reason].color,
                        }}
                      >
                        {MENTOR_REASON_META[currentWrong.reason].short} ·{' '}
                        {MENTOR_SUB_REASONS[currentWrong.reason]
                          .find((s) => s.id === currentWrong.sub_reason)
                          ?.label.split('(')[0]
                          .trim() || currentWrong.sub_reason}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setWrongDrafts((prev) =>
                          prev.map((d, i) => (i === diagIndex ? { ...d, manualOverride: !d.manualOverride } : d))
                        )
                      }
                      className="text-[11px] font-semibold text-[var(--accent)] hover:underline"
                    >
                      {currentWrong.manualOverride ? 'Ocultar ajuste manual' : 'Trocar manualmente'}
                    </button>
                  </div>

                  {currentWrong.manualOverride && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                      <LiquidSelect
                        compact
                        ariaLabel="Causa principal"
                        value={currentWrong.reason}
                        onChange={(v) => {
                          const nextR = v as MentorReason;
                          const firstSub = MENTOR_SUB_REASONS[nextR][0]?.id ?? '';
                          setWrongDrafts((prev) =>
                            prev.map((d, i) =>
                              i === diagIndex ? { ...d, reason: nextR, sub_reason: firstSub, diagnosed: true } : d
                            )
                          );
                        }}
                        options={(Object.keys(MENTOR_REASON_META) as MentorReason[]).map((r) => ({
                          value: r,
                          label: MENTOR_REASON_META[r].label,
                        }))}
                        className="w-full"
                      />
                      <LiquidSelect
                        compact
                        ariaLabel="Subcausa"
                        value={currentWrong.sub_reason}
                        onChange={(v) =>
                          setWrongDrafts((prev) =>
                            prev.map((d, i) => (i === diagIndex ? { ...d, sub_reason: v, diagnosed: true } : d))
                          )
                        }
                        options={MENTOR_SUB_REASONS[currentWrong.reason].map((s) => ({
                          value: s.id,
                          label: s.label,
                        }))}
                        className="w-full"
                      />
                    </div>
                  )}
                </div>
              </div>

              {/* Short optional notes + Photo Upload */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                <div className="rounded-2xl bg-[var(--surface-2)]/70 border border-[var(--border-hairline)] p-3.5 space-y-1.5">
                  <label className="block font-semibold text-[var(--text-primary)]">
                    Por que a alternativa que marquei estava errada?
                  </label>
                  <textarea
                    rows={2}
                    value={currentWrong.why_wrong}
                    onChange={(e) =>
                      setWrongDrafts((prev) =>
                        prev.map((d, i) => (i === diagIndex ? { ...d, why_wrong: e.target.value } : d))
                      )
                    }
                    placeholder="Ex.: Confundi velocidade de reação com rendimento de equilíbrio..."
                    className="w-full rounded-xl bg-[var(--surface-1)] border border-[var(--border-hairline)] px-3 py-2 resize-none"
                  />
                </div>
                <div className="rounded-2xl bg-[var(--surface-2)]/70 border border-[var(--border-hairline)] p-3.5 space-y-1.5">
                  <label className="block font-semibold text-[var(--text-primary)]">
                    O que eu precisava ter percebido? (sacada-chave)
                  </label>
                  <textarea
                    rows={2}
                    value={currentWrong.key_insight}
                    onChange={(e) =>
                      setWrongDrafts((prev) =>
                        prev.map((d, i) => (i === diagIndex ? { ...d, key_insight: e.target.value } : d))
                      )
                    }
                    placeholder="Ex.: O enunciado falava em sistema fechado em temperatura constante..."
                    className="w-full rounded-xl bg-[var(--surface-1)] border border-[var(--border-hairline)] px-3 py-2 resize-none"
                  />
                </div>
              </div>

              {/* Attachments */}
              <div className="rounded-2xl bg-[var(--surface-2)]/60 border border-[var(--border-hairline)] p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*,application/pdf"
                    multiple
                    className="hidden"
                    onChange={(e) => {
                      void handleUploadQuestionPhoto(e.target.files);
                      e.target.value = '';
                    }}
                  />
                  <button
                    type="button"
                    disabled={uploadingPhoto}
                    onClick={() => fileInputRef.current?.click()}
                    className="px-3 py-1.5 rounded-full bg-[var(--surface-1)] border border-[var(--border-hairline)] hover:border-[var(--accent)] font-semibold inline-flex items-center gap-1.5"
                  >
                    <ImagePlus className="w-3.5 h-3.5 text-[var(--accent)]" />
                    <span>{uploadingPhoto ? 'Enviando print...' : 'Anexar foto/print da questão'}</span>
                  </button>
                  <span className="text-[11px] text-[var(--text-tertiary)]">
                    Ajuda muito quando o reteste aparecer em D+3, D+10 e D+30!
                  </span>
                </div>

                {currentWrong.files.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {currentWrong.files.map((f) => (
                      <ApiFileImage
                        key={f.id}
                        apiPath={`/api/files/error/${f.id}`}
                        alt={f.original_name}
                        className="w-12 h-12 rounded-lg object-cover border border-[var(--border-hairline)]"
                      />
                    ))}
                  </div>
                )}
              </div>
            </div>
          )
        ) : step === 4 ? (
          /* ================= ETAPA 5 — PLANO DE AÇÃO ================= */
          <div className="max-w-4xl mx-auto space-y-4">
            <div className="rounded-2xl bg-[var(--accent-soft)] border border-[var(--accent)]/35 p-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm sm:text-base font-display font-bold text-[var(--text-primary)]">
                  Plano de ação personalizado (do Nível 3 ao Nível 1)
                </h3>
                <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                  Execute as ações direto aqui ou use o atalho abaixo para já deixar flashcards, revisões e regras criados.
                </p>
              </div>
              {computedProtocols.length > 0 && (
                <button
                  type="button"
                  disabled={oneClickBusy || oneClickDone}
                  onClick={() => void handleApplyEssentialOneClick()}
                  className="px-4 py-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold hover:opacity-90 disabled:opacity-60 inline-flex items-center gap-1.5 shadow-sm"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>
                    {oneClickBusy
                      ? 'Aplicando...'
                      : oneClickDone
                        ? 'Essencial aplicado!'
                        : 'Aplicar o essencial em 1 clique'}
                  </span>
                </button>
              )}
            </div>

            {computedProtocols.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-[var(--border-hairline)] p-8 text-center text-xs text-[var(--text-secondary)]">
                Nenhum erro catalogado para gerar protocolos. Avance para concluir a correção.
              </div>
            ) : (
              <div className="space-y-4">
                {computedProtocols.map(({ draft, protocol }) => (
                  <div key={draft.candidateKey} className="space-y-1.5">
                    <div className="flex items-center gap-2 text-xs font-semibold px-1">
                      <span className="font-mono-tabular px-2 py-0.5 rounded-md bg-[var(--surface-2)] text-[var(--text-primary)]">
                        {draft.item_label}
                      </span>
                      <span className="text-[var(--text-secondary)] truncate">{draft.topic}</span>
                    </div>
                    <MentorProtocolCard
                      protocol={protocol}
                      errorId={draft.errorId ?? undefined}
                      area={draft.area}
                      board={detail.exam.exam_board}
                    />
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : (
          /* ================= ETAPA 6 — FECHAMENTO ================= */
          <div className="max-w-4xl mx-auto space-y-5">
            {justFinishedCelebration && (
              <motion.div
                initial={{ opacity: 0, scale: 0.96, y: 8 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                className="rounded-2xl bg-[var(--semantic-success)]/14 border border-[var(--semantic-success)]/45 p-4 flex items-center gap-3"
              >
                <div className="w-10 h-10 rounded-xl bg-[var(--semantic-success)] text-white flex items-center justify-center shrink-0">
                  <Award className="w-5 h-5" />
                </div>
                <div>
                  <div className="text-sm font-display font-bold text-[var(--text-primary)]">
                    Correção concluída com sucesso!
                  </div>
                  <p className="text-xs text-[var(--text-secondary)]">
                    Seus retestes D+3, D+10 e D+30 já estão na fila do Mentor. Agora esse erro vai virar ponto na próxima prova.
                  </p>
                </div>
              </motion.div>
            )}

            {previewSummary && (
              <>
                {/* Recoverable Points + Comparison */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                  <div className="rounded-2xl bg-[var(--accent-soft)] border border-[var(--accent)]/35 p-4 space-y-1.5">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--accent)]">
                      Pontos recuperáveis imediatos
                    </div>
                    <div className="text-2xl font-display font-bold text-[var(--text-primary)] font-mono-tabular">
                      +{previewSummary.recoverablePointsCount}{' '}
                      <span className="text-sm font-medium text-[var(--text-secondary)]">
                        {previewSummary.recoverablePointsCount === 1 ? 'questão' : 'questões'}
                      </span>
                    </div>
                    <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                      {previewSummary.recoverableMessage}
                    </p>
                  </div>

                  <div className="rounded-2xl bg-[var(--surface-2)]/75 border border-[var(--border-hairline)] p-4 space-y-1.5">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-tertiary)]">
                      Evolução vs. simulado anterior
                    </div>
                    {previewSummary.comparisonWithPrevious ? (
                      <>
                        <div className="flex items-center gap-2 text-lg font-display font-bold">
                          {previewSummary.comparisonWithPrevious.deltaPct <= 0 ? (
                            <TrendingDown className="w-5 h-5 text-[var(--semantic-success)]" />
                          ) : (
                            <TrendingUp className="w-5 h-5 text-[#D97706]" />
                          )}
                          <span>
                            {previewSummary.comparisonWithPrevious.prevDesatencaoPct}% →{' '}
                            {previewSummary.comparisonWithPrevious.currentDesatencaoPct}% desatenção
                          </span>
                        </div>
                        <p className="text-xs text-[var(--text-secondary)]">
                          {previewSummary.comparisonWithPrevious.message}
                        </p>
                      </>
                    ) : (
                      <p className="text-xs text-[var(--text-secondary)] pt-1">
                        Este é seu ponto de referência nesta banca ({detail.exam.exam_board}). A partir do próximo simulado, você verá aqui se a proporção de desatenção caiu.
                      </p>
                    )}
                  </div>
                </div>

                {/* Chart + Top 3 Priorities */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  <div className="rounded-2xl bg-[var(--surface-2)]/70 border border-[var(--border-hairline)] p-4 space-y-2">
                    <div className="text-xs font-display font-bold text-[var(--text-primary)]">
                      Distribuição por causa
                    </div>
                    {previewSummary.totalErrors === 0 ? (
                      <div className="h-44 flex items-center justify-center text-xs text-[var(--text-tertiary)]">
                        Sem erros catalogados nesta prova.
                      </div>
                    ) : (
                      <div className="h-44 w-full">
                        <ResponsiveContainer width="100%" height="100%">
                          <BarChart data={previewSummary.causeDistribution} margin={{ top: 8, right: 12, left: -18, bottom: 0 }}>
                            <CartesianGrid strokeDasharray="3 3" stroke="var(--border-hairline)" />
                            <XAxis dataKey="label" tick={{ fontSize: 11, fill: 'var(--text-secondary)' }} />
                            <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: 'var(--text-secondary)' }} />
                            <Tooltip
                              contentStyle={{
                                backgroundColor: 'var(--surface-1)',
                                borderColor: 'var(--border-hairline)',
                                borderRadius: 12,
                                fontSize: 12,
                              }}
                            />
                            <Bar dataKey="count" radius={[8, 8, 0, 0]}>
                              {previewSummary.causeDistribution.map((entry) => (
                                <Cell key={entry.reason} fill={entry.color} />
                              ))}
                            </Bar>
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                    )}
                  </div>

                  <div className="rounded-2xl bg-[var(--surface-2)]/70 border border-[var(--border-hairline)] p-4 space-y-2.5">
                    <div className="text-xs font-display font-bold text-[var(--text-primary)]">
                      Top 3 prioridades de estudo desta prova
                    </div>
                    {previewSummary.topPriorities.length === 0 ? (
                      <div className="text-xs text-[var(--text-tertiary)] py-6 text-center">
                        Nenhuma prioridade pendente.
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {previewSummary.topPriorities.map((p, idx) => (
                          <div
                            key={`${p.title}-${idx}`}
                            className="rounded-xl bg-[var(--surface-1)] border border-[var(--border-hairline)] px-3 py-2 flex items-center justify-between gap-2 text-xs"
                          >
                            <div className="min-w-0">
                              <div className="font-semibold text-[var(--text-primary)] truncate">
                                #{idx + 1} · {p.title}
                              </div>
                              <div className="text-[11px] text-[var(--text-tertiary)]">
                                {p.errorCount} erro(s) · Nível {p.level} {p.priorityTag ? `· ${p.priorityTag}` : ''}
                              </div>
                            </div>
                            {p.key && (
                              <button
                                type="button"
                                onClick={() => {
                                  onClose();
                                  navigate(`/conteudos/${encodeURIComponent(p.key!)}`);
                                }}
                                className="px-2.5 py-1 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] font-semibold text-[11px] shrink-0"
                              >
                                Abrir tópico
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    )}

                    <div className="pt-2 border-t border-[var(--border-hairline)] grid grid-cols-3 gap-2 text-center text-[11px]">
                      <div className="rounded-xl bg-[var(--surface-1)] p-2">
                        <div className="font-mono-tabular font-bold text-sm text-[#D97706]">
                          {previewSummary.fragileHitsCount}
                        </div>
                        <div className="text-[var(--text-tertiary)]">Acertos frágeis</div>
                      </div>
                      <div className="rounded-xl bg-[var(--surface-1)] p-2">
                        <div className="font-mono-tabular font-bold text-sm text-[var(--accent)]">
                          {previewSummary.newRulesCount + previewSummary.reinforcedRulesCount}
                        </div>
                        <div className="text-[var(--text-tertiary)]">Regras de prova</div>
                      </div>
                      <div className="rounded-xl bg-[var(--surface-1)] p-2">
                        <div className="font-mono-tabular font-bold text-sm text-[var(--semantic-success)]">
                          {retestPreviewDates.map((r) => r.due_date.slice(5).split('-').reverse().join('/')).join(' · ')}
                        </div>
                        <div className="text-[var(--text-tertiary)]">Datas D+3/10/30</div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* 3 Editable Goals */}
                <div className="rounded-2xl bg-[var(--surface-2)]/70 border border-[var(--border-hairline)] p-4 space-y-2.5">
                  <div className="flex items-center gap-2 text-xs font-display font-bold text-[var(--text-primary)]">
                    <Target className="w-4 h-4 text-[var(--accent)]" />
                    <span>3 metas para o próximo simulado (editáveis)</span>
                  </div>
                  <div className="space-y-2">
                    {[0, 1, 2].map((idx) => (
                      <div key={idx} className="flex items-center gap-2">
                        <span className="w-6 h-6 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] font-mono-tabular font-bold text-xs flex items-center justify-center shrink-0">
                          {idx + 1}
                        </span>
                        <input
                          type="text"
                          value={goals[idx] ?? ''}
                          onChange={(e) => {
                            const val = e.target.value;
                            setGoals((prev) => {
                              const copy = [...prev];
                              copy[idx] = val;
                              return copy;
                            });
                          }}
                          placeholder={`Meta ${idx + 1} para o próximo simulado...`}
                          className="flex-1 rounded-xl bg-[var(--surface-1)] border border-[var(--border-hairline)] px-3 py-2 text-xs"
                        />
                      </div>
                    ))}
                  </div>
                </div>
              </>
            )}
          </div>
        )}
      </div>

      {/* Footer Navigation */}
      <div className="shrink-0 px-4 sm:px-6 py-3.5 border-t border-[var(--border-hairline)] flex flex-wrap items-center justify-between gap-2.5 bg-[var(--surface-1)]/80">
        <button
          type="button"
          disabled={loading || saving || step === 0}
          onClick={() => void handleGoToStep(Math.max(0, step - 1))}
          className="px-4 py-2 rounded-full bg-[var(--surface-2)] border border-[var(--border-hairline)] text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-40 inline-flex items-center gap-1.5"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Etapa anterior</span>
        </button>

        <div className="flex items-center gap-2">
          {step < 5 ? (
            <button
              type="button"
              disabled={loading || saving || !detail}
              onClick={() => void handleGoToStep(step + 1)}
              className="px-5 py-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold hover:opacity-90 disabled:opacity-50 inline-flex items-center gap-1.5 shadow-sm"
            >
              <span>{saving ? 'Salvando...' : 'Salvar e avançar'}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          ) : (
            <button
              type="button"
              disabled={finishing || loading || !detail}
              onClick={() => void handleFinishCorrection()}
              className="px-5 py-2 rounded-full bg-[var(--semantic-success)] text-white text-xs font-semibold hover:opacity-90 disabled:opacity-50 inline-flex items-center gap-1.5 shadow-sm"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>
                {finishing
                  ? 'Concluindo e agendando retestes...'
                  : detail?.correction.status === 'done'
                    ? 'Atualizar fechamento'
                    : 'Concluir correção'}
              </span>
            </button>
          )}
        </div>
      </div>
    </SpringModal>
  );
}
