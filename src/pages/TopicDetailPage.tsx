import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  Clock,
  HelpCircle,
  Layers,
  Play,
  Plus,
  RotateCw,
  Save,
  Sparkles,
  Target,
  X,
} from 'lucide-react';
import { api, ApiError } from '../lib/api';
import { formatDateBR, formatHM, getExamBlockMeta, getQuestionDifficultyMeta } from '../shared/rules';
import { SpringModal } from '../components/MotionPrimitives';
import { MentorProtocolCard } from '../components/mentor/MentorProtocolCard';
import { QuestionTrainModal } from '../components/QuestionTrainModal';
import { matchTopicToEnemArea, findSyllabusTopic } from '../components/TopicSelector';
import type { FlashcardDeck, MentorTopicProtocolPayload, Subject, SyllabusMastery, TopicDetailPayload } from '../shared/types';
import { useAppStore } from '../stores/useAppStore';

const STATUS_LABELS: Record<TopicDetailPayload['mastery']['status'], string> = {
  nao_visto: 'Não visto',
  iniciado: 'Iniciado',
  em_progresso: 'Em progresso',
  dominado: 'Dominado',
  esfriando: 'Esfriando',
};

const CONFIDENCE_LABELS: Record<TopicDetailPayload['mastery']['confidence'], string> = {
  insuficiente: 'Dados insuficientes (< 5 questões)',
  baixa: 'Confiança baixa (5–14 questões)',
  media: 'Confiança média (15–39 questões)',
  alta: 'Confiança alta (40+ questões)',
};

