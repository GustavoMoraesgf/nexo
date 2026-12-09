import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  FileText,
  Link2,
  Sparkles,
  Trash2,
  Upload,
  UserPlus,
  X,
} from 'lucide-react';
import { api } from '../lib/api';
import { ApiFileAnchor } from '../lib/localFiles';
import { useAppStore } from '../stores/useAppStore';
import { ColorPicker } from './ColorPicker';
import { LiquidDatePicker } from './LiquidDatePicker';
import { LiquidSelect } from './LiquidSelect';
import { SpringModal } from './MotionPrimitives';
import { BoardBadge, FuvestRubricForm, UfgRubricForm, UniRvRubricForm } from './BoardEssayRubricFields';
import {
  COMPETENCIES,
  COMPETENCY_STEPS,
  EXAM_BOARD_META,
  FUVEST_ZERO_REASONS,
  SUBJECT_COLOR_PALETTE,
  classifyEssayAxisDeterministic,
  computeEssayScore,
  computeFuvestEssayScore,
  computeStudyDay,
  computeUfgEssayScore,
  computeUniRvEssayScore,
  createDefaultFuvestRubric,
  createDefaultUfgRubric,
  createDefaultUniRvRubric,
  getEssayScoreBand,
} from '../shared/rules';
import type {
  Axis,
  Essay,
  EssayGrader,
  Exam,
  ExamBoard,
  FuvestEssayRubric,
  Repertoire,
  UfgEssayRubric,
  UniRvEssayRubric,
} from '../shared/types';

export const ESSAY_ISSUE_TAGS = [
  'fuga parcial ao tema',
  'repertório fraco',
  'proposta incompleta',
  'desvios de gramática',
  'conclusão fraca',
];

export const FUVEST_PRACTICE_THEMES: Array<{
  id: string;
  edition: string;
  proposta: 1 | 2;
  genero: FuvestEssayRubric['genero'];
  label: string;
  theme: string;
}> = [
  {
    id: 'fuvest-2026-p1',
    edition: 'FUVEST 2026',
    proposta: 1,
    genero: 'dissertativo_argumentativo',
    label: 'FUVEST 2026 · P1 (Dissertativo)',
    theme: 'O perdão é um ato que pode ser condicionado ou limitado.',
  },
  {
    id: 'fuvest-2026-p2',
    edition: 'FUVEST 2026',
    proposta: 2,
    genero: 'carta',
    label: 'FUVEST 2026 · P2 (Carta)',
    theme: 'Carta a uma personagem hipotética que acusou falsamente o autor de ato moralmente reprovável, explicando por que concede ou não o perdão (assinar com "Nome").',
  },
  {
    id: 'fuvest-2027-p1',
    edition: 'FUVEST 2027',
    proposta: 1,
    genero: 'dissertativo_argumentativo',
    label: 'FUVEST 2027 · P1 (Dissertativo)',
    theme: 'O ser humano é mortal, mas suas criações, nem sempre.',
  },
  {
    id: 'fuvest-2027-p2',
    edition: 'FUVEST 2027',
    proposta: 2,
    genero: 'narrativo',
    label: 'FUVEST 2027 · P2 (Narrativo · G.H.)',
    theme: 'Texto narrativo em 1ª pessoa que descreva as características físicas da personagem G.H., de A paixão segundo G.H. (Clarice Lispector), que a autora não descreve.',
  },
];

type LinkedRepItem = {
  repertoire_id: number;
  role: 'intro' | 'd1' | 'd2' | 'conclusao';
  title?: string;
  author_source?: string | null;
};

export interface StandardEssayModalProps {
  open: boolean;
  onClose: () => void;
  editingEssay: Essay | null;
  examContext?: Exam | null;
  graders: EssayGrader[];
  axes: Axis[];
  repertoires: Repertoire[];
  usedThemes?: string[];
  defaultBoard?: ExamBoard;
  defaultOrigin?: Essay['origin'];
  allowSaveAndAnother?: boolean;
  onSaved: (saved: Essay, opts: { saveAndAnother: boolean }) => Promise<void> | void;
  onGraderCreated?: (grader: EssayGrader) => void;
  onFilesChanged?: () => void;
  externalSelectedGraderId?: number | null;
  initialTheme?: string;
}

