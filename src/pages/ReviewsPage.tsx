import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  BarChart3,
  BookOpen,
  BrainCircuit,
  CheckCircle2,
  Clock,
  Edit3,
  Eye,
  EyeOff,
  Layers,
  PauseCircle,
  Play,
  Plus,
  RotateCw,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { api, ApiError } from '../lib/api';
import { useAppStore } from '../stores/useAppStore';
import { ColorPicker } from '../components/ColorPicker';
import { LiquidSelect } from '../components/LiquidSelect';
import { SegmentedPills, SpringModal } from '../components/MotionPrimitives';
import { TopicSelector } from '../components/TopicSelector';
import { ALL_EXAM_AREA_CODES, formatDateBR, getExamBlockMeta, getQuestionDifficultyMeta } from '../shared/rules';
import { formatIntervalPtBR } from '../shared/srs';
import type {
  ExamBoard,
  Flashcard,
  FlashcardDeck,
  ReviewsQueuePayload,
  ReviewsStatsPayload,
  SrsRating,
  Subject,
  UnifiedReviewItem,
} from '../shared/types';

type ReviewsTab = 'queue' | 'decks' | 'stats';
type QueueKindFilter = 'all' | 'flashcard' | 'error' | 'repertoire';

const RATING_BUTTONS: Array<{
  rating: SrsRating;
  shortcut: string;
  label: string;
  toneClass: string;
}> = [
  {
    rating: 1,
    shortcut: '1',
    label: 'Errei',
    toneClass: 'border-[#DC2626]/40 bg-[#DC2626]/10 text-[#EF4444] hover:bg-[#DC2626]/20',
  },
  {
    rating: 2,
    shortcut: '2',
    label: 'Difícil',
    toneClass: 'border-[#D97706]/40 bg-[#D97706]/10 text-[#F59E0B] hover:bg-[#D97706]/20',
  },
  {
    rating: 3,
    shortcut: '3',
    label: 'Bom',
    toneClass: 'border-[var(--accent)]/50 bg-[var(--accent)] text-[var(--accent-fg)] hover:opacity-95',
  },
  {
    rating: 4,
    shortcut: '4',
    label: 'Fácil',
    toneClass: 'border-[#16A34A]/40 bg-[#16A34A]/10 text-[#22C55E] hover:bg-[#16A34A]/20',
  },
];

function KindLabel(kind: UnifiedReviewItem['kind']): string {
  if (kind === 'flashcard') return 'Flashcard';
  if (kind === 'error') return 'Erro';
  return 'Repertório';
}

