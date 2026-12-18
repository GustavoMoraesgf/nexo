import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  ChevronRight,
  Clock,
  FileText,
  Filter,
  HelpCircle,
  Play,
  RotateCcw,
  Sparkles,
  X,
  XCircle,
} from 'lucide-react';
import { api, ApiError } from '../lib/api';
import { useApiBinaryUrl } from '../lib/localFiles';
import { getQuestionDifficultyMeta, getQuestionPedagogicalLabel } from '../shared/rules';
import type {
  ExamQuestion,
  QuestionDifficulty,
  QuestionLanguage,
  QuestionTrainAnswerResult,
} from '../shared/types';
import { useAppStore } from '../stores/useAppStore';
import { SpringModal } from './MotionPrimitives';
import { LiquidSelect } from './LiquidSelect';
import { QuestionContentView } from './QuestionContentView';

interface QuestionTrainModalProps {
  open: boolean;
  onClose: () => void;
  questions: ExamQuestion[];
  initialQuestionId?: number | null;
  title?: string;
  onAnswered?: (res: QuestionTrainAnswerResult) => void;
}

type ChoiceLetter = 'A' | 'B' | 'C' | 'D' | 'E';
const LETTERS: ChoiceLetter[] = ['A', 'B', 'C', 'D', 'E'];