export function TopicDetailPage({ topicKey }: { topicKey: string }) {
  const { navigate, startTimer, pushToast, bumpData, dataVersion, playSound } = useAppStore();
  const [detail, setDetail] = useState<TopicDetailPayload | null>(null);
  const [topicProtocol, setTopicProtocol] = useState<MentorTopicProtocolPayload | null>(null);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showWhy, setShowWhy] = useState(true);
  const [notesDraft, setNotesDraft] = useState('');
  const [savingNotes, setSavingNotes] = useState(false);
  const [flashModalOpen, setFlashModalOpen] = useState(false);
  const [flashFront, setFlashFront] = useState('');
  const [flashBack, setFlashBack] = useState('');
  const [savingFlash, setSavingFlash] = useState(false);
  const [trainOpen, setTrainOpen] = useState(false);
  const [trainInitialId, setTrainInitialId] = useState<number | null>(null);

  const loadTopic = () => {
    setLoading(true);
    setErrorMsg(null);
    Promise.all([
      api.get<TopicDetailPayload>(`/syllabus/topic/${encodeURIComponent(topicKey)}`),
      api.get<Subject[]>('/subjects'),
      api.get<MentorTopicProtocolPayload>(`/mentor/protocol/topic/${encodeURIComponent(topicKey)}`).catch(() => null),
    ])
      .then(([payload, subs, protocolPayload]) => {
        setDetail(payload);
        setTopicProtocol(protocolPayload);
        setNotesDraft(payload.progress?.notes ?? '');
        setSubjects(Array.isArray(subs) ? subs : []);
      })
      .catch((err) => {
        setErrorMsg(err instanceof ApiError ? err.message : 'Conteúdo não encontrado.');
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    loadTopic();
  }, [topicKey, dataVersion]);

  const resolveSubjectId = (): number | null => {
    if (!detail || subjects.length === 0) return subjects[0]?.id ?? null;
    const item = findSyllabusTopic(detail.topic.key);
    const discLower = detail.topic.discipline.toLowerCase();
    const byName = subjects.find(
      (s) => s.name.toLowerCase().includes(discLower) || discLower.includes(s.name.toLowerCase())
    );
    if (byName) return byName.id;
    if (item) {
      const area = matchTopicToEnemArea(item);
      const byArea = subjects.find((s) => s.area === area);
      if (byArea) return byArea.id;
    }
    return subjects[0]?.id ?? null;
  };

  const handleStartTopicTimer = async () => {
    if (!detail) return;
    const subId = resolveSubjectId();
    if (!subId) {
      pushToast({ message: 'Cadastre uma matéria no Timer antes de iniciar.', tone: 'warning' });
      return;
    }
    await startTimer(subId, null, null, 'stopwatch', detail.topic.key);
    navigate('/timer');
  };

  const handleOpenPractice = () => {
    if (!detail) return;
    window.dispatchEvent(
      new CustomEvent('nexo:open-practice-log', {
        detail: { syllabusKey: detail.topic.key, subjectId: resolveSubjectId() },
      })
    );
  };

  const handleSaveNotes = async () => {
    if (!detail) return;
    setSavingNotes(true);
    try {
      await api.put('/syllabus/progress', {
        topic_key: detail.topic.key,
        exam_board: detail.topic.board,
        notes: notesDraft.trim() || null,
      });
      playSound('save_item');
      pushToast({ message: 'Anotação salva no tópico.', tone: 'success' });
      bumpData();
    } catch {
      pushToast({ message: 'Falha ao salvar anotação.', tone: 'error' });
    } finally {
      setSavingNotes(false);
    }
  };

  const handleSetManualMastery = async (next: SyllabusMastery) => {
    if (!detail) return;
    try {
      await api.put('/syllabus/progress', {
        topic_key: detail.topic.key,
        exam_board: detail.topic.board,
        mastery: next,
        seen: next !== 'nao_visto',
      });
      playSound('save_item');
      bumpData();
    } catch {
      pushToast({ message: 'Erro ao atualizar domínio manual.', tone: 'error' });
    }
  };

  const handleCreateTopicFlashcard = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail || !flashFront.trim() || !flashBack.trim() || savingFlash) return;
    setSavingFlash(true);
    try {
      const decks = await api.get<FlashcardDeck[]>('/flashcards/decks');
      let targetDeck = decks.find((d) => d.syllabus_key === detail.topic.key);
      if (!targetDeck) {
        const meta = getExamBlockMeta(detail.topic.area);
        targetDeck = await api.post<FlashcardDeck>('/flashcards/decks', {
          title: `${detail.topic.discipline} · ${detail.topic.title}`.slice(0, 120),
          board: detail.topic.board,
          area: detail.topic.area,
          syllabus_key: detail.topic.key,
          subject_id: resolveSubjectId(),
          color: meta.color,
        });
      }
      await api.post('/flashcards', {
        deck_id: targetDeck.id,
        front: flashFront.trim(),
        back: flashBack.trim(),
        syllabus_key: detail.topic.key,
      });
      playSound('save_item');
      pushToast({
        message: 'Flashcard salvo e agendado na fila!',
        tone: 'success',
        actionLabel: 'Revisar',
        onAction: () => navigate('/revisoes'),
      });
      setFlashFront('');
      setFlashBack('');
      setFlashModalOpen(false);
      bumpData();
    } catch {
      pushToast({ message: 'Falha ao criar flashcard do tópico.', tone: 'error' });
    } finally {
      setSavingFlash(false);
    }
  };

  if (loading) {
    return (
      <div className="rounded-[20px] liquid-glass p-8 text-center text-sm text-[var(--text-secondary)]">
        Carregando detalhes do tópico...
      </div>
    );
  }

  if (errorMsg || !detail) {
    return (
      <div className="space-y-4">
        <button
          type="button"
          onClick={() => navigate('/conteudos')}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--accent)] hover:underline"
        >
          <ArrowLeft className="w-3.5 h-3.5" /> Voltar para Conteúdos
        </button>
        <div className="rounded-[20px] liquid-glass p-8 text-center space-y-2">
          <p className="text-sm font-semibold">{errorMsg || 'Tópico não encontrado.'}</p>
          <p className="text-xs text-[var(--text-secondary)]">Verifique o endereço ou selecione outro conteúdo do edital.</p>
        </div>
      </div>
    );
  }

  const { topic, mastery, practiceSummary, practiceLogs, studySessions, errors, upcomingReviews, suggestedNextStep } =
    detail;
  const activeErrorsCount = errors.filter((e) => e.resolved === 0).length;
  const resolvedErrorsCount = errors.filter((e) => e.resolved === 1).length;

  return (
    <div className="space-y-6">
      {/* Breadcrumb & Header */}
      <div className="space-y-3">
        <button
          type="button"
          onClick={() => navigate('/conteudos')}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--accent)] transition-colors"
        >
          <ArrowLeft className="w-3.5 h-3.5" /> Conteúdos · {topic.board} · {topic.discipline}
        </button>

        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 flex-1 space-y-1">
            <h1 className="text-xl sm:text-2xl font-display font-bold tracking-tight">{topic.title}</h1>
            <div className="text-xs text-[var(--text-tertiary)] font-mono-tabular flex flex-wrap items-center gap-1.5">
              <span>{topic.board}</span>
              <span aria-hidden="true">·</span>
              <span>{topic.discipline}</span>
              <span aria-hidden="true">·</span>
              <span>{topic.macroTopic}</span>
              <span aria-hidden="true">·</span>
              <span className="text-[var(--accent)] font-semibold">{topic.incidenceLabel}</span>
            </div>
            {topic.description && (
              <p className="text-xs sm:text-sm text-[var(--text-secondary)] leading-relaxed max-w-3xl pt-1">
                {topic.description}
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleStartTopicTimer}
              className="px-4 py-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <Play className="w-3.5 h-3.5 fill-current" /> Iniciar timer neste tópico
            </button>
            <button
              type="button"
              onClick={handleOpenPractice}
              className="px-4 py-2 rounded-full liquid-glass border border-[var(--border-hairline)] hover:border-[var(--accent)] text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <Plus className="w-3.5 h-3.5 text-[var(--accent)]" /> Registrar questões
            </button>
            <button
              type="button"
              onClick={() => navigate('/erros')}
              className="px-3.5 py-2 rounded-full liquid-glass border border-[var(--border-hairline)] text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] inline-flex items-center gap-1.5"
            >
              <AlertCircle className="w-3.5 h-3.5" /> Erros ({activeErrorsCount})
            </button>
          </div>
        </div>
      </div>

      {/* Suggested Next Step Banner */}
      <div className="rounded-[20px] liquid-glass p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4 border border-[var(--accent)]/35">
        <div className="space-y-1 min-w-0 flex-1">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--accent)] inline-flex items-center gap-1.5">
            <Target className="w-3.5 h-3.5" /> Próximo passo sugerido
          </div>
          <div className="text-sm sm:text-base font-semibold text-[var(--text-primary)]">{suggestedNextStep.label}</div>
          <p className="text-xs text-[var(--text-secondary)]">{suggestedNextStep.reason}</p>
        </div>

        <button
          type="button"
          onClick={() => {
            if (suggestedNextStep.action === 'review_errors') navigate('/erros');
            else if (suggestedNextStep.action === 'study_timer') void handleStartTopicTimer();
            else handleOpenPractice();
          }}
          className="px-4 py-2 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] text-xs font-semibold hover:bg-[var(--accent)] hover:text-[var(--accent-fg)] transition-colors shrink-0"
        >
          {suggestedNextStep.action === 'review_errors'
            ? 'Ir aos erros'
            : suggestedNextStep.action === 'study_timer'
              ? 'Estudar no timer'
              : 'Praticar questões'}
        </button>
      </div>

      {/* Mastery Card + KPI Strip */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-5 rounded-[20px] liquid-glass p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-display font-semibold">
              Domínio {mastery.mode === 'automatico' ? 'Automático (Bayes + retenção)' : 'Manual'}
            </h2>
            <button
              type="button"
              onClick={() => setShowWhy((v) => !v)}
              className="text-xs font-semibold text-[var(--accent)] inline-flex items-center gap-1 hover:underline"
            >
              <HelpCircle className="w-3.5 h-3.5" /> {showWhy ? 'Ocultar por quê' : 'Por quê?'}
            </button>
          </div>

          <div className="flex items-baseline justify-between gap-3">
            <div className="flex items-baseline gap-2.5">
              <span className="text-3xl font-mono-tabular font-bold">{mastery.score}%</span>
              <span className="text-xs font-semibold text-[var(--text-secondary)]">
                {STATUS_LABELS[mastery.status]}
              </span>
            </div>
            <span className="text-[11px] font-mono-tabular text-[var(--text-tertiary)]">
              Retenção {Math.round(mastery.retrievability * 100)}%
            </span>
          </div>

          <div className="h-2 rounded-full bg-[var(--surface-3)] overflow-hidden">
            <div
              className="h-full rounded-full transition-all"
              style={{
                width: `${mastery.score}%`,
                backgroundColor:
                  mastery.status === 'dominado'
                    ? '#16A34A'
                    : mastery.status === 'esfriando'
                      ? '#D97706'
                      : 'var(--accent)',
              }}
            />
          </div>

          <div className="text-[11px] text-[var(--text-secondary)]">
            {CONFIDENCE_LABELS[mastery.confidence]}
            {mastery.daysSinceLastPractice !== null && (
              <span className="text-[var(--text-tertiary)]">
                {' '}
                · Última prática há {mastery.daysSinceLastPractice} dia(s)
              </span>
            )}
          </div>

          {showWhy && (
            <ul className="rounded-xl bg-[var(--surface-2)]/70 p-3 space-y-1.5 text-xs text-[var(--text-secondary)]">
              {mastery.reasons.map((r, i) => (
                <li key={i} className="leading-snug">
                  • {r}
                </li>
              ))}
            </ul>
          )}

          {mastery.mode === 'manual' && (
            <div className="pt-1 flex flex-wrap items-center gap-1.5 text-[11px]">
              <span className="text-[var(--text-tertiary)] mr-1">Marcação manual:</span>
              {(
                [
                  ['nao_visto', 'Não visto'],
                  ['revisar', 'Revisar'],
                  ['em_progresso', 'Estudando'],
                  ['dominado', 'Dominado'],
                ] as const
              ).map(([val, lbl]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => handleSetManualMastery(val as SyllabusMastery)}
                  className={`px-2 py-1 rounded-lg border ${
                    mastery.manualMastery === val
                      ? 'bg-[var(--accent)] text-[var(--accent-fg)] border-transparent font-semibold'
                      : 'border-[var(--border-hairline)] text-[var(--text-secondary)]'
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* 4 Summary Metrics */}
        <div className="lg:col-span-7 grid grid-cols-2 gap-3">
          <div className="rounded-[20px] liquid-glass p-4 flex flex-col justify-between">
            <div className="text-xs text-[var(--text-secondary)] inline-flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-[var(--accent)]" /> Tempo estudado no tópico
            </div>
            <div className="text-2xl font-mono-tabular font-bold mt-2">{formatHM(mastery.totalStudySec)}</div>
            <div className="text-[11px] text-[var(--text-tertiary)] font-mono-tabular">
              {studySessions.length} sessão(ões) vinculada(s)
            </div>
          </div>

          <div className="rounded-[20px] liquid-glass p-4 flex flex-col justify-between">
            <div className="text-xs text-[var(--text-secondary)] inline-flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 text-[var(--accent)]" /> Questões & acerto
            </div>
            <div className="text-2xl font-mono-tabular font-bold mt-2">
              {practiceSummary.totalQuestions > 0 && practiceSummary.accuracyPct !== null
                ? `${practiceSummary.accuracyPct}%`
                : '—'}
            </div>
            <div className="text-[11px] text-[var(--text-tertiary)] font-mono-tabular">
              {practiceSummary.totalQuestions === 0
                ? 'Dados insuficientes (0 questões)'
                : `${practiceSummary.totalCorrect}/${practiceSummary.totalQuestions} acertos (${practiceSummary.entriesCount} listas)`}
            </div>
          </div>

          <div className="rounded-[20px] liquid-glass p-4 flex flex-col justify-between">
            <div className="text-xs text-[var(--text-secondary)] inline-flex items-center gap-1.5">
              <AlertCircle className="w-3.5 h-3.5 text-[var(--accent)]" /> Erros no tópico
            </div>
            <div className="text-2xl font-mono-tabular font-bold mt-2">
              {activeErrorsCount} ativo(s)
            </div>
            <div className="text-[11px] text-[var(--text-tertiary)] font-mono-tabular">
              {resolvedErrorsCount} resolvido(s)
            </div>
          </div>

          <div className="rounded-[20px] liquid-glass p-4 flex flex-col justify-between">
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs text-[var(--text-secondary)] inline-flex items-center gap-1.5">
                <Layers className="w-3.5 h-3.5 text-[var(--accent)]" /> Flashcards vinculados
              </div>
              <button
                type="button"
                onClick={() => setFlashModalOpen(true)}
                className="text-[11px] font-semibold text-[var(--accent)] hover:underline"
              >
                + Criar
              </button>
            </div>
            <div className="text-2xl font-mono-tabular font-bold mt-2">
              {detail.flashcards.length}
            </div>
            <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--text-tertiary)]">
              <span>{detail.flashcards.filter((f) => f.interval_days >= 21).length} dominado(s)</span>
              {detail.flashcards.length > 0 && (
                <button
                  type="button"
                  onClick={() => navigate('/revisoes')}
                  className="text-[var(--accent)] font-semibold hover:underline"
                >
                  Estudar fila
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Mentor Protocol Section */}
      {topicProtocol && (
        <section className="rounded-[20px] liquid-glass p-5 space-y-3 border border-[var(--accent)]/25">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5">
              <h2 className="text-sm font-display font-semibold inline-flex items-center gap-1.5">
                <Sparkles className="w-4 h-4 text-[var(--accent)]" />
                {topicProtocol.isPreventive
                  ? 'Como evitar errar este conteúdo'
                  : 'Se você errar este conteúdo'}
              </h2>
              <p className="text-[11px] text-[var(--text-secondary)]">
                {topicProtocol.activeErrors.length > 0 || topicProtocol.pendingRetests.length > 0
                  ? `${topicProtocol.activeErrors.length} erro(s) ativo(s) · ${topicProtocol.pendingRetests.length} reteste(s) pendente(s) neste tópico`
                  : 'Protocolo preventivo da disciplina e pegadinhas frequentes na prova.'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => navigate('/mentor')}
              className="px-3.5 py-1.5 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] hover:bg-[var(--accent)] hover:text-[var(--accent-fg)] text-xs font-semibold transition-colors"
            >
              Abrir Mentor
            </button>
          </div>

          <MentorProtocolCard
            protocol={topicProtocol.protocol}
            errorId={topicProtocol.activeErrors[0]?.id}
            area={topic.area !== 'RED' ? topic.area : undefined}
            board={topic.board}
          />
        </section>
      )}

      {/* Personal Notes */}
      <div className="rounded-[20px] liquid-glass p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-display font-semibold inline-flex items-center gap-1.5">
            <BookOpen className="w-4 h-4 text-[var(--accent)]" /> Resumo e anotações do tópico
          </h2>
          <button
            type="button"
            disabled={savingNotes}
            onClick={handleSaveNotes}
            className="px-3.5 py-1.5 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-60"
          >
            <Save className="w-3.5 h-3.5" /> {savingNotes ? 'Salvando...' : 'Salvar nota'}
          </button>
        </div>
        <textarea
          rows={3}
          value={notesDraft}
          onChange={(e) => setNotesDraft(e.target.value)}
          placeholder="Escreva fórmulas-chave, pegadinhas comuns da banca ou referências de aula para este assunto..."
          className="w-full rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] px-3.5 py-2.5 text-xs leading-relaxed outline-none focus:border-[var(--accent)]"
        />
      </div>

      {/* Detailed Logs Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Practice Logs */}
        <div className="rounded-[20px] liquid-glass p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-display font-semibold">Baterias de questões avulsas</h2>
            <button
              type="button"
              onClick={handleOpenPractice}
              className="text-xs font-semibold text-[var(--accent)] hover:underline"
            >
              + Registrar
            </button>
          </div>
          {practiceLogs.length === 0 ? (
            <p className="text-xs text-[var(--text-tertiary)] py-4">
              Nenhuma questão avulsa registrada neste assunto ainda.
            </p>
          ) : (
            <div className="divide-y divide-[var(--border-hairline)] max-h-72 overflow-y-auto pr-1">
              {practiceLogs.map((log) => {
                const pct = log.total > 0 ? Math.round((log.correct / log.total) * 100) : 0;
                return (
                  <div key={log.id} className="py-2.5 first:pt-0 last:pb-0 text-xs flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="font-semibold font-mono-tabular">
                        {log.correct}/{log.total} acertos ({pct}%)
                      </div>
                      <div className="text-[11px] text-[var(--text-tertiary)]">
                        {formatDateBR(log.date)} · {log.source_label || log.source}
                        {log.time_sec ? ` · ${Math.round(log.time_sec / 60)} min` : ''}
                      </div>
                      {log.note && <p className="text-[11px] text-[var(--text-secondary)] mt-0.5">{log.note}</p>}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Study Sessions */}
        <div className="rounded-[20px] liquid-glass p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-display font-semibold">Sessões de estudo vinculadas</h2>
            <button
              type="button"
              onClick={() => void handleStartTopicTimer()}
              className="text-xs font-semibold text-[var(--accent)] hover:underline"
            >
              + Estudar agora
            </button>
          </div>
          {studySessions.length === 0 ? (
            <p className="text-xs text-[var(--text-tertiary)] py-4">
              Nenhuma sessão do cronômetro vinculada a este tópico ainda.
            </p>
          ) : (
            <div className="divide-y divide-[var(--border-hairline)] max-h-72 overflow-y-auto pr-1">
              {studySessions.map((sess) => (
                <div key={sess.id} className="py-2.5 first:pt-0 last:pb-0 text-xs flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="font-medium truncate">{sess.note || sess.subject_name || 'Sessão de estudo'}</div>
                    <div className="text-[11px] text-[var(--text-tertiary)] font-mono-tabular">
                      {formatDateBR(sess.study_day)} ·{' '}
                      {sess.source === 'manual'
                        ? 'Manual'
                        : sess.source === 'exam'
                          ? 'Simulado'
                          : sess.source === 'essay'
                            ? 'Redação'
                            : 'Cronômetro'}
                    </div>
                  </div>
                  <span className="font-mono-tabular font-semibold shrink-0">{formatHM(sess.duration_sec)}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Errors */}
        <div className="rounded-[20px] liquid-glass p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-display font-semibold">Erros vinculados na Central</h2>
            <button
              type="button"
              onClick={() => navigate('/erros')}
              className="text-xs font-semibold text-[var(--accent)] hover:underline"
            >
              Abrir Central
            </button>
          </div>
          {errors.length === 0 ? (
            <p className="text-xs text-[var(--text-tertiary)] py-4">Nenhum erro registrado neste tópico.</p>
          ) : (
            <div className="divide-y divide-[var(--border-hairline)] max-h-64 overflow-y-auto pr-1">
              {errors.map((err) => (
                <div key={err.id} className="py-2.5 first:pt-0 last:pb-0 text-xs space-y-0.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold truncate">{err.origin}</span>
                    <span className="text-[11px] font-mono-tabular text-[var(--text-tertiary)] shrink-0">
                      {err.resolved ? 'Resolvido' : 'Ativo'} · {err.reason}
                    </span>
                  </div>
                  {err.action_plan && <p className="text-[11px] text-[var(--text-secondary)]">Ação: {err.action_plan}</p>}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Upcoming Reviews */}
        <div className="rounded-[20px] liquid-glass p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-display font-semibold inline-flex items-center gap-1.5">
              <RotateCw className="w-3.5 h-3.5 text-[var(--accent)]" /> Revisões programadas
            </h2>
            <button
              type="button"
              onClick={() => navigate('/revisoes')}
              className="text-xs font-semibold text-[var(--accent)] hover:underline"
            >
              Abrir Revisões
            </button>
          </div>
          {upcomingReviews.length === 0 ? (
            <p className="text-xs text-[var(--text-tertiary)] py-4">
              Nenhuma revisão pendente vinculada a este assunto.
            </p>
          ) : (
            <div className="divide-y divide-[var(--border-hairline)] max-h-64 overflow-y-auto pr-1">
              {upcomingReviews.map((rev) => (
                <div key={`${rev.kind}-${rev.id}`} className="py-2.5 first:pt-0 last:pb-0 text-xs flex items-center justify-between gap-2">
                  <span className="truncate font-medium">
                    {rev.kind === 'flashcard' ? 'Card: ' : 'Erro: '}
                    {rev.label}
                  </span>
                  <span className="text-[11px] font-mono-tabular text-[var(--text-tertiary)] shrink-0">
                    {formatDateBR(rev.dueDate)} · +{rev.intervalDays}d
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {(detail.questions?.length ?? 0) > 0 && (
        <div className="rounded-[22px] liquid-glass p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-display font-bold flex items-center gap-2">
                <BookOpen className="w-4 h-4 text-[var(--accent)]" />
                Questões do Banco neste tópico ({detail.questions!.length})
              </h3>
              <p className="text-[11px] text-[var(--text-secondary)]">
                Fáceis: {detail.questions!.filter((q) => q.difficulty === 'facil').length} · Médias:{' '}
                {detail.questions!.filter((q) => q.difficulty === 'media').length} · Difíceis:{' '}
                {detail.questions!.filter((q) => q.difficulty === 'dificil').length}
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setTrainInitialId(null);
                setTrainOpen(true);
              }}
              className="px-3.5 py-1.5 rounded-xl bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold flex items-center gap-1.5"
            >
              <Play className="w-3.5 h-3.5" /> Treinar tópico
            </button>
          </div>

          <div className="space-y-2.5">
            {detail.questions!.slice(0, 12).map((q) => {
              const dMeta = getQuestionDifficultyMeta(q.difficulty);
              return (
                <div
                  key={q.id}
                  className="rounded-xl bg-[var(--surface-2)]/55 border border-[var(--border-hairline)] p-3 flex flex-wrap items-center justify-between gap-3 text-xs"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono-tabular font-bold">
                        {q.question_number ? `Q.${q.question_number}` : `#${q.id}`}
                      </span>
                      {q.exam_name && <span className="text-[var(--text-secondary)]">{q.exam_name}</span>}
                      <span
                        className={`px-2 py-0.5 rounded-md border text-[11px] font-semibold inline-flex items-center gap-1 tabular-nums ${dMeta.badgeClass}`}
                      >
                        <span className={`w-1.5 h-1.5 rounded-full ${dMeta.dotClass}`} />
                        {dMeta.label} · {Math.round(q.difficulty_score)}
                      </span>
                      {q.pedagogical_label && (
                        <span className="text-[11px] font-semibold text-amber-400">
                          {q.pedagogical_label}
                        </span>
                      )}
                    </div>
                    <p className="text-[var(--text-secondary)] line-clamp-2">{q.statement}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setTrainInitialId(q.id);
                      setTrainOpen(true);
                    }}
                    className="px-3 py-1.5 rounded-lg bg-[var(--accent-soft)] text-[var(--accent)] font-semibold shrink-0 flex items-center gap-1"
                  >
                    <Play className="w-3 h-3" /> Resolver
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <QuestionTrainModal
        open={trainOpen}
        onClose={() => setTrainOpen(false)}
        questions={detail.questions ?? []}
        initialQuestionId={trainInitialId}
        title={`Treino · ${topic.title}`}
        onAnswered={() => {
          loadTopic();
        }}
      />

      {/* Topic Flashcard Quick Create Modal */}
      <SpringModal
        open={flashModalOpen}
        onClose={() => setFlashModalOpen(false)}
        ariaLabel="Criar flashcard neste tópico"
        zIndexClass="z-[85]"
        panelClassName="w-full max-w-lg rounded-[22px] liquid-modal p-6"
      >
        <form onSubmit={handleCreateTopicFlashcard} className="space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-display font-bold">Novo flashcard · {topic.title}</h3>
            <button
              type="button"
              aria-label="Fechar"
              onClick={() => setFlashModalOpen(false)}
              className="p-1.5 rounded-full hover:bg-[var(--surface-2)]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div>
            <label className="block text-xs text-[var(--text-secondary)] mb-1">Frente (Pergunta)</label>
            <textarea
              required
              rows={3}
              value={flashFront}
              onChange={(e) => setFlashFront(e.target.value)}
              placeholder={`O que você quer lembrar sobre ${topic.title}?`}
              className="w-full rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] px-3 py-2 text-sm outline-none focus:border-[var(--accent)]"
            />
          </div>
          <div>
            <label className="block text-xs text-[var(--text-secondary)] mb-1">Verso (Resposta)</label>
            <textarea
              required
              rows={4}
              value={flashBack}
              onChange={(e) => setFlashBack(e.target.value)}
              placeholder="Resumo direto, fórmula ou condição da banca..."
              className="w-full rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] px-3 py-2 text-sm outline-none focus:border-[var(--accent)]"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setFlashModalOpen(false)}
              className="px-4 py-2 rounded-xl border border-[var(--border-hairline)] text-xs font-medium"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={savingFlash || !flashFront.trim() || !flashBack.trim()}
              className="px-4 py-2 rounded-xl bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold disabled:opacity-60"
            >
              {savingFlash ? 'Salvando...' : 'Criar flashcard'}
            </button>
          </div>
        </form>
      </SpringModal>
    </div>
  );
}