function ReviewsChartTooltip({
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

export function ReviewsPage() {
  const { pushToast, bumpData, dataVersion, playSound, navigate } = useAppStore();

  const [activeTab, setActiveTab] = useState<ReviewsTab>('queue');
  const [kindFilter, setKindFilter] = useState<QueueKindFilter>('all');
  const [deckFilterId, setDeckFilterId] = useState<string>('');

  const [queueData, setQueueData] = useState<ReviewsQueuePayload | null>(null);
  const [decks, setDecks] = useState<FlashcardDeck[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [statsData, setStatsData] = useState<ReviewsStatsPayload | null>(null);
  const [loading, setLoading] = useState(true);

  // Player state
  const [answerVisible, setAnswerVisible] = useState(false);
  const [submittingReview, setSubmittingReview] = useState(false);
  const cardShownAtRef = useRef<number>(Date.now());
  const [sessionReviewed, setSessionReviewed] = useState(0);

  // Deck management state
  const [selectedDeckId, setSelectedDeckId] = useState<number | null>(null);
  const [deckCards, setDeckCards] = useState<Flashcard[]>([]);
  const [cardsSearch, setCardsSearch] = useState('');
  const [loadingCards, setLoadingCards] = useState(false);

  // Deck modal
  const [deckModalOpen, setDeckModalOpen] = useState(false);
  const [editingDeck, setEditingDeck] = useState<FlashcardDeck | null>(null);
  const [deckTitle, setDeckTitle] = useState('');
  const [deckDescription, setDeckDescription] = useState('');
  const [deckBoard, setDeckBoard] = useState<string>('ENEM');
  const [deckArea, setDeckArea] = useState<string>('MT');
  const [deckSyllabusKey, setDeckSyllabusKey] = useState<string | null>(null);
  const [deckSubjectId, setDeckSubjectId] = useState<string>('');
  const [deckColor, setDeckColor] = useState('#FF7A1F');
  const [savingDeck, setSavingDeck] = useState(false);

  // Card modal
  const [cardModalOpen, setCardModalOpen] = useState(false);
  const [editingCard, setEditingCard] = useState<Flashcard | null>(null);
  const [cardDeckId, setCardDeckId] = useState<string>('');
  const [cardFront, setCardFront] = useState('');
  const [cardBack, setCardBack] = useState('');
  const [cardSyllabusKey, setCardSyllabusKey] = useState<string | null>(null);
  const [savingCard, setSavingCard] = useState(false);

  const loadOverview = useCallback(async () => {
    try {
      const qs = new URLSearchParams();
      if (kindFilter !== 'all') qs.set('kind', kindFilter);
      if (deckFilterId) qs.set('deck_id', deckFilterId);
      const qSuffix = qs.toString() ? `?${qs.toString()}` : '';

      const [queueRes, decksRes, subjectsRes, statsRes] = await Promise.all([
        api.get<ReviewsQueuePayload>(`/reviews/queue${qSuffix}`),
        api.get<FlashcardDeck[]>('/flashcards/decks'),
        api.get<Subject[]>('/subjects'),
        api.get<ReviewsStatsPayload>('/reviews/stats'),
      ]);

      setQueueData(queueRes);
      setDecks(decksRes);
      setSubjects(subjectsRes);
      setStatsData(statsRes);

      if (decksRes.length > 0) {
        setSelectedDeckId((prev) =>
          prev && decksRes.some((d) => d.id === prev) ? prev : decksRes[0].id
        );
      } else {
        setSelectedDeckId(null);
      }
    } catch {
      // ignore initial error
    } finally {
      setLoading(false);
    }
  }, [kindFilter, deckFilterId]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview, dataVersion]);

  const loadDeckCards = useCallback(async (deckId: number | null, q: string) => {
    if (!deckId) {
      setDeckCards([]);
      return;
    }
    setLoadingCards(true);
    try {
      const params = new URLSearchParams({ deck_id: String(deckId) });
      if (q.trim()) params.set('q', q.trim());
      const rows = await api.get<Flashcard[]>(`/flashcards?${params.toString()}`);
      setDeckCards(rows);
    } catch {
      setDeckCards([]);
    } finally {
      setLoadingCards(false);
    }
  }, []);

  useEffect(() => {
    if (activeTab === 'decks') {
      void loadDeckCards(selectedDeckId, cardsSearch);
    }
  }, [activeTab, selectedDeckId, cardsSearch, dataVersion, loadDeckCards]);

  const currentItem = queueData?.items?.[0] ?? null;

  useEffect(() => {
    setAnswerVisible(false);
    cardShownAtRef.current = Date.now();
  }, [currentItem?.kind, currentItem?.id]);

  const handleSubmitRating = useCallback(
    async (item: UnifiedReviewItem, rating: SrsRating) => {
      if (submittingReview) return;
      setSubmittingReview(true);
      const elapsedMs = Math.max(0, Date.now() - cardShownAtRef.current);
      try {
        const res = await api.post<{
          ok: boolean;
          interval_days: number;
          next_review_date: string;
        }>('/reviews/item', {
          kind: item.kind,
          id: item.id,
          rating,
          elapsed_ms: elapsedMs,
        });
        playSound(rating === 1 ? 'timer_pause' : 'task_done');
        setSessionReviewed((c) => c + 1);
        pushToast({
          message: `${KindLabel(item.kind)} agendado para ${formatIntervalPtBR(res.interval_days)}.`,
          tone: rating === 1 ? 'warning' : 'success',
        });
        setAnswerVisible(false);
        bumpData();
      } catch (err) {
        pushToast({
          message: err instanceof ApiError ? err.message : 'Erro ao salvar revisão.',
          tone: 'error',
        });
      } finally {
        setSubmittingReview(false);
      }
    },
    [submittingReview, playSound, pushToast, bumpData]
  );

  // Keyboard shortcuts inside active queue player
  useEffect(() => {
    if (activeTab !== 'queue' || deckModalOpen || cardModalOpen || !currentItem) return;

    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (!answerVisible && (e.code === 'Space' || e.key === 'Enter')) {
        e.preventDefault();
        setAnswerVisible(true);
        return;
      }
      if (answerVisible && ['1', '2', '3', '4'].includes(e.key)) {
        e.preventDefault();
        void handleSubmitRating(currentItem, Number(e.key) as SrsRating);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeTab, deckModalOpen, cardModalOpen, currentItem, answerVisible, handleSubmitRating]);

  const openCreateDeckModal = () => {
    setEditingDeck(null);
    setDeckTitle('');
    setDeckDescription('');
    setDeckBoard('ENEM');
    setDeckArea('MT');
    setDeckSyllabusKey(null);
    setDeckSubjectId('');
    setDeckColor('#FF7A1F');
    setDeckModalOpen(true);
  };

  const openEditDeckModal = (deck: FlashcardDeck) => {
    setEditingDeck(deck);
    setDeckTitle(deck.title);
    setDeckDescription(deck.description ?? '');
    setDeckBoard(deck.board ?? 'ENEM');
    setDeckArea(deck.area ?? 'MT');
    setDeckSyllabusKey(deck.syllabus_key ?? null);
    setDeckSubjectId(deck.subject_id ? String(deck.subject_id) : '');
    setDeckColor(deck.color || '#FF7A1F');
    setDeckModalOpen(true);
  };

  const handleSaveDeck = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deckTitle.trim() || savingDeck) return;
    setSavingDeck(true);
    try {
      const payload = {
        title: deckTitle.trim(),
        description: deckDescription.trim() || null,
        board: deckBoard || null,
        area: deckArea || null,
        syllabus_key: deckSyllabusKey || null,
        subject_id: deckSubjectId ? Number(deckSubjectId) : null,
        color: deckColor,
      };
      if (editingDeck) {
        await api.patch(`/flashcards/decks/${editingDeck.id}`, payload);
        pushToast({ message: 'Baralho atualizado.', tone: 'success' });
      } else {
        const created = await api.post<FlashcardDeck>('/flashcards/decks', payload);
        setSelectedDeckId(created.id);
        pushToast({ message: 'Baralho criado.', tone: 'success' });
      }
      playSound('save_item');
      setDeckModalOpen(false);
      bumpData();
    } catch (err) {
      pushToast({
        message: err instanceof ApiError ? err.message : 'Erro ao salvar baralho.',
        tone: 'error',
      });
    } finally {
      setSavingDeck(false);
    }
  };

  const handleDeleteDeck = async (deck: FlashcardDeck) => {
    try {
      await api.del(`/flashcards/decks/${deck.id}`);
      if (deckFilterId === String(deck.id)) setDeckFilterId('');
      pushToast({ message: `Baralho "${deck.title}" movido para a lixeira.`, tone: 'info' });
      bumpData();
    } catch {
      pushToast({ message: 'Erro ao excluir baralho.', tone: 'error' });
    }
  };

  const openCreateCardModal = (preselectedDeckId?: number) => {
    setEditingCard(null);
    const targetDeckId = preselectedDeckId ?? selectedDeckId ?? decks[0]?.id ?? null;
    if (!targetDeckId) {
      pushToast({ message: 'Crie um baralho antes de adicionar flashcards.', tone: 'warning' });
      openCreateDeckModal();
      return;
    }
    const targetDeck = decks.find((d) => d.id === targetDeckId);
    setCardDeckId(String(targetDeckId));
    setCardFront('');
    setCardBack('');
    setCardSyllabusKey(targetDeck?.syllabus_key ?? null);
    setCardModalOpen(true);
  };

  const openEditCardModal = (card: Flashcard) => {
    setEditingCard(card);
    setCardDeckId(String(card.deck_id));
    setCardFront(card.front);
    setCardBack(card.back);
    setCardSyllabusKey(card.syllabus_key ?? null);
    setCardModalOpen(true);
  };

  const handleSaveCard = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cardDeckId || !cardFront.trim() || !cardBack.trim() || savingCard) return;
    setSavingCard(true);
    try {
      const payload = {
        deck_id: Number(cardDeckId),
        front: cardFront.trim(),
        back: cardBack.trim(),
        syllabus_key: cardSyllabusKey || null,
      };
      if (editingCard) {
        await api.patch(`/flashcards/${editingCard.id}`, payload);
        pushToast({ message: 'Flashcard atualizado.', tone: 'success' });
      } else {
        await api.post('/flashcards', payload);
        pushToast({ message: 'Flashcard adicionado ao baralho.', tone: 'success' });
      }
      playSound('save_item');
      setCardModalOpen(false);
      bumpData();
    } catch (err) {
      pushToast({
        message: err instanceof ApiError ? err.message : 'Erro ao salvar flashcard.',
        tone: 'error',
      });
    } finally {
      setSavingCard(false);
    }
  };

  const handleToggleSuspendCard = async (card: Flashcard) => {
    try {
      await api.patch(`/flashcards/${card.id}`, { suspended: card.suspended ? 0 : 1 });
      pushToast({
        message: card.suspended ? 'Flashcard reativado na fila.' : 'Flashcard suspenso da fila.',
        tone: 'info',
      });
      bumpData();
    } catch {
      pushToast({ message: 'Erro ao atualizar status do card.', tone: 'error' });
    }
  };

  const handleDeleteCard = async (card: Flashcard) => {
    try {
      await api.del(`/flashcards/${card.id}`);
      pushToast({ message: 'Flashcard movido para a lixeira.', tone: 'info' });
      bumpData();
    } catch {
      pushToast({ message: 'Erro ao excluir flashcard.', tone: 'error' });
    }
  };

  const selectedDeck = useMemo(
    () => decks.find((d) => d.id === selectedDeckId) ?? null,
    [decks, selectedDeckId]
  );

  const areaOptions = useMemo(() => {
    return ALL_EXAM_AREA_CODES.filter((code) => {
      if (!deckBoard || deckBoard === 'TODAS') return true;
      return getExamBlockMeta(code).board === deckBoard;
    }).map((code) => {
      const meta = getExamBlockMeta(code);
      return { value: code, label: `${meta.board} · ${meta.name}`, dotColor: meta.color };
    });
  }, [deckBoard]);

  const summary = queueData?.summary;

  return (
    <div className="space-y-6">
      {/* Header + Primary Actions */}
      <div className="rounded-[20px] liquid-glass p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-2">
          <div className="inline-flex items-center gap-1 p-1 rounded-full bg-[var(--surface-2)]/80 border border-[var(--border-hairline)]">
            <span className="px-3 py-1 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-[11px] font-semibold inline-flex items-center gap-1.5">
              <RotateCw className="w-3 h-3" /> Flashcards
            </span>
            <button
              type="button"
              onClick={() => navigate('/revisao-conteudos')}
              className="px-3 py-1 rounded-full text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] inline-flex items-center gap-1.5 transition-colors"
            >
              <BrainCircuit className="w-3 h-3" /> Revisão de Conteúdos
            </button>
          </div>
          <div>
            <h1 className="text-xl font-display font-bold tracking-tight">Flashcards</h1>
            <p className="text-xs text-[var(--text-secondary)]">
              Fila única SM-2 unificando flashcards, erros pendentes e repertórios socioculturais.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={openCreateDeckModal}
            className="px-3.5 py-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-2)] text-xs font-semibold hover:border-[var(--accent)] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Layers className="w-3.5 h-3.5 text-[var(--accent)]" /> Novo baralho
          </button>
          <button
            type="button"
            onClick={() => openCreateCardModal()}
            className="px-4 py-2 rounded-xl bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" /> Novo flashcard
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-[18px] liquid-glass p-4 space-y-1">
          <div className="text-xs text-[var(--text-secondary)]">Para revisar hoje</div>
          <div className="text-2xl font-display font-bold font-mono-tabular text-[var(--accent)]">
            {summary?.totalDue ?? 0}
          </div>
          <div className="text-[11px] text-[var(--text-tertiary)] font-mono-tabular">
            {summary?.flashcardsDue ?? 0} cards · {summary?.errorsDue ?? 0} erros · {summary?.repertoiresDue ?? 0} rep.
          </div>
        </div>

        <div className="rounded-[18px] liquid-glass p-4 space-y-1">
          <div className="text-xs text-[var(--text-secondary)]">Revisados hoje</div>
          <div className="text-2xl font-display font-bold font-mono-tabular">
            {summary?.reviewedTodayCount ?? 0}
          </div>
          <div className="text-[11px] text-[var(--text-tertiary)] font-mono-tabular">
            Nesta sessão: {sessionReviewed}
          </div>
        </div>

        <div className="rounded-[18px] liquid-glass p-4 space-y-1">
          <div className="text-xs text-[var(--text-secondary)]">Retenção (7 dias)</div>
          <div className="text-2xl font-display font-bold font-mono-tabular">
            {summary?.retentionPct7d !== null && summary?.retentionPct7d !== undefined
              ? `${summary.retentionPct7d}%`
              : '—'}
          </div>
          <div className="text-[11px] text-[var(--text-tertiary)]">
            {summary?.retentionPct7d !== null && summary?.retentionPct7d !== undefined
              ? 'Respostas Bom ou Fácil'
              : 'Sem histórico nos últimos 7d'}
          </div>
        </div>

        <div className="rounded-[18px] liquid-glass p-4 space-y-1">
          <div className="text-xs text-[var(--text-secondary)]">Flashcards dominados</div>
          <div className="text-2xl font-display font-bold font-mono-tabular">
            {summary?.masteredFlashcards ?? 0}
            <span className="text-sm font-normal text-[var(--text-tertiary)]">
              /{summary?.totalFlashcards ?? 0}
            </span>
          </div>
          <div className="text-[11px] text-[var(--text-tertiary)] font-mono-tabular">
            Intervalo igual ou maior que 21d
          </div>
        </div>
      </div>

      {/* Main Tab Navigation */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SegmentedPills
          groupId="reviews-tabs"
          value={activeTab}
          onChange={(v) => setActiveTab(v as ReviewsTab)}
          options={[
            { value: 'queue', label: `Fila de Hoje (${summary?.totalDue ?? 0})` },
            { value: 'decks', label: `Baralhos & Flashcards (${decks.length})` },
            { value: 'stats', label: 'Retenção & Estatísticas' },
          ]}
        />
      </div>

      {/* ============================================================ */}
      {/* TAB 1: FILA UNIFICADA & CARD PLAYER                          */}
      {/* ============================================================ */}
      {activeTab === 'queue' && (
        <div className="space-y-5">
          {/* Filters */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5 p-1 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)]">
              {(
                [
                  { id: 'all', label: 'Tudo' },
                  { id: 'flashcard', label: 'Flashcards' },
                  { id: 'error', label: 'Erros' },
                  { id: 'repertoire', label: 'Repertórios' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setKindFilter(opt.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    kindFilter === opt.id
                      ? 'bg-[var(--surface-1)] text-[var(--text-primary)] shadow-sm font-semibold'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {decks.length > 0 && (
              <div className="flex items-center gap-2 min-w-[210px]">
                <LiquidSelect
                  ariaLabel="Filtrar por baralho"
                  compact
                  value={deckFilterId}
                  onChange={(v) => {
                    setDeckFilterId(v);
                    if (v) setKindFilter('flashcard');
                  }}
                  options={[
                    { value: '', label: 'Todos os baralhos' },
                    ...decks.map((d) => ({
                      value: String(d.id),
                      label: `${d.title} (${d.due_cards})`,
                      dotColor: d.color,
                    })),
                  ]}
                />
              </div>
            )}
          </div>

          {/* Card Player */}
          {loading ? (
            <div className="rounded-[22px] liquid-glass p-10 text-center text-sm text-[var(--text-secondary)]">
              Carregando fila de revisão...
            </div>
          ) : !currentItem ? (
            <div className="rounded-[22px] liquid-glass p-10 text-center space-y-4">
              <div className="w-12 h-12 rounded-2xl bg-[#16A34A]/15 text-[#22C55E] mx-auto flex items-center justify-center">
                <CheckCircle2 className="w-6 h-6" />
              </div>
              <div className="space-y-1 max-w-md mx-auto">
                <h2 className="text-base font-display font-semibold">Fila de hoje zerada!</h2>
                <p className="text-xs text-[var(--text-secondary)]">
                  {sessionReviewed > 0
                    ? `Você concluiu ${sessionReviewed} revisão(ões) nesta sessão. Crie novos flashcards ou pratique simulados.`
                    : 'Nenhum flashcard, erro ou repertório vencido para este filtro hoje.'}
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => openCreateCardModal()}
                  className="px-4 py-2 rounded-xl bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <Plus className="w-3.5 h-3.5" /> Criar flashcard
                </button>
                {deckFilterId && (
                  <button
                    type="button"
                    onClick={() => {
                      setDeckFilterId('');
                      setKindFilter('all');
                    }}
                    className="px-4 py-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-2)] text-xs font-semibold"
                  >
                    Ver fila completa
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="rounded-[24px] liquid-glass border border-[var(--border-hairline)] p-5 sm:p-7 space-y-6">
              {/* Unboxed Metadata Bar */}
              <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[var(--border-hairline)]">
                <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-secondary)]">
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: currentItem.color }}
                  />
                  <span className="font-semibold text-[var(--text-primary)]">{KindLabel(currentItem.kind)}</span>
                  <span aria-hidden="true">·</span>
                  <span>{currentItem.badge}</span>
                  {currentItem.overdueDays > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-[#F59E0B] font-semibold font-mono-tabular">
                        Atrasado {currentItem.overdueDays}d
                      </span>
                    </>
                  )}
                  <span aria-hidden="true">·</span>
                  <span className="font-mono-tabular">
                    Ciclo atual: {currentItem.intervalDays > 0 ? formatIntervalPtBR(currentItem.intervalDays) : 'Novo'}
                  </span>
                  {currentItem.difficulty && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span
                        className={`px-2 py-0.5 rounded-md border text-[11px] font-semibold inline-flex items-center gap-1 tabular-nums ${
                          getQuestionDifficultyMeta(currentItem.difficulty).badgeClass
                        }`}
                      >
                        <span
                          className={`w-1.5 h-1.5 rounded-full ${
                            getQuestionDifficultyMeta(currentItem.difficulty).dotClass
                          }`}
                        />
                        {getQuestionDifficultyMeta(currentItem.difficulty).label}
                      </span>
                    </>
                  )}
                  {currentItem.pedagogicalLabel && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span
                        className={`px-2 py-0.5 rounded-md border text-[11px] font-semibold inline-flex items-center gap-1 ${
                          currentItem.pedagogicalLabel.toLowerCase().includes('base')
                            ? 'bg-red-500/15 border-red-500/35 text-red-400'
                            : 'bg-amber-500/15 border-amber-500/35 text-amber-400'
                        }`}
                      >
                        <AlertCircle className="w-3 h-3 shrink-0" />
                        {currentItem.pedagogicalLabel}
                      </span>
                    </>
                  )}
                </div>

                <div className="flex items-center gap-3 text-xs text-[var(--text-tertiary)] font-mono-tabular">
                  {currentItem.syllabusKey && (
                    <button
                      type="button"
                      onClick={() => navigate(`/conteudos/topico/${encodeURIComponent(currentItem.syllabusKey!)}`)}
                      className="text-[var(--accent)] font-sans font-semibold hover:underline"
                    >
                      Ver tópico no edital
                    </button>
                  )}
                  <span>
                    Restam {queueData?.items.length ?? 0} na fila
                  </span>
                </div>
              </div>

              {/* Front / Question */}
              <div className="space-y-2 min-h-[110px] flex flex-col justify-center">
                <div className="text-[11px] font-semibold text-[var(--text-tertiary)]">
                  Frente / Recordação ativa
                </div>
                <div className="text-base sm:text-lg font-display font-semibold leading-relaxed whitespace-pre-wrap text-[var(--text-primary)]">
                  {currentItem.prompt}
                </div>
                {currentItem.secondaryNote && (
                  <div className="text-xs text-[var(--text-tertiary)] pt-1">{currentItem.secondaryNote}</div>
                )}
              </div>

              {/* Reveal / Answer Area */}
              {!answerVisible ? (
                <div className="pt-2 flex flex-wrap items-center justify-between gap-3">
                  <span className="text-[11px] text-[var(--text-tertiary)]">
                    Atalho: pressione <kbd className="px-1.5 py-0.5 rounded bg-[var(--surface-2)] border border-[var(--border-hairline)] font-mono-tabular">Espaço</kbd> para revelar
                  </span>
                  <button
                    type="button"
                    onClick={() => setAnswerVisible(true)}
                    className="px-5 py-2.5 rounded-xl bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold inline-flex items-center gap-2 whitespace-nowrap"
                  >
                    <Eye className="w-4 h-4" /> Mostrar resposta
                  </button>
                </div>
              ) : (
                <div className="space-y-5 pt-4 border-t border-[var(--border-hairline)]">
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold text-[var(--accent)]">
                        Verso / Resolução
                      </span>
                      <button
                        type="button"
                        onClick={() => setAnswerVisible(false)}
                        className="text-[11px] text-[var(--text-tertiary)] hover:text-[var(--text-primary)] inline-flex items-center gap-1"
                      >
                        <EyeOff className="w-3 h-3" /> Ocultar
                      </button>
                    </div>
                    <div className="rounded-2xl bg-[var(--surface-2)]/80 border border-[var(--border-hairline)] p-4 text-sm leading-relaxed whitespace-pre-wrap text-[var(--text-primary)]">
                      {currentItem.answer}
                    </div>
                  </div>

                  {/* SM-2 Rating Buttons */}
                  <div className="space-y-2">
                    <div className="text-[11px] text-[var(--text-tertiary)]">
                      Como foi sua recordação? (atalhos 1 a 4)
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                      {RATING_BUTTONS.map((btn) => {
                        const prev = currentItem.previews[btn.rating];
                        return (
                          <button
                            key={btn.rating}
                            type="button"
                            disabled={submittingReview}
                            onClick={() => void handleSubmitRating(currentItem, btn.rating)}
                            className={`rounded-xl border px-3 py-2.5 text-left transition-all disabled:opacity-60 ${btn.toneClass}`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-semibold">{btn.label}</span>
                              <span className="text-[10px] opacity-75 font-mono-tabular">[{btn.shortcut}]</span>
                            </div>
                            <div className="text-[11px] font-mono-tabular opacity-90 mt-0.5">
                              {prev.label}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Next in Queue + Upcoming Schedule */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="rounded-[20px] liquid-glass p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-display font-semibold">Próximos na fila de hoje</h2>
                <span className="text-xs font-mono-tabular text-[var(--text-tertiary)]">
                  {Math.max(0, (queueData?.items.length ?? 0) - 1)} restante(s)
                </span>
              </div>
              {!queueData || queueData.items.length <= 1 ? (
                <p className="text-xs text-[var(--text-tertiary)] py-3">
                  Não há outros itens aguardando atrás do card atual.
                </p>
              ) : (
                <div className="divide-y divide-[var(--border-hairline)] max-h-72 overflow-y-auto pr-1">
                  {queueData.items.slice(1, 20).map((item) => (
                    <div key={`${item.kind}-${item.id}`} className="py-2.5 first:pt-0 last:pb-0 flex items-start justify-between gap-3">
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex items-center gap-1.5 text-[11px] text-[var(--text-tertiary)]">
                          <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ backgroundColor: item.color }} />
                          <span className="font-semibold text-[var(--text-secondary)]">{KindLabel(item.kind)}</span>
                          <span aria-hidden="true">·</span>
                          <span className="truncate">{item.badge}</span>
                        </div>
                        <div className="text-xs font-medium truncate">{item.prompt}</div>
                      </div>
                      <span className="text-[11px] font-mono-tabular text-[var(--text-tertiary)] shrink-0">
                        {item.overdueDays > 0 ? `+${item.overdueDays}d atraso` : 'Hoje'}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-[20px] liquid-glass p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-display font-semibold">Agenda dos próximos dias</h2>
                <span className="text-xs font-mono-tabular text-[var(--text-tertiary)]">
                  {queueData?.summary.upcomingCount ?? 0} agendado(s)
                </span>
              </div>
              {!queueData || queueData.upcoming.length === 0 ? (
                <p className="text-xs text-[var(--text-tertiary)] py-3">
                  Nenhum item agendado para datas futuras ainda.
                </p>
              ) : (
                <div className="divide-y divide-[var(--border-hairline)] max-h-72 overflow-y-auto pr-1">
                  {queueData.upcoming.slice(0, 20).map((up) => (
                    <div key={`${up.kind}-${up.id}`} className="py-2.5 first:pt-0 last:pb-0 flex items-center justify-between gap-3">
                      <div className="min-w-0 space-y-0.5">
                        <div className="text-xs font-medium truncate">{up.title}</div>
                        <div className="text-[11px] text-[var(--text-tertiary)]">
                          {KindLabel(up.kind)} · {up.badge}
                        </div>
                      </div>
                      <span className="text-[11px] font-mono-tabular text-[var(--text-secondary)] shrink-0">
                        {formatDateBR(up.dueDate)} · {formatIntervalPtBR(up.intervalDays)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ============================================================ */}
      {/* TAB 2: BARALHOS & FLASHCARDS                                 */}
      {/* ============================================================ */}
      {activeTab === 'decks' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Decks List */}
          <div className="lg:col-span-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-display font-semibold">Baralhos ({decks.length})</h2>
              <button
                type="button"
                onClick={openCreateDeckModal}
                className="text-xs font-semibold text-[var(--accent)] hover:underline inline-flex items-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" /> Criar baralho
              </button>
            </div>

            {decks.length === 0 ? (
              <div className="rounded-[20px] liquid-glass p-6 text-center space-y-3">
                <p className="text-xs text-[var(--text-secondary)]">
                  Você ainda não criou nenhum baralho de flashcards.
                </p>
                <button
                  type="button"
                  onClick={openCreateDeckModal}
                  className="px-4 py-2 rounded-xl bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <Plus className="w-3.5 h-3.5" /> Criar primeiro baralho
                </button>
              </div>
            ) : (
              <div className="space-y-2.5">
                {decks.map((deck) => {
                  const isSelected = deck.id === selectedDeckId;
                  return (
                    <div
                      key={deck.id}
                      onClick={() => setSelectedDeckId(deck.id)}
                      className={`rounded-[18px] liquid-glass p-4 cursor-pointer transition-colors border ${
                        isSelected
                          ? 'border-[var(--accent)] bg-[var(--accent-soft)]/25'
                          : 'border-[var(--border-hairline)] hover:border-[var(--accent)]/50'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 space-y-1">
                          <div className="flex items-center gap-2">
                            <span
                              className="w-2.5 h-2.5 rounded-full shrink-0"
                              style={{ backgroundColor: deck.color }}
                            />
                            <h3 className="text-sm font-semibold truncate">{deck.title}</h3>
                          </div>
                          <div className="text-[11px] text-[var(--text-tertiary)] font-mono-tabular flex flex-wrap items-center gap-1.5">
                            <span>{deck.board || 'Geral'}</span>
                            {deck.area && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>{getExamBlockMeta(deck.area).short}</span>
                              </>
                            )}
                            <span aria-hidden="true">·</span>
                            <span>{deck.total_cards} card(s)</span>
                            <span aria-hidden="true">·</span>
                            <span className="text-[var(--accent)] font-semibold">{deck.due_cards} hoje</span>
                          </div>
                          {deck.topic_title && (
                            <div className="text-[11px] text-[var(--text-secondary)] truncate">
                              Edital: {deck.topic_title}
                            </div>
                          )}
                        </div>

                        <div
                          className="flex items-center gap-1 shrink-0"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {deck.due_cards > 0 && (
                            <button
                              type="button"
                              title="Estudar este baralho"
                              onClick={() => {
                                setDeckFilterId(String(deck.id));
                                setKindFilter('flashcard');
                                setActiveTab('queue');
                              }}
                              className="p-1.5 rounded-lg text-[var(--accent)] hover:bg-[var(--accent-soft)]"
                            >
                              <Play className="w-3.5 h-3.5 fill-current" />
                            </button>
                          )}
                          <button
                            type="button"
                            title="Editar baralho"
                            onClick={() => openEditDeckModal(deck)}
                            className="p-1.5 rounded-lg text-[var(--text-tertiary)] hover:text-[var(--text-primary)]"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            title="Excluir baralho"
                            onClick={() => void handleDeleteDeck(deck)}
                            className="p-1.5 rounded-lg text-[var(--text-tertiary)] hover:text-[#EF4444]"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Cards Drilldown */}
          <div className="lg:col-span-7 rounded-[20px] liquid-glass p-5 space-y-4">
            {!selectedDeck ? (
              <div className="py-10 text-center text-xs text-[var(--text-tertiary)]">
                Selecione ou crie um baralho à esquerda para gerenciar seus flashcards.
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[var(--border-hairline)]">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: selectedDeck.color }}
                      />
                      <h2 className="text-base font-display font-bold truncate">{selectedDeck.title}</h2>
                    </div>
                    {selectedDeck.description && (
                      <p className="text-xs text-[var(--text-secondary)] mt-0.5">{selectedDeck.description}</p>
                    )}
                    <div className="text-[11px] text-[var(--text-tertiary)] font-mono-tabular mt-1">
                      {selectedDeck.total_cards} total · {selectedDeck.due_cards} para hoje · {selectedDeck.mastered_cards} dominado(s)
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => openCreateCardModal(selectedDeck.id)}
                    className="px-3.5 py-2 rounded-xl bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" /> Adicionar card
                  </button>
                </div>

                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-[var(--text-tertiary)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={cardsSearch}
                    onChange={(e) => setCardsSearch(e.target.value)}
                    placeholder="Buscar na frente ou no verso..."
                    className="w-full rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] pl-8 pr-3 py-2 text-xs outline-none focus:border-[var(--accent)]"
                  />
                </div>

                {loadingCards ? (
                  <div className="py-8 text-center text-xs text-[var(--text-tertiary)]">Carregando cards...</div>
                ) : deckCards.length === 0 ? (
                  <div className="py-8 text-center space-y-2">
                    <p className="text-xs text-[var(--text-secondary)]">
                      {cardsSearch ? 'Nenhum card encontrado para esta busca.' : 'Este baralho ainda não possui flashcards.'}
                    </p>
                    {!cardsSearch && (
                      <button
                        type="button"
                        onClick={() => openCreateCardModal(selectedDeck.id)}
                        className="text-xs font-semibold text-[var(--accent)] hover:underline"
                      >
                        + Criar primeiro flashcard
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="divide-y divide-[var(--border-hairline)] max-h-[540px] overflow-y-auto pr-1">
                    {deckCards.map((card) => (
                      <div
                        key={card.id}
                        className={`py-3 first:pt-0 last:pb-0 space-y-1.5 ${
                          card.suspended ? 'opacity-60' : ''
                        }`}
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="text-xs font-semibold text-[var(--text-primary)] whitespace-pre-wrap">
                              {card.front}
                            </div>
                            <div className="text-xs text-[var(--text-secondary)] whitespace-pre-wrap">
                              {card.back}
                            </div>
                            <div className="text-[11px] text-[var(--text-tertiary)] font-mono-tabular flex flex-wrap items-center gap-1.5">
                              <span>
                                {card.suspended
                                  ? 'Suspenso'
                                  : card.next_review_date
                                    ? `Próx: ${formatDateBR(card.next_review_date)}`
                                    : 'Hoje'}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span>Intervalo: {card.interval_days > 0 ? formatIntervalPtBR(card.interval_days) : 'Novo'}</span>
                              <span aria-hidden="true">·</span>
                              <span>FE {card.ease_factor.toFixed(2)}</span>
                              {card.lapses > 0 && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span>{card.lapses} lapso(s)</span>
                                </>
                              )}
                            </div>
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              title={card.suspended ? 'Reativar card' : 'Suspender card'}
                              onClick={() => void handleToggleSuspendCard(card)}
                              className="p-1.5 rounded-lg text-[var(--text-tertiary)] hover:text-[var(--text-primary)]"
                            >
                              <PauseCircle className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              title="Editar card"
                              onClick={() => openEditCardModal(card)}
                              className="p-1.5 rounded-lg text-[var(--text-tertiary)] hover:text-[var(--text-primary)]"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              title="Excluir card"
                              onClick={() => void handleDeleteCard(card)}
                              className="p-1.5 rounded-lg text-[var(--text-tertiary)] hover:text-[#EF4444]"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {/* ============================================================ */}
      {/* TAB 3: RETENÇÃO & ESTATÍSTICAS                               */}
      {/* ============================================================ */}
      {activeTab === 'stats' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="rounded-[20px] liquid-glass p-5 space-y-1.5">
              <div className="text-xs text-[var(--text-secondary)]">Taxa de retenção (7 dias)</div>
              <div className="text-3xl font-display font-bold font-mono-tabular text-[var(--accent)]">
                {statsData?.retentionPct7d !== null && statsData?.retentionPct7d !== undefined
                  ? `${statsData.retentionPct7d}%`
                  : 'Dados insuficientes'}
              </div>
              <div className="text-xs text-[var(--text-tertiary)] font-mono-tabular">
                {statsData?.totalReviews7d ?? 0} revisão(ões) nos últimos 7 dias
              </div>
            </div>

            <div className="rounded-[20px] liquid-glass p-5 space-y-1.5">
              <div className="text-xs text-[var(--text-secondary)]">Taxa de retenção (30 dias)</div>
              <div className="text-3xl font-display font-bold font-mono-tabular">
                {statsData?.retentionPct30d !== null && statsData?.retentionPct30d !== undefined
                  ? `${statsData.retentionPct30d}%`
                  : 'Dados insuficientes'}
              </div>
              <div className="text-xs text-[var(--text-tertiary)] font-mono-tabular">
                {statsData?.totalReviews30d ?? 0} revisão(ões) nos últimos 30 dias
              </div>
            </div>

            <div className="rounded-[20px] liquid-glass p-5 space-y-2">
              <div className="text-xs text-[var(--text-secondary)]">Maturidade dos flashcards</div>
              <div className="grid grid-cols-2 gap-2 text-xs font-mono-tabular">
                <div className="rounded-xl bg-[var(--surface-2)]/75 px-3 py-2 flex items-center justify-between">
                  <span className="font-sans text-[var(--text-secondary)]">Novos</span>
                  <span className="font-bold">{statsData?.maturity.newCards ?? 0}</span>
                </div>
                <div className="rounded-xl bg-[var(--surface-2)]/75 px-3 py-2 flex items-center justify-between">
                  <span className="font-sans text-[var(--text-secondary)]">Aprendendo</span>
                  <span className="font-bold">{statsData?.maturity.learning ?? 0}</span>
                </div>
                <div className="rounded-xl bg-[var(--surface-2)]/75 px-3 py-2 flex items-center justify-between">
                  <span className="font-sans text-[var(--text-secondary)]">Maduros (21d+)</span>
                  <span className="font-bold text-[#22C55E]">{statsData?.maturity.mature ?? 0}</span>
                </div>
                <div className="rounded-xl bg-[var(--surface-2)]/75 px-3 py-2 flex items-center justify-between">
                  <span className="font-sans text-[var(--text-secondary)]">Suspensos</span>
                  <span className="font-bold text-[var(--text-tertiary)]">{statsData?.maturity.suspended ?? 0}</span>
                </div>
              </div>
            </div>
          </div>

          <div className="rounded-[20px] liquid-glass p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <BarChart3 className="w-4 h-4 text-[var(--accent)]" />
                <h2 className="text-sm font-display font-semibold">Volume de revisões nos últimos 14 dias</h2>
              </div>
              <span className="text-xs text-[var(--text-tertiary)] font-mono-tabular">
                Hoje: {statsData?.reviewedToday ?? 0} revisão(ões)
              </span>
            </div>

            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={statsData?.dailySeries ?? []} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border-hairline)" vertical={false} />
                  <XAxis dataKey="label" tick={{ fontSize: 11, fill: 'var(--text-tertiary)' }} axisLine={false} tickLine={false} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: 'var(--text-tertiary)' }} axisLine={false} tickLine={false} />
                  <Tooltip content={<ReviewsChartTooltip />} />
                  <Bar dataKey="flashcards" name="Flashcards" stackId="a" fill="var(--accent)" radius={[0, 0, 0, 0]} />
                  <Bar dataKey="repertoires" name="Repertórios" stackId="a" fill="#8B5CF6" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      )}

      {/* ============================================================ */}
      {/* MODAL: CRIAR / EDITAR BARALHO                                */}
      {/* ============================================================ */}
      <SpringModal
        open={deckModalOpen}
        onClose={() => setDeckModalOpen(false)}
        ariaLabel={editingDeck ? 'Editar baralho' : 'Novo baralho de flashcards'}
        zIndexClass="z-[85]"
        panelClassName="w-full max-w-lg rounded-[22px] liquid-modal p-6 max-h-[90vh] overflow-y-auto"
      >
        <form onSubmit={handleSaveDeck} className="space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-display font-bold">
              {editingDeck ? 'Editar baralho' : 'Novo baralho de flashcards'}
            </h3>
            <button
              type="button"
              aria-label="Fechar"
              onClick={() => setDeckModalOpen(false)}
              className="p-1.5 rounded-full hover:bg-[var(--surface-2)]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div>
            <label className="block text-xs text-[var(--text-secondary)] mb-1">Nome do baralho</label>
            <input
              type="text"
              required
              value={deckTitle}
              onChange={(e) => setDeckTitle(e.target.value)}
              placeholder="Ex: Química Orgânica · Reações"
              className="w-full rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] px-3 py-2 text-sm outline-none focus:border-[var(--accent)]"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-[var(--text-secondary)] mb-1">Banca</label>
              <LiquidSelect
                ariaLabel="Banca do baralho"
                value={deckBoard}
                onChange={(v) => {
                  setDeckBoard(v);
                  const first = ALL_EXAM_AREA_CODES.find((c) => getExamBlockMeta(c).board === v);
                  if (first) setDeckArea(first);
                }}
                options={[
                  { value: 'ENEM', label: 'ENEM' },
                  { value: 'UNIRV', label: 'UniRV Medicina' },
                  { value: 'UFG', label: 'UFG' },
                  { value: 'FUVEST', label: 'FUVEST — USP' },
                ]}
              />
            </div>
            <div>
              <label className="block text-xs text-[var(--text-secondary)] mb-1">Área / Bloco</label>
              <LiquidSelect
                ariaLabel="Área do baralho"
                value={deckArea}
                onChange={setDeckArea}
                options={areaOptions}
              />
            </div>
          </div>

          {subjects.length > 0 && (
            <div>
              <label className="block text-xs text-[var(--text-secondary)] mb-1">Matéria vinculada (opcional)</label>
              <LiquidSelect
                ariaLabel="Matéria do baralho"
                value={deckSubjectId}
                onChange={setDeckSubjectId}
                options={[
                  { value: '', label: 'Sem matéria específica' },
                  ...subjects.map((s) => ({ value: String(s.id), label: s.name, dotColor: s.color })),
                ]}
              />
            </div>
          )}

          <div>
            <label className="block text-xs text-[var(--text-secondary)] mb-1">Tópico do edital (opcional)</label>
            <TopicSelector
              value={deckSyllabusKey}
              onChange={(k) => setDeckSyllabusKey(k)}
              preferredBoard={(deckBoard as ExamBoard) || 'ENEM'}
            />
          </div>

          <div>
            <label className="block text-xs text-[var(--text-secondary)] mb-1">Descrição (opcional)</label>
            <textarea
              rows={2}
              value={deckDescription}
              onChange={(e) => setDeckDescription(e.target.value)}
              placeholder="Objetivo ou foco deste baralho..."
              className="w-full rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] px-3 py-2 text-xs outline-none focus:border-[var(--accent)]"
            />
          </div>

          <ColorPicker label="Cor do baralho" value={deckColor} onChange={setDeckColor} />

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setDeckModalOpen(false)}
              className="px-4 py-2 rounded-xl border border-[var(--border-hairline)] text-xs font-medium"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={savingDeck || !deckTitle.trim()}
              className="px-4 py-2 rounded-xl bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold disabled:opacity-60"
            >
              {savingDeck ? 'Salvando...' : editingDeck ? 'Salvar alterações' : 'Criar baralho'}
            </button>
          </div>
        </form>
      </SpringModal>

      {/* ============================================================ */}
      {/* MODAL: CRIAR / EDITAR FLASHCARD                              */}
      {/* ============================================================ */}
      <SpringModal
        open={cardModalOpen}
        onClose={() => setCardModalOpen(false)}
        ariaLabel={editingCard ? 'Editar flashcard' : 'Novo flashcard'}
        zIndexClass="z-[85]"
        panelClassName="w-full max-w-xl rounded-[22px] liquid-modal p-6 max-h-[90vh] overflow-y-auto"
      >
        <form onSubmit={handleSaveCard} className="space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-display font-bold">
              {editingCard ? 'Editar flashcard' : 'Novo flashcard'}
            </h3>
            <button
              type="button"
              aria-label="Fechar"
              onClick={() => setCardModalOpen(false)}
              className="p-1.5 rounded-full hover:bg-[var(--surface-2)]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div>
            <label className="block text-xs text-[var(--text-secondary)] mb-1">Baralho</label>
            <LiquidSelect
              ariaLabel="Baralho do flashcard"
              value={cardDeckId}
              onChange={setCardDeckId}
              options={decks.map((d) => ({ value: String(d.id), label: d.title, dotColor: d.color }))}
            />
          </div>

          <div>
            <label className="block text-xs text-[var(--text-secondary)] mb-1">Frente (Pergunta ou gatilho)</label>
            <textarea
              required
              rows={3}
              value={cardFront}
              onChange={(e) => setCardFront(e.target.value)}
              placeholder="Ex: Qual é o produto principal da ozonólise de alcenos terminais?"
              className="w-full rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] px-3 py-2 text-sm outline-none focus:border-[var(--accent)]"
            />
          </div>

          <div>
            <label className="block text-xs text-[var(--text-secondary)] mb-1">Verso (Resposta e explicação)</label>
            <textarea
              required
              rows={4}
              value={cardBack}
              onChange={(e) => setCardBack(e.target.value)}
              placeholder="Ex: Forma um aldeído/cetona + metanal (ou CO₂ em meio oxidativo)..."
              className="w-full rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] px-3 py-2 text-sm outline-none focus:border-[var(--accent)]"
            />
          </div>

          <div>
            <label className="block text-xs text-[var(--text-secondary)] mb-1">Tópico do edital (opcional)</label>
            <TopicSelector
              value={cardSyllabusKey}
              onChange={(k) => setCardSyllabusKey(k)}
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setCardModalOpen(false)}
              className="px-4 py-2 rounded-xl border border-[var(--border-hairline)] text-xs font-medium"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={savingCard || !cardDeckId || !cardFront.trim() || !cardBack.trim()}
              className="px-4 py-2 rounded-xl bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold disabled:opacity-60"
            >
              {savingCard ? 'Salvando...' : editingCard ? 'Salvar alterações' : 'Adicionar flashcard'}
            </button>
          </div>
        </form>
      </SpringModal>
    </div>
  );
}