function formatTimer(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

const SOURCE_LABELS: Record<string, string> = {
  estimada: 'Estimada',
  ia: 'IA',
  historico: 'Histórico',
  manual: 'Manual',
};

function TrainFilePreview({
  apiPath,
  pageNumber,
  title,
  mime,
}: {
  apiPath: string;
  pageNumber?: number | null;
  title: string;
  mime?: string | null;
}) {
  const url = useApiBinaryUrl(apiPath);
  if (!url) {
    return (
      <div className="w-full h-[65vh] rounded-xl bg-[var(--surface-2)] flex items-center justify-center text-xs text-[var(--text-tertiary)]">
        Carregando arquivo...
      </div>
    );
  }
  if (mime && mime.startsWith('image/')) {
    return (
      <div className="w-full max-h-[70vh] overflow-auto rounded-xl bg-black/40 p-2 flex items-center justify-center">
        <img src={url} alt={title} className="max-w-full max-h-[65vh] rounded-lg object-contain" />
      </div>
    );
  }
  const src = pageNumber && pageNumber > 0 ? `${url}#page=${pageNumber}` : url;
  return (
    <iframe
      title={title}
      src={src}
      className="w-full h-[65vh] rounded-xl border border-[var(--border-hairline)] bg-white"
    />
  );
}

export function QuestionTrainModal({
  open,
  onClose,
  questions,
  initialQuestionId = null,
  title = 'Modo Treino · Banco de Questões',
  onAnswered,
}: QuestionTrainModalProps) {
  const { pushToast, bumpData, playSound, navigate } = useAppStore();

  // Optional setup filters when starting a multi-question batch
  const [filterArea, setFilterArea] = useState<string>('');
  const [filterDifficulty, setFilterDifficulty] = useState<'' | QuestionDifficulty>('');
  const [filterLanguage, setFilterLanguage] = useState<'' | QuestionLanguage>('');
  const [onlyPendingOrWrong, setOnlyPendingOrWrong] = useState<boolean>(false);
  const [previewTarget, setPreviewTarget] = useState<{
    apiPath: string;
    page?: number | null;
    title: string;
    mime?: string | null;
  } | null>(null);

  const filteredQueue = useMemo(() => {
    if (initialQuestionId) {
      const exact = questions.find((q) => q.id === initialQuestionId);
      if (exact) return [exact];
    }
    return questions.filter((q) => {
      if (q.is_annulled) return false;
      if (filterArea && q.area !== filterArea) return false;
      if (filterDifficulty && q.difficulty !== filterDifficulty) return false;
      if (filterLanguage && q.language && q.language !== filterLanguage) return false;
      if (onlyPendingOrWrong) {
        const isPending = q.my_answer === null;
        const isWrong = q.is_correct === 0;
        const isGuess = q.is_guess === 1;
        if (!isPending && !isWrong && !isGuess) return false;
      }
      return true;
    });
  }, [questions, initialQuestionId, filterArea, filterDifficulty, filterLanguage, onlyPendingOrWrong]);

  const availableAreas = useMemo(
    () => Array.from(new Set(questions.map((q) => q.area).filter((a): a is string => Boolean(a)))),
    [questions]
  );
  const availableLanguages = useMemo(
    () => Array.from(new Set(questions.map((q) => q.language).filter((l): l is QuestionLanguage => Boolean(l)))),
    [questions]
  );

  const [currentIndex, setCurrentIndex] = useState<number>(0);
  const [showSupport, setShowSupport] = useState<boolean>(false);
  const [selectedChoice, setSelectedChoice] = useState<ChoiceLetter | null>(null);
  const [isGuess, setIsGuess] = useState<boolean>(false);
  const [perceivedDiff, setPerceivedDiff] = useState<number | null>(null);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [lastResult, setLastResult] = useState<QuestionTrainAnswerResult | null>(null);
  const [sessionFinished, setSessionFinished] = useState<boolean>(false);
  const [sessionResults, setSessionResults] = useState<QuestionTrainAnswerResult[]>([]);

  // Elapsed seconds for the active question (display updated cleanly per second while answering)
  const [elapsedSec, setElapsedSec] = useState<number>(0);

  // Reset modal state on open
  useEffect(() => {
    if (!open) return;
    setCurrentIndex(0);
    setSelectedChoice(null);
    setIsGuess(false);
    setPerceivedDiff(null);
    setLastResult(null);
    setSessionFinished(false);
    setSessionResults([]);
    setShowSupport(false);
    setElapsedSec(0);
    if (initialQuestionId) {
      setFilterArea('');
      setFilterDifficulty('');
      setFilterLanguage('');
      setOnlyPendingOrWrong(false);
    }
    setPreviewTarget(null);
  }, [open, initialQuestionId]);

  const activeQuestion = filteredQueue[currentIndex] ?? null;

  // Lightweight 1Hz stopwatch only while active question is unanswered and modal is open
  useEffect(() => {
    if (!open || !activeQuestion || lastResult || sessionFinished) return;
    const id = window.setInterval(() => {
      setElapsedSec((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [open, activeQuestion, lastResult, sessionFinished]);

  const handleConfirmAnswer = async () => {
    if (!activeQuestion || !selectedChoice || submitting) return;
    setSubmitting(true);
    try {
      const res = await api.post<QuestionTrainAnswerResult>(`/questions/${activeQuestion.id}/answer`, {
        my_answer: selectedChoice,
        time_sec: Math.max(1, elapsedSec),
        is_guess: isGuess,
        perceived_difficulty: perceivedDiff,
        add_to_errors_on_wrong: true,
        record_practice: true,
      });
      setLastResult(res);
      setSessionResults((prev) => [...prev, res]);
      onAnswered?.(res);
      bumpData();
      if (res.is_correct === true) {
        playSound('save_item');
      }
    } catch (err) {
      pushToast({
        message: err instanceof ApiError ? err.message : 'Não foi possível registrar resposta.',
        tone: 'error',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleNextQuestion = () => {
    if (currentIndex + 1 >= filteredQueue.length) {
      setSessionFinished(true);
      return;
    }
    setCurrentIndex((i) => i + 1);
    setSelectedChoice(null);
    setIsGuess(false);
    setPerceivedDiff(null);
    setLastResult(null);
    setShowSupport(false);
    setElapsedSec(0);
  };

  const handleRestartSession = () => {
    setCurrentIndex(0);
    setSelectedChoice(null);
    setIsGuess(false);
    setPerceivedDiff(null);
    setLastResult(null);
    setSessionFinished(false);
    setSessionResults([]);
    setShowSupport(false);
    setElapsedSec(0);
  };

  const diffMeta = activeQuestion ? getQuestionDifficultyMeta(activeQuestion.difficulty) : null;
  const reasonsTooltip =
    activeQuestion && activeQuestion.difficulty_reasons && activeQuestion.difficulty_reasons.length > 0
      ? `${diffMeta?.rangeHint ?? ''}\n${activeQuestion.difficulty_reasons.join(' • ')}`
      : diffMeta?.rangeHint ?? '';

  const sessionStats = useMemo(() => {
    const total = sessionResults.length;
    const correct = sessionResults.filter((r) => r.is_correct === true).length;
    const wrong = sessionResults.filter((r) => r.is_correct === false).length;
    const errorsCreated = sessionResults.filter((r) => r.created_error_id !== null).length;
    const fragileCreated = sessionResults.filter((r) => r.created_fragile_hit_id !== null).length;
    return { total, correct, wrong, errorsCreated, fragileCreated };
  }, [sessionResults]);

  const resultPedagogical = lastResult
    ? getQuestionPedagogicalLabel({
        difficulty: lastResult.question.difficulty,
        isCorrect: lastResult.is_correct === null ? null : lastResult.is_correct ? 1 : 0,
        isGuess: lastResult.question.is_guess,
      })
    : null;

  return (
    <SpringModal
      open={open}
      onClose={onClose}
      ariaLabel={title}
      zIndexClass="z-[90]"
      panelClassName="w-full max-w-2xl rounded-[24px] liquid-modal p-5 sm:p-6 max-h-[90vh] overflow-y-auto"
    >
      <div className="space-y-4">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 pb-3 border-b border-[var(--border-hairline)]">
          <div className="min-w-0">
            <h3 className="text-base font-display font-bold flex items-center gap-2 truncate">
              <Play className="w-4 h-4 text-[var(--accent)] shrink-0" />
              <span className="truncate">{title}</span>
            </h3>
            {!sessionFinished && filteredQueue.length > 0 && (
              <p className="text-xs text-[var(--text-secondary)] font-mono-tabular mt-0.5">
                Questão {currentIndex + 1} de {filteredQueue.length}
                {activeQuestion?.exam_name ? ` · ${activeQuestion.exam_name}` : ''}
                {activeQuestion?.practice_file_title ? ` · ${activeQuestion.practice_file_title}` : ''}
              </p>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {!sessionFinished && activeQuestion && (
              <span
                className="px-2.5 py-1 rounded-lg bg-[var(--surface-2)] border border-[var(--border-hairline)] text-xs font-mono-tabular font-semibold flex items-center gap-1.5"
                title="Tempo gasto nesta questão"
              >
                <Clock className="w-3.5 h-3.5 text-[var(--accent)]" />
                {formatTimer(elapsedSec)}
              </span>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar modo treino"
              className="p-1.5 rounded-full hover:bg-[var(--surface-2)] text-[var(--text-tertiary)]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Multi-question filter toolbar (only before answering if not locked to single question) */}
        {!initialQuestionId && !sessionFinished && sessionResults.length === 0 && !lastResult && (
          <div className="rounded-2xl bg-[var(--surface-2)]/60 border border-[var(--border-hairline)] p-3 flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-medium text-[var(--text-tertiary)] flex items-center gap-1 mr-1">
              <Filter className="w-3.5 h-3.5" /> Fila:
            </span>
            {availableAreas.length > 1 && (
              <LiquidSelect
                compact
                ariaLabel="Filtrar área do treino"
                value={filterArea}
                onChange={(v) => {
                  setFilterArea(v);
                  setCurrentIndex(0);
                }}
                options={[
                  { value: '', label: 'Todas áreas' },
                  ...availableAreas.map((a) => ({ value: a, label: a })),
                ]}
              />
            )}
            <LiquidSelect
              compact
              ariaLabel="Filtrar dificuldade do treino"
              value={filterDifficulty}
              onChange={(v) => {
                setFilterDifficulty(v as '' | QuestionDifficulty);
                setCurrentIndex(0);
              }}
              options={[
                { value: '', label: 'Todas dificuldades' },
                { value: 'facil', label: 'Somente Fácil' },
                { value: 'media', label: 'Somente Média' },
                { value: 'dificil', label: 'Somente Difícil' },
              ]}
            />
            {availableLanguages.length > 0 && (
              <LiquidSelect
                compact
                ariaLabel="Filtrar idioma"
                value={filterLanguage}
                onChange={(v) => {
                  setFilterLanguage(v as '' | QuestionLanguage);
                  setCurrentIndex(0);
                }}
                options={[
                  { value: '', label: 'Todos idiomas' },
                  { value: 'ingles', label: 'Inglês' },
                  { value: 'espanhol', label: 'Espanhol' },
                ]}
              />
            )}
            <label className="inline-flex items-center gap-1.5 text-xs text-[var(--text-secondary)] cursor-pointer select-none ml-auto">
              <input
                type="checkbox"
                checked={onlyPendingOrWrong}
                onChange={(e) => {
                  setOnlyPendingOrWrong(e.target.checked);
                  setCurrentIndex(0);
                }}
                className="accent-[var(--accent)] w-3.5 h-3.5"
              />
              <span>Só pendentes / erradas / chute</span>
            </label>
          </div>
        )}

        {/* Empty state */}
        {!sessionFinished && !activeQuestion && (
          <div className="py-10 text-center space-y-3">
            <BookOpen className="w-8 h-8 text-[var(--text-tertiary)] mx-auto" />
            <p className="text-sm font-medium text-[var(--text-secondary)]">
              Nenhuma questão compatível com os filtros selecionados.
            </p>
            {(filterArea || filterDifficulty || filterLanguage || onlyPendingOrWrong) && (
              <button
                type="button"
                onClick={() => {
                  setFilterArea('');
                  setFilterDifficulty('');
                  setFilterLanguage('');
                  setOnlyPendingOrWrong(false);
                  setCurrentIndex(0);
                }}
                className="px-4 py-2 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] text-xs font-semibold"
              >
                Limpar filtros
              </button>
            )}
          </div>
        )}

        {/* Finished summary */}
        {sessionFinished && (
          <div className="rounded-2xl bg-[var(--surface-2)]/65 border border-[var(--border-hairline)] p-5 space-y-4">
            <div className="flex items-center gap-2.5">
              <Sparkles className="w-5 h-5 text-[var(--accent)]" />
              <div>
                <h4 className="text-base font-display font-bold">Treino concluído</h4>
                <p className="text-xs text-[var(--text-secondary)]">
                  Prática registrada na Ofensiva de Questões, Histórico de Prática e Dificuldade Adaptativa.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-center">
              <div className="rounded-xl bg-[var(--surface-1)] p-3">
                <div className="text-[11px] text-[var(--text-tertiary)]">Respondidas</div>
                <div className="text-xl font-display font-bold tabular-nums">{sessionStats.total}</div>
              </div>
              <div className="rounded-xl bg-[var(--surface-1)] p-3">
                <div className="text-[11px] text-emerald-500">Acertos</div>
                <div className="text-xl font-display font-bold tabular-nums text-emerald-500">
                  {sessionStats.correct}
                </div>
              </div>
              <div className="rounded-xl bg-[var(--surface-1)] p-3">
                <div className="text-[11px] text-red-400">Erros → Caderno</div>
                <div className="text-xl font-display font-bold tabular-nums text-red-400">
                  {sessionStats.errorsCreated}
                </div>
              </div>
              <div className="rounded-xl bg-[var(--surface-1)] p-3">
                <div className="text-[11px] text-amber-400">Acertos frágeis</div>
                <div className="text-xl font-display font-bold tabular-nums text-amber-400">
                  {sessionStats.fragileCreated}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
              {sessionStats.errorsCreated > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    navigate('/erros');
                  }}
                  className="px-4 py-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-1)] text-xs font-semibold hover:bg-[var(--surface-3)]"
                >
                  Abrir Caderno de Erros
                </button>
              )}
              <button
                type="button"
                onClick={handleRestartSession}
                className="px-4 py-2 rounded-xl border border-[var(--border-hairline)] text-xs font-semibold flex items-center gap-1.5"
              >
                <RotateCcw className="w-3.5 h-3.5" /> Treinar novamente
              </button>
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold"
              >
                Concluir
              </button>
            </div>
          </div>
        )}

        {/* Active question card */}
        {!sessionFinished && activeQuestion && diffMeta && (
          <div className="space-y-4">
            {/* Metadata & highlighted difficulty */}
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono-tabular font-bold text-sm text-[var(--text-primary)]">
                  {activeQuestion.question_number ? `Q.${activeQuestion.question_number}` : `Questão #${activeQuestion.id}`}
                </span>
                {activeQuestion.area && (
                  <span className="px-2 py-0.5 rounded-md bg-[var(--surface-2)] border border-[var(--border-hairline)] font-mono-tabular font-semibold">
                    {activeQuestion.area}
                  </span>
                )}
                {activeQuestion.topic_title && (
                  <span className="text-[var(--text-secondary)] font-medium truncate max-w-[260px]">
                    {activeQuestion.topic_title}
                  </span>
                )}
                {activeQuestion.language && (
                  <span className="text-[11px] font-medium text-[var(--text-secondary)]">
                    · {activeQuestion.language === 'ingles' ? 'Inglês' : 'Espanhol'}
                  </span>
                )}
              </div>

              <div
                title={reasonsTooltip}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-semibold tabular-nums ${diffMeta.badgeClass}`}
              >
                <span className={`w-2 h-2 rounded-full shrink-0 ${diffMeta.dotClass}`} />
                <span>{diffMeta.label}</span>
                <span className="opacity-75 font-mono-tabular text-[11px]">
                  {Math.round(activeQuestion.difficulty_score)}/100 ·{' '}
                  {SOURCE_LABELS[activeQuestion.difficulty_source] ?? 'Estimada'}
                </span>
              </div>
            </div>

            {/* Support text, visual crop / page link, tables & statement */}
            <div className="rounded-2xl bg-[var(--surface-2)]/40 border border-[var(--border-hairline)] p-4">
              <QuestionContentView
                question={activeQuestion}
                showSupportExpanded={showSupport}
                onToggleSupport={() => setShowSupport((s) => !s)}
                onOpenFile={(apiPath, page, fTitle, mime) =>
                  setPreviewTarget({
                    apiPath,
                    page,
                    title: fTitle || 'Visualizar arquivo',
                    mime,
                  })
                }
                statementClassName="text-sm leading-relaxed text-[var(--text-primary)]"
              />
            </div>

            {/* Alternatives */}
            <div className="space-y-2">
              {(activeQuestion.alternatives.length > 0
                ? activeQuestion.alternatives
                : LETTERS.map((l) => ({ letter: l, text: `Alternativa ${l}` }))
              ).map((alt) => {
                const letter = alt.letter as ChoiceLetter;
                const isSelected = selectedChoice === letter;
                const isOfficial = lastResult?.question.official_answer === letter;
                const isWrongSelected =
                  lastResult &&
                  isSelected &&
                  lastResult.question.official_answer &&
                  lastResult.question.official_answer !== letter;

                let btnClass =
                  'bg-[var(--surface-2)]/65 border-[var(--border-hairline)] hover:border-[var(--accent)]/60 text-[var(--text-primary)]';
                if (lastResult) {
                  if (isOfficial) {
                    btnClass = 'bg-emerald-500/15 border-emerald-500 text-emerald-300 font-semibold';
                  } else if (isWrongSelected) {
                    btnClass = 'bg-red-500/15 border-red-500 text-red-300';
                  }
                } else if (isSelected) {
                  btnClass = 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--text-primary)] font-medium';
                }

                return (
                  <button
                    key={letter}
                    type="button"
                    disabled={Boolean(lastResult) || submitting}
                    onClick={() => setSelectedChoice(letter)}
                    className={`w-full text-left px-3.5 py-2.5 rounded-xl border text-xs sm:text-sm flex items-start gap-3 transition-colors ${btnClass}`}
                  >
                    <span className="w-6 h-6 rounded-md bg-[var(--surface-1)] border border-[var(--border-hairline)] flex items-center justify-center font-mono-tabular font-bold text-xs shrink-0 mt-0.5">
                      {letter}
                    </span>
                    <span className="flex-1 leading-relaxed">{alt.text}</span>
                    {lastResult && isOfficial && (
                      <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-1" />
                    )}
                    {lastResult && isWrongSelected && (
                      <XCircle className="w-4 h-4 text-red-400 shrink-0 mt-1" />
                    )}
                  </button>
                );
              })}
            </div>

            {/* Answering controls (guess toggle + perceived difficulty) */}
            {!lastResult && (
              <div className="rounded-2xl bg-[var(--surface-2)]/50 border border-[var(--border-hairline)] p-3 flex flex-wrap items-center justify-between gap-3">
                <label className="inline-flex items-center gap-2 text-xs text-[var(--text-secondary)] cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={isGuess}
                    onChange={(e) => setIsGuess(e.target.checked)}
                    className="accent-[var(--accent)] w-4 h-4"
                  />
                  <HelpCircle className="w-3.5 h-3.5 text-amber-400" />
                  <span>Foi chute / dúvida</span>
                </label>

                <div className="flex items-center gap-1.5 text-xs">
                  <span className="text-[11px] text-[var(--text-tertiary)] mr-1">Você achou:</span>
                  {[
                    { value: 1, label: 'Fácil' },
                    { value: 2, label: 'Média' },
                    { value: 3, label: 'Difícil' },
                  ].map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setPerceivedDiff((prev) => (prev === opt.value ? null : opt.value))}
                      className={`px-2.5 py-1 rounded-lg border text-[11px] font-medium transition-colors ${
                        perceivedDiff === opt.value
                          ? 'bg-[var(--accent)] text-[var(--accent-fg)] border-transparent'
                          : 'bg-[var(--surface-1)] border-[var(--border-hairline)] text-[var(--text-secondary)]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Instant feedback panel after Confirm */}
            {lastResult && (
              <div
                className={`rounded-2xl border p-4 space-y-2 text-xs ${
                  lastResult.is_correct === true
                    ? 'bg-emerald-500/10 border-emerald-500/40'
                    : lastResult.is_correct === false
                      ? 'bg-red-500/10 border-red-500/40'
                      : 'bg-[var(--surface-2)] border-[var(--border-hairline)]'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 font-semibold text-sm">
                    {lastResult.is_correct === true ? (
                      <>
                        <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                        <span className="text-emerald-400">Resposta correta!</span>
                      </>
                    ) : lastResult.is_correct === false ? (
                      <>
                        <XCircle className="w-4 h-4 text-red-400" />
                        <span className="text-red-400">
                          Gabarito oficial: {lastResult.question.official_answer}
                        </span>
                      </>
                    ) : (
                      <>
                        <AlertCircle className="w-4 h-4 text-[var(--text-secondary)]" />
                        <span>Resposta registrada ({selectedChoice}) · Sem gabarito vinculado</span>
                      </>
                    )}
                  </div>

                  {resultPedagogical?.label && (
                    <span
                      title={resultPedagogical.hint}
                      className={`px-2 py-0.5 rounded-md font-semibold text-[11px] border ${
                        resultPedagogical.tone === 'error'
                          ? 'bg-red-500/15 text-red-400 border-red-500/35'
                          : resultPedagogical.tone === 'warning'
                            ? 'bg-amber-500/15 text-amber-400 border-amber-500/35'
                            : resultPedagogical.tone === 'success'
                              ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/35'
                              : 'bg-sky-500/15 text-sky-400 border-sky-500/35'
                      }`}
                    >
                      {resultPedagogical.label}
                    </span>
                  )}
                </div>

                {resultPedagogical?.hint && (
                  <p className="text-[var(--text-secondary)]">{resultPedagogical.hint}</p>
                )}

                <div className="flex flex-wrap items-center gap-3 text-[11px] text-[var(--text-secondary)] pt-1">
                  {lastResult.created_error_id && (
                    <span className="font-medium text-red-400">
                      • Adicionada ao Caderno de Erros (revisão em 1 dia)
                    </span>
                  )}
                  {lastResult.created_fragile_hit_id && (
                    <span className="font-medium text-amber-400">
                      • Registrada como Acerto Frágil no Mentor
                    </span>
                  )}
                  {lastResult.streak_updated && (
                    <span className="font-medium text-emerald-400">• +1 na Ofensiva de Questões</span>
                  )}
                </div>
              </div>
            )}

            {/* Footer actions */}
            <div className="flex items-center justify-between gap-2 pt-2">
              <span className="text-[11px] text-[var(--text-tertiary)] font-mono-tabular">
                {activeQuestion.attempts_count > 0
                  ? `Tentativas anteriores: ${activeQuestion.attempts_count} (${activeQuestion.wrong_count} erro(s))`
                  : 'Primeira tentativa nesta questão'}
              </span>

              <div className="flex items-center gap-2">
                {!lastResult ? (
                  <button
                    type="button"
                    disabled={!selectedChoice || submitting}
                    onClick={handleConfirmAnswer}
                    className="px-5 py-2 rounded-xl bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold disabled:opacity-50"
                  >
                    {submitting ? 'Confirmando...' : 'Confirmar'}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleNextQuestion}
                    className="px-5 py-2 rounded-xl bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold flex items-center gap-1.5"
                  >
                    {currentIndex + 1 >= filteredQueue.length ? 'Ver resumo' : 'Próxima'}
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Inline File Preview Modal */}
      <SpringModal
        open={Boolean(previewTarget)}
        onClose={() => setPreviewTarget(null)}
        ariaLabel={previewTarget?.title || 'Visualizar arquivo'}
        zIndexClass="z-[96]"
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
            <TrainFilePreview
              apiPath={previewTarget.apiPath}
              pageNumber={previewTarget.page}
              title={previewTarget.title}
              mime={previewTarget.mime}
            />
          </>
        )}
      </SpringModal>
    </SpringModal>
  );
}