export function StandardEssayModal({
  open,
  onClose,
  editingEssay,
  examContext = null,
  graders,
  axes,
  repertoires,
  usedThemes = [],
  defaultBoard = 'ENEM',
  defaultOrigin = 'free',
  allowSaveAndAnother = false,
  onSaved,
  onGraderCreated,
  onFilesChanged,
  externalSelectedGraderId,
  initialTheme = '',
}: StandardEssayModalProps) {
  const { navigate, pushToast, playSound, bumpData } = useAppStore();
  const todayIso = computeStudyDay(Date.now(), 5);

  const [board, setBoard] = useState<ExamBoard>('ENEM');
  const [lineCount, setLineCount] = useState<number | null>(null);
  const [essayTitle, setEssayTitle] = useState('');
  const [unirvRubric, setUnirvRubric] = useState<UniRvEssayRubric>(createDefaultUniRvRubric());
  const [ufgRubric, setUfgRubric] = useState<UfgEssayRubric>(createDefaultUfgRubric());
  const [fuvestRubric, setFuvestRubric] = useState<FuvestEssayRubric>(createDefaultFuvestRubric());
  const [theme, setTheme] = useState('');
  const [axisId, setAxisId] = useState<number | null>(null);
  const [axisTopicId, setAxisTopicId] = useState<number | null>(null);
  const [linkedRepertoires, setLinkedRepertoires] = useState<LinkedRepItem[]>([]);
  const [repSuggestions, setRepSuggestions] = useState<Repertoire[]>([]);
  const [suggestLoading, setSuggestLoading] = useState(false);
  const [addRepId, setAddRepId] = useState<number | ''>('');
  const [addRepRole, setAddRepRole] = useState<'intro' | 'd1' | 'd2' | 'conclusao'>('d1');
  const [doneDate, setDoneDate] = useState(todayIso);
  const [gradedDate, setGradedDate] = useState('');
  const [graderId, setGraderId] = useState<number | null>(null);
  const [scores, setScores] = useState<Record<'c1' | 'c2' | 'c3' | 'c4' | 'c5', number | null>>({
    c1: null,
    c2: null,
    c3: null,
    c4: null,
    c5: null,
  });
  const [compComments, setCompComments] = useState<
    Record<'c1_comment' | 'c2_comment' | 'c3_comment' | 'c4_comment' | 'c5_comment', string>
  >({
    c1_comment: '',
    c2_comment: '',
    c3_comment: '',
    c4_comment: '',
    c5_comment: '',
  });
  const [isZeroed, setIsZeroed] = useState(false);
  const [zeroReason, setZeroReason] = useState('fuga ao tema');
  const [essayStatus, setEssayStatus] = useState<'draft' | 'waiting' | 'graded' | 'zero'>('waiting');
  const [comment, setComment] = useState('');
  const [tags, setTags] = useState<string[]>([]);
  const [origin, setOrigin] = useState<Essay['origin']>('free');
  const [pendingFiles, setPendingFiles] = useState<File[]>([]);
  const [existingFiles, setExistingFiles] = useState<NonNullable<Essay['files']>>([]);
  const [savingEssay, setSavingEssay] = useState(false);
  const [isDraggingFiles, setIsDraggingFiles] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const pendingPreviews = useMemo(
    () =>
      pendingFiles.map((f) => ({
        file: f,
        isImage: f.type.startsWith('image/') || /\.(png|jpe?g)$/i.test(f.name),
        url:
          f.type.startsWith('image/') || /\.(png|jpe?g)$/i.test(f.name)
            ? URL.createObjectURL(f)
            : null,
      })),
    [pendingFiles]
  );

  useEffect(() => {
    return () => {
      pendingPreviews.forEach((p) => {
        if (p.url) URL.revokeObjectURL(p.url);
      });
    };
  }, [pendingPreviews]);

  // Inline quick-create grader
  const [newGraderOpen, setNewGraderOpen] = useState(false);
  const [newGraderName, setNewGraderName] = useState('');
  const [newGraderType, setNewGraderType] = useState<EssayGrader['type']>('professor');
  const [newGraderColor, setNewGraderColor] = useState('#FF7A1F');
  const [creatingGrader, setCreatingGrader] = useState(false);

  const resetFormFromContext = (targetEssay: Essay | null, targetBoard?: ExamBoard) => {
    if (targetEssay) {
      const b: ExamBoard = targetEssay.exam_board ?? examContext?.exam_board ?? 'ENEM';
      setBoard(b);
      setLineCount(targetEssay.line_count ?? null);
      setEssayTitle(targetEssay.essay_title ?? '');
      setUnirvRubric(
        targetEssay.rubric_data?.board === 'UNIRV'
          ? {
              ...createDefaultUniRvRubric(),
              ...targetEssay.rubric_data,
              theme_option: (targetEssay.theme_option as 'A' | 'B') || targetEssay.rubric_data.theme_option || 'A',
            }
          : createDefaultUniRvRubric()
      );
      setUfgRubric(
        targetEssay.rubric_data?.board === 'UFG'
          ? { ...createDefaultUfgRubric(), ...targetEssay.rubric_data }
          : createDefaultUfgRubric()
      );
      setFuvestRubric(
        targetEssay.rubric_data?.board === 'FUVEST'
          ? { ...createDefaultFuvestRubric(), ...targetEssay.rubric_data }
          : createDefaultFuvestRubric()
      );
      setTheme(targetEssay.theme);
      setAxisId(targetEssay.axis_id ?? null);
      setAxisTopicId(targetEssay.axis_topic_id ?? null);
      setLinkedRepertoires(
        (targetEssay.repertoires ?? []).map((r) => ({
          repertoire_id: r.repertoire_id,
          role: r.role,
          title: r.title,
          author_source: r.author_source,
        }))
      );
      setRepSuggestions([]);
      setAddRepId('');
      setAddRepRole('d1');
      setDoneDate(targetEssay.done_date);
      setGradedDate(targetEssay.graded_date ?? '');
      setGraderId(targetEssay.grader_id ?? null);
      setScores({
        c1: targetEssay.c1,
        c2: targetEssay.c2,
        c3: targetEssay.c3,
        c4: targetEssay.c4,
        c5: targetEssay.c5,
      });
      setCompComments({
        c1_comment: targetEssay.c1_comment ?? '',
        c2_comment: targetEssay.c2_comment ?? '',
        c3_comment: targetEssay.c3_comment ?? '',
        c4_comment: targetEssay.c4_comment ?? '',
        c5_comment: targetEssay.c5_comment ?? '',
      });
      setIsZeroed(targetEssay.status === 'zero');
      setZeroReason(targetEssay.zero_reason || 'fuga ao tema');
      setEssayStatus(targetEssay.status);
      setComment(targetEssay.comment ?? '');
      setTags(targetEssay.tags ?? []);
      setOrigin(targetEssay.origin);
      setPendingFiles([]);
      setExistingFiles(targetEssay.files ?? []);
      setNewGraderOpen(false);
      return;
    }

    const b: ExamBoard = targetBoard ?? examContext?.exam_board ?? defaultBoard ?? 'ENEM';
    const defaultExamTheme = examContext
      ? b === 'UNIRV'
        ? `Redação UniRV ${examContext.exam_edition || examContext.name}`
        : b === 'UFG'
          ? `Redação UFG ${examContext.exam_edition || examContext.name}`
          : b === 'FUVEST'
            ? `Redação FUVEST ${examContext.exam_edition || examContext.name}`
            : examContext.enem_year
              ? `Redação ENEM ${examContext.enem_year}`
              : `Redação — ${examContext.name}`
      : '';

    const resolvedOrigin: Essay['origin'] = examContext
      ? b === 'UNIRV' && (examContext.exam_edition || examContext.session_kind === 'unirv_past')
        ? 'unirv_past'
        : b === 'UFG' && (examContext.exam_edition || examContext.session_kind === 'ufg_past')
          ? 'ufg_past'
          : b === 'FUVEST' && (examContext.exam_edition || examContext.session_kind === 'fuvest_past')
            ? 'fuvest_past'
            : examContext.enem_year
              ? 'enem_past'
              : 'exam'
      : defaultOrigin;

    setBoard(b);
    setLineCount(b === 'UNIRV' ? 23 : b === 'UFG' ? 28 : null);
    setEssayTitle('');
    setUnirvRubric(createDefaultUniRvRubric());
    setUfgRubric(createDefaultUfgRubric());
    setFuvestRubric(createDefaultFuvestRubric());
    setTheme(initialTheme || defaultExamTheme);
    setAxisId(null);
    setAxisTopicId(null);
    setLinkedRepertoires([]);
    setRepSuggestions([]);
    setAddRepId('');
    setAddRepRole('d1');
    setDoneDate(examContext ? (examContext.date > todayIso ? todayIso : examContext.date) : todayIso);
    setGradedDate('');
    setGraderId(graders[0]?.id ?? null);
    setScores({ c1: null, c2: null, c3: null, c4: null, c5: null });
    setCompComments({ c1_comment: '', c2_comment: '', c3_comment: '', c4_comment: '', c5_comment: '' });
    setIsZeroed(false);
    setZeroReason('fuga ao tema');
    setEssayStatus(b === 'ENEM' ? 'waiting' : 'graded');
    setComment('');
    setTags([]);
    setOrigin(resolvedOrigin);
    setPendingFiles([]);
    setExistingFiles([]);
    setNewGraderOpen(false);
  };

  useEffect(() => {
    if (!open) return;
    resetFormFromContext(editingEssay);
  }, [open, editingEssay?.id, examContext?.id, initialTheme]);

  useEffect(() => {
    if (open && externalSelectedGraderId) {
      setGraderId(externalSelectedGraderId);
    }
  }, [open, externalSelectedGraderId]);

  const liveScore = useMemo(
    () => computeEssayScore({ ...scores, status: isZeroed ? 'zero' : essayStatus }),
    [scores, isZeroed, essayStatus]
  );

  const bandClass = (score: number | null | undefined, b: ExamBoard = 'ENEM') => {
    const band = getEssayScoreBand(score, b);
    if (band === 'success') return 'text-[var(--semantic-success)]';
    if (band === 'info') return 'text-[var(--semantic-info)]';
    if (band === 'warning') return 'text-[var(--semantic-warning)]';
    if (band === 'error') return 'text-[var(--semantic-error)]';
    return 'text-[var(--text-secondary)]';
  };

  const handleFilePick = (fileList: FileList | null) => {
    if (!fileList) return;
    const valid: File[] = [];
    for (const f of Array.from(fileList)) {
      const ext = f.name.toLowerCase();
      if (!ext.endsWith('.jpg') && !ext.endsWith('.jpeg') && !ext.endsWith('.png') && !ext.endsWith('.pdf')) {
        pushToast({ message: `Arquivo "${f.name}" recusado: use JPG, PNG ou PDF.`, tone: 'error' });
        continue;
      }
      if (f.size > 25 * 1024 * 1024) {
        pushToast({ message: `Arquivo "${f.name}" excede o limite de 25 MB.`, tone: 'error' });
        continue;
      }
      valid.push(f);
    }
    setPendingFiles((prev) => [...prev, ...valid].slice(0, 20));
  };

  const movePendingFile = (idx: number, dir: -1 | 1) => {
    const nextIdx = idx + dir;
    if (nextIdx < 0 || nextIdx >= pendingFiles.length) return;
    const copy = [...pendingFiles];
    const [item] = copy.splice(idx, 1);
    copy.splice(nextIdx, 0, item);
    setPendingFiles(copy);
  };

  const handleDetectAxisInModal = () => {
    const cls = classifyEssayAxisDeterministic(theme, tags, axes);
    if (!cls.axisId) {
      pushToast({ message: 'Não encontrei palavras-chave suficientes no tema para classificar o eixo.', tone: 'info' });
      return;
    }
    setAxisId(cls.axisId);
    setAxisTopicId(null);
    const axName = axes.find((a) => a.id === cls.axisId)?.name ?? 'Eixo';
    pushToast({
      message: `Eixo detectado: ${axName} (${cls.matchedKeywords.slice(0, 3).join(', ')})`,
      tone: 'success',
    });
  };

  const handleSuggestRepertoires = async () => {
    if (theme.trim().length < 3 && !axisId) {
      pushToast({ message: 'Informe o tema ou selecione um eixo temático primeiro.', tone: 'info' });
      return;
    }
    setSuggestLoading(true);
    try {
      const res = await api.post<{
        detectedAxisId: number | null;
        detectedAxisName: string | null;
        suggestions: Repertoire[];
      }>('/repertoires/suggest', { theme, tags, axis_id: axisId, limit: 6 });
      setRepSuggestions(res.suggestions ?? []);
      if (!axisId && res.detectedAxisId) setAxisId(res.detectedAxisId);
      if ((res.suggestions ?? []).length === 0) {
        pushToast({ message: 'Nenhum repertório compatível ainda. Cadastre em Repertórios!', tone: 'info' });
      }
    } catch (err) {
      pushToast({ message: (err as Error).message, tone: 'error' });
    } finally {
      setSuggestLoading(false);
    }
  };

  const handleQuickCreateGrader = async () => {
    if (newGraderName.trim().length < 2) {
      pushToast({ message: 'Informe o nome do corretor (mínimo 2 letras).', tone: 'error' });
      return;
    }
    setCreatingGrader(true);
    try {
      const created = await api.post<EssayGrader>('/graders', {
        name: newGraderName.trim(),
        type: newGraderType,
        color: newGraderColor,
      });
      setGraderId(created.id);
      setNewGraderName('');
      setNewGraderOpen(false);
      onGraderCreated?.(created);
      playSound('save_item');
      bumpData();
      pushToast({ message: `Corretor "${created.name}" criado e selecionado!`, tone: 'success' });
    } catch (err) {
      pushToast({ message: (err as Error).message, tone: 'error' });
    } finally {
      setCreatingGrader(false);
    }
  };

  const handleSave = async (e: React.FormEvent, saveAndAnother = false) => {
    e.preventDefault();
    if (theme.trim().length < 3) {
      pushToast({ message: 'Informe um tema com pelo menos 3 caracteres.', tone: 'error' });
      return;
    }
    if (gradedDate && gradedDate < doneDate) {
      pushToast({ message: 'A data de correção não pode ser anterior à realização.', tone: 'error' });
      return;
    }
    if (board === 'UNIRV' && !unirvRubric.fuga_tema_proposta_plagio && !unirvRubric.menos_20_linhas && essayStatus !== 'draft' && essayStatus !== 'waiting' && !essayTitle.trim()) {
      pushToast({ message: 'Na redação UniRV, informe o título obrigatório.', tone: 'error' });
      return;
    }

    let nextStatus: Essay['status'] = essayStatus;
    if (board === 'UNIRV') {
      const u = computeUniRvEssayScore(unirvRubric, lineCount, isZeroed ? 'zero' : essayStatus);
      nextStatus =
        u.isEliminated || isZeroed
          ? 'zero'
          : essayStatus === 'draft' || essayStatus === 'waiting'
            ? essayStatus
            : 'graded';
    } else if (board === 'UFG') {
      const g = computeUfgEssayScore(ufgRubric, isZeroed ? 'zero' : essayStatus);
      nextStatus =
        g.isEliminated || isZeroed
          ? 'zero'
          : essayStatus === 'draft' || essayStatus === 'waiting'
            ? essayStatus
            : 'graded';
    } else if (board === 'FUVEST') {
      const f = computeFuvestEssayScore(fuvestRubric, isZeroed ? 'zero' : essayStatus);
      nextStatus =
        f.isEliminated || isZeroed
          ? 'zero'
          : essayStatus === 'draft' || essayStatus === 'waiting'
            ? essayStatus
            : 'graded';
    } else {
      nextStatus = isZeroed
        ? 'zero'
        : liveScore.isComplete && graderId
          ? 'graded'
          : essayStatus === 'draft'
            ? 'draft'
            : 'waiting';
    }

    setSavingEssay(true);
    try {
      const fuvestReasonLabel = fuvestRubric.zero_reason
        ? FUVEST_ZERO_REASONS.find((r) => r.value === fuvestRubric.zero_reason)?.label ?? fuvestRubric.zero_reason
        : null;
      const payload: Record<string, unknown> = {
        exam_board: board,
        line_count: lineCount,
        essay_title: essayTitle.trim() || null,
        theme_option:
          board === 'UNIRV'
            ? unirvRubric.theme_option ?? 'A'
            : board === 'FUVEST'
              ? `Proposta ${fuvestRubric.proposta}`
              : null,
        rubric_data:
          board === 'UNIRV'
            ? unirvRubric
            : board === 'UFG'
              ? ufgRubric
              : board === 'FUVEST'
                ? fuvestRubric
                : null,
        theme: theme.trim(),
        axis_id: axisId,
        axis_topic_id: axisTopicId,
        done_date: doneDate,
        graded_date: gradedDate || (nextStatus === 'graded' ? todayIso : null),
        grader_id: graderId,
        ...(board === 'ENEM' ? scores : { c1: null, c2: null, c3: null, c4: null, c5: null }),
        c1_comment: board === 'ENEM' ? compComments.c1_comment.trim() || null : null,
        c2_comment: board === 'ENEM' ? compComments.c2_comment.trim() || null : null,
        c3_comment: board === 'ENEM' ? compComments.c3_comment.trim() || null : null,
        c4_comment: board === 'ENEM' ? compComments.c4_comment.trim() || null : null,
        c5_comment: board === 'ENEM' ? compComments.c5_comment.trim() || null : null,
        status: nextStatus,
        zero_reason: nextStatus === 'zero' ? (board === 'FUVEST' ? fuvestReasonLabel || zeroReason : zeroReason) : null,
        comment: comment.trim() || null,
        tags,
        origin,
        ...(examContext && !editingEssay ? { exam_id: examContext.id } : {}),
      };

      const saved = editingEssay
        ? await api.patch<Essay>(`/essays/${editingEssay.id}`, payload)
        : await api.post<Essay>('/essays', payload);

      if (linkedRepertoires.length > 0 || editingEssay) {
        await api.post(`/essays/${saved.id}/repertoires`, {
          items: linkedRepertoires.map((r) => ({ repertoire_id: r.repertoire_id, role: r.role })),
        });
      }

      if (pendingFiles.length > 0) {
        const fd = new FormData();
        pendingFiles.forEach((f) => fd.append('files', f));
        fd.append('kind', 'essay');
        await api.upload(`/essays/${saved.id}/files`, fd);
      }

      const finalEssay = await api.get<Essay>(`/essays/${saved.id}`).catch(() => saved);

      playSound('save_item');
      pushToast({
        message: editingEssay
          ? `Redação "${finalEssay.theme}" atualizada!`
          : examContext
            ? `Redação "${finalEssay.theme}" salva e conectada à aba Redações!`
            : 'Redação salva!',
        tone: 'success',
      });
      bumpData();
      await onSaved(finalEssay, { saveAndAnother });

      if (saveAndAnother) {
        resetFormFromContext(null, board);
      } else {
        onClose();
      }
    } catch (err) {
      pushToast({ message: (err as Error).message, tone: 'error' });
    } finally {
      setSavingEssay(false);
    }
  };

  return (
    <SpringModal
      open={open}
      onClose={onClose}
      ariaLabel="Formulário completo de redação"
      zIndexClass="z-[82]"
      panelClassName="w-full max-w-3xl h-[min(90vh,860px)] max-h-[90vh] rounded-[24px] liquid-modal flex flex-col overflow-x-clip"
    >
      <form onSubmit={(e) => handleSave(e, false)} className="flex flex-col flex-1 min-h-0">
        <div className="px-6 py-4 border-b border-[var(--border-hairline)] flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0 flex items-center gap-2.5 flex-wrap">
            <h3 className="text-lg font-display font-bold">
              {editingEssay ? 'Editar redação' : examContext ? 'Adicionar redação da prova' : 'Adicionar redação'}
            </h3>
            <BoardBadge board={board} />
            {examContext && (
              <span className="text-xs text-[var(--text-secondary)] truncate max-w-[260px]">
                · {examContext.name}
              </span>
            )}
          </div>
          <button
            type="button"
            aria-label="Fechar formulário"
            onClick={onClose}
            className="p-1.5 rounded-full hover:bg-[var(--surface-2)] shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {/* 0. Banca do vestibular */}
          <div className="space-y-2">
            <label className="block text-xs font-medium text-[var(--text-secondary)]">
              Vestibular / Grade de correção
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {(['ENEM', 'UNIRV', 'UFG', 'FUVEST'] as ExamBoard[]).map((b) => {
                const meta = EXAM_BOARD_META[b];
                const active = board === b;
                return (
                  <button
                    key={b}
                    type="button"
                    onClick={() => {
                      setBoard(b);
                      if (b === 'UNIRV') {
                        setLineCount((prev) => prev ?? 23);
                        if (essayStatus === 'waiting') setEssayStatus('graded');
                      } else if (b === 'UFG') {
                        setLineCount((prev) => prev ?? 28);
                        if (essayStatus === 'waiting') setEssayStatus('graded');
                      } else if (b === 'FUVEST') {
                        if (essayStatus === 'waiting') setEssayStatus('graded');
                      }
                    }}
                    className={`p-3 rounded-2xl border text-left transition-colors ${
                      active
                        ? 'bg-[var(--accent-soft)] border-[var(--accent)]'
                        : 'bg-[var(--surface-2)] border-[var(--border-hairline)] hover:border-[var(--text-tertiary)]'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 text-xs font-bold">
                      <span className="w-2 h-2 rounded-full" style={{ backgroundColor: meta.color }} />
                      <span>{meta.short}</span>
                    </div>
                    <div className="text-[10px] text-[var(--text-secondary)] mt-0.5 line-clamp-1">
                      {meta.essayLineHint}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 1. Tema & Eixo Temático */}
          <div className="space-y-3">
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Tema da redação *
              </label>
              <input
                type="text"
                required
                list="standard-essay-themes-list"
                value={theme}
                onChange={(e) => setTheme(e.target.value)}
                placeholder={
                  board === 'FUVEST'
                    ? 'Ex.: O ser humano é mortal, mas suas criações, nem sempre.'
                    : 'Ex.: Desafios para a inclusão digital de idosos no Brasil'
                }
                className="w-full rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] px-3.5 py-2.5 text-sm"
              />
              {usedThemes.length > 0 && (
                <datalist id="standard-essay-themes-list">
                  {usedThemes.map((t) => (
                    <option key={t} value={t} />
                  ))}
                </datalist>
              )}

              {board === 'FUVEST' && (
                <div className="mt-2 p-3 rounded-2xl bg-[var(--surface-2)] border border-[var(--border-hairline)] space-y-2">
                  <div className="text-[11px] font-semibold text-[var(--text-secondary)]">
                    Banco de temas oficiais FUVEST (treino — somente enunciado, sem coletânea):
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                    {FUVEST_PRACTICE_THEMES.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          setTheme(item.theme);
                          setFuvestRubric((prev) => ({
                            ...prev,
                            board: 'FUVEST',
                            rubric_version: 'guia_2027',
                            proposta: item.proposta,
                            genero: item.genero,
                          }));
                        }}
                        className={`p-2 rounded-xl border text-left transition-colors ${
                          theme === item.theme
                            ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--accent)]'
                            : 'bg-[var(--surface-1)] border-[var(--border-hairline)] hover:border-[var(--text-tertiary)]'
                        }`}
                      >
                        <div className="text-[11px] font-bold">{item.label}</div>
                        <div className="text-[10px] text-[var(--text-secondary)] line-clamp-2 mt-0.5">
                          {item.theme}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {axes.length > 0 && (
              <div className="p-3.5 rounded-2xl bg-[var(--surface-2)] border border-[var(--border-hairline)] space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[var(--text-secondary)]">Eixo Temático</span>
                  <button
                    type="button"
                    onClick={handleDetectAxisInModal}
                    className="px-2.5 py-1 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] text-[11px] font-semibold flex items-center gap-1 whitespace-nowrap"
                  >
                    <Sparkles className="w-3 h-3" /> Auto-classificar
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <LiquidSelect
                    ariaLabel="Selecionar eixo temático"
                    value={axisId ?? ''}
                    onChange={(v) => {
                      setAxisId(v ? Number(v) : null);
                      setAxisTopicId(null);
                    }}
                    options={[
                      { value: '', label: 'Sem eixo definido' },
                      ...axes.map((ax) => ({ value: ax.id, label: ax.name, dotColor: ax.color })),
                    ]}
                    className="w-full text-xs"
                  />
                  {axisId && (axes.find((a) => a.id === axisId)?.topics?.length ?? 0) > 0 && (
                    <LiquidSelect
                      ariaLabel="Selecionar recorte temático"
                      value={axisTopicId ?? ''}
                      onChange={(v) => setAxisTopicId(v ? Number(v) : null)}
                      options={[
                        { value: '', label: 'Recorte livre' },
                        ...(axes.find((a) => a.id === axisId)?.topics ?? []).map((t) => ({
                          value: t.id,
                          label: t.title,
                        })),
                      ]}
                      className="w-full text-xs"
                    />
                  )}
                </div>
              </div>
            )}
          </div>

          {/* 2. Datas */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">Data realizada *</label>
              <LiquidDatePicker
                required
                ariaLabel="Data realizada"
                value={doneDate}
                onChange={(iso) => setDoneDate(iso)}
                className="w-full"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">Data corrigida</label>
              <LiquidDatePicker
                ariaLabel="Data corrigida"
                min={doneDate}
                value={gradedDate}
                onChange={(iso) => setGradedDate(iso)}
                className="w-full"
              />
            </div>
          </div>

          {/* 3. Quem corrigiu */}
          <div className="space-y-2">
            <label className="block text-xs font-medium text-[var(--text-secondary)]">Quem corrigiu</label>
            <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Selecionar corretor">
              {graders.map((g) => {
                const checked = graderId === g.id;
                return (
                  <button
                    key={g.id}
                    type="button"
                    role="radio"
                    aria-checked={checked}
                    onClick={() => setGraderId(g.id)}
                    className={`cursor-pointer px-3.5 py-2 rounded-full border text-xs font-medium flex items-center gap-2 transition-colors ${
                      checked
                        ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--accent)]'
                        : 'bg-[var(--surface-2)] border-[var(--border-hairline)] text-[var(--text-primary)]'
                    }`}
                  >
                    <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: g.color }} />
                    <span>{g.name}</span>
                  </button>
                );
              })}

              <button
                type="button"
                onClick={() => setNewGraderOpen((v) => !v)}
                className="px-3.5 py-2 rounded-full border border-dashed border-[var(--accent)] text-[var(--accent)] text-xs font-semibold hover:bg-[var(--accent-soft)] flex items-center gap-1.5"
              >
                <UserPlus className="w-3.5 h-3.5" /> + Novo corretor
              </button>
            </div>

            {newGraderOpen && (
              <div className="p-3.5 rounded-2xl bg-[var(--surface-2)] border border-[var(--border-hairline)] space-y-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    placeholder="Nome do corretor..."
                    value={newGraderName}
                    onChange={(e) => setNewGraderName(e.target.value)}
                    className="flex-1 min-w-[160px] rounded-xl bg-[var(--surface-1)] border border-[var(--border-hairline)] px-3 py-1.5 text-xs"
                  />
                  <LiquidSelect
                    ariaLabel="Tipo do corretor"
                    value={newGraderType}
                    onChange={(v) => setNewGraderType(v as EssayGrader['type'])}
                    options={[
                      { value: 'professor', label: 'Professor(a)' },
                      { value: 'plataforma', label: 'Plataforma' },
                      { value: 'cursinho', label: 'Cursinho' },
                      { value: 'colega', label: 'Colega' },
                      { value: 'autocorrecao', label: 'Autocorreção' },
                      { value: 'ia', label: 'IA' },
                      { value: 'outro', label: 'Outro' },
                    ]}
                    className="w-36 text-xs"
                  />
                  <button
                    type="button"
                    disabled={creatingGrader}
                    onClick={handleQuickCreateGrader}
                    className="px-3.5 py-1.5 rounded-xl bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold"
                  >
                    {creatingGrader ? 'Criando...' : 'Salvar corretor'}
                  </button>
                </div>
                <ColorPicker
                  compact
                  value={newGraderColor}
                  onChange={setNewGraderColor}
                  presets={SUBJECT_COLOR_PALETTE.slice(0, 6)}
                />
              </div>
            )}
          </div>

          {/* 4. Correção específica por banca */}
          {board === 'UNIRV' ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <span className="text-xs font-medium text-[var(--text-secondary)]">
                  Folha de Correção UniRV — ANEXO III (0 a 8,0 pts)
                </span>
                <div className="flex items-center gap-1 text-[11px]">
                  {(['graded', 'waiting', 'draft'] as const).map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => {
                        setEssayStatus(st);
                        setIsZeroed(false);
                      }}
                      className={`px-2.5 py-1 rounded-full border ${
                        essayStatus === st && !isZeroed
                          ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--accent)] font-semibold'
                          : 'border-[var(--border-hairline)] text-[var(--text-secondary)]'
                      }`}
                    >
                      {st === 'graded' ? 'Corrigida' : st === 'waiting' ? 'Aguardando' : 'Rascunho'}
                    </button>
                  ))}
                </div>
              </div>
              <UniRvRubricForm
                rubric={unirvRubric}
                onChange={setUnirvRubric}
                lineCount={lineCount}
                onLineCountChange={setLineCount}
                essayTitle={essayTitle}
                onEssayTitleChange={setEssayTitle}
                status={isZeroed ? 'zero' : essayStatus}
              />
            </div>
          ) : board === 'UFG' ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <span className="text-xs font-medium text-[var(--text-secondary)]">
                  Critérios UFG Vestibular 2027 (0 a 24,0 pts)
                </span>
                <div className="flex items-center gap-1 text-[11px]">
                  {(['graded', 'waiting', 'draft'] as const).map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => {
                        setEssayStatus(st);
                        setIsZeroed(false);
                      }}
                      className={`px-2.5 py-1 rounded-full border ${
                        essayStatus === st && !isZeroed
                          ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--accent)] font-semibold'
                          : 'border-[var(--border-hairline)] text-[var(--text-secondary)]'
                      }`}
                    >
                      {st === 'graded' ? 'Corrigida' : st === 'waiting' ? 'Aguardando' : 'Rascunho'}
                    </button>
                  ))}
                </div>
              </div>
              <UfgRubricForm
                rubric={ufgRubric}
                onChange={setUfgRubric}
                lineCount={lineCount}
                onLineCountChange={setLineCount}
                essayTitle={essayTitle}
                onEssayTitleChange={setEssayTitle}
                status={isZeroed ? 'zero' : essayStatus}
              />
            </div>
          ) : board === 'FUVEST' ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <span className="text-xs font-medium text-[var(--text-secondary)]">
                  Critérios FUVEST (4 quesitos · pesos 3-2-3-2 · /50 estimativa)
                </span>
                <div className="flex items-center gap-1 text-[11px]">
                  {(['graded', 'waiting', 'draft'] as const).map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => {
                        setEssayStatus(st);
                        setIsZeroed(false);
                      }}
                      className={`px-2.5 py-1 rounded-full border ${
                        essayStatus === st && !isZeroed
                          ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--accent)] font-semibold'
                          : 'border-[var(--border-hairline)] text-[var(--text-secondary)]'
                      }`}
                    >
                      {st === 'graded' ? 'Corrigida' : st === 'waiting' ? 'Aguardando' : 'Rascunho'}
                    </button>
                  ))}
                </div>
              </div>
              <FuvestRubricForm
                rubric={fuvestRubric}
                onChange={setFuvestRubric}
                lineCount={lineCount}
                onLineCountChange={setLineCount}
                essayTitle={essayTitle}
                onEssayTitleChange={setEssayTitle}
                status={isZeroed ? 'zero' : essayStatus}
              />
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <span className="text-xs font-medium text-[var(--text-secondary)]">
                  Notas por competência ENEM (C1 a C5)
                </span>
                <div className="flex items-center gap-2 flex-wrap">
                  <div className="flex items-center gap-1 text-[11px]">
                    {(['graded', 'waiting', 'draft'] as const).map((st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => {
                          setEssayStatus(st);
                          setIsZeroed(false);
                        }}
                        className={`px-2.5 py-1 rounded-full border ${
                          essayStatus === st && !isZeroed
                            ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--accent)] font-semibold'
                            : 'border-[var(--border-hairline)] text-[var(--text-secondary)]'
                        }`}
                      >
                        {st === 'graded' ? 'Corrigida' : st === 'waiting' ? 'Aguardando' : 'Rascunho'}
                      </button>
                    ))}
                  </div>
                  <label className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)] cursor-pointer">
                    <input type="checkbox" checked={isZeroed} onChange={(e) => setIsZeroed(e.target.checked)} />
                    Redação zerada
                  </label>
                </div>
              </div>

              {isZeroed ? (
                <div>
                  <label className="block text-xs text-[var(--text-secondary)] mb-1">Motivo da nota zero</label>
                  <LiquidSelect
                    ariaLabel="Motivo da nota zero"
                    value={zeroReason}
                    onChange={setZeroReason}
                    options={[
                      { value: 'fuga ao tema', label: 'Fuga total ao tema' },
                      { value: 'texto insuficiente', label: 'Texto insuficiente (até 7 linhas)' },
                      { value: 'outro', label: 'Outro motivo' },
                    ]}
                    className="w-full"
                  />
                </div>
              ) : (
                <div className="space-y-2.5">
                  {COMPETENCIES.map((c) => {
                    const commentKey = `${c.key}_comment` as keyof typeof compComments;
                    return (
                      <div key={c.key} className="p-3 rounded-xl bg-[var(--surface-2)] space-y-2">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <div className="min-w-0">
                            <span className="text-xs font-bold text-[var(--accent)] mr-1.5">{c.code}</span>
                            <span className="text-xs text-[var(--text-primary)]">{c.short}</span>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            {COMPETENCY_STEPS.map((val) => {
                              const active = scores[c.key] === val;
                              return (
                                <button
                                  key={val}
                                  type="button"
                                  aria-label={`${c.code} nota ${val}`}
                                  onClick={() =>
                                    setScores((prev) => ({ ...prev, [c.key]: prev[c.key] === val ? null : val }))
                                  }
                                  className={`w-10 py-1.5 rounded-lg text-xs font-mono-tabular font-semibold transition-colors ${
                                    active
                                      ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                                      : 'bg-[var(--surface-1)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                                  }`}
                                >
                                  {val}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                        <input
                          type="text"
                          aria-label={`Comentário do corretor para ${c.code}`}
                          placeholder={`Comentário do corretor para ${c.code} (opcional)...`}
                          value={compComments[commentKey]}
                          onChange={(e) => setCompComments((prev) => ({ ...prev, [commentKey]: e.target.value }))}
                          className="w-full rounded-lg bg-[var(--surface-1)] border border-[var(--border-hairline)] px-3 py-1.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)]"
                        />
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Nota Total ao Vivo */}
              <div className="rounded-2xl bg-[var(--surface-2)] border border-[var(--border-hairline)] p-4 flex items-center justify-between gap-4">
                <div>
                  <div className="text-xs text-[var(--text-secondary)]">Nota total ao vivo</div>
                  <div className="text-xs text-[var(--text-tertiary)] mt-0.5">{liveScore.label}</div>
                </div>
                <div className={`text-4xl font-mono-tabular font-bold ${bandClass(liveScore.total, 'ENEM')}`}>
                  {liveScore.total}
                </div>
              </div>
            </div>
          )}

          {/* 6. Anexar redação (JPG, JPEG, PNG ou PDF) */}
          <div className="space-y-2">
            <label className="block text-xs font-medium text-[var(--text-secondary)]">
              Anexar redação (JPG, JPEG, PNG ou PDF)
            </label>
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept=".jpg,.jpeg,.png,.pdf,image/jpeg,image/png,application/pdf"
              onChange={(e) => {
                handleFilePick(e.target.files);
                e.target.value = '';
              }}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              onDragOver={(e) => {
                e.preventDefault();
                setIsDraggingFiles(true);
              }}
              onDragLeave={() => setIsDraggingFiles(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDraggingFiles(false);
                handleFilePick(e.dataTransfer.files);
              }}
              className={`w-full rounded-2xl border-2 border-dashed p-5 text-center cursor-pointer transition-colors ${
                isDraggingFiles
                  ? 'border-[var(--accent)] bg-[var(--accent-soft)]/50'
                  : 'border-[var(--border-hairline)] hover:border-[var(--accent)] bg-[var(--surface-2)]/30'
              }`}
            >
              <Upload className="w-6 h-6 mx-auto text-[var(--text-tertiary)] mb-1.5" />
              <span className="block text-xs text-[var(--text-secondary)]">
                Clique para selecionar ou arraste os arquivos aqui (até 25 MB cada)
              </span>
            </button>

            {existingFiles.length > 0 && editingEssay && (
              <div className="space-y-1.5">
                <div className="text-[11px] text-[var(--text-secondary)]">Arquivos já anexados:</div>
                {existingFiles.map((ef) => (
                  <div
                    key={ef.id}
                    className="flex items-center justify-between px-3 py-2 rounded-xl bg-[var(--surface-2)] text-xs"
                  >
                    <ApiFileAnchor
                      apiPath={`/api/files/essay/${ef.id}`}
                      className="truncate hover:underline flex items-center gap-2"
                    >
                      <FileText className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
                      <span className="truncate">{ef.original_name}</span>
                    </ApiFileAnchor>
                    <button
                      type="button"
                      aria-label={`Remover ${ef.original_name}`}
                      onClick={async () => {
                        await api.del(`/essays/${editingEssay.id}/files/${ef.id}`);
                        setExistingFiles((prev) => prev.filter((x) => x.id !== ef.id));
                        onFilesChanged?.();
                        bumpData();
                        pushToast({ message: 'Anexo removido.', tone: 'info' });
                      }}
                      className="p-1 text-[var(--semantic-error)] shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {pendingPreviews.length > 0 && (
              <div className="space-y-1.5">
                {pendingPreviews.map(({ file: f, isImage, url }, idx) => (
                  <div
                    key={`${f.name}-${f.size}-${idx}`}
                    className="flex items-center justify-between gap-2.5 px-3 py-2 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] text-xs"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      {isImage && url ? (
                        <img
                          src={url}
                          alt={f.name}
                          className="w-10 h-10 rounded-lg object-cover shrink-0 border border-[var(--border-hairline)]"
                        />
                      ) : (
                        <div className="w-10 h-10 rounded-lg bg-[var(--surface-1)] border border-[var(--border-hairline)] flex items-center justify-center shrink-0">
                          <FileText className="w-4 h-4 text-[var(--accent)]" />
                        </div>
                      )}
                      <div className="min-w-0">
                        <div className="truncate font-medium">
                          {idx + 1}. {f.name}
                        </div>
                        <div className="text-[10px] text-[var(--text-tertiary)] font-mono-tabular">
                          {(f.size / 1024).toFixed(0)} KB
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button type="button" onClick={() => movePendingFile(idx, -1)} className="p-1 rounded-lg hover:bg-[var(--surface-1)]">
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button type="button" onClick={() => movePendingFile(idx, 1)} className="p-1 rounded-lg hover:bg-[var(--surface-1)]">
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setPendingFiles((prev) => prev.filter((_, i) => i !== idx))}
                        className="p-1 rounded-lg hover:bg-[var(--surface-1)] text-[var(--semantic-error)]"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* 7. Repertórios Socioculturais Vinculados */}
          <div className="p-3.5 rounded-2xl bg-[var(--surface-2)] border border-[var(--border-hairline)] space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[var(--text-secondary)] flex items-center gap-1.5">
                <Link2 className="w-3.5 h-3.5 text-[var(--accent)]" />
                Repertórios Socioculturais ({linkedRepertoires.length})
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={suggestLoading}
                  onClick={handleSuggestRepertoires}
                  className="px-2.5 py-1 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] text-[11px] font-semibold flex items-center gap-1 whitespace-nowrap"
                >
                  <Sparkles className="w-3 h-3" /> {suggestLoading ? 'Buscando...' : 'Sugerir repertórios'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    navigate('/repertorios');
                  }}
                  className="text-[11px] text-[var(--text-secondary)] hover:underline whitespace-nowrap"
                >
                  Abrir banco
                </button>
              </div>
            </div>

            {repSuggestions.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-[11px] text-[var(--text-tertiary)]">Sugestões compatíveis com o tema/eixo:</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {repSuggestions.map((rep) => {
                    const already = linkedRepertoires.some((x) => x.repertoire_id === rep.id);
                    return (
                      <div
                        key={rep.id}
                        className="p-2.5 rounded-xl bg-[var(--surface-1)] border border-[var(--border-hairline)] flex items-center justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="font-semibold truncate">{rep.title}</div>
                          <div className="text-[10px] text-[var(--text-tertiary)] truncate">{rep.author_source}</div>
                        </div>
                        <button
                          type="button"
                          disabled={already}
                          onClick={() =>
                            setLinkedRepertoires((prev) => [
                              ...prev,
                              {
                                repertoire_id: rep.id,
                                role: addRepRole,
                                title: rep.title,
                                author_source: rep.author_source,
                              },
                            ])
                          }
                          className="px-2 py-1 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-[10px] font-semibold disabled:opacity-40 shrink-0"
                        >
                          {already ? 'Vinculado' : '+ Vincular'}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {repertoires.length > 0 ? (
              <div className="flex flex-wrap items-center gap-2">
                <LiquidSelect
                  ariaLabel="Escolher repertório"
                  value={addRepId}
                  onChange={(v) => setAddRepId(v ? Number(v) : '')}
                  options={[
                    { value: '', label: 'Selecionar repertório cadastrado...' },
                    ...repertoires
                      .filter((r) => !linkedRepertoires.some((x) => x.repertoire_id === r.id))
                      .map((r) => ({ value: r.id, label: `${r.title} (${r.author_source || 'Sem fonte'})` })),
                  ]}
                  className="flex-1 min-w-[180px] text-xs"
                />
                <LiquidSelect
                  ariaLabel="Função na redação"
                  value={addRepRole}
                  onChange={(v) => setAddRepRole(v as 'intro' | 'd1' | 'd2' | 'conclusao')}
                  options={[
                    { value: 'intro', label: 'Introdução' },
                    { value: 'd1', label: 'D1' },
                    { value: 'd2', label: 'D2' },
                    { value: 'conclusao', label: 'Conclusão' },
                  ]}
                  className="w-32 text-xs"
                />
                <button
                  type="button"
                  disabled={!addRepId}
                  onClick={() => {
                    const found = repertoires.find((r) => r.id === Number(addRepId));
                    if (!found) return;
                    setLinkedRepertoires((prev) => [
                      ...prev,
                      {
                        repertoire_id: found.id,
                        role: addRepRole,
                        title: found.title,
                        author_source: found.author_source,
                      },
                    ]);
                    setAddRepId('');
                  }}
                  className="px-3 py-1.5 rounded-full bg-[var(--surface-1)] border border-[var(--border-hairline)] text-xs font-semibold disabled:opacity-40"
                >
                  + Adicionar
                </button>
              </div>
            ) : (
              <p className="text-[11px] text-[var(--text-tertiary)]">
                Nenhum repertório cadastrado ainda. Use “Abrir banco” para criar seu acervo e vincular aqui.
              </p>
            )}

            {linkedRepertoires.length > 0 && (
              <div className="space-y-1.5">
                {linkedRepertoires.map((lr) => (
                  <div
                    key={lr.repertoire_id}
                    className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[var(--surface-1)] text-xs"
                  >
                    <div className="min-w-0 truncate">
                      <span className="font-bold text-[var(--accent)] mr-1.5 uppercase">{lr.role}</span>
                      <span className="font-medium">{lr.title || `Repertório #${lr.repertoire_id}`}</span>
                      {lr.author_source && <span className="text-[var(--text-tertiary)]"> · {lr.author_source}</span>}
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setLinkedRepertoires((prev) => prev.filter((x) => x.repertoire_id !== lr.repertoire_id))
                      }
                      className="p-1 text-[var(--semantic-error)] shrink-0"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* 8. Comentário geral & Tags de atenção */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Comentário do corretor
              </label>
              <textarea
                rows={3}
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                className="w-full rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] p-3 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">Tags de atenção</label>
              <div className="flex flex-wrap gap-1.5">
                {ESSAY_ISSUE_TAGS.map((tg) => (
                  <button
                    key={tg}
                    type="button"
                    onClick={() =>
                      setTags((prev) => (prev.includes(tg) ? prev.filter((x) => x !== tg) : [...prev, tg]))
                    }
                    className={`px-2.5 py-1 rounded-full text-[11px] border ${
                      tags.includes(tg)
                        ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--accent)]'
                        : 'border-[var(--border-hairline)] text-[var(--text-secondary)]'
                    }`}
                  >
                    {tg}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>

        <div className="px-6 py-4 border-t border-[var(--border-hairline)] flex flex-wrap items-center justify-end gap-2 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-full text-xs border border-[var(--border-hairline)]"
          >
            Cancelar
          </button>
          {allowSaveAndAnother && (
            <button
              type="button"
              disabled={savingEssay}
              onClick={(e) => handleSave(e, true)}
              className="px-4 py-2 rounded-full text-xs border border-[var(--border-hairline)] hover:bg-[var(--surface-2)]"
            >
              Salvar e adicionar outra
            </button>
          )}
          <button
            type="submit"
            disabled={savingEssay}
            className="px-5 py-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold"
          >
            {savingEssay
              ? 'Salvando...'
              : editingEssay
                ? 'Salvar alterações'
                : examContext
                  ? 'Salvar e conectar'
                  : 'Salvar redação'}
          </button>
        </div>
      </form>
    </SpringModal>
  );
}
